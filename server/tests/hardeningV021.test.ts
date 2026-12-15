import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, readFile, symlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, parse } from 'node:path';
import test, { type TestContext } from 'node:test';

import type { ApiErrorResponse, ProjectRootsResponse, RadarConfig } from '../../shared/contracts/index.js';
import { createRadarServer, listenRadar } from '../index.js';
import { guardFile, isAllowedDirectory } from '../security/pathGuard.js';
import { createRedactor, parseStructured, REDACTED } from '../security/redact.js';
import { createNotesService } from '../services/notesService.js';
import { getPlaybooks } from '../services/playbooksService.js';
import { createProjectRootsService } from '../services/projectRootsService.js';
import { createScanService } from '../services/scanService.js';
import { makeFixture } from './fixtures.js';

async function serve(t: TestContext, config: RadarConfig, opts: { configDir?: string; webRoot?: string } = {}) {
  const server = createRadarServer(config, opts);
  await listenRadar(server, 0);
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    await closed;
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  return 'http://127.0.0.1:' + addr.port;
}

test('pathGuard allows nested kits-archive/plugins-workshop inside agents, rejects kitsDir=agents, blocks cursor.homeDir', async t => {
  const { config, at, write } = await makeFixture(t);
  const nestedKits = at('agents', 'kits-archive');
  const nestedWorkshop = at('agents', 'plugins-workshop');
  config.paths.kitsDir = nestedKits;
  config.paths.pluginsWorkshopDir = nestedWorkshop;

  const kitDoc = join(nestedKits, 'demo', 'README.md');
  const workshopDoc = join(nestedWorkshop, 'account-releases.json');
  const agentsOther = at('agents', 'other', 'note.md');
  const cursorMcp = at('cursor', 'mcp.json');
  const cursorRule = at('cursor', 'rules', 'global.md');
  await write(kitDoc, '# Kit');
  await write(workshopDoc, { plugins: [] });
  await write(agentsOther, '# Secret');
  await write(cursorMcp, { mcpServers: {} });
  await write(cursorRule, '# Cursor rule');

  assert.equal((await guardFile(config, kitDoc)).canonical, kitDoc);
  assert.equal((await guardFile(config, workshopDoc)).canonical, workshopDoc);
  assert.equal(isAllowedDirectory(config, nestedKits), true);
  assert.equal(isAllowedDirectory(config, join(nestedKits, 'demo')), true);
  assert.equal(isAllowedDirectory(config, nestedWorkshop), true);
  await assert.rejects(guardFile(config, agentsOther), { code: 'PATH_NOT_ALLOWED' });

  // Misconfigured kitsDir === agents or ancestor of agents must NOT bypass agents allowlist.
  const badEqual = { ...config, paths: { ...config.paths, kitsDir: config.paths.globalAgentsDir } };
  await assert.rejects(guardFile(badEqual, agentsOther), { code: 'PATH_NOT_ALLOWED' });
  assert.equal(isAllowedDirectory(badEqual, at('agents', 'other')), false);
  const badAncestor = { ...config, paths: { ...config.paths, kitsDir: dirname(config.paths.globalAgentsDir) } };
  await assert.rejects(guardFile(badAncestor, agentsOther), { code: 'PATH_NOT_ALLOWED' });

  // cursor.homeDir is reserved and blocked for both files and directories.
  await assert.rejects(guardFile(config, cursorMcp), { code: 'PATH_NOT_ALLOWED' });
  await assert.rejects(guardFile(config, cursorRule), { code: 'PATH_NOT_ALLOWED' });
  assert.equal(isAllowedDirectory(config, config.harnesses.cursor.homeDir), false);
  assert.equal(isAllowedDirectory(config, at('cursor', 'rules')), false);
});

test('projectRoots rejects unsafe roots/projects and supports rename (ok, 404, 422)', async t => {
  const { root, config, at, write } = await makeFixture(t);
  await write(at('radar.local.json'), { projects: { roots: config.projects.roots } });
  const codexDir = config.harnesses.codex.homeDir;
  const cursorDir = config.harnesses.cursor.homeDir;
  const agentsSub = at('agents', 'skills');
  await mkdir(codexDir, { recursive: true });
  await mkdir(cursorDir, { recursive: true });
  await mkdir(agentsSub, { recursive: true });

  const service = createProjectRootsService(config, { configDir: root });
  const driveRoot = parse(root).root;
  for (const bad of [driveRoot, homedir(), config.paths.globalAgentsDir, agentsSub, root, codexDir, cursorDir]) {
    await assert.rejects(service.mutate({ action: 'add', path: bad }), { code: 'VALIDATION_ERROR' });
    await assert.rejects(service.mutate({ action: 'add-project', path: bad }), { code: 'VALIDATION_ERROR' });
  }

  const base = await serve(t, config, { configDir: root });
  const post = (body: unknown) => fetch(base + '/api/projects/roots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base, 'Sec-Fetch-Site': 'same-origin' },
    body: JSON.stringify(body),
  });

  const renamedRes = await post({ action: 'rename', id: 'personal', label: '  Личные проекты  ' });
  assert.equal(renamedRes.status, 200);
  const renamed = await renamedRes.json() as ProjectRootsResponse;
  assert.equal(renamed.roots[0].label, 'Личные проекты');
  const disk = JSON.parse(await readFile(at('radar.local.json'), 'utf8'));
  assert.equal(disk.projects.roots[0].label, 'Личные проекты');

  assert.equal((await post({ action: 'rename', id: 'missing-id', label: 'New' })).status, 404);
  assert.equal((await post({ action: 'rename', id: 'personal', label: '   ' })).status, 422);
  assert.equal((await post({ action: 'rename', id: 'personal', label: 'x'.repeat(121) })).status, 422);
});

