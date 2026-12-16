import type { IncomingMessage, ServerResponse } from 'node:http';

import type { HealthResponse, RadarConfig } from '../../shared/contracts/index.js';
import { catalogSchema } from '../../shared/catalogSchema.js';
import { bundledHelpers } from '../services/bundledHelper.js';
import { inspectInbox } from '../services/inbox.js';
import { LOOPBACK, sanitizeConfig } from '../config/loadConfig.js';
import { createRedactor } from '../security/redact.js';
import { viewFile } from '../services/fileService.js';
import type { FolderPicker } from '../services/folderPicker.js';
import { createLibrariesService, libraryPreview } from '../services/librariesService.js';
import { createNotesService, emptyCatalog } from '../services/notesService.js';
import { getPlaybooks } from '../services/playbooksService.js';
import { createProjectRootsService } from '../services/projectRootsService.js';
import { buildSummary } from '../services/summaryService.js';
import { createSystemOpenService, type OpenExecutor } from '../services/systemOpen.js';
import { ApiError } from './errors.js';
import { allowMethod } from './router.js';
import {
  booleanParam, jsonBody, openPathInput, paginate, paging, projectRootAction, queryParams, scanOptions,
} from './validators.js';

export interface ApiOptions {
  appDir?: string;
  pickFolder?: FolderPicker;
  configDir?: string;
  openExecutor?: OpenExecutor;
}

function requireSameOrigin(request: IncomingMessage, message: string): void {
  if (request.headers['sec-fetch-site'] && request.headers['sec-fetch-site'] !== 'same-origin') {
    throw new ApiError('PATH_NOT_ALLOWED', message);
  }
}

