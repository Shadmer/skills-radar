import { isDemo } from '../state/demo.js';
import type {
  ApiErrorCode,
  ApiErrorResponse,
  FileViewResponse,
  HealthResponse,
  LibrariesResponse,
  OpenPathInput,
  OpenPathResponse,
  PlaybooksResponse,
  ProjectRootAction,
  ProjectRootsResponse,
  ProjectsResponse,
  ScanSnapshot,
  SummaryResponse,
} from '../../../shared/contracts/index.js';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | 'NETWORK_ERROR';
  readonly details?: unknown;

  constructor(status: number, code: ApiErrorCode | 'NETWORK_ERROR', message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(isDemo ? url.replace(/^\/api\//, '/api/demo/') : url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Не удалось подключиться к локальному серверу Skills Radar.');
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const apiError = payload as Partial<ApiErrorResponse> | null;
    throw new ApiClientError(
      response.status,
      apiError?.error?.code ?? 'INTERNAL_ERROR',
      localizedError(apiError?.error?.message, response.status),
      apiError?.error?.details,
    );
  }

  return payload as T;
}

function localizedError(message: string | undefined, status: number) {
  if (message && /[а-яё]/i.test(message)) return message;
  switch (status) {
    case 403: return 'Этот файл или источник недоступен для просмотра.';
    case 404: return 'Файл не найден. Обновите библиотеку.';
    case 409: return 'Содержимое уже изменилось. Обновите данные и повторите попытку.';
    case 413: return 'Превышен допустимый размер данных.';
    case 422: return 'Проверьте значения полей.';
    default: return 'Не удалось получить данные. Код ошибки ' + status;
  }
}

function libraryHeaders(id = 'default') {
  return { 'X-Radar-Library': id };
}

export const fetchHealth = () => requestJson<HealthResponse>('/api/health');

export function fetchLibraries() {
  return requestJson<LibrariesResponse>('/api/libraries');
}

export function fetchScan(id: string) {
  return requestJson<ScanSnapshot>('/api/scan?includeBuiltin=true', { headers: libraryHeaders(id) });
}

export function triggerRescan(id: string) {
  return requestJson<ScanSnapshot>('/api/scan', {
    method: 'POST', headers: libraryHeaders(id), body: JSON.stringify({ includeProjects: true }),
  });
}

async function fetchPages<T extends ProjectsResponse | PlaybooksResponse>(url: string, id?: string): Promise<T> {
  const headers = libraryHeaders(id);
  const page = (n: number) => requestJson<T>(url + '?pageSize=500&page=' + n, { headers });
  const result = await page(1);
  for (let n = 2; n <= result.pagination.totalPages; n++) {
    const next = await page(n);
    result.data = [...result.data, ...next.data] as T['data'];
  }
  return result;
}

export const fetchProjects = () => fetchPages<ProjectsResponse>('/api/projects');
export const fetchPlaybooks = (id: string) => fetchPages<PlaybooksResponse>('/api/playbooks', id);

export function fetchFile(filePath: string, id?: string): Promise<FileViewResponse> {
  const params = new URLSearchParams({ path: filePath });
  return requestJson<FileViewResponse>(`/api/file?${params.toString()}`, { headers: libraryHeaders(id) });
}

export function fetchSummary(id: string, includeProjects: boolean, includeNotes: boolean): Promise<SummaryResponse> {
  const params = new URLSearchParams({ includeProjects: String(includeProjects), includeNotes: String(includeNotes) });
  return requestJson<SummaryResponse>('/api/summary?' + params, { headers: libraryHeaders(id) });
}

export function openSystemPath(input: OpenPathInput): Promise<OpenPathResponse> {
  return requestJson<OpenPathResponse>('/api/open', {
    method: 'POST',
    headers: libraryHeaders(input.libraryId),
    body: JSON.stringify(input),
  });
}

export function updateProjectRoots(action: ProjectRootAction): Promise<ProjectRootsResponse> {
  return requestJson<ProjectRootsResponse>('/api/projects/roots', {
    method: 'POST',
    body: JSON.stringify(action),
  });
}

export const excludeProject = (path: string) => updateProjectRoots({ action: 'exclude', path });
export const unexcludeProject = (path: string) => updateProjectRoots({ action: 'unexclude', path });
export const clearExcludedProjects = () => updateProjectRoots({ action: 'clear-excluded' });
export const removeManualProject = (path: string) => updateProjectRoots({ action: 'remove-project', path });
