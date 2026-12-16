import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createRadarServer, listenRadar } from '../index.js';
import { makeFixture } from './fixtures.js';
import { skillCommand } from '../../shared/library.js';
import type { LibrariesResponse, ProjectsResponse, ScanSnapshot } from '../../shared/contracts/index.js';

test('demo and personal tabs have independent scans, files, summaries and project roots', async t => {
  const { config, at, write, root } = await makeFixture(t);
  const own = at('agents', 'skills', 'personal-test', 'SKILL.md');
  await write(own, '---\nname: personal-test\ndescription: Personal test\n---\n# Personal');
  await write(at('projects', 'work', 'AGENTS.md'), 'personal-project');
  await write(config.paths.catalogNotesFile, { version: 1, notes: {} });
  let calls = 0;
  const server = createRadarServer(config, {
    configDir: root, pickFolder: async () => { calls++; return null; },
    openExecutor: async () => { calls++; },
  });
  await listenRadar(server, 0);
  t.after(async () => {
    const stopped = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await stopped;
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port + '/api/';
  const get = async <T = unknown>(path: string, init?: RequestInit) => {
    const res = await fetch(base + path, init);
    assert.equal(res.status, 200, path);
    return res.json() as Promise<T>;
  };

  const [demo, personal] = await Promise.all([get<ScanSnapshot>('demo/scan'), get<ScanSnapshot>('scan')]);
  assert.deepEqual(demo.skills.map(item => item.name).sort(), ['inspect-layout', 'project-check']);
  assert.ok(demo.skills.every(item => item.harnessIds.length === 0));
  assert.deepEqual(personal.skills.map(item => item.name), ['personal-test']);
  assert.equal(skillCommand(personal.skills[0]), '$personal-test');
  const skill = demo.skills.find(item => item.name === 'project-check')!;
  const cmd = skillCommand(skill);
  assert.ok(cmd.includes(skill.filePath) && cmd.includes(skill.demoProject!));
  assert.equal(skillCommand({ ...skill, demoProject: 'invalid`path' }), '');
  assert.equal((await get<ProjectsResponse>('demo/projects')).data.length, 0);
  assert.equal((await get<ProjectsResponse>('projects')).data.length, 1);
  const demoLibraries = await get<LibrariesResponse>('demo/libraries');
  assert.equal(demoLibraries.bundledHelpers, undefined);
  assert.equal(demoLibraries.inbox, undefined);
  for (const route of ['demo/libraries', 'demo/scan', 'demo/projects', 'demo/summary', 'demo/playbooks']) {
    assert.ok(!JSON.stringify(await get(route)).includes('skills-radar-test-'), route);
  }
  await get('demo/file?path=' + encodeURIComponent(skill.filePath));
  assert.equal((await fetch(base + 'demo/file?path=' + encodeURIComponent(own))).status, 403);
  const post = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' };
  await get('demo/scan', post);
  for (const route of ['projects/roots', 'libraries/pick', 'open']) {
    assert.equal((await fetch(base + 'demo/' + route, post)).status, 403, route);
  }
  assert.equal(calls, 0);
  assert.equal((await get<ScanSnapshot>('scan')).skills[0].name, 'personal-test');
});
