import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile, rename, symlink } from 'node:fs/promises';
import { join, parse, sep } from 'node:path';
import test, { type TestContext } from 'node:test';

import type {
  LibrariesResponse, NotesCatalog, PlaybooksResponse, ProjectsResponse, RadarConfig, ScanSnapshot, SummaryResponse,
} from '../../shared/contracts/index.js';
import { loadConfig } from '../config/loadConfig.js';
import { createRadarServer, listenRadar } from '../index.js';
import { createRedactor } from '../security/redact.js';
import { createLibrariesService } from '../services/librariesService.js';
import { createNotesService } from '../services/notesService.js';
import { makeFixture } from './fixtures.js';

async function serve(t: TestContext, config: RadarConfig, pickFolder?: () => Promise<string | null>) {
  const server = createRadarServer(config, { pickFolder });
  await listenRadar(server, 0);
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    await closed;
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port + '/api/';
  function request(route: string, id?: string, method = 'GET') {
    return fetch(base + route, {
      method,
      headers: { ...(id ? { 'X-Radar-Library': id } : {}), 'Content-Type': 'application/json' },
      body: method === 'PATCH' ? '{"status":"active"}' : undefined,
    });
  }
  async function get<T>(route: string, id?: string) {
    const response = await request(route, id);
    assert.equal(response.status, 200);
    return response.json() as Promise<T>;
  }
  return { request, get, base };
}

const preview = (path: string) => 'file?' + new URLSearchParams({ path });
const catalog = (comment: string) => ({
  version: 1, updatedAt: '2025-01-01',
  notes: { 'skill:test': { status: 'active', updatedBy: 'agent', updatedAt: '2025-01-01', comment } },
});

test('local library settings require unique ids and absolute non-network paths', async t => {
  const { config, root, at, write } = await makeFixture(t);
  const library = { id: 'my-team', label: 'Команда', path: at('team') };
  await write(at('radar.config.json'), { ...config });
  const local = at('radar.local.json');
  await write(local, { libraries: [library] });
  assert.deepEqual((await loadConfig(root)).libraries, [library]);
  for (const libraries of [
    [library, library], [{ ...library, id: 'default' }], [{ ...library, id: 'team/a' }],
    [{ ...library, path: 'relative' }], [{ ...library, path: '\\\\host\\share' }],
    [{ ...library, path: at('team') + sep + '..' + sep + 'other' }],
  ]) {
    await write(local, { libraries });
    await assert.rejects(loadConfig(root), /library/);
  }
});

test('library selection scopes skills, rules, playbooks, summary and preview without changing machine data', async t => {
  const { config, at, write } = await makeFixture(t);
  const team = at('team');
  const skill = join(team, 'skills', 'team-test', 'SKILL.md');
  const rules = join(team, 'AGENTS.md');
  config.libraries = [{ id: 'team', label: 'Team', path: team }];
  await write(at('agents', 'skills', 'base-skill', 'SKILL.md'), '# Base');
  await write(config.paths.catalogNotesFile, catalog('primary-only'));
  await write(join(team, 'catalog-notes.json'), catalog('team-only'));
  await write(skill, '# Team\npassword=opaque-password');
  await write(rules, '# Rules');
  await write(join(team, 'guides', 'intro.md'), '# Guide');
  await write(join(team, 'skills', 'team-test', 'private.md'), '# Other');
  await write(join(team, 'playbooks.json'), { playbooks: [{
    id: 'run', title: 'Team playbook', category: 'work', summary: 'Test',
    skills: ['team-test'], mcps: ['demo'], steps: [], promptTemplate: '{{task}}',
    updatedBy: 'user', updatedAt: '2025-01-01',
  }] });
  await write(at('kits', 'example', 'README.md'), '# Kit');
  await write(at('projects', 'example', 'AGENTS.md'), '# Example');
  await write(at('codex', 'config.toml'), [
    "[projects.'" + at('projects', 'example') + "']", 'trust_level = "trusted"',
    '[mcp_servers.demo]', 'command = "node"',
  ].join('\n'));
  const { request, get } = await serve(t, config);
  assert.deepEqual((await get<LibrariesResponse>('libraries')).libraries.map(item => item.id), ['default', 'team']);
  const [base, selected] = await Promise.all([get<ScanSnapshot>('scan'), get<ScanSnapshot>('scan', 'team')]);
  assert.equal(base.notes.notes['skill:test'].comment, 'primary-only');
  assert.deepEqual(base.skills.map(item => item.name), ['base-skill']);
  assert.deepEqual(selected.skills.map(item => item.name), ['team-test']);
  assert.deepEqual(selected.rulesAndGuides.map(item => item.name), ['AGENTS.md']);
  assert.deepEqual(selected.mcpServers, base.mcpServers);
  assert.deepEqual(selected.notes.notes, {});
  assert.equal((await get<RadarConfig>('config', 'team')).paths.globalAgentsDir, team);
  const projects = await get<ProjectsResponse>('projects', 'team');
  assert.equal(projects.data[0].isCodexTrusted, true);
  assert.deepEqual(projects, await get<ProjectsResponse>('projects'));
  const books = await get<PlaybooksResponse>('playbooks', 'team');
  assert.equal(books.data[0].skills[0].isAvailable, true);
  assert.equal(books.kits[0].title, 'Kit');
  const summary = await get<SummaryResponse>('summary', 'team');
  assert.match(summary.content, /Team playbook/);
  assert.doesNotMatch(summary.content, /primary-only|team-only|base-skill/);
  assert.equal((await request(preview(skill))).status, 403);
  const file = await get<{ content: string }>(preview(skill), 'team');
  assert.match(file.content, /REDACTED/);
  assert.doesNotMatch(file.content, /opaque-password/);
  assert.equal((await request(preview(rules), 'team')).status, 200);
  assert.equal((await request(preview(join(team, 'skills', 'team-test', 'private.md')), 'team')).status, 403);
  assert.equal((await request(preview(join(team, 'playbooks.json')), 'team')).status, 403);
  assert.equal((await request('scan', 'team', 'POST')).status, 200);
  assert.deepEqual((await get<NotesCatalog>('notes', 'team')).notes, {});
  for (const method of ['PATCH', 'DELETE']) {
    assert.equal((await request('notes/skill%3Atest', 'team', method)).status, 404);
  }
  assert.equal((await request('notes/prune', 'team', 'POST')).status, 404);
  assert.deepEqual(JSON.parse(await readFile(config.paths.catalogNotesFile, 'utf8')), catalog('primary-only'));
  assert.deepEqual(JSON.parse(await readFile(join(team, 'catalog-notes.json'), 'utf8')), catalog('team-only'));
  assert.equal((await request('scan', 'unknown')).status, 403);
  assert.equal((await request('scan', 'C:\\private')).status, 403);
  assert.equal((await request('scan?library=team')).status, 400);
});