export function createApi(config: RadarConfig, version: string, options: ApiOptions | FolderPicker = {}) {
  const { pickFolder, configDir, openExecutor, appDir } = typeof options === 'function' ? { pickFolder: options } : options;
  const redactor = createRedactor(config.security);
  const notes = createNotesService(config);
  const libraries = createLibrariesService(config, redactor, notes);
  const systemOpen = createSystemOpenService(openExecutor);
  const projectRoots = createProjectRootsService(config, {
    configDir,
    pickFolder,
    onRootsChanged: () => libraries.invalidateProjects(),
  });
  const start = performance.now();

  return async (request: IncomingMessage, response: ServerResponse, url: URL): Promise<unknown> => {
    const query = (...allowed: string[]) => queryParams(url.searchParams, allowed);
    const method = (...allowed: string[]) => allowMethod(request, response, ...allowed);
    const independent = [
      '/api/libraries', '/api/libraries/pick', '/api/health', '/api/projects', '/api/projects/roots', '/api/open',
    ].includes(url.pathname);
    const context = await libraries.context(independent ? undefined : request.headers['x-radar-library']);
    const { scan, config: selected } = context;
    switch (url.pathname) {
      case '/api/libraries/pick': {
        method('POST');
        query();
        if (!pickFolder || request.headers['x-radar-picker'] !== 'open' || !request.headers.origin
          || request.headers['sec-fetch-site'] !== 'same-origin') {
          throw new ApiError('PATH_NOT_ALLOWED', 'Откройте выбор папки в локальном приложении Skills Radar.');
        }
        if (Object.keys(await jsonBody(request)).length) {
          throw new ApiError('BAD_REQUEST', 'Принимается только выбор через системное окно.');
        }
        const path = await pickFolder();
        return { library: path ? await libraries.addFolder(path) : null };
      }
      case '/api/libraries': {
        method('GET');
        query();
        const list = await libraries.list();
        if (!appDir) return list; // The isolated demo never inspects the user's inbox.
        const inbox = await inspectInbox(config);
        const helpers = await bundledHelpers(appDir, config.paths.globalAgentsDir, inbox.status);
        return { ...list, bundledHelpers: helpers, inbox };
      }
      case '/api/health':
        method('GET');
        query();
        return {
          app: 'skills-radar', status: 'ok', version, catalogSchema, nodeVersion: process.version, host: LOOPBACK,
          port: request.socket.localPort ?? config.server.port, uptimeMs: Math.round(performance.now() - start),
        } satisfies HealthResponse;
      case '/api/config':
        method('GET');
        query();
        return sanitizeConfig(selected);
      case '/api/scan': {
        method('GET', 'POST');
        if (request.method === 'POST') {
          query();
          requireSameOrigin(request, 'Обновлять сканирование можно только из локального приложения Skills Radar.');
          const { includeProjects } = scanOptions(await jsonBody(request, true));
          const snapshot = await scan.getScan({ refresh: true });
          if (includeProjects) await scan.getProjects(true);
          return snapshot;
        }
        const includeBuiltin = booleanParam(query('includeBuiltin'), 'includeBuiltin', false);
        return scan.getScan({ includeBuiltin });
      }
      case '/api/projects': {
        method('GET');
        const params = query('root', 'marker', 'q', 'page', 'pageSize', 'refresh');
        const root = params.get('root');
        const marker = params.get('marker')?.toLowerCase();
        if (root && root !== 'manual' && !config.projects.roots.some(candidate => candidate.id === root)) {
          throw new ApiError('BAD_REQUEST', 'Unknown project root.');
        }
        if (marker && !config.projects.agentMarkers.some(candidate => candidate.toLowerCase() === marker)) {
          throw new ApiError('BAD_REQUEST', 'Unknown project marker.');
        }
        const page = paging(params, 100);
        const q = params.get('q')?.trim().toLowerCase() ?? '';
        const projects = await scan.getProjects(booleanParam(params, 'refresh', false));
        const matched = projects.data.filter(project => (!root || project.rootId === root)
          && (!marker || project.markers.some(candidate => candidate.toLowerCase() === marker))
          && (!q || project.relativePath.toLowerCase().includes(q) || project.name.toLowerCase().includes(q)));
        return { ...projects, ...paginate(matched, page) };
      }
      case '/api/projects/roots': {
        method('POST');
        query();
        requireSameOrigin(request, 'Управлять корнями проектов можно только из локального приложения Skills Radar.');
        return projectRoots.mutate(projectRootAction(await jsonBody(request)));
      }
      case '/api/open': {
        method('POST');
        query();
        requireSameOrigin(request, 'Открытие путей доступно только из локального приложения Skills Radar.');
        const input = openPathInput(await jsonBody(request));
        const openContext = await libraries.context(input.libraryId ?? request.headers['x-radar-library']);
        return systemOpen.open(input, config, openContext.config, await libraryPreview(openContext));
      }
      case '/api/playbooks': {
        method('GET');
        const params = query('category', 'q', 'page', 'pageSize');
        const page = paging(params, 50);
        const category = params.get('category')?.trim().toLowerCase();
        const q = params.get('q')?.trim().toLowerCase();
        const playbooks = await getPlaybooks(selected, await scan.getScan({ includeBuiltin: true, includeNotes: false }));
        const matches = playbooks.data.filter(item => (!category || item.category.toLowerCase() === category)
          && (!q || [item.id, item.title, item.summary, ...item.tags ?? []].some(text => text.toLowerCase().includes(q))));
        return { ...playbooks, ...paginate(matches, page) };
      }
      case '/api/file': {
        method('GET');
        const path = query('path').get('path');
        if (!path) throw new ApiError('BAD_REQUEST', 'An absolute path is required.');
        return viewFile(config, redactor, path, await libraryPreview(context));
      }
      case '/api/notes':
        method('GET');
        query();
        return selected.activeLibraryId ? emptyCatalog() : notes.read();
      case '/api/summary': {
        method('GET');
        const params = query('includeProjects', 'includePlaybooks', 'includeNotes');
        return buildSummary(selected, scan, redactor, {
          includeProjects: booleanParam(params, 'includeProjects', true),
          includePlaybooks: booleanParam(params, 'includePlaybooks', true),
          includeNotes: booleanParam(params, 'includeNotes', true) && !selected.activeLibraryId,
        });
      }
      default:
        throw new ApiError('NOT_FOUND', 'API route was not found.');
    }
  };
}
