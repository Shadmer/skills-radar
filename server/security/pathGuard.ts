import { realpath, stat } from 'node:fs/promises';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import type { ProjectsConfig, RadarConfig } from '../../shared/contracts/index.js';
import { ApiError } from '../http/errors.js';
import { fileInfo, hasCode, isWithin, listEntries, pathKey } from '../utils/fsSafe.js';
import { personalKitDirMarker, personalKitMarker, personalKitOpenMarker } from './personalKit.js';
import { maskTokenText } from './redact.js';

const blockedNames = ['.env', 'credentials.json', 'secrets.json', 'auth.json', '.npmrc', '.netrc', 'id_rsa', 'id_ed25519'];
const blockedExtensions = ['.pem', '.key', '.p12', '.pfx', '.jks'];
const windows = process.platform === 'win32';

export interface LibraryPreview {
  root: string;
  documents: ReadonlySet<string>;
}

function referenceRoot(agents: string, candidate: string) {
  const skills = join(agents, 'skills');
  if (!isWithin(skills, candidate)) return;
  const parts = relative(skills, candidate).split(sep);
  const index = parts.findIndex((part, i) => i > 0 && part.toLowerCase() === 'references');
  if (index >= 0) return join(skills, ...parts.slice(0, index + 1));
}

// Links in SKILL.md must obey the same exclusions as the list shown on the card.
export function allowedReference(config: RadarConfig, root: string, candidate: string, directory: boolean) {
  const parts = relative(root, candidate).split(sep);
  if (parts.length > (directory ? 2 : 3) || projectPathExcluded(config.projects, root, candidate)) return false;
  if (!directory && (!/\.md$/i.test(candidate) || !config.security.allowedTextExtensions.includes('.md'))) return false;
  let current = root;
  for (const part of parts) {
    if (part.startsWith('.') || /[\p{Cc}\p{Cf}\\]/u.test(part) || maskTokenText(part) !== part) return false;
    current = join(current, part);
    if (isBlockedPath(config, current)) return false;
  }
  return true;
}

// A cached scenario preview may outlive the file scanned. Recheck links on both preview and native open.
export function guardReference(
  config: RadarConfig, library: LibraryPreview | undefined, path: string, canonical: string,
  info: { nlink: number; size: number; isDirectory(): boolean },
) {
  const roots = [config.paths.globalAgentsDir, ...(library ? [library.root] : [])];
  const directory = info.isDirectory();
  for (const root of roots) {
    const refs = referenceRoot(root, path) ?? referenceRoot(root, canonical);
    if (!refs) continue;
    if (pathKey(path) !== pathKey(canonical) || (!directory && info.nlink !== 1)
      || !allowedReference(config, refs, path, directory)) {
      throw new ApiError('PATH_NOT_ALLOWED', 'Only regular skill references are supported.');
    }
    if (!directory && info.size > config.security.maxFileBytes) {
      throw new ApiError('FILE_TOO_LARGE', 'File exceeds the configured size limit.');
    }
  }
}

export function isSafeAbsolute(input: string): boolean {
  if (!input || /[\u0000-\u001f\u007f]/.test(input) || /^[\\/]{2}/.test(input)) return false;
  if (!isAbsolute(input)) return false;
  const path = windows ? input.replace(/^[a-z]:/i, '') : input;
  if (path.includes(':') || (windows && !/^[a-z]:[\\/]/i.test(input))) return false;
  return !path.split(/[/\\]/).some(part => part === '..' || part === '.'
    || (windows && (/[. ]$/.test(part)
      || /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(part))));
}

export function projectPathExcluded(config: ProjectsConfig, root: string, candidate: string): boolean {
  const segments = relative(pathKey(root), pathKey(candidate)).split(sep);
  return config.excludePaths.some(path => isWithin(path, candidate))
    || segments.some(segment => config.excludeDirs.some(name => name.toLowerCase() === segment.toLowerCase()));
}

