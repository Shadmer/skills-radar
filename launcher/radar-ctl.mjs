import { execFileSync, spawn } from 'node:child_process';
import { closeSync, existsSync, readlinkSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = '127.0.0.1';
const DEFAULT_PORT = 4387;
const HEALTH_TIMEOUT_MS = 8000;
const HEALTH_INTERVAL_MS = 150;

const launcherDir = dirname(fileURLToPath(import.meta.url));
const repoDir = resolve(launcherDir, '..');
const version = JSON.parse(readFileSync(join(repoDir, 'package.json'), 'utf8')).version;
const serverEntry = join(repoDir, 'dist', 'server', 'server', 'index.js');
const normalizedServerEntry = serverEntry.replace(/\\/g, '/').toLowerCase();
const webIndex = join(repoDir, 'dist', 'web', 'index.html');
const windows = process.platform === 'win32';
const tmpDir = join(repoDir, 'tmp');
const pidFile = join(tmpDir, 'radar.pid');
const logFile = join(tmpDir, 'radar.log');

function readJsonFile(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

function resolvePort() {
  const base = readJsonFile(join(repoDir, 'radar.config.json'));
  const local = readJsonFile(join(repoDir, 'radar.local.json'));
  const candidate = local?.server?.port ?? base?.server?.port ?? DEFAULT_PORT;
  return Number.isInteger(candidate) && candidate >= 1 && candidate <= 65535 ? candidate : DEFAULT_PORT;
}

async function checkHealth(port) {
  try {
    const response = await fetch(`http://${HOST}:${port}/api/health`, {
      redirect: 'error', signal: AbortSignal.timeout(1500),
    });
    if (response.status !== 200 || Number(response.headers.get('content-length')) > 4096) return null;
    const value = await response.json();
    if (value?.status !== 'ok' || typeof value.version !== 'string'
      || value.host !== HOST || value.port !== port || typeof value.nodeVersion !== 'string') return null;
    return value.app === 'skills-radar' || /^0\.[0-4]\./.test(value.version) ? value : null;
  } catch {
    return null;
  }
}

function sleep(ms) {
  return new Promise(done => setTimeout(done, ms));
}

function findEdgeExecutable() {
  const candidates = [
    process.env['ProgramFiles(x86)'] ? join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe') : '',
    process.env.ProgramFiles ? join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : '',
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : '',
  ].filter(Boolean);
  return candidates.find(candidate => existsSync(candidate)) ?? null;
}

function openAppWindow(url) {
  if (!windows) {
    const tool = process.platform === 'darwin' ? '/usr/bin/open' : 'xdg-open';
    const child = spawn(tool, [url], { detached: true, stdio: 'ignore' });
    child.once('error', () => console.log(`Open ${url} in your browser.`));
    child.unref();
    return;
  }
  const edgeExe = findEdgeExecutable();
  if (edgeExe) {
    const child = spawn(edgeExe, [`--app=${url}`], { detached: true, stdio: 'ignore' });
    child.unref();
    return;
  }
  const fallback = spawn('cmd.exe', ['/c', 'start', '""', url], { detached: true, windowsHide: true, stdio: 'ignore' });
  fallback.unref();
}

function ensureBuilt() {
  const schema = join(repoDir, 'dist', 'server', 'shared', 'catalogSchema.js');
  if (existsSync(serverEntry) && existsSync(webIndex) && existsSync(schema)) return;
  console.log('Building Skills Radar production bundle...');
  if (windows) {
    execFileSync('cmd.exe', ['/c', 'npm', 'run', 'build'], {
      cwd: repoDir, stdio: 'inherit', windowsHide: true,
    });
  } else {
    execFileSync('npm', ['run', 'build'], { cwd: repoDir, stdio: 'inherit' });
  }
  if (!existsSync(serverEntry) || !existsSync(webIndex) || !existsSync(schema)) {
    throw new Error('Missing Radar server, catalog schema or web bundle after build.');
  }
}

function readPidFile() {
  if (!existsSync(pidFile)) return null;
  const parsed = Number.parseInt(readFileSync(pidFile, 'utf8').trim(), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function removePidFile() {
  try {
    if (existsSync(pidFile)) unlinkSync(pidFile);
  } catch { /* ignore */ }
}

function inspectProcess(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (!windows) {
    // Works on Linux (/proc) and macOS (ps).
    try {
      // On Linux the thread name may be "MainThread", so prefer the executable behind /proc.
      let name = '';
      try { name = readlinkSync(`/proc/${pid}/exe`); } catch { /* macOS or no permission */ }
      if (!name) name = execFileSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8', timeout: 4000 }).trim();
      const commandLine = execFileSync('ps', ['-p', String(pid), '-o', 'args='], { encoding: 'utf8', timeout: 4000 }).trim();
      return name && commandLine ? { Name: name.split('/').pop(), CommandLine: commandLine } : null;
    } catch {
      return null;
    }
  }
  try {
    const script = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter "ProcessId=${pid}" | Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress`;
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8', windowsHide: true, timeout: 4000,
    }).trim();
    if (!out) return null;
    const parsed = JSON.parse(out);
    return Array.isArray(parsed) ? parsed[0] : parsed;
  } catch {
    return null;
  }
}

function findListeningPids(port) {
  if (!windows) {
    const pids = new Set();
    // lsof is standard on macOS; ss comes with Linux iproute2. The PID file covers the usual case anyway.
    try {
      const out = execFileSync('lsof', ['-nP', '-t', `-iTCP@${HOST}:${port}`, '-sTCP:LISTEN'], {
        encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'],
      });
      for (const value of out.split(/\s+/)) {
        const pid = Number.parseInt(value, 10);
        if (Number.isInteger(pid) && pid > 0) pids.add(pid);
      }
      return [...pids];
    } catch { /* try ss */ }
    try {
      const out = execFileSync('ss', ['-ltnpH', `sport = :${port}`], {
        encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'],
      });
      for (const match of out.matchAll(/pid=(\d+)/g)) pids.add(Number.parseInt(match[1], 10));
    } catch { /* rely on the PID file */ }
    return [...pids];
  }
  try {
    const out = execFileSync('netstat.exe', ['-ano', '-p', 'TCP'], {
      encoding: 'utf8', windowsHide: true, timeout: 4000,
    });
    const target = `${HOST}:${port}`;
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/);
      if (parts.length >= 5 && parts[1] === target && parts[3] === 'LISTENING') {
        const pid = Number.parseInt(parts[4], 10);
        if (Number.isInteger(pid) && pid > 0) pids.add(pid);
      }
    }
    return [...pids];
  } catch {
    return [];
  }
}

function isSkillsRadarProcess(info) {
  if (!info || typeof info.Name !== 'string' || typeof info.CommandLine !== 'string') return false;
  const name = info.Name.toLowerCase();
  if (windows ? name !== 'node.exe' : name !== 'node' && name !== 'nodejs') return false;
  const cmd = info.CommandLine.replace(/\\/g, '/').toLowerCase();
  // A different checkout may have its own launcher on another port.
  return cmd.includes('"' + normalizedServerEntry + '"')
    || cmd.split(/\s+/).includes(normalizedServerEntry);
}

async function startCommand(noBrowser) {
  const port = resolvePort();
  const url = `http://${HOST}:${port}`;
  const existing = await checkHealth(port);
  ensureBuilt();
  const { compatibleCatalog } = await import('../dist/server/shared/catalogSchema.js');
  if (existing && !compatibleCatalog(existing, version)) {
    console.error('An incompatible version or catalog of Skills Radar is running. Stop it with its own launcher first.');
    process.exitCode = 2;
    return;
  }
  if (existing) {
    console.log(`Skills Radar is already running on ${url}.`);
    if (!noBrowser) openAppWindow(url);
    return;
  }
  mkdirSync(tmpDir, { recursive: true });
  const logFd = openSync(logFile, 'w');
  let child;
  try {
    child = spawn(process.execPath, [serverEntry], {
      cwd: repoDir, detached: true, windowsHide: true, stdio: ['ignore', logFd, logFd],
    });
  } finally {
    closeSync(logFd);
  }
  if (!child.pid) throw new Error('Failed to start Skills Radar Node process.');
  writeFileSync(pidFile, `${child.pid}\n`, 'utf8');
  child.unref();

  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (compatibleCatalog(await checkHealth(port), version)) {
      console.log(`Skills Radar started (PID ${child.pid}) on ${url}.`);
      if (!noBrowser) openAppWindow(url);
      return;
    }
    await sleep(HEALTH_INTERVAL_MS);
  }
  throw new Error(`Skills Radar did not respond on ${url}/api/health within ${HEALTH_TIMEOUT_MS}ms. Check tmp/radar.log.`);
}

async function stopCommand() {
  const port = resolvePort();
  const candidates = new Set();
  const savedPid = readPidFile();
  if (savedPid) candidates.add(savedPid);
  for (const listeningPid of findListeningPids(port)) candidates.add(listeningPid);

  const stopped = [];
  for (const pid of candidates) {
    const info = inspectProcess(pid);
    if (!isSkillsRadarProcess(info)) continue;
    try {
      process.kill(pid);
      stopped.push(pid);
    } catch {
      try {
        execFileSync('taskkill.exe', ['/PID', String(pid), '/F'], { windowsHide: true, stdio: 'ignore' });
        stopped.push(pid);
      } catch { /* process already exited */ }
    }
  }
  removePidFile();

  if (stopped.length === 0) {
    console.log('Skills Radar is not running.');
    return;
  }
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline && await checkHealth(port)) {
    await sleep(100);
  }
  console.log(`Skills Radar stopped (PID ${stopped.join(', ')}).`);
}

const [action = 'start', ...rest] = process.argv.slice(2);
const noBrowser = rest.includes('--no-browser');

try {
  if (action === 'start') await startCommand(noBrowser);
  else if (action === 'stop') await stopCommand();
  else {
    console.error('Usage: node launcher/radar-ctl.mjs <start|stop> [--no-browser]');
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
