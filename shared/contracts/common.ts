export type ApiErrorCode =
  | 'BAD_REQUEST'
  | 'VALIDATION_ERROR'
  | 'PICKER_UNAVAILABLE'
  | 'PATH_NOT_ALLOWED'
  | 'FILE_BLOCKED'
  | 'FILE_TOO_LARGE'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'METHOD_NOT_ALLOWED'
  | 'INTERNAL_ERROR';

export interface ApiErrorResponse {
  error: { code: ApiErrorCode; message: string; details?: unknown };
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ScanWarning {
  source: string;
  message: string;
  path?: string;
}

export interface DocumentRef {
  name: string;
  path: string;
  harnessId?: import('./scan.js').HarnessId;
  folder?: string | null;
}

export interface HealthResponse {
  app: 'skills-radar';
  catalogSchema?: number;
  status: 'ok';
  version: string;
  nodeVersion: string;
  host: '127.0.0.1';
  port: number;
  uptimeMs: number;
}
