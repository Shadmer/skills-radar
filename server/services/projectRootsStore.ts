import { realpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

import type { ProjectRoot, ProjectRootsResponse, RadarConfig } from '../../shared/contracts/index.js';
import { ApiError } from '../http/errors.js';
import { isSafeAbsolute } from '../security/pathGuard.js';
import { atomicWriteJson, DEFAULT_READ_LIMIT, fileInfo, hasCode, pathKey, readText } from '../utils/fsSafe.js';
import { isRecord, safeNumbers, type JsonRecord } from '../utils/values.js';

export interface ProjectsPatch {
  roots?: ProjectRoot[];
  excludePaths?: string[];
  manualPaths?: string[];
}

export interface LocalProjectsState {
  dir: string;
  localPath: string;
  text: string | undefined;
  raw: JsonRecord;
  roots: ProjectRoot[];
  excludePaths: string[];
  manualPaths: string[];
}

export function resolveStoredPath(input: string, configDir: string): string {
  const trimmed = input.trim();
  if (trimmed === '~') return homedir();
  if (/^~[/\\]/.test(trimmed)) return join(homedir(), trimmed.slice(2));
  return isAbsolute(trimmed) ? resolve(trimmed) : resolve(configDir, trimmed);
}

export function slugify(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return slug || 'projects';
}

export function uniqueId(baseName: string, existing: ProjectRoot[]): string {
  const taken = new Set(existing.map(root => root.id.toLowerCase()));
  const base = slugify(baseName);
  let id = base;
  for (let suffix = 2; taken.has(id.toLowerCase()); suffix++) id = `${base}-${suffix}`;
  return id;
}

function parseExistingRoots(value: unknown, fallback: ProjectRoot[], configDir: string): ProjectRoot[] {
  if (value === undefined) return fallback.map(root => ({ ...root }));
  if (!Array.isArray(value)) throw new ApiError('VALIDATION_ERROR', 'Проверьте поле projects.roots в radar.local.json.');
  return value.map(entry => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.label !== 'string'
      || typeof entry.path !== 'string' || typeof entry.maxDepth !== 'number') {
      throw new ApiError('VALIDATION_ERROR', 'Проверьте структуру projects.roots в radar.local.json.');
    }
    return {
      id: entry.id.trim(),
      label: entry.label.trim(),
      path: resolveStoredPath(entry.path, configDir),
      maxDepth: entry.maxDepth,
    };
  });
}

function parseExistingPaths(value: unknown, fallback: string[], configDir: string, field: string): string[] {
  if (value === undefined) return [...fallback];
  if (!Array.isArray(value) || value.some(entry => typeof entry !== 'string' || !entry.trim() || entry.includes('\0'))) {
    throw new ApiError('VALIDATION_ERROR', `Проверьте поле projects.${field} в radar.local.json.`);
  }
  return value.map(entry => resolveStoredPath(entry, configDir));
}

export async function resolveDirectory(inputPath: string): Promise<string> {
  if (!isSafeAbsolute(inputPath)) {
    throw new ApiError('VALIDATION_ERROR', 'Укажите корректный абсолютный путь к существующей папке.');
  }
  const target = resolve(inputPath);
  let canonical: string;
  let info: Awaited<ReturnType<typeof stat>>;
  try {
    canonical = await realpath(target);
    info = await stat(canonical);
  } catch (error) {
    if (hasCode(error, 'ENOENT', 'ENOTDIR')) {
      throw new ApiError('VALIDATION_ERROR', 'Папка не найдена или недоступна.');
    }
    throw new ApiError('PATH_NOT_ALLOWED', 'Не удалось проверить выбранную папку.');
  }
  if (!info.isDirectory() || !isSafeAbsolute(canonical)) {
    throw new ApiError('VALIDATION_ERROR', 'Указанный путь должен быть существующей папкой.');
  }
  return canonical;
}

export async function normalizePathInput(inputPath: string): Promise<string> {
  if (!isSafeAbsolute(inputPath)) {
    throw new ApiError('VALIDATION_ERROR', 'Укажите корректный абсолютный путь.');
  }
  const resolved = resolve(inputPath);
  try {
    const canonical = await realpath(resolved);
    return isSafeAbsolute(canonical) ? canonical : resolved;
  } catch {
    return resolved;
  }
}