function projectLocations(config: ProjectsConfig) {
  return [
    ...config.roots.map(root => ({ path: root.path, maxDepth: root.maxDepth })),
    ...(config.manualPaths ?? []).map(path => ({ path, maxDepth: 0 })),
  ];
}

function isProjectDocument(config: ProjectsConfig, path: string): boolean {
  return projectLocations(config).some(root => {
    if (!isWithin(root.path, path) || projectPathExcluded(config, root.path, path)) return false;
    const parts = relative(pathKey(root.path), pathKey(path)).split(sep);
    for (let depth = 0; depth <= root.maxDepth && depth < parts.length; depth++) {
      const remaining = parts.slice(depth).join('/');
      if (/^(agents|claude)\.md$/i.test(remaining)
        || /^\.(agents|cursor)\/[^/].+/i.test(remaining)
        || /^\.(?:codex\/hooks|claude\/settings(?:\.local)?)\.json$/i.test(remaining)) return true;
    }
    return false;
  });
}

function isProjectDirectory(config: ProjectsConfig, path: string): boolean {
  return projectLocations(config).some(root => {
    if (!isWithin(root.path, path) || projectPathExcluded(config, root.path, path)) return false;
    if (pathKey(root.path) === pathKey(path)) return true;
    const parts = relative(pathKey(root.path), pathKey(path)).split(sep).filter(Boolean);
    if (parts.length <= root.maxDepth) return true;
    for (let depth = 0; depth <= root.maxDepth && depth < parts.length; depth++) {
      const head = parts[depth].toLowerCase();
      if (head === '.agents' || head === '.cursor') return true;
    }
    return false;
  });
}

function isExtraSource(root: string, agents: string, candidate: string): boolean {
  return Boolean(root.trim()) && !isWithin(root, agents) && isWithin(root, candidate);
}

export function isAllowedPath(
  config: RadarConfig, candidate: string, library?: LibraryPreview, allowKitAssets = false,
): boolean {
  const { paths, harnesses, projects } = config;
  const agents = paths.globalAgentsDir;
  // An overlapping source or project must never grant preview access to unreviewed downloads.
  if (isWithin(join(agents, 'inbox'), candidate) || (library && isWithin(join(library.root, 'inbox'), candidate))) return false;
  if ([paths.catalogNotesFile, paths.playbooksFile].some(file => pathKey(file) === pathKey(candidate))) return false;
  if (/[\\/]\.agents[\\/](?:catalog-notes|playbooks)\.json$/i.test(candidate)) return false;
  const kits = join(agents, 'kits');
  if (isWithin(kits, candidate)) {
    const marker = allowKitAssets ? personalKitOpenMarker(kits, candidate) : personalKitMarker(kits, candidate);
    return !library && !projectPathExcluded(projects, kits, candidate) && Boolean(marker);
  }
  if (library && isWithin(library.root, candidate)) {
    return library.documents.has(pathKey(candidate)) && !projectPathExcluded(projects, library.root, candidate);
  }
  // Project roots can overlap external sources. Reserve each source for its own rules.
  if (isWithin(agents, candidate)) {
    const refs = referenceRoot(agents, candidate);
    if (refs) return allowedReference(config, refs, candidate, false);
    if (isExtraSource(paths.kitsDir, agents, candidate) || isExtraSource(paths.pluginsWorkshopDir, agents, candidate)) {
      return true;
    }
    return ['AGENTS.md', 'CLAUDE.md'].some(name => pathKey(candidate) === pathKey(join(agents, name)))
      || isWithin(join(agents, 'skills'), candidate)
      || isWithin(join(agents, 'hooks'), candidate);
  }
  const antigravity = harnesses.antigravity;
  if (isWithin(antigravity.configDir, candidate)) {
    return antigravity.enabled && (
      ['AGENTS.md', 'skills.json', 'mcp_config.json', 'hooks.json'].some(name =>
        pathKey(candidate) === pathKey(join(antigravity.configDir, name)))
      || isWithin(join(antigravity.configDir, 'plugins'), candidate)
    );
  }
  if (isWithin(antigravity.builtinSkillsDir, candidate)) return antigravity.enabled;

  const codex = harnesses.codex;
  if (isWithin(codex.homeDir, candidate)) {
    return codex.enabled && (
      ['AGENTS.md', 'config.toml', 'hooks.json'].some(name => pathKey(candidate) === pathKey(join(codex.homeDir, name)))
      || isWithin(join(codex.homeDir, 'plugins', 'cache'), candidate)
    );
  }
  const claude = harnesses.claudeCode;
  if (isWithin(claude.homeDir, candidate)) {
    return claude.enabled && ['CLAUDE.md', 'settings.json'].some(name =>
      pathKey(candidate) === pathKey(join(claude.homeDir, name)));
  }
  if (isWithin(harnesses.cursor.homeDir, candidate)) {
    return harnesses.cursor.enabled && pathKey(candidate) === pathKey(join(harnesses.cursor.homeDir, 'hooks.json'));
  }
  return isExtraSource(paths.kitsDir, agents, candidate)
    || isExtraSource(paths.pluginsWorkshopDir, agents, candidate)
    || isProjectDocument(projects, candidate);
}

