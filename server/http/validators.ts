import type { IncomingMessage } from 'node:http';

import type { OpenPathInput, PaginationMeta, ProjectRootAction } from '../../shared/contracts/index.js';
import { isRecord, type JsonRecord } from '../utils/values.js';
import { ApiError } from './errors.js';

const maxBodyBytes = 64 * 1024;

export function queryParams(params: URLSearchParams, allowed: string[]) {
  const values = new Map<string, string>();
  for (const [key, value] of params) {
    if (!allowed.includes(key) || values.has(key) || value.length > (key === 'path' ? 4096 : 300)) {
      throw new ApiError('BAD_REQUEST', 'Invalid query parameters.');
    }
    values.set(key, value);
  }
  return values;
}

export function booleanParam(params: Map<string, string>, name: string, defaultValue: boolean): boolean {
  const value = params.get(name);
  if (value === undefined) return defaultValue;
  if (value === 'true' || value === 'false') return value === 'true';
  throw new ApiError('BAD_REQUEST', 'Expected true or false for ' + name + '.');
}

export function paging(params: Map<string, string>, defaultPageSize: number) {
  function number(name: string, fallback: number, max: number) {
    const value = params.get(name);
    if (value === undefined) return fallback;
    if (!/^[1-9]\d*$/.test(value) || Number(value) > max) {
      throw new ApiError('BAD_REQUEST', 'Invalid pagination value.');
    }
    return Number(value);
  }
  return { page: number('page', 1, 1_000_000), pageSize: number('pageSize', defaultPageSize, 500) };
}

export function paginate<T>(data: T[], { page, pageSize }: Pick<PaginationMeta, 'page' | 'pageSize'>) {
  const start = (page - 1) * pageSize;
  return {
    data: data.slice(start, start + pageSize),
    pagination: { page, pageSize, total: data.length, totalPages: Math.ceil(data.length / pageSize) },
  };
}

export async function jsonBody(request: IncomingMessage, optional = false, limit = maxBodyBytes): Promise<JsonRecord> {
  const length = request.headers['content-length'];
  if (length && Number(length) > limit) {
    request.resume();
    throw new ApiError('FILE_TOO_LARGE', 'Request body exceeds ' + limit / 1024 + ' KiB.');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) {
      request.resume();
      throw new ApiError('FILE_TOO_LARGE', 'Request body exceeds ' + limit / 1024 + ' KiB.');
    }
    chunks.push(chunk);
  }
  if (!size && optional) return {};
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')) {
    throw new ApiError('BAD_REQUEST', 'Expected an application/json body.');
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new ApiError('BAD_REQUEST', 'Malformed JSON body.');
  }
  if (!isRecord(value)) throw new ApiError('VALIDATION_ERROR', 'The request body must be an object.');
  return value;
}

export function scanOptions(body: JsonRecord) {
  if (Object.keys(body).some(key => key !== 'includeProjects')
    || (body.includeProjects !== undefined && typeof body.includeProjects !== 'boolean')) {
    throw new ApiError('VALIDATION_ERROR', 'Expected an optional boolean includeProjects.');
  }
  return { includeProjects: body.includeProjects === true };
}

export function openPathInput(body: JsonRecord): OpenPathInput {
  if (!Object.keys(body).length || Object.keys(body).some(key => !['path', 'mode', 'libraryId'].includes(key))) {
    throw new ApiError('VALIDATION_ERROR', 'Invalid open path fields.');
  }
  const { path, mode, libraryId } = body;
  if (typeof path !== 'string' || !path.trim() || path.length > 4096) {
    throw new ApiError('VALIDATION_ERROR', 'A non-empty path is required.');
  }
  if (mode !== 'file' && mode !== 'reveal') {
    throw new ApiError('VALIDATION_ERROR', 'Mode must be "file" or "reveal".');
  }
  if (libraryId !== undefined && (typeof libraryId !== 'string' || !libraryId.trim() || libraryId.length > 64)) {
    throw new ApiError('VALIDATION_ERROR', 'Invalid libraryId.');
  }
  return { path, mode, ...(libraryId !== undefined ? { libraryId } : {}) };
}

const projectPathActions = ['exclude', 'unexclude', 'add-project', 'remove-project'] as const;

export function projectRootAction(body: JsonRecord): ProjectRootAction {
  const { action } = body;
  const isPathAction = typeof action === 'string' && (projectPathActions as readonly string[]).includes(action);
  if (action !== 'pick' && action !== 'add' && action !== 'rename' && action !== 'remove'
    && action !== 'pick-project' && action !== 'clear-excluded' && !isPathAction) {
    throw new ApiError('VALIDATION_ERROR', 'Invalid project root action.');
  }
  const allowed = action === 'remove' ? ['action', 'id']
    : action === 'rename' ? ['action', 'id', 'label']
    : action === 'add' ? ['action', 'path', 'label', 'maxDepth']
    : action === 'pick' ? ['action', 'label', 'maxDepth']
    : action === 'pick-project' || action === 'clear-excluded' ? ['action']
    : ['action', 'path'];
  if (Object.keys(body).some(key => !allowed.includes(key))) {
    throw new ApiError('VALIDATION_ERROR', 'Invalid project root action fields.');
  }
  if (action === 'pick-project' || action === 'clear-excluded') return { action };
  if (isPathAction) {
    if (typeof body.path !== 'string' || !body.path.trim() || body.path.length > 4096) {
      throw new ApiError('VALIDATION_ERROR', 'A non-empty folder path is required.');
    }
    return { action: action as (typeof projectPathActions)[number], path: body.path };
  }
  if (action === 'rename') {
    if (typeof body.id !== 'string' || !body.id.trim() || body.id.length > 80) {
      throw new ApiError('VALIDATION_ERROR', 'A non-empty root id is required.');
    }
    if (typeof body.label !== 'string' || !body.label.trim() || body.label.length > 120) {
      throw new ApiError('VALIDATION_ERROR', 'A non-empty label up to 120 characters is required.');
    }
    return { action: 'rename', id: body.id.trim(), label: body.label.trim() };
  }
  if (action === 'remove') {
    if (typeof body.id !== 'string' || !body.id.trim() || body.id.length > 80) {
      throw new ApiError('VALIDATION_ERROR', 'A non-empty root id is required.');
    }
    return { action: 'remove', id: body.id.trim() };
  }
  const { label, maxDepth } = body;
  if (label !== undefined && (typeof label !== 'string' || label.length > 120)) {
    throw new ApiError('VALIDATION_ERROR', 'Label must be a string up to 120 characters.');
  }
  if (maxDepth !== undefined && (typeof maxDepth !== 'number' || !Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > 4)) {
    throw new ApiError('VALIDATION_ERROR', 'maxDepth must be an integer between 1 and 4.');
  }
  const optional = {
    ...(label !== undefined && label.trim() ? { label: label.trim() } : {}),
    ...(maxDepth !== undefined ? { maxDepth } : {}),
  };
  if (action === 'pick') return { action: 'pick', ...optional };
  if (typeof body.path !== 'string' || !body.path.trim() || body.path.length > 4096) {
    throw new ApiError('VALIDATION_ERROR', 'A non-empty folder path is required.');
  }
  return { action: 'add', path: body.path, ...optional };
}

export function decodePart(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new ApiError('BAD_REQUEST', 'Malformed URL encoding.');
  }
}
