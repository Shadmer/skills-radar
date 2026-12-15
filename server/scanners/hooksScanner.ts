import { realpath } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';

import type { HarnessId, HookItem, ScanWarning } from '../../shared/contracts/index.js';
import { canScanLibraryFile, type LibraryConfig } from '../security/libraryPaths.js';
import { isAllowedPath, isBlockedPath, isSafeAbsolute, projectPathExcluded } from '../security/pathGuard.js';
import { parseStructured, type Redactor } from '../security/redact.js';
import { fileInfo, isWithin, listEntries, pathKey, readOptional } from '../utils/fsSafe.js';
import {
  makeHookNoteKey,
  parseAntigravityHooks,
  parseClaudeCodexHooks,
  parseCursorHooks,
  type HookParseMeta,
} from './hookParsers.js';
import { discoverProjectDirectories } from './projectDirectories.js';

const SCRIPT_EXTENSIONS = new Set(['.mjs', '.cjs', '.js', '.ts', '.ps1', '.sh', '.py', '.cmd', '.bat']);

async function verifyReadableScript(config: LibraryConfig, candidate: string | null | undefined): Promise<string | null> {
  if (!candidate || !isSafeAbsolute(candidate) || isBlockedPath(config, candidate)) return null;
  if (!isAllowedPath(config, candidate)) return null;
  try {
    const info = await fileInfo(candidate);
    if (!info?.isFile() || info.nlink !== 1) return null;
    if (pathKey(await realpath(candidate)) !== pathKey(candidate)) return null;
    return candidate;
  } catch {
    return null;
  }
}

async function readHookConfigFile(
  path: string,
  extension: '.json' | '.toml',
  warnings: ScanWarning[],
  parser: (data: unknown, meta: HookParseMeta) => HookItem[],
  meta: HookParseMeta,
  config: LibraryConfig,
): Promise<HookItem[]> {
  if (!isSafeAbsolute(path) || isBlockedPath(config, path) || !isAllowedPath(config, path)) return [];
  const parsed = await readOptional(path, 'hooks', warnings, text => parseStructured(text, extension));
  if (!parsed) return [];
  const items = parser(parsed, meta);
  for (const item of items) {
    item.scriptPath = await verifyReadableScript(config, item.scriptPath);
  }
  return items;
}

async function scanSharedHookScripts(config: LibraryConfig, warnings: ScanWarning[]): Promise<HookItem[]> {
  const hooksRoot = join(config.paths.globalAgentsDir, 'hooks');
  if (!canScanLibraryFile(config, hooksRoot)) return [];
  const rootInfo = await fileInfo(hooksRoot);
  if (!rootInfo?.isDirectory()) return [];
  if (pathKey(await realpath(hooksRoot)) !== pathKey(hooksRoot)) return [];

  const items: HookItem[] = [];
  async function visit(dir: string, depth: number) {
    for (const entry of await listEntries(dir, warnings, 'hooks')) {
      if (entry.name.startsWith('.')) continue;
      const full = join(dir, entry.name);
      if (!canScanLibraryFile(config, full) || isBlockedPath(config, full)) continue;
      if (entry.isDirectory() && depth < 1) {
        await visit(full, depth + 1);
        continue;
      }
      if (!entry.isFile() || !SCRIPT_EXTENSIONS.has(extname(entry.name).toLowerCase())) continue;
      const info = await fileInfo(full);
      if (!info?.isFile() || info.nlink !== 1) continue;
      if (pathKey(await realpath(full)) !== pathKey(full)) continue;
      const rel = relative(hooksRoot, full).split(sep).join('/');
      const noteKey = makeHookNoteKey('shared', 'script', rel, [full]);
      items.push({
        id: noteKey,
        noteKey,
        name: rel,
        source: 'shared',
        scope: 'shared-script',
        event: 'Script',
        matcher: null,
        command: full,
        timeoutSec: null,
        isEnabled: null,
        configPath: full,
        scriptPath: full,
      });
    }
  }
  await visit(hooksRoot, 0);
  return items;
}