export function isAllowedDirectory(config: RadarConfig, candidate: string, library?: LibraryPreview): boolean {
  const { paths, harnesses, projects } = config;
  const agents = paths.globalAgentsDir;
  const inbox = join(agents, 'inbox');
  if (isWithin(inbox, candidate)) return !library && pathKey(inbox) === pathKey(candidate);
  if (library && isWithin(join(library.root, 'inbox'), candidate)) return false;
  const kits = join(agents, 'kits');
  if (isWithin(kits, candidate)) {
    if (library || projectPathExcluded(projects, kits, candidate)) return false;
    return pathKey(kits) === pathKey(candidate) || Boolean(personalKitDirMarker(kits, candidate));
  }
  if (library && isWithin(library.root, candidate)) {
    return !projectPathExcluded(projects, library.root, candidate);
  }
  if (isWithin(agents, candidate)) {
    const refs = referenceRoot(agents, candidate);
    if (refs) return allowedReference(config, refs, candidate, true);
    if (isExtraSource(paths.kitsDir, agents, candidate) || isExtraSource(paths.pluginsWorkshopDir, agents, candidate)) {
      return true;
    }
    return pathKey(agents) === pathKey(candidate)
      || isWithin(join(agents, 'skills'), candidate)
      || isWithin(join(agents, 'hooks'), candidate);
  }
  const antigravity = harnesses.antigravity;
  if (isWithin(antigravity.configDir, candidate)) {
    return antigravity.enabled && (
      pathKey(antigravity.configDir) === pathKey(candidate)
      || isWithin(join(antigravity.configDir, 'plugins'), candidate)
    );
  }
  if (isWithin(antigravity.builtinSkillsDir, candidate)) return antigravity.enabled;

  const codex = harnesses.codex;
  if (isWithin(codex.homeDir, candidate)) {
    return codex.enabled && (
      pathKey(codex.homeDir) === pathKey(candidate)
      || isWithin(join(codex.homeDir, 'plugins', 'cache'), candidate)
    );
  }
  if (isWithin(harnesses.claudeCode.homeDir, candidate)) return false;
  if (isWithin(harnesses.cursor.homeDir, candidate)) return false;
  return isExtraSource(paths.kitsDir, agents, candidate)
    || isExtraSource(paths.pluginsWorkshopDir, agents, candidate)
    || isProjectDirectory(projects, candidate);
}

