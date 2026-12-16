// Exercise a package copied to a temp directory. Bind an ephemeral loopback port and close it here.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { promisify } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [folder, version, mode] = process.argv.slice(2);
const { createRadarServer, listenRadar } = await import(pathToFileURL(join(folder, 'dist/server/server/index.js')).href);
const config = JSON.parse(await readFile(join(folder, 'radar.local.json'), 'utf8'));
const server = createRadarServer(config, { configDir: folder, webRoot: join(folder, 'dist/web') });
await listenRadar(server, 0);
try {
  const { address, port } = server.address();
  assert.equal(address, '127.0.0.1');
  const get = async path => {
    const response = await fetch('http://127.0.0.1:' + port + path, { redirect: 'error' });
    assert.equal(response.status, 200, path);
    return response;
  };
  const page = await (await get('/')).text();
  const assets = [...page.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)];
  assert.ok(assets.length >= 2);
  for (const [, path] of assets) assert.ok((await (await get(path)).text()).length > 100);
  const health = await (await get('/api/health')).json();
  assert.equal(health.version, version);
  assert.equal(health.app, 'skills-radar');
  assert.equal(health.catalogSchema, 4);
  const libraries = await (await get('/api/libraries')).json();
  assert.deepEqual(libraries.bundledHelpers.map(helper => helper.name), ['kit-curator', 'library-care']);
  for (const helper of libraries.bundledHelpers) {
    assert.equal(helper.filePath, join(folder, 'resources', 'skills', helper.name, 'SKILL.md'));
    assert.equal(helper.isRadar, true);
    assert.equal(helper.bundledFor.root, config.paths.globalAgentsDir);
  }
  assert.equal(libraries.inbox.status, 'missing');
  assert.equal(libraries.inbox.path, join(config.paths.globalAgentsDir, 'inbox'));
  const training = await (await get('/api/demo/libraries')).json();
  assert.equal(training.bundledHelpers, undefined);
  assert.equal(training.inbox, undefined);
  // Probe a port held by this test, without starting a detached process or opening a window.
  await writeFile(join(folder, 'radar.local.json'), JSON.stringify({ ...config, server: { ...config.server, port } }));
  if (folder.endsWith('-windows-portable-x64')) {
    const launcher = join(folder, 'launcher/radar-ctl.mjs');
    const verify = () => promisify(execFile)(process.execPath, [launcher, 'start', '--no-browser'], { timeout: 5000 });
    assert.match((await verify()).stdout, /already running/);
    // Same app version, older schema. The launcher must refuse reuse without stopping the server.
    const old = createServer((_, res) => {
      res.end(JSON.stringify({ ...health, port: old.address().port, catalogSchema: 3 }));
    });
    await listenRadar(old, 0);
    const settings = join(folder, 'radar.local.json');
    const previous = await readFile(settings, 'utf8');
    try {
      await writeFile(settings, JSON.stringify({ ...config, server: { ...config.server, port: old.address().port } }));
      await assert.rejects(verify(), { code: 2, stderr: /incompatible/ });
      assert.equal(old.listening, true);
    } finally {
      await writeFile(settings, previous);
      old.close();
    }
    const manifest = join(folder, 'package.json');
    const original = await readFile(manifest, 'utf8');
    try {
      await writeFile(manifest, JSON.stringify({ ...JSON.parse(original), version: 'different' }));
      await assert.rejects(verify(), { code: 2 });
    } finally {
      await writeFile(manifest, original);
    }
  } else if (mode !== 'cross' && (process.platform !== 'win32' || process.env.RADAR_TEST_POSIX === '1')) {
    const [command, ...args] = process.platform === 'win32'
      ? ['sh', 'launcher/start-radar.sh'] : ['./launcher/start-radar.sh'];
    const probe = promisify(execFile)(command, [...args, '--no-browser'], { cwd: folder, timeout: 8000 });
    await assert.rejects(probe, { code: 1, stderr: /port is busy/ });
  }
  const books = await (await get('/api/playbooks')).json();
  const scan = await (await get('/api/scan')).json();
  const demo = await (await get('/api/demo/scan')).json();
  assert.deepEqual(demo.skills.map(item => item.name).sort(), ['inspect-layout', 'project-check']);
  const demoFile = demo.skills.find(item => item.name === 'project-check').filePath;
  assert.equal(demoFile, join(folder, 'examples/starter/library/skills/project-check/SKILL.md'));
  await get('/api/demo/file?path=' + encodeURIComponent(demoFile));
  assert.equal((await (await get('/api/demo/projects')).json()).data.length, 0);
  assert.ok(!scan.skills.some(item => item.demoProject));
  const scenario = scan.skills.find(skill => skill.name === 'interface-check');
  assert.ok(scenario?.isScenario);
  assert.deepEqual(scenario.skillRefs, ['sample']);
  assert.equal(scenario.relatedFiles.length, 1);
  assert.match(scenario.relatedFiles[0].name, /steps\.md$/);
  assert.equal(books.kits.length, 1);
  assert.equal(books.kits[0].title, 'Пример');
  assert.equal(books.kits[0].skills[0].isInstalledGlobally, true);
} finally {
  await new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
}
