import type { ApiErrorCode } from '../../shared/contracts/index.js';

const statuses: Record<ApiErrorCode, number> = {
  BAD_REQUEST: 400,
  PICKER_UNAVAILABLE: 501,
  VALIDATION_ERROR: 422,
  PATH_NOT_ALLOWED: 403,
  FILE_BLOCKED: 403,
  FILE_TOO_LARGE: 413,
  NOT_FOUND: 404,
  CONFLICT: 409,
  METHOD_NOT_ALLOWED: 405,
  INTERNAL_ERROR: 500,
};

export class ApiError extends Error {
  readonly status: number;

  constructor(readonly code: ApiErrorCode, message: string, readonly details?: unknown) {
    super(message);
    this.status = statuses[code];
  }
}