test('project .agents folders are not auto-listed, and explicit selections still respect markers, exclusions, depth and junctions', async t => {
  const { config, at, write } = await makeFixture(t);
  const library = at('projects', 'example', '.agents');
  const skill = join(library, 'skills', 'safe', 'SKILL.md');
  const hidden = join(library, 'skills', 'skip');
  config.projects.excludePaths.push(hidden);
  await write(skill, '# Safe');
  await write(join(hidden, 'SKILL.md'), '# Excluded');
  await write(join(library, 'guides', 'tools', 'entry.md'), '# Tool');
  await write(join(library, 'skills', 'tools', 'SKILL.md'), '# Tool');
  await write(at('projects', 'other', '.agents', 'tools', 'SKILL.md'), '# Empty');
  await write(at('projects', 'excluded', '.agents', 'AGENTS.md'), '# Ignored');
  await write(at('projects', 'a', 'b', 'c', '.agents', 'AGENTS.md'), '# Deep');
  await write(at('projects', 'a', 'b', 'src', 'AGENTS.md'), '# Not a library');
  await write(at('projects', 'linked', 'AGENTS.md'), '# Project');
  await symlink(library, at('projects', 'linked', '.agents'), process.platform === 'win32' ? 'junction' : 'dir');

  // Auto-listing excludes all project .agents directories.
  const initialService = createLibrariesService(config, createRedactor(config.security), createNotesService(config));
  assert.deepEqual((await initialService.list()).libraries.map(item => item.path), [config.paths.globalAgentsDir]);
  for (const rejected of [
    at('projects', 'other', '.agents'), at('projects', 'excluded', '.agents'),
    at('projects', 'a', 'b', 'c', '.agents'), at('projects', 'a', 'b', 'src'), at('projects', 'linked', '.agents'),
  ]) {
    await assert.rejects(initialService.addFolder(rejected), { code: 'VALIDATION_ERROR' });
  }

  // Explicitly configured or picked project .agents still works under strict filtering.
  config.libraries = [
    { id: 'example-agents', label: 'Example', path: library },
    { id: 'restricted', label: 'Source', path: at('projects', 'a', 'b', 'src') },
  ];
  const { get, request } = await serve(t, config);
  const { libraries } = await get<LibrariesResponse>('libraries');
  assert.deepEqual(libraries.map(item => item.path), [config.paths.globalAgentsDir, library]);
  const id = libraries[1].id;
  const selected = await get<ScanSnapshot>('scan', id);
  assert.deepEqual(selected.skills.map(item => item.name), ['safe']);
  assert.deepEqual(selected.rulesAndGuides, []);
  assert.equal((await request(preview(skill), id)).status, 200);
  assert.equal((await request(preview(join(hidden, 'SKILL.md')), id)).status, 403);
  assert.equal((await request('scan', 'restricted')).status, 403);
  assert.equal((await request('scan', id, 'POST')).status, 200);
});

