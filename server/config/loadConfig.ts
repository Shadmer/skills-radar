import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

import type { LibraryRoot, RadarConfig, SanitizedConfigResponse } from '../../shared/contracts/index.js';
import { isSafeAbsolute } from '../security/pathGuard.js';
import { hasCode } from '../utils/fsSafe.js';
import { asRecord, isRecord, type JsonRecord } from '../utils/values.js';

export const LOOPBACK = '127.0.0.1';

function merge(base: JsonRecord, overrides: JsonRecord): JsonRecord {
  return Object.fromEntries(Object.entries(base).map(([key, original]) => {
    const value = Object.hasOwn(overrides, key) ? overrides[key] : original;
    return [key, isRecord(original) && isRecord(value) ? merge(original, value) : value];
  }));
}

async function readObject(path: string, optional = false): Promise<JsonRecord> {
  try {
    const value: unknown = JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
    if (!isRecord(value)) throw new Error('Configuration must be a JSON object.');
    return value;
  } catch (error) {
    if (optional && hasCode(error, 'ENOENT')) return {};
    throw new Error('Unable to load Radar configuration: ' + path);
  }
}

function object(value: unknown, field: string): JsonRecord {
  if (!isRecord(value)) throw new Error('Invalid configuration object: ' + field);
  return value;
}

function string(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    throw new Error('Invalid configuration string: ' + field);
  }
  return value.trim();
}

function integer(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Error('Invalid configuration number: ' + field);
  }
  return value;
}

function stringList(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) throw new Error('Invalid configuration list: ' + field);
  return value.map(value => string(value, field));
}

function absolute(value: unknown, field: string, configDir: string): string {
  const input = string(value, field);
  if (input === '~') return homedir();
  if (/^~[/\\]/.test(input)) return join(homedir(), input.slice(2));
  if (isAbsolute(input)) return resolve(input);
  if (input.startsWith('~') || /^[a-z]:/i.test(input)) throw new Error('Invalid configuration path: ' + field);
  return resolve(configDir, input);
}

function optionalAbsolute(value: unknown, field: string, configDir: string): string {
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) return '';
  return absolute(value, field, configDir);
}

function localLibraries(input: unknown): LibraryRoot[] {
  if (input === undefined) return [];
  if (!Array.isArray(input)) throw new Error('Invalid libraries list.');
  const ids = new Set(['default']);
  return input.map(value => {
    const entry = object(value, 'libraries');
    const id = string(entry.id, 'library.id');
    const path = string(entry.path, 'library.path');
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(id) || /^(project|folder)-[0-9a-f]{24}$/.test(id)
      || ids.has(id) || !isSafeAbsolute(path)) throw new Error('Invalid or duplicate local library.');
    ids.add(id);
    return { id, label: string(entry.label, 'library.label'), path: resolve(path) };
  });
}

export async function loadConfig(configDir = process.cwd()): Promise<RadarConfig> {
  const base = await readObject(join(configDir, 'radar.config.json'));
  const local = await readObject(join(configDir, 'radar.local.json'), true);
  const libraries = localLibraries(local.libraries);
  const config = merge(base, local);
  if (config.version !== 1) throw new Error('Unsupported configuration version.');
  const server = object(config.server, 'server');
  if (server.host !== LOOPBACK && server.host !== 'localhost') throw new Error('Server host must be 127.0.0.1.');
  const getPath = (record: JsonRecord, field: string) => absolute(record[field], field, configDir);
  const paths = object(config.paths, 'paths');
  const harnesses = object(config.harnesses, 'harnesses');
  const enabled = (record: JsonRecord) => {
    if (typeof record.enabled !== 'boolean') throw new Error('Harness enabled must be boolean.');
    return record.enabled;
  };
  const harness = (id: string) => {
    const entry = object(harnesses[id], id);
    return { enabled: enabled(entry), homeDir: getPath(entry, 'homeDir') };
  };
  const antigravity = object(harnesses.antigravity, 'antigravity');
  const projects = object(config.projects, 'projects');
  if (!Array.isArray(projects.roots)) throw new Error('Invalid configuration list: projects.roots');
  const roots = projects.roots.map(value => {
    const root = object(value, 'projects.roots');
    return {
      id: string(root.id, 'id'),
      label: string(root.label, 'label'),
      path: getPath(root, 'path'),
      maxDepth: integer(root.maxDepth, 'maxDepth', 0, 10),
    };
  });
  if (new Set(roots.map(root => root.id)).size !== roots.length) throw new Error('Duplicate project root id.');
  const agentMarkers = stringList(projects.agentMarkers, 'agentMarkers');
  if (agentMarkers.some(marker => marker.split(/[/\\]/).some(part => !part || part === '..' || part === '.')
    || /[:]/.test(marker))) throw new Error('Invalid project marker path.');

  const security = object(config.security, 'security');
  const secretKeyPattern = string(security.secretKeyPattern, 'secretKeyPattern');
  new RegExp(secretKeyPattern, 'i');
  const cache = asRecord(config.cache);
  return {
    version: 1,
    ...(libraries.length ? { libraries } : {}),
    server: { host: LOOPBACK, port: integer(server.port, 'port', 1, 65535) },
    paths: {
      globalAgentsDir: getPath(paths, 'globalAgentsDir'),
      catalogNotesFile: getPath(paths, 'catalogNotesFile'),
      playbooksFile: getPath(paths, 'playbooksFile'),
      kitsDir: optionalAbsolute(paths.kitsDir, 'kitsDir', configDir),
      pluginsWorkshopDir: getPath(paths, 'pluginsWorkshopDir'),
      accountReleasesFile: getPath(paths, 'accountReleasesFile'),
    },
    harnesses: {
      antigravity: {
        enabled: enabled(antigravity),
        configDir: getPath(antigravity, 'configDir'),
        builtinSkillsDir: getPath(antigravity, 'builtinSkillsDir'),
      },
      codex: harness('codex'),
      claudeCode: harness('claudeCode'),
      cursor: harness('cursor'),
    },
    projects: {
      roots, agentMarkers,
      excludeDirs: stringList(projects.excludeDirs, 'excludeDirs'),
      excludePaths: stringList(projects.excludePaths, 'excludePaths')
        .map(value => absolute(value, 'excludePaths', configDir)),
      manualPaths: projects.manualPaths === undefined
        ? []
        : stringList(projects.manualPaths, 'manualPaths')
          .map(value => absolute(value, 'manualPaths', configDir)),
    },
    security: {
      secretKeyPattern,
      maxFileBytes: integer(security.maxFileBytes, 'maxFileBytes', 1, 10 * 1024 * 1024),
      allowedTextExtensions: stringList(security.allowedTextExtensions, 'allowedTextExtensions').map(s => s.toLowerCase()),
      blockedFileNames: stringList(security.blockedFileNames, 'blockedFileNames').map(s => s.toLowerCase()),
      blockedExtensions: stringList(security.blockedExtensions, 'blockedExtensions').map(s => s.toLowerCase()),
      redactBlocks: stringList(security.redactBlocks, 'redactBlocks'),
    },
    cache: {
      scanTtlMs: integer(cache.scanTtlMs, 'scanTtlMs', 0, 3_600_000),
      projectsTtlMs: integer(cache.projectsTtlMs, 'projectsTtlMs', 0, 3_600_000),
    },
  };
}

export function sanitizeConfig(config: RadarConfig): SanitizedConfigResponse {
  const { maxFileBytes, allowedTextExtensions } = config.security;
  const { libraries: _libraries, ...active } = config;
  return { ...active, security: { maxFileBytes, allowedTextExtensions } };
}
