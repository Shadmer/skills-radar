import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';

import { createRadarServer, listenRadar } from '../index.js';
import { desktopPicker } from '../services/desktopPicker.js';
import { runningRadar } from '../services/desktopStart.js';
import { createSystemOpenService, type OpenCommand } from '../services/systemOpen.js';
import { makeFixture } from './fixtures.js';

test('macOS selects files in Finder and opens only the canonical path as an argument', async t => {
  const { at, config, write } = await makeFixture(t);
  const file = at('agents', 'skills', 'my app', 'SKILL.md');
  await write(file, '# Example');
  const calls: OpenCommand[] = [];
  const open = createSystemOpenService(async cmd => { calls.push(cmd); }, 'darwin');
  await open.open({ path: file, mode: 'reveal' }, config);
  await open.open({ path: file, mode: 'file' }, config);
  assert.deepEqual(calls, [
    { command: '/usr/bin/open', args: ['-R', file] },
    { command: '/usr/bin/open', args: [file] },
  ]);
});

test('picker passes the macOS prompt as data and accepts cancellation', async () => {
  const label = 'папка "проекта"';
  const ask = desktopPicker('darwin', async (file, args) => {
    assert.equal(file, '/usr/bin/osascript');
    assert.deepEqual([args[0], args.at(-1)], ['-e', label]);
    assert.ok(!args[1].includes(label));
    return '/Users/Example/My app/\n';
  });
  assert.equal(await ask(label), '/Users/Example/My app/');
  assert.equal(await desktopPicker('darwin', async () => '\n')(), null);
});

test('Linux picker distinguishes a missing selector from cancellation and rejects multi-line paths', async () => {
  const ask = desktopPicker('linux', async (file, args) => {
    assert.equal(file, 'zenity');
    assert.ok(args.includes('--directory'));
    return '/home/user/Example\n';
  });
  assert.equal(await ask(), '/home/user/Example');
  const cancel = desktopPicker('linux', async () => { throw Object.assign(new Error(), { code: 1 }); });
  assert.equal(await cancel(), null);
  const missing = desktopPicker('linux', async () => { throw Object.assign(new Error(), { code: 'ENOENT' }); });
  await assert.rejects(missing(), { code: 'PICKER_UNAVAILABLE' });
  await assert.rejects(desktopPicker('linux', async () => '/first\n/second')(), { code: 'PICKER_UNAVAILABLE' });
});

test('desktop launcher can reuse only a matching Radar version and port', async t => {
  const { config } = await makeFixture(t);
  const server = createRadarServer(config, { version: 'trial' });
  await listenRadar(server, 0);
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    await closed;
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  assert.equal(await runningRadar(address.port, 'trial'), true);
  assert.equal(await runningRadar(address.port, 'different'), false);
});

test('a same-version desktop server with a stale catalog cannot be reused', async t => {
  const server = createServer((_, response) => {
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    response.end(JSON.stringify({ app: 'skills-radar', host: '127.0.0.1', port: address.port,
      version: 'trial', status: 'ok', catalogSchema: 2 }));
  });
  await listenRadar(server, 0);
  t.after(() => { server.close(); });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  assert.equal(await runningRadar(address.port, 'trial'), false);
});