test('trusted folder picker validates roots, deduplicates and never persists a selection', async t => {
  const { config, at, write, root } = await makeFixture(t);
  const folder = at('picked');
  await write(join(folder, 'AGENTS.md'), '# Team');
  await write(at('codex', 'AGENTS.md'), '# Machine');
  await write(at('empty', 'tools', 'SKILL.md'), '# Empty');
  const create = () => createLibrariesService(config, createRedactor(config.security), createNotesService(config));
  const service = create();
  for (const invalid of [parse(root).root, 'relative', at('empty'), at('codex'), at('missing'), root]) {
    await assert.rejects(service.addFolder(invalid), { code: 'VALIDATION_ERROR' });
  }
  const chosen = await service.addFolder(folder);
  assert.deepEqual(await service.addFolder(folder), chosen);
  assert.equal((await service.list()).libraries.length, 2);
  assert.equal((await create().list()).libraries.length, 1);
  await service.context(chosen.id);
  await rename(folder, at('moved'));
  await symlink(at('moved'), folder, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(service.context(chosen.id), { code: 'PATH_NOT_ALLOWED' });
  assert.equal((await service.list()).libraries.length, 1);
});

test('directory exclusions apply inside each project or library, not above the scan roots', async t => {
  const { config, at, write } = await makeFixture(t);
  const team = at('Packages', 'Temp', 'team');
  const projects = at('Packages', 'Temp', 'projects');
  const library = join(projects, 'example', '.agents');
  const skipped = join(projects, 'packages', '.agents');
  config.libraries = [{ id: 'team', label: 'Team', path: team }];
  config.projects.roots[0].path = projects;
  await write(join(team, 'skills', 'visible', 'SKILL.md'), '# Included');
  await write(join(team, 'skills', 'packages', 'SKILL.md'), '# Excluded');
  await write(join(library, 'AGENTS.md'), '# Included');
  await write(join(skipped, 'AGENTS.md'), '# Excluded');
  const service = createLibrariesService(config, createRedactor(config.security), createNotesService(config));
  assert.deepEqual((await service.list()).libraries.map(item => item.path), [config.paths.globalAgentsDir, team]);
  const { scan } = await service.context('team');
  assert.deepEqual((await scan.getScan()).skills.map(item => item.name), ['visible']);
  const pickedProjectLib = await service.addFolder(library);
  assert.equal(pickedProjectLib.path, library);
  await assert.rejects(service.addFolder(skipped), { code: 'VALIDATION_ERROR' });
});

test('rescan from an additional library refreshes project trust in the shared project cache', async t => {
  const { config, at, write } = await makeFixture(t);
  config.libraries = [{ id: 'team', label: 'Team', path: at('team') }];
  await write(at('team', 'AGENTS.md'), '# Team');
  await write(at('projects', 'example', 'AGENTS.md'), '# Example');
  await write(at('codex', 'config.toml'), '');
  const { get, base } = await serve(t, config);
  assert.equal((await get<ProjectsResponse>('projects')).data[0].isCodexTrusted, false);
  await write(at('codex', 'config.toml'), '[projects.' + JSON.stringify(at('projects', 'example')) + ']\ntrust_level = "trusted"');
  const response = await fetch(base + 'scan', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Radar-Library': 'team' },
    body: JSON.stringify({ includeProjects: true }),
  });
  assert.equal(response.status, 200);
  assert.equal((await get<ProjectsResponse>('projects')).data[0].isCodexTrusted, true);
});

test('folder picker accepts only same-origin empty requests and validates the native choice', async t => {
  const { config, at, write } = await makeFixture(t);
  const folder = at('picked');
  await write(join(folder, 'AGENTS.md'), '# Library');
  let choice: string | null = null;
  let calls = 0;
  const { base, get, request } = await serve(t, config, async () => { calls++; return choice; });
  const endpoint = base + 'libraries/pick';
  const origin = new URL(base).origin;
  const pick = (headers: Record<string, string> = {}, body = '{}', query = '') => fetch(endpoint + query, {
    method: 'POST', body,
    headers: {
      'Content-Type': 'application/json', Origin: origin, 'Sec-Fetch-Site': 'same-origin',
      'X-Radar-Picker': 'open', ...headers,
    },
  });
  assert.equal((await request('libraries/pick')).status, 405);
  assert.equal((await request('libraries/pick', undefined, 'POST')).status, 403);
  assert.equal((await pick({ Origin: 'https://other.invalid' })).status, 403);
  assert.equal((await pick({ 'Sec-Fetch-Site': 'same-site' })).status, 403);
  assert.equal((await pick({ 'X-Radar-Picker': 'invalid' })).status, 403);
  assert.equal((await pick({}, JSON.stringify({ path: folder }))).status, 400);
  assert.equal((await pick({}, '{}', '?path=other')).status, 400);
  assert.equal(calls, 0);
  assert.deepEqual(await (await pick()).json(), { library: null });
  choice = at('codex');
  assert.equal((await pick()).status, 422);
  assert.equal((await get<LibrariesResponse>('libraries')).libraries.length, 1);
  choice = folder;
  const result = await pick();
  assert.equal(result.status, 200);
  const { libraries } = await get<LibrariesResponse>('libraries');
  assert.equal(libraries[1].path, folder);
  assert.deepEqual(await result.json(), { library: libraries[1] });
  assert.equal((await get<ScanSnapshot>('scan', libraries[1].id)).rulesAndGuides[0].name, 'AGENTS.md');
  assert.equal(calls, 3);
});
