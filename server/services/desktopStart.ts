import { spawn } from 'node:child_process';
import { compatibleCatalog } from '../../shared/catalogSchema.js';
import type { HealthResponse } from '../../shared/contracts/index.js';
import { LOOPBACK } from '../config/loadConfig.js';

export function webAddress(port: number) {
  return 'http://' + LOOPBACK + ':' + port;
}

export async function runningRadar(port: number, version: string) {
  try {
    const response = await fetch(webAddress(port) + '/api/health', {
      redirect: 'error', signal: AbortSignal.timeout(1500),
    });
    if (response.status !== 200 || Number(response.headers.get('content-length')) > 4096) return false;
    const value = await response.json() as HealthResponse;
    return compatibleCatalog(value, version) && value.status === 'ok'
      && value.host === LOOPBACK && value.port === port;
  } catch {
    return false;
  }
}

export function desktopBrowser(port: number) {
  const url = webAddress(port);
  const tool = process.platform === 'darwin' ? '/usr/bin/open' : 'xdg-open';
  const fallback = () => console.log('Open ' + url + ' in your browser.');
  if (process.platform === 'win32') return fallback(); // The .cmd launcher owns the Windows window.
  const child = spawn(tool, [url], { detached: true, stdio: 'ignore' });
  child.once('error', fallback);
  child.once('exit', code => { if (code) fallback(); });
  child.unref();
}
