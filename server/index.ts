import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { fileURLToPath } from 'node:url';

import type { RadarConfig } from '../shared/contracts/index.js';
import { loadConfig, LOOPBACK } from './config/loadConfig.js';
import { demoConfig } from './config/demo.js';
import { ApiError } from './http/errors.js';
import { createApi } from './http/routes.js';
import { requestUrl, securityHeaders, sendError, sendJson } from './http/router.js';
import { serveStatic } from './http/staticFiles.js';
import { desktopBrowser, runningRadar, webAddress } from './services/desktopStart.js';
import { desktopPicker } from './services/desktopPicker.js';
import type { FolderPicker } from './services/folderPicker.js';
import type { OpenExecutor } from './services/systemOpen.js';
import { hasCode, pathKey } from './utils/fsSafe.js';

const root = new URL('../../../', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('package.json', root), 'utf8')) as { version: string };
const demoRoutes = new Set(['/api/health', '/api/libraries', '/api/scan', '/api/projects',
  '/api/playbooks', '/api/file', '/api/summary']);

export function createRadarServer(config: RadarConfig, { version = manifest.version, webRoot, pickFolder, configDir, openExecutor }: {
  version?: string; webRoot?: string; pickFolder?: FolderPicker; configDir?: string; openExecutor?: OpenExecutor;
} = {}) {
  if (config.server.host !== LOOPBACK) throw new Error('Server host must be 127.0.0.1.');
  const api = createApi(config, version, { pickFolder, configDir, openExecutor, appDir: fileURLToPath(root) });
  const demo = createApi(demoConfig(fileURLToPath(root)), version);
  return createServer({ headersTimeout: 10_000, requestTimeout: 15_000, maxHeaderSize: 16_384 }, (request, response) => {
    securityHeaders(response);
    void (async () => {
      const url = requestUrl(request);
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        // Keep caches, scans and permissions independent across simultaneous browser tabs.
        const training = url.pathname.startsWith('/api/demo/');
        if (training) {
          url.pathname = '/api/' + url.pathname.slice('/api/demo/'.length);
          if (!demoRoutes.has(url.pathname)) throw new ApiError('PATH_NOT_ALLOWED', 'Эта операция недоступна в деморежиме.');
        }
        const payload = await (training ? demo : api)(request, response, url);
        sendJson(response, response.statusCode === 201 ? 201 : 200, payload);
      } else {
        await serveStatic(request, response, webRoot, url.pathname);
      }
    })().catch(error => sendError(response, error));
  });
}

export async function listenRadar(server: Server, port: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, LOOPBACK, () => {
      server.off('error', reject);
      resolve();
    });
  });
}

async function main() {
  const configDir = fileURLToPath(root);
  const config = await loadConfig(configDir);
  const server = createRadarServer(config, {
    configDir, webRoot: fileURLToPath(new URL('dist/web/', root)), pickFolder: desktopPicker(),
  });
  const { port } = config.server;
  const open = process.argv.includes('--open') && !process.argv.includes('--no-browser');
  try {
    await listenRadar(server, port);
  } catch (error) {
    if (!open || !hasCode(error, 'EADDRINUSE') || !await runningRadar(port, manifest.version)) throw error;
    desktopBrowser(port);
    return;
  }
  // Only the child that bound this port may claim the launcher's PID file.
  process.send?.({ listening: port });
  console.log('Skills Radar listening on ' + webAddress(port) + ' · Ctrl+C to stop');
  if (open) desktopBrowser(port);
  const stop = () => {
    server.close();
    const timeout = setTimeout(() => server.closeAllConnections(), 5000);
    timeout.unref();
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

if (process.argv[1] && pathKey(process.argv[1]) === pathKey(fileURLToPath(import.meta.url))) {
  void main().catch(error => {
    console.error(hasCode(error, 'EADDRINUSE') ? 'Skills Radar could not start because its port is busy.'
      : 'Skills Radar could not start. Check the local configuration.');
    process.exitCode = 1;
  });
}
