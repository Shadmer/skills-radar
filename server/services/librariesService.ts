import { createHash } from 'node:crypto';
import { basename, join, resolve } from 'node:path';

import type { LibrariesResponse, LibraryRoot, RadarConfig } from '../../shared/contracts/index.js';
import { ApiError } from '../http/errors.js';
import { isLibraryFolder, type LibraryConfig } from '../security/libraryPaths.js';
import { isSafeAbsolute, type LibraryPreview } from '../security/pathGuard.js';
import type { Redactor } from '../security/redact.js';
import { isWithin, pathKey } from '../utils/fsSafe.js';
import type { NotesService } from './notesService.js';
import { createScanService, type ScanService } from './scanService.js';

interface LibraryContext {
  config: LibraryConfig;
  scan: ScanService;
}

function libraryId(kind: 'folder', path: string) {
  return kind + '-' + createHash('sha256').update(pathKey(path)).digest('hex').slice(0, 24);
}

export async function libraryPreview({ config, scan }: LibraryContext): Promise<LibraryPreview | undefined> {
  if (!config.activeLibraryId) return undefined;
  const root = config.paths.globalAgentsDir;
  const { skills, rulesAndGuides } = await scan.getScan({ includeNotes: false });
  const paths = [
    ...skills.filter(item => item.origin === 'global').flatMap(item =>
      [item.filePath, ...(item.relatedFiles ?? []).map(file => file.path)]),
    ...rulesAndGuides.map(item => item.path),
  ];
  return { root, documents: new Set(paths.filter(path => isWithin(root, path)).map(pathKey)) };
}

export function createLibrariesService(config: RadarConfig, redactor: Redactor, notes: NotesService) {
  const primary: LibraryRoot = { id: 'default', label: 'Общая библиотека', path: config.paths.globalAgentsDir };
  const base: LibraryContext = { config, scan: createScanService(config, redactor, notes) };
  const selectedFolders = new Map<string, LibraryRoot>();
  // Keep just one extra snapshot. Concurrent requests retain their own context.
  let cached: LibraryContext | undefined;

  async function projectAgentFolders(paths: string[]) {
    const needsCheck = paths.some(path => config.projects.roots.some(root => isWithin(root.path, path)));
    if (!needsCheck) return new Set<string>();
    const projects = await base.scan.getProjects();
    const projectFolders = new Set<string>();
    for (const project of projects.data) {
      if (!project.markers.some(marker => marker.toLowerCase() === '.agents')) continue;
      projectFolders.add(pathKey(join(project.path, '.agents')));
    }
    return projectFolders;
  }

  async function candidates(extraPaths: string[] = []) {
    const byId = new Map((config.libraries ?? []).map(item => [item.id, item]));
    for (const [id, item] of selectedFolders) byId.set(id, item);
    const folders = new Map<string, LibraryRoot>();
    for (const item of byId.values()) {
      const key = pathKey(item.path);
      if (!folders.has(key) && key !== pathKey(primary.path)) folders.set(key, item);
    }
    const projectFolders = await projectAgentFolders([...[...folders.values()].map(item => item.path), ...extraPaths]);
    return { projectFolders, folders };
  }

  async function list(): Promise<LibrariesResponse> {
    const { projectFolders, folders } = await candidates();
    const libraries = [primary];
    for (const item of folders.values()) {
      if (await isLibraryFolder(config, item.path, projectFolders)) libraries.push(item);
    }
    return { libraries };
  }

  async function getSharedProjects(refresh = false) {
    // A rescan of another library does not update the primary snapshot used for project trust.
    if (refresh) await base.scan.getScan({ refresh: true, includeNotes: false });
    return base.scan.getProjects(refresh);
  }

  // Only for a trusted native picker. Requests may select a known id, never a path.
  async function addFolder(input: string): Promise<LibraryRoot> {
    const invalid = () => new ApiError('VALIDATION_ERROR', 'Нужна локальная библиотека со skills, AGENTS.md, CLAUDE.md или playbooks.json. В проектах выберите найденную папку .agents. Ссылки и служебные папки исключены.');
    if (!isSafeAbsolute(input)) throw invalid();
    const path = resolve(input);
    if (pathKey(path) === pathKey(primary.path)) return primary;
    const { projectFolders, folders } = await candidates([path]);
    if (!await isLibraryFolder(config, path, projectFolders)) throw invalid();
    const existing = folders.get(pathKey(path));
    if (existing) return existing;
    const id = libraryId('folder', path);
    const item = { id, label: basename(path), path };
    selectedFolders.set(id, item);
    return item;
  }

  async function context(id: string | string[] | undefined): Promise<LibraryContext> {
    if (id === undefined || id === primary.id) return base;
    const unavailable = () => new ApiError('PATH_NOT_ALLOWED', 'Библиотека недоступна. Обновите список библиотек.');
    if (typeof id !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(id)) throw unavailable();
    const { projectFolders, folders } = await candidates();
    const item = [...folders.values()].find(candidate => candidate.id === id);
    if (!item || !await isLibraryFolder(config, item.path, projectFolders)) throw unavailable();
    if (cached?.config.activeLibraryId === id) return cached;
    const scoped: LibraryConfig = {
      ...config, activeLibraryId: id,
      // The shared archive still needs the primary Inbox boundary after switching libraries.
      libraries: [primary, ...(config.libraries ?? [])],
      paths: { ...config.paths, globalAgentsDir: item.path, playbooksFile: join(item.path, 'playbooks.json') },
    };
    const { getScan } = createScanService(scoped, redactor);
    const next: LibraryContext = {
      config: scoped,
      scan: { getScan, getProjects: getSharedProjects, invalidateProjects: base.scan.invalidateProjects },
    };
    cached = next;
    return next;
  }

  function invalidateProjects() {
    base.scan.invalidateProjects();
    cached = undefined;
  }

  return { list, context, addFolder, invalidateProjects };
}
