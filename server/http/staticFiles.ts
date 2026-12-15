import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';

import { hasCode, isWithin } from '../utils/fsSafe.js';
import { ApiError } from './errors.js';
import { decodePart } from './validators.js';

const mimeTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
};

export async function serveStatic(
  request: IncomingMessage, response: ServerResponse, webRoot: string | undefined, pathname: string,
) {
  const notFound = () => new ApiError('NOT_FOUND', 'Page or asset was not found.');
  if (!webRoot || (request.method !== 'GET' && request.method !== 'HEAD')) throw notFound();
  const segments = decodePart(pathname).split('/').filter(Boolean);
  if (segments.some(part => part.startsWith('.') || /[\\:\u0000-\u001f]|[. ]$/.test(part))) throw notFound();

  const root = await realpath(webRoot).catch(() => { throw notFound(); });
  async function find(path: string) {
    try {
      const canonical = await realpath(path);
      if (!isWithin(root, canonical)) throw notFound();
      const info = await stat(canonical);
      const extension = extname(canonical);
      return info.isFile() && Object.hasOwn(mimeTypes, extension)
        ? { path: canonical, size: info.size, type: mimeTypes[extension] } : undefined;
    } catch (error) {
      if (hasCode(error, 'ENOENT', 'ENOTDIR')) return undefined;
      throw error;
    }
  }

  const candidate = resolve(root, ...segments);
  const asset = await find(candidate) ?? (extname(candidate) && segments.length ? undefined : await find(resolve(root, 'index.html')));
  if (!asset) throw notFound();
  response.writeHead(200, {
    'Content-Type': asset.type,
    'Content-Length': asset.size,
    'Cache-Control': 'no-cache',
  });
  if (request.method === 'HEAD') response.end();
  else await pipeline(createReadStream(asset.path), response);
}
