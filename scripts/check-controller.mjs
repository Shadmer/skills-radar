import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isRadarProcess, matchesRadarCommand, processExists } from '../launcher/radar-process.mjs';

const root = '/Users/test/Skills Radar';
const entry = root + '/dist/server/server/index.js';
const node = root + '/runtime/bin/node';
const other = entry.replace('Radar', 'radar');
const linux = (...argv) => matchesRadarCommand('linux', node, [node, ...argv, ''].join('\0'), entry);
const mac = command => matchesRadarCommand('darwin', node, command, entry, node);

assert(linux(entry));
assert(!linux(other));
assert(!linux(...entry.split(' ')));
assert(!linux('other.js', entry));
assert(!linux(entry, '--other'));
assert(!matchesRadarCommand('linux', '/bin/bash', node + '\0' + entry + '\0', entry));
assert(mac(node + ' ' + entry));
assert(!mac(node + ' ' + other));
assert(!mac(node + ' other.js ' + entry));
assert(!mac(node + ' ' + entry + ' --other'));
assert(!mac(node + ' ' + entry.slice(0, -1)));
assert(!matchesRadarCommand('darwin', 'sh', node + ' ' + entry, entry, node));

const winPath = 'C:\\Users\\test\\Skills Radar\\dist\\server\\server\\index.js';
const win = command => matchesRadarCommand('win32', 'node.exe', command, winPath);
assert(win('"C:\\Program Files\\nodejs\\node.exe" "' + winPath + '"'));
assert(win('node.exe "' + winPath.toLowerCase().replaceAll('\\', '/') + '"'));
assert(matchesRadarCommand('win32', 'NODE.EXE', 'node.exe C:\\test\\index.js', 'c:/test/index.js'));
assert(!win('node.exe "other.js" "' + winPath + '"'));
assert(!win('node.exe "' + winPath + '" --other'));
assert(!win('node.exe "' + winPath.replace('Skills Radar', 'Another Folder') + '"'));
assert(!win('other.exe "' + winPath + '"'));
assert(!win(null));

assert(processExists(process.pid));
assert(!isRadarProcess(-1, entry));
// Exercise the host's real procfs / ps with an absolute entry path and no server.
if (process.platform === 'linux' || process.platform === 'darwin') {
  const self = fileURLToPath(import.meta.url);
  if (process.env.RADAR_TEST_INSPECT_SELF === '1') {
    assert(isRadarProcess(process.pid, self));
    assert(!isRadarProcess(process.pid, self.toUpperCase()));
  } else {
    execFileSync(process.execPath, [self], { env: { ...process.env, RADAR_TEST_INSPECT_SELF: '1' } });
  }
}
