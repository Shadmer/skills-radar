// Called only for a newly extracted package with a synthetic library.
import { strict as assert } from 'node:assert';
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { once } from 'node:events';

const [folder, version] = process.argv.slice(2);
const windows = process.platform === 'win32';
const exe = join(folder, windows ? 'SkillsRadar.exe' : 'SkillsRadar');
const path = join(folder, 'radar.local.json');
const config = JSON.parse(await readFile(path, 'utf8'));
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(path|node_options|node_path|psmodulepath)$/i.test(key)) delete env[key];
}
env.PATH = windows
  ? [join(env.SystemRoot, 'System32'), join(env.SystemRoot, 'System32/WindowsPowerShell/v1.0')].join(';')
  : '/usr/bin:/bin:/usr/sbin:/sbin';
const options = { cwd: folder, env, windowsHide: true, timeout: 20000 };
const run = promisify(execFile);
if (windows) await assert.rejects(run('where.exe', ['node.exe'], options), { code: 1 });
const radar = (...args) => windows
  ? run('cmd.exe', ['/d', '/c', 'launcher\\radar.cmd', ...args], options)
  : run(join(folder, 'launcher/radar'), args, options);
const cli = await radar('show', 'interface-check', '--json');
assert.equal(JSON.parse(cli.stdout).results[0].command, '$interface-check');
const training = await radar('--demo', 'show', 'project-check', '--json');
assert.equal(JSON.parse(training.stdout).results[0].name, 'project-check');
const node = (await readFile(join(folder, 'runtime/VERSION'), 'utf8')).trim();
const listener = createServer((_, response) => response.writeHead(409).end());
listener.listen(0, '127.0.0.1');
await once(listener, 'listening');
const { port } = listener.address();
await writeFile(path, JSON.stringify({ ...config, server: { host: '127.0.0.1', port } }));
const pidFile = join(folder, 'tmp/radar.pid');
const pid = () => readFile(pidFile, 'utf8');
try {
  await assert.rejects(run(exe, ['--no-browser'], options), { code: 1 });
  await assert.rejects(pid(), { code: 'ENOENT' });
  assert.ok(listener.listening);
} finally {
  await new Promise(resolve => listener.close(resolve));
}
const health = () => fetch('http://127.0.0.1:' + port + '/api/health', {
  signal: AbortSignal.timeout(3000), redirect: 'error',
});
try {
  await Promise.all([run(exe, ['--no-browser'], options), run(exe, ['--no-browser'], options)]);
  const started = await pid();
  process.kill(Number(started), 0);
  const info = await (await health()).json();
  assert.equal(info.app, 'skills-radar');
  assert.equal(info.status, 'ok');
  assert.equal(info.version, version);
  assert.equal(info.nodeVersion.replace(/^v/, ''), node.replace(/^v/, ''));
  assert.equal(info.port, port);
  await run(exe, ['--no-browser'], options);
  assert.equal(await pid(), started);
} finally {
  if (await pid().catch(() => null)) await run(exe, ['--stop'], options);
}
await assert.rejects(health());
await assert.rejects(pid(), { code: 'ENOENT' });