test('redact masks wss://, postgresql://, PowerShell/shell secrets, Basic auth, inline URIs, and BOM JSON', async t => {
  const { config } = await makeFixture(t);
  const { redactText } = createRedactor(config.security);

  const bomJson = '\uFEFF' + JSON.stringify({
    wsCreds: 'wss://user:secret@ws.example.com/live',
    wsQuery: 'wss://ws.example.com/live?token=abc',
    wsSafe: 'wss://ws.example.com/live',
    pgCreds: 'postgresql://admin:pass123@db.local:5432/app',
    pgSafe: 'postgresql://db.local:5432/app',
    fileSafe: 'file:///C:/Users/demo/file.md',
  });
  const parsedBom = parseStructured(bomJson, '.json') as Record<string, string>;
  assert.equal(parsedBom.wsSafe, 'wss://ws.example.com/live');
  const jsonRes = redactText(bomJson, '.json');
  const out = JSON.parse(jsonRes.content);
  assert.equal(out.wsCreds, REDACTED);
  assert.equal(out.wsQuery, REDACTED);
  assert.equal(out.wsSafe, 'wss://ws.example.com/live');
  assert.equal(out.pgCreds, REDACTED);
  assert.equal(out.pgSafe, 'postgresql://db.local:5432/app');
  assert.equal(out.fileSafe, 'file:///C:/Users/demo/file.md');

  const script = [
    "$apiKey = 'super-secret-1'",
    "$script:client_secret = 'super-secret-2'",
    'readonly DB_PASSWORD=super-secret-3',
    'declare -x AUTH_TOKEN=super-secret-4',
    'local access_key=super-secret-5',
    'curl -H "Authorization: Basic dXNlcjpwYXNzMTIz" https://api.example.com',
    'connect postgresql://alice:s3cr3t@db.example.com:5432/prod',
    'safe link https://example.com:8080/users/@alice',
  ].join('\n');
  const textRes = redactText(script, '.ps1');
  assert.doesNotMatch(textRes.content, /super-secret|dXNlcjpwYXNzMTIz|s3cr3t/);
  assert.match(textRes.content, /https:\/\/example\.com:8080\/users\/@alice/);
});

test('notes and playbooks handle UTF-8 BOM, malformed notes return 422, and routes enforce same-origin', async t => {
  const { config, at, write } = await makeFixture(t);
  const bomNotes = '\uFEFF' + JSON.stringify({
    version: 1, updatedAt: '2026-01-01',
    notes: { 'skill:bom': { status: 'active', comment: 'ok', updatedBy: 'user', updatedAt: '2026-01-01' } },
  });
  await write(config.paths.catalogNotesFile, bomNotes);
  const notes = createNotesService(config);
  assert.equal((await notes.read()).notes['skill:bom'].comment, 'ok');

  const bomBooks = '\uFEFF' + JSON.stringify({ playbooks: [] });
  await write(config.paths.playbooksFile, bomBooks);
  const scan = await createScanService(config, createRedactor(config.security)).getScan({ includeBuiltin: true, includeNotes: false });
  const books = await getPlaybooks(config, scan);
  assert.deepEqual(books.data, []);
  assert.equal(await readFile(config.paths.playbooksFile, 'utf8'), bomBooks);
  assert.equal(await readFile(config.paths.catalogNotesFile, 'utf8'), bomNotes);

  // Malformed catalog-notes.json returns 422 VALIDATION_ERROR (not 500).
  await write(config.paths.catalogNotesFile, '{malformed');
  await assert.rejects(notes.read(), { code: 'VALIDATION_ERROR', status: 422 });
  const webReal = at('web-real');
  const webLink = at('web-link');
  await write(join(webReal, 'index.html'), '<!doctype html><title>Link</title>');
  await symlink(webReal, webLink, process.platform === 'win32' ? 'junction' : 'dir');
  const base = await serve(t, config, { webRoot: webLink });

  assert.equal((await fetch(base + '/')).status, 200);
  const badNotesRes = await fetch(base + '/api/notes');
  assert.equal(badNotesRes.status, 422);
  assert.equal((await badNotesRes.json() as ApiErrorResponse).error.code, 'VALIDATION_ERROR');

  // Refresh still requires a local request. Old note routes no longer exist.
  const foreign = { 'Sec-Fetch-Site': 'same-site', 'Content-Type': 'application/json' };
  assert.equal((await fetch(base + '/api/scan', { method: 'POST', headers: foreign, body: '{}' })).status, 403);
  assert.equal((await fetch(base + '/api/notes/skill%3Abom', { method: 'PATCH', headers: foreign, body: '{"status":"active"}' })).status, 404);
  assert.equal((await fetch(base + '/api/notes/skill%3Abom', { method: 'DELETE', headers: foreign })).status, 404);
});
