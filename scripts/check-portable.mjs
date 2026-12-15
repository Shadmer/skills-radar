// Called only for a newly extracted package with a synthetic library.
import { strict as assert } from 'node:assert';
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { once } from 'node:events';

const [folder, version] = process.argv.slice(2);
const exe = join(folder, 'SkillsRadar.exe');
const path = join(folder, 'radar.local.json');
const config = JSON.parse(await readFile(path, 'utf8'));
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(path|node_options|node_path|psmodulepath)$/i.test(key)) delete env[key];
}
env.PATH = [join(env.SystemRoot, 'System32'), join(env.SystemRoot, 'System32/WindowsPowerShell/v1.0')].join(';');
const options = { cwd: folder, env, windowsHide: true, timeout: 20000 };
const run = promisify(execFile);
await assert.rejects(run('where.exe', ['node.exe'], options), { code: 1 });
const cli = await run('cmd.exe', ['/d', '/c', 'launcher\\radar.cmd', 'show', 'interface-check', '--json'], options);
assert.equal(JSON.parse(cli.stdout).results[0].command, '$interface-check');
const training = await run('cmd.exe', ['/d', '/c', 'launcher\\radar.cmd', '--demo', 'show', 'project-check', '--json'], options);
assert.equal(JSON.parse(training.stdout).results[0].name, 'project-check');
const node = (await readFile(join(folder, 'runtime/VERSION'), 'utf8')).trim();
const listener = createServer();
listener.listen(0, '127.0.0.1');
await once(listener, 'listening');
const { port } = listener.address();
await writeFile(path, JSON.stringify({ ...config, server: { host: '127.0.0.1', port } }));
await new Promise(resolve => listener.close(resolve));

const pidFile = join(folder, 'tmp/radar.pid');
const pid = () => readFile(pidFile, 'utf8');
const health = () => fetch('http://127.0.0.1:' + port + '/api/health', {
  signal: AbortSignal.timeout(3000), redirect: 'error',
});
try {
  await run(exe, ['--no-browser'], options);
  const started = await pid();
  const info = await (await health()).json();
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