export function createLocalProjectsStore(config: RadarConfig, configDir?: string, onChanged?: () => void) {
  const limit = Math.min(config.security.maxFileBytes, DEFAULT_READ_LIMIT);
  let queue = Promise.resolve();

  function writeInOrder<T>(operation: () => Promise<T>): Promise<T> {
    const pending = queue.then(operation);
    queue = pending.then(() => undefined, () => undefined);
    return pending;
  }

  async function localLocation() {
    if (!configDir || !isSafeAbsolute(configDir)) {
      throw new ApiError('PATH_NOT_ALLOWED', 'Локальный файл конфигурации недоступен для записи.');
    }
    const dir = resolve(configDir);
    const dirInfo = await fileInfo(dir);
    if (!dirInfo?.isDirectory() || pathKey(await realpath(dir)) !== pathKey(dir)) {
      throw new ApiError('PATH_NOT_ALLOWED', 'Каталог конфигурации должен быть обычной папкой.');
    }
    const localPath = join(dir, 'radar.local.json');
    const info = await fileInfo(localPath);
    if (info && (!info.isFile() || info.nlink !== 1 || pathKey(await realpath(localPath)) !== pathKey(localPath))) {
      throw new ApiError('PATH_NOT_ALLOWED', 'Файл radar.local.json не может быть ссылкой.');
    }
    return { dir, localPath, info };
  }

  async function readLocalSource() {
    const { dir, localPath, info } = await localLocation();
    if (!info) return { dir, localPath, text: undefined as string | undefined };
    const { content } = await readText(localPath, limit, async opened => {
      if (opened.dev !== info.dev || opened.ino !== info.ino || opened.nlink !== 1) {
        throw new ApiError('PATH_NOT_ALLOWED', 'Файл radar.local.json изменился во время доступа.');
      }
    });
    return { dir, localPath, text: content };
  }

  function parseLocalObject(text: string | undefined): JsonRecord {
    if (text === undefined) return {};
    let parsed: unknown;
    try {
      parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      throw new ApiError('VALIDATION_ERROR', 'Проверьте синтаксис radar.local.json. Изменения не записаны.');
    }
    if (!isRecord(parsed) || !safeNumbers(parsed)) {
      throw new ApiError('VALIDATION_ERROR', 'Проверьте структуру radar.local.json. Изменения не записаны.');
    }
    return parsed;
  }

  async function readState(): Promise<LocalProjectsState> {
    const { dir, localPath, text } = await readLocalSource();
    const raw = parseLocalObject(text);
    const rawProjects = isRecord(raw.projects) ? raw.projects : undefined;
    return {
      dir, localPath, text, raw,
      roots: parseExistingRoots(rawProjects?.roots, config.projects.roots, dir),
      excludePaths: parseExistingPaths(rawProjects?.excludePaths, config.projects.excludePaths, dir, 'excludePaths'),
      manualPaths: parseExistingPaths(rawProjects?.manualPaths, config.projects.manualPaths ?? [], dir, 'manualPaths'),
    };
  }

  async function commit(state: LocalProjectsState, patch: ProjectsPatch) {
    const projects: JsonRecord = isRecord(state.raw.projects) ? { ...state.raw.projects } : {};
    if (patch.roots !== undefined) projects.roots = patch.roots;
    if (patch.excludePaths !== undefined) projects.excludePaths = patch.excludePaths;
    if (patch.manualPaths !== undefined) projects.manualPaths = patch.manualPaths;
    const next: JsonRecord = { ...state.raw, projects };
    if (Buffer.byteLength(JSON.stringify(next, null, 2) + '\n') > limit) {
      throw new ApiError('FILE_TOO_LARGE', 'Файл radar.local.json превысит допустимый размер.');
    }
    await atomicWriteJson(state.localPath, next, async () => {
      const current = await readLocalSource();
      if (current.dir !== state.dir || current.text !== state.text) {
        throw new ApiError('CONFLICT', 'Файл radar.local.json изменился. Повторите действие.');
      }
    });
    if (patch.roots !== undefined) config.projects.roots = patch.roots.map(root => ({ ...root }));
    if (patch.excludePaths !== undefined) config.projects.excludePaths = [...patch.excludePaths];
    if (patch.manualPaths !== undefined) config.projects.manualPaths = [...patch.manualPaths];
    onChanged?.();
  }

  function snapshot(): Pick<ProjectRootsResponse, 'roots' | 'excludePaths' | 'manualPaths'> {
    return {
      roots: config.projects.roots.map(root => ({ ...root })),
      excludePaths: [...config.projects.excludePaths],
      manualPaths: [...(config.projects.manualPaths ?? [])],
    };
  }

  return { writeInOrder, readState, commit, snapshot };
}
