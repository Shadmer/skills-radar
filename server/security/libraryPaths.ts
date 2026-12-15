import { homedir } from 'node:os';
import { join, parse, relative, sep } from 'node:path';

import type { RadarConfig } from '../../shared/contracts/index.js';
import { isWithin, listEntries, pathKey } from '../utils/fsSafe.js';
import { isSafeAbsolute, projectPathExcluded } from './pathGuard.js';

// A selected library can narrow the scan. It never replaces a machine-wide trust boundary.
export interface LibraryConfig extends RadarConfig {
  readonly demoProject?: string;
  readonly activeLibraryId?: string;
}

const privateNames = new Set([
  '.aws', '.claude', '.codex', '.cursor', '.gemini', '.git', '.gnupg', '.planning', '.ssh',
  'node_modules', 'tools',
]);

function containsPrivateName(root: string, path: string) {
  const parts = relative(root, path).toLowerCase().split(sep);
  return parts.some(part => privateNames.has(part) || /^\.env(?:\.|$)/.test(part));
}

function excluded(config: RadarConfig, root: string, path: string) {
  return containsPrivateName(root, path) || projectPathExcluded(config.projects, root, path);
}

export function canScanLibraryFile(config: LibraryConfig, path: string): boolean {
  if (!config.activeLibraryId) return true;
  const root = config.paths.globalAgentsDir;
  return isWithin(root, path) && !excluded(config, root, path);
}

function permittedRoot(config: RadarConfig, folder: string, projectFolders: ReadonlySet<string>) {
  const diskRoot = parse(folder).root;
  if (!isSafeAbsolute(folder) || pathKey(folder) === pathKey(diskRoot)
    || isWithin(folder, homedir()) || containsPrivateName(diskRoot, folder)
    || config.projects.excludePaths.some(path => isWithin(path, folder))) return false;
  const { paths, harnesses } = config;
  const reserved = [
    ...Object.values(paths).filter(Boolean), harnesses.antigravity.configDir, harnesses.antigravity.builtinSkillsDir,
    harnesses.codex.homeDir, harnesses.claudeCode.homeDir, harnesses.cursor.homeDir,
  ];
  if (reserved.some(root => isWithin(root, folder) || isWithin(folder, root))) return false;
  // excludeDirs applies relative to a scan root. Windows itself can put Temp under Packages.
  return config.projects.roots.every(root => {
    if (isWithin(folder, root.path)) return false;
    if (!isWithin(root.path, folder)) return true;
    return projectFolders.has(pathKey(folder)) && !projectPathExcluded(config.projects, root.path, folder);
  });
}

export async function isLibraryFolder(config: RadarConfig, folder: string, projectFolders: ReadonlySet<string>) {
  if (!permittedRoot(config, folder, projectFolders)) return false;
  // listEntries checks lstat and realpath on the root and discards links among its children.
  const entries = await listEntries(folder, [], 'libraries');
  return entries.some(entry => !excluded(config, folder, join(folder, entry.name)) && (
    (entry.isDirectory() && entry.name === 'skills')
    || (entry.isFile() && ['AGENTS.md', 'CLAUDE.md', 'playbooks.json'].includes(entry.name))
  ));
}
