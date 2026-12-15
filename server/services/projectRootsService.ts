import { homedir } from 'node:os';
import { basename, parse, resolve } from 'node:path';

import type { ProjectRoot, ProjectRootAction, ProjectRootsResponse, RadarConfig } from '../../shared/contracts/index.js';
import { ApiError } from '../http/errors.js';
import { isWithin, pathKey } from '../utils/fsSafe.js';
import type { FolderPicker } from './folderPicker.js';
import { createLocalProjectsStore, normalizePathInput, resolveDirectory, uniqueId } from './projectRootsStore.js';

const PICK_ROOT_DESCRIPTION = 'Skills Radar — выберите папку с проектами для сканирования.';
const PICK_PROJECT_DESCRIPTION = 'Skills Radar — выберите папку отдельного проекта.';

function assertSafeProjectDirectory(normalized: string, config: RadarConfig): void {
  if (pathKey(normalized) === pathKey(parse(normalized).root)) {
    throw new ApiError('VALIDATION_ERROR', 'Нельзя добавить корень диска в качестве папки проектов.');
  }
  if (isWithin(normalized, homedir())) {
    throw new ApiError('VALIDATION_ERROR', 'Нельзя добавить домашнюю папку пользователя или её родительский каталог.');
  }
  const reserved = [
    config.paths.globalAgentsDir,
    config.harnesses.antigravity.configDir,
    config.harnesses.antigravity.builtinSkillsDir,
    config.harnesses.codex.homeDir,
    config.harnesses.claudeCode.homeDir,
    config.harnesses.cursor.homeDir,
  ];
  if (reserved.some(dir => Boolean(dir) && (isWithin(normalized, dir) || isWithin(dir, normalized)))) {
    throw new ApiError('VALIDATION_ERROR', 'Нельзя добавить служебную папку агентов или харнесса как папку проектов.');
  }
}

export function createProjectRootsService(
  config: RadarConfig,
  options: { configDir?: string; pickFolder?: FolderPicker; onRootsChanged?: () => void } = {},
) {
  const { configDir, pickFolder, onRootsChanged } = options;
  const store = createLocalProjectsStore(config, configDir, onRootsChanged);

  async function addRoot(inputPath: string, label?: string, maxDepth = 2): Promise<ProjectRootsResponse> {
    const normalized = await resolveDirectory(inputPath);
    assertSafeProjectDirectory(normalized, config);
    return store.writeInOrder(async () => {
      const state = await store.readState();
      if (state.roots.some(root => pathKey(root.path) === pathKey(normalized))) {
        throw new ApiError('CONFLICT', 'Эта папка уже добавлена в корни проектов.');
      }
      const folderName = basename(normalized) || parse(normalized).root.replace(/[\\/]+$/, '') || 'projects';
      const added: ProjectRoot = {
        id: uniqueId(folderName, state.roots),
        label: label?.trim() || `${folderName} (${normalized})`,
        path: normalized,
        maxDepth,
      };
      await store.commit(state, { roots: [...state.roots, added] });
      return { ...store.snapshot(), added };
    });
  }

  async function addProject(inputPath: string): Promise<ProjectRootsResponse> {
    const normalized = await resolveDirectory(inputPath);
    assertSafeProjectDirectory(normalized, config);
    return store.writeInOrder(async () => {
      const state = await store.readState();
      const key = pathKey(normalized);
      const alreadyManual = state.manualPaths.some(item => pathKey(item) === key);
      const nextManual = alreadyManual ? state.manualPaths : [...state.manualPaths, normalized];
      const nextExclude = state.excludePaths.filter(item => pathKey(item) !== key);
      const excludeChanged = nextExclude.length !== state.excludePaths.length;
      if (!alreadyManual || excludeChanged) {
        await store.commit(state, {
          manualPaths: nextManual,
          ...(excludeChanged ? { excludePaths: nextExclude } : {}),
        });
      }
      return { ...store.snapshot(), addedPath: normalized };
    });
  }

  async function mutate(action: ProjectRootAction): Promise<ProjectRootsResponse> {
    if (action.action === 'pick') {
      if (!pickFolder) throw new ApiError('BAD_REQUEST', 'Выбор папки через системный диалог недоступен.');
      const picked = await pickFolder(PICK_ROOT_DESCRIPTION);
      if (!picked) return { ...store.snapshot(), cancelled: true };
      return addRoot(picked, action.label, action.maxDepth);
    }
    if (action.action === 'add') return addRoot(action.path, action.label, action.maxDepth);
    if (action.action === 'pick-project') {
      if (!pickFolder) throw new ApiError('BAD_REQUEST', 'Выбор папки через системный диалог недоступен.');
      const picked = await pickFolder(PICK_PROJECT_DESCRIPTION);
      if (!picked) return { ...store.snapshot(), cancelled: true };
      return addProject(picked);
    }
    if (action.action === 'add-project') return addProject(action.path);
    if (action.action === 'exclude') {
      const normalized = await normalizePathInput(action.path);
      return store.writeInOrder(async () => {
        const state = await store.readState();
        if (!state.excludePaths.some(item => pathKey(item) === pathKey(normalized))) {
          await store.commit(state, { excludePaths: [...state.excludePaths, normalized] });
        }
        return store.snapshot();
      });
    }
    if (action.action === 'unexclude') {
      const normalized = await normalizePathInput(action.path);
      const keys = new Set([pathKey(resolve(action.path)), pathKey(normalized)]);
      return store.writeInOrder(async () => {
        const state = await store.readState();
        const nextExclude = state.excludePaths.filter(item => !keys.has(pathKey(item)));
        if (nextExclude.length !== state.excludePaths.length) {
          await store.commit(state, { excludePaths: nextExclude });
        }
        return store.snapshot();
      });
    }
    if (action.action === 'clear-excluded') {
      return store.writeInOrder(async () => {
        const state = await store.readState();
        if (state.excludePaths.length > 0) {
          await store.commit(state, { excludePaths: [] });
        }
        return store.snapshot();
      });
    }
    if (action.action === 'remove-project') {
      const normalized = await normalizePathInput(action.path);
      const keys = new Set([pathKey(resolve(action.path)), pathKey(normalized)]);
      return store.writeInOrder(async () => {
        const state = await store.readState();
        const nextManual = state.manualPaths.filter(item => !keys.has(pathKey(item)));
        if (nextManual.length !== state.manualPaths.length) {
          await store.commit(state, { manualPaths: nextManual });
        }
        return store.snapshot();
      });
    }
    if (action.action === 'rename') {
      return store.writeInOrder(async () => {
        const state = await store.readState();
        const index = state.roots.findIndex(root => root.id === action.id);
        if (index === -1) throw new ApiError('NOT_FOUND', 'Корень проектов не найден.');
        const nextRoots = state.roots.map((root, i) => i === index ? { ...root, label: action.label } : root);
        await store.commit(state, { roots: nextRoots });
        return store.snapshot();
      });
    }
    return store.writeInOrder(async () => {
      const state = await store.readState();
      const index = state.roots.findIndex(root => root.id === action.id);
      if (index === -1) throw new ApiError('NOT_FOUND', 'Корень проектов не найден.');
      await store.commit(state, { roots: state.roots.filter((_, i) => i !== index) });
      return store.snapshot();
    });
  }

  return { mutate };
}

export type ProjectRootsService = ReturnType<typeof createProjectRootsService>;
