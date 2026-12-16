import type { IncomingMessage, ServerResponse } from 'node:http';

import type { ApiErrorResponse } from '../../shared/contracts/index.js';
import { latestReleaseApi } from '../../shared/releases.js';
import { LOOPBACK } from '../config/loadConfig.js';
import { ApiError } from './errors.js';

export function securityHeaders(response: ServerResponse) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  response.setHeader('Content-Security-Policy', `default-src 'self'; connect-src 'self' ${latestReleaseApi}; frame-ancestors 'none'; base-uri 'none'; object-src 'none'`);
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

export function sendJson(response: ServerResponse, status: number, value: unknown) {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  response.end(body);
}

export function sendError(response: ServerResponse, error: unknown) {
  if (response.destroyed) return;
  if (response.headersSent) {
    response.destroy();
    return;
  }
  const failure = error instanceof ApiError ? error : new ApiError('INTERNAL_ERROR', 'An unexpected error occurred.');
  sendJson(response, failure.status, {
    error: { code: failure.code, message: failure.message, details: failure.details },
  } satisfies ApiErrorResponse);
}

export function requestUrl(request: IncomingMessage): URL {
  const expectedHost = LOOPBACK + ':' + request.socket.localPort;
  const expectedOrigin = 'http://' + expectedHost;
  if (request.socket.remoteAddress !== LOOPBACK || request.headers.host !== expectedHost
    || (request.headers.origin !== undefined && request.headers.origin !== expectedOrigin)
    || request.headers['sec-fetch-site'] === 'cross-site') {
    throw new ApiError('PATH_NOT_ALLOWED', 'Only requests from the local origin are allowed.');
  }
  const target = request.url ?? '';
  // Validate percent encoding before URLSearchParams can silently replace invalid UTF-8.
  if (!target.startsWith('/') || /^[\\/]{2}/.test(target) || /[\\#]/.test(target)) {
    throw new ApiError('BAD_REQUEST', 'Invalid request target.');
  }
  try {
    decodeURIComponent(target);
    const parsed = new URL(target, expectedOrigin);
    if (parsed.origin !== expectedOrigin) throw new Error('Invalid origin.');
    return parsed;
  } catch {
    throw new ApiError('BAD_REQUEST', 'Invalid request target encoding.');
  }
}

export function allowMethod(request: IncomingMessage, response: ServerResponse, ...methods: string[]) {
  if (!methods.includes(request.method ?? '')) {
    response.setHeader('Allow', methods.join(', '));
    throw new ApiError('METHOD_NOT_ALLOWED', 'Method is not allowed for this route.');
  }
}
