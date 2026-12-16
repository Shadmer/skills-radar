import { execFileSync } from 'node:child_process';
import { readFileSync, readlinkSync } from 'node:fs';
import { posix, win32 } from 'node:path';

const windowsKey = value => value.replace(/\\/g, '/').toLowerCase();

// Match the exact invocation spawned by radar-ctl: node <absolute server path>.
// A PID or a port alone might now belong to a different project.
export function matchesRadarCommand(platform, name, command, entry, node = process.execPath) {
  if (!name || !command) return false;
  if (platform === 'win32') {
    if (name.toLowerCase() !== 'node.exe') return false;
    const tokens = /^(?:"([^"]+)"|([^\s"]+))\s+(?:"([^"]+)"|([^\s"]+))$/.exec(command);
    return !!tokens && win32.basename(tokens[1] ?? tokens[2]).toLowerCase() === 'node.exe'
      && windowsKey(tokens[3] ?? tokens[4]) === windowsKey(entry);
  }
  if (!['node', 'nodejs'].includes(posix.basename(name))) return false;
  if (platform === 'linux') {
    // procfs retains the argument boundaries even when the path contains spaces.
    const argv = command.split('\0');
    return argv.length === 3 && !!argv[0] && argv[1] === entry && argv[2] === '';
  }
  // Darwin ps flattens argv. Compare the entire untruncated command, including
  // the executable path, instead of guessing where one argument ends.
  return platform === 'darwin' && command === node + ' ' + entry;
}

export function isRadarProcess(pid, entry) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  const options = { encoding: 'utf8', windowsHide: true, timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] };
  try {
    if (process.platform === 'linux') {
      const name = readlinkSync('/proc/' + pid + '/exe');
      const command = readFileSync('/proc/' + pid + '/cmdline', 'utf8');
      return matchesRadarCommand('linux', name, command, entry);
    }
    if (process.platform === 'darwin') {
      const ps = field => execFileSync('/bin/ps', ['-ww', '-p', String(pid), '-o', field + '='], options).trim();
      return matchesRadarCommand('darwin', ps('comm'), ps('args'), entry);
    }
    if (process.platform === 'win32') {
      const script = '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; '
        + 'Get-CimInstance Win32_Process -Filter "ProcessId=' + pid + '" | Select-Object Name,CommandLine | ConvertTo-Json -Compress';
      const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], options);
      const info = JSON.parse(out.trim());
      return matchesRadarCommand('win32', info.Name, info.CommandLine, entry);
    }
  } catch { /* Missing process or insufficient permission. Never signal without a match. */ }
  return false;
}

export function processExists(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code !== 'ESRCH';
  }
}