async function scanProjectHooks(config: LibraryConfig, redactor: Redactor, warnings: ScanWarning[]): Promise<HookItem[]> {
  const { projects, hooks } = await discoverProjectDirectories(config.projects, warnings, 'hooks');
  const items: HookItem[] = [];
  const specs: { rel: string; source: HarnessId; parser: (data: unknown, meta: HookParseMeta) => HookItem[] }[] = [
    { rel: join('.agents', 'hooks.json'), source: 'antigravity', parser: parseAntigravityHooks },
    { rel: join('.codex', 'hooks.json'), source: 'codex', parser: parseClaudeCodexHooks },
    { rel: join('.claude', 'settings.json'), source: 'claudeCode', parser: parseClaudeCodexHooks },
    { rel: join('.claude', 'settings.local.json'), source: 'claudeCode', parser: parseClaudeCodexHooks },
    { rel: join('.cursor', 'hooks.json'), source: 'cursor', parser: parseCursorHooks },
  ];
  for (const [key, project] of hooks) {
    for (const spec of specs) {
      if (!config.harnesses[spec.source].enabled) continue;
      const filePath = join(project.path, spec.rel);
      if (!isWithin(project.path, filePath) || projectPathExcluded(config.projects, project.path, filePath)) continue;
      const parsed = await readHookConfigFile(filePath, '.json', warnings, spec.parser, {
        source: spec.source,
        scope: 'project',
        configPath: filePath,
        projectId: projects.get(key)?.id,
        noteScope: project.noteScope,
        projectName: project.name,
        redactor,
      }, config);
      items.push(...parsed.map(hook => ({ ...hook, projectPath: project.path })));
    }
  }
  return items;
}

export async function scanHooks(config: LibraryConfig, redactor: Redactor) {
  const warnings: ScanWarning[] = [];
  const tasks: Promise<HookItem[]>[] = [scanSharedHookScripts(config, warnings)];

  if (!config.activeLibraryId) {
    const { antigravity, codex, claudeCode, cursor } = config.harnesses;
    if (antigravity.enabled) {
      const path = join(antigravity.configDir, 'hooks.json');
      tasks.push(readHookConfigFile(path, '.json', warnings, parseAntigravityHooks, {
        source: 'antigravity', scope: 'global', configPath: path, redactor,
      }, config));
    }
    if (codex.enabled) {
      const jsonPath = join(codex.homeDir, 'hooks.json');
      const tomlPath = join(codex.homeDir, 'config.toml');
      tasks.push(readHookConfigFile(jsonPath, '.json', warnings, parseClaudeCodexHooks, {
        source: 'codex', scope: 'global', configPath: jsonPath, redactor,
      }, config));
      tasks.push(readHookConfigFile(tomlPath, '.toml', warnings, (data, meta) => (
        typeof data === 'object' && data !== null && 'hooks' in data ? parseClaudeCodexHooks(data, meta) : []
      ), { source: 'codex', scope: 'global', configPath: tomlPath, redactor }, config));
    }
    if (claudeCode.enabled) {
      const path = join(claudeCode.homeDir, 'settings.json');
      tasks.push(readHookConfigFile(path, '.json', warnings, (data, meta) => (
        typeof data === 'object' && data !== null && 'hooks' in data ? parseClaudeCodexHooks(data, meta) : []
      ), { source: 'claudeCode', scope: 'global', configPath: path, redactor }, config));
    }
    if (cursor.enabled) {
      const path = join(cursor.homeDir, 'hooks.json');
      tasks.push(readHookConfigFile(path, '.json', warnings, parseCursorHooks, {
        source: 'cursor', scope: 'global', configPath: path, redactor,
      }, config));
    }
    tasks.push(scanProjectHooks(config, redactor, warnings));
  }

  const hooks = (await Promise.all(tasks)).flat()
    .sort((a, b) => a.source.localeCompare(b.source) || a.event.localeCompare(b.event) || a.name.localeCompare(b.name));
  return { hooks, warnings };
}