export function isBlockedPath(config: RadarConfig, path: string): boolean {
  const { security } = config;
  const name = basename(path).toLowerCase();
  const extension = extname(name);
  return path.split(sep).some(part => /^(?:\.env)(?:\.|$)/i.test(part))
    || blockedNames.includes(name) || security.blockedFileNames.includes(name)
    || blockedExtensions.includes(extension) || security.blockedExtensions.includes(extension);
}

const HOOK_SCRIPT_VIEW_EXTENSIONS = ['.mjs', '.cjs', '.js', '.ts', '.py', '.cmd', '.bat'];

function checkNames(config: RadarConfig, path: string): void {
  const extension = extname(basename(path).toLowerCase());
  const inSharedHooks = isWithin(join(config.paths.globalAgentsDir, 'hooks'), path);
  const allowedExt = config.security.allowedTextExtensions.includes(extension)
    || (inSharedHooks && HOOK_SCRIPT_VIEW_EXTENSIONS.includes(extension));
  if (isBlockedPath(config, path) || !allowedExt) {
    throw new ApiError('FILE_BLOCKED', 'The file type is blocked.');
  }
}

export async function verifyRegularKitMarker(marker: string | undefined): Promise<void> {
  // Use the spelling on disk. On macOS, lstat("KIT.md") can succeed for "kit.md"
  // while realpath returns the lowercase name. Keep the full canonical path check below.
  if (marker && !windows) {
    const dir = dirname(marker);
    const matches = (await listEntries(dir, [], 'kits')).filter(entry => /^kit\.md$/i.test(entry.name));
    if (matches.length === 1) marker = join(dir, matches[0].name);
  }
  const markerInfo = marker && await fileInfo(marker);
  if (!marker || !markerInfo || !markerInfo.isFile() || markerInfo.nlink !== 1
    || pathKey(await realpath(marker)) !== pathKey(marker)) {
    throw new ApiError('PATH_NOT_ALLOWED', 'Only regular personal kit documents are supported.');
  }
}

export async function guardFile(config: RadarConfig, input: string, library?: LibraryPreview) {
  if (!isSafeAbsolute(input)) throw new ApiError('PATH_NOT_ALLOWED', 'Only safe absolute paths are allowed.');
  const path = resolve(input);
  if (!isAllowedPath(config, path, library)) throw new ApiError('PATH_NOT_ALLOWED', 'Path is outside the allowed locations.');
  checkNames(config, path);
  try {
    const canonical = await realpath(path);
    const kits = join(config.paths.globalAgentsDir, 'kits');
    const protectedRoots = library ? [kits, library.root] : [kits];
    const linkedLibraryFile = pathKey(path) !== pathKey(canonical)
      && protectedRoots.some(root => isWithin(root, path) || isWithin(root, canonical));
    if (linkedLibraryFile || !isSafeAbsolute(canonical) || !isAllowedPath(config, canonical, library)) {
      throw new ApiError('PATH_NOT_ALLOWED', 'Resolved path is outside the allowed locations.');
    }
    checkNames(config, canonical);
    const info = await stat(canonical);
    guardReference(config, library, path, canonical, info);
    if (isWithin(kits, canonical)) {
      await verifyRegularKitMarker(personalKitMarker(kits, canonical));
      if (info.nlink !== 1) throw new ApiError('PATH_NOT_ALLOWED', 'Only regular personal kit documents are supported.');
    }
    if (!info.isFile()) throw new ApiError('FILE_BLOCKED', 'Only regular files are supported.');
    if (info.size > config.security.maxFileBytes) {
      throw new ApiError('FILE_TOO_LARGE', 'File exceeds the configured size limit.');
    }
    return { path, canonical, sizeBytes: info.size, dev: info.dev, ino: info.ino };
  } catch (error) {
    if (hasCode(error, 'ENOENT', 'ENOTDIR')) throw new ApiError('NOT_FOUND', 'File was not found.');
    if (hasCode(error, 'EACCES', 'EPERM', 'ELOOP')) throw new ApiError('FILE_BLOCKED', 'File is not accessible.');
    throw error;
  }
}
