import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { sep } from 'node:path';
import test, { type TestContext } from 'node:test';

import type {
  ApiErrorResponse, FileViewResponse, HealthResponse, LibrariesResponse,
  PlaybooksResponse, ProjectsResponse, ScanSnapshot, SummaryResponse,
} from '../../shared/contracts/index.js';
import { loadConfig } from '../config/loadConfig.js';
import { compatibleCatalog } from '../../shared/catalogSchema.js';
import { selectedEnvironment } from '../../shared/scope.js';
import { matches, searchRank } from '../../shared/search.js';
import { createRadarServer, listenRadar } from '../index.js';
import { makeFixture } from './fixtures.js';

async function start(t: TestContext) {
  const fixture = await makeFixture(t);
  const { config, at, write } = fixture;
  await write(at('agents', 'skills', 'development', 'common', 'SKILL.md'), '---\nname: common\ndescription: Some skill\n---\n');
  await write(at('codex', 'AGENTS.md'), config.paths.globalAgentsDir.replaceAll('\\', '/') + '/AGENTS.md');
  await write(at('codex', 'config.toml'), [
    `[projects.'${at('projects', 'example')}']`, 'trust_level = "trusted"',
    '[plugins."fixture@created-by-me-remote"]', 'enabled = true',
    '[mcp_servers.context7]', 'url = "https://example.com/path?token=opaque-query"',
    '[mcp_servers.context7.http_headers]', '"X-Key" = "opaque-header"',
  ].join('\n'));
  await write(at('codex', 'plugins', 'cache', 'created-by-me-remote', 'fixture', '1.2.0', '.codex-plugin', 'plugin.json'), {
    name: 'fixture', version: '1.2.0', interface: { displayName: 'Manifest Label', shortDescription: 'Short description' },
  });
  await write(config.paths.accountReleasesFile, { plugins: [{ slug: 'fixture', label: 'Older Label', release_id: 'release-fixture' }] });
  await write(at('gemini', 'config', 'mcp_config.json'), {
    mcpServers: { context7: { headers: { 'X-Api-Key': 'opaque-gemini' }, command: 'npx' } },
  });
  await write(at('gemini', 'config', 'skills.json'), { entries: [{ path: at('agents', 'skills', 'development') }] });
  await write(at('gemini', 'builtin', 'builtin-fixture', 'SKILL.md'), '# Builtin');
  await write(at('projects', 'example', 'AGENTS.md'), '# Project rules');
  await write(at('projects', 'example', 'docs', 'LESSONS.md'), '# Lessons');
  for (const name of ['task_plan.md', 'findings.md', 'progress.md']) {
    await write(at('projects', 'example', '.planning', 'phase', name), '# Planning document');
  }
  await write(at('projects', 'example', '.planning', 'tools', 'findings.md'), '# Excluded plan');
  await write(at('projects', 'example', '.cursor', 'rules', 'project.md'), '# Cursor rules');
  await write(at('projects', 'example', '.cursor', 'tools', 'excluded.md'), '# Excluded Cursor rules');
  await write(config.paths.playbooksFile, {
    playbooks: [{
      id: 'fixture', title: 'Fixture Flow', category: 'work', summary: 'Overview', skills: ['common', 'missing'],
      mcps: ['context7'], steps: ['Start'], promptTemplate: '{{ name }} {{job}} {{job}}',
      updatedBy: 'agent', updatedAt: '2024-01-01',
    }],
  });
  await write(at('kits', 'fixture-kit', 'PROMPT-MAIN.md'), '# Kit');
  await write(at('web-output', 'index.html'), '<!doctype html><title>Fixture</title>');
  await write(at('web-output', 'site.webmanifest'), { name: 'Skills Radar' });

  const server = createRadarServer(config, { webRoot: at('web-output') });
  await listenRadar(server, 0);
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    await closed;
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  assert.equal(address.address, '127.0.0.1');
  const base = 'http://127.0.0.1:' + address.port;
  async function get<T>(path: string): Promise<T> {
    const response = await fetch(base + path);
    assert.equal(response.status, 200);
    return response.json() as Promise<T>;
  }
  return { ...fixture, base, get, port: address.port };
}

const fileQuery = (path: string) => '/api/file?' + new URLSearchParams({ path });
const jsonPatch = (body: Record<string, unknown>, method = 'PATCH') => ({
  method, body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' },
});

test('API returns loopback health, sanitized config, cached scan and read-only reports', async t => {
  const { get, base, port, at } = await start(t);
  const health = await get<HealthResponse>('/api/health');
  assert.equal(health.status, 'ok');
  const manifest = JSON.parse(await readFile(new URL('../../../../package.json', import.meta.url), 'utf8'));
  assert.equal(health.version, manifest.version);
  assert.equal(compatibleCatalog(health, manifest.version), true);
  assert.equal(compatibleCatalog({ ...health, catalogSchema: undefined }, manifest.version), false);
  assert.equal(compatibleCatalog({ ...health, catalogSchema: 1 }, manifest.version), false);
  assert.equal(compatibleCatalog({ ...health, catalogSchema: 2 }, manifest.version), false);
  assert.equal(compatibleCatalog({ ...health, catalogSchema: 3 }, manifest.version), false);
  assert.equal(compatibleCatalog(health, 'old'), false);
  const { bundledHelpers = [], inbox } = await get<LibrariesResponse>('/api/libraries');
  assert.equal(inbox?.status, 'missing');
  assert.deepEqual(bundledHelpers.map(helper => helper.name), ['kit-curator', 'library-care']);
  for (const helper of bundledHelpers) {
    assert.ok(helper.filePath.endsWith(['resources', 'skills', helper.name, 'SKILL.md'].join(sep)));
    assert.equal((await fetch(base + fileQuery(helper.filePath))).status, 403);
  }
  assert.equal(health.host, '127.0.0.1');
  assert.equal(health.port, port);
  const config = await get<{ security: Record<string, unknown> }>('/api/config');
  assert.equal(config.security.secretKeyPattern, undefined);
  const scan = await get<ScanSnapshot>('/api/scan');
  assert.equal(scan.harnesses.length, 4);
  assert.equal(scan.stats.installedHarnessCount, 2);
  assert.equal(scan.stats.globalSkillCount, 1);
  assert.equal(scan.stats.builtinSkillCount, 1);
  assert.equal(scan.skills.length, 1);
  assert.equal(scan.plugins.find(plugin => plugin.slug === 'fixture')?.displayName, 'Manifest Label');
  assert.equal(scan.plugins.find(plugin => plugin.slug === 'fixture')?.workshopRelease?.releaseId, 'release-fixture');
  assert.equal(scan.mcpServers[0].isSharedAcrossInstalled, true);
  assert.doesNotMatch(JSON.stringify(scan.mcpServers), /opaque-|example.com\/path/);
  const full = await get<ScanSnapshot>('/api/scan?includeBuiltin=true');
  assert.equal(full.scannedAt, scan.scannedAt);
  assert.equal(full.skills.length, 2);

  const refresh = await fetch(base + '/api/scan', jsonPatch({ includeProjects: true }, 'POST'));
  assert.equal(refresh.status, 200);
  const projects = await get<ProjectsResponse>('/api/projects?root=personal&marker=AGENTS.md&pageSize=1');
  assert.equal(projects.pagination.total, 1);
  assert.equal(projects.data[0].isCodexTrusted, true);
  assert.deepEqual(projects.data[0].viewableFiles.map(file => file.name).sort(), [
    '.cursor/rules/project.md',
    'AGENTS.md',
  ]);
  const cursorDoc = await get<FileViewResponse>(fileQuery(at('projects', 'example', '.cursor', 'rules', 'project.md')));
  assert.equal(cursorDoc.content, '# Cursor rules');
  const playbooks = await get<PlaybooksResponse>('/api/playbooks?category=work&q=flow');
  assert.deepEqual(playbooks.data[0].placeholders, ['name', 'job']);
  assert.deepEqual(playbooks.data[0].skills.map(skill => skill.isAvailable), [true, false]);
  assert.equal(playbooks.data[0].skills[0].russianCommand, null);
  assert.equal(playbooks.kits[0].id, 'fixture-kit');
  const summary = await get<SummaryResponse>('/api/summary?includeProjects=false&includeNotes=false');
  assert.equal(summary.charCount, summary.content.length);
  assert.match(summary.content, /## Сценарии/);
  assert.doesNotMatch(summary.content, /## Заметки|## Проекты|opaque-/);
});

test('harness selection keeps the library and filters connections without modifying the scan', async t => {
  const { get } = await start(t);
  const scan = await get<ScanSnapshot>('/api/scan?includeBuiltin=true');
  const auto = selectedEnvironment(scan, null);
  assert.equal(auto.harnesses.length, 2);
  const codex = selectedEnvironment(scan, ['codex']);
  assert.equal(codex.stats.builtinSkillCount, 0);
  assert.equal(codex.mcpServers[0].isSharedAcrossInstalled, false);
  assert.deepEqual(codex.mcpServers[0].connections.map(item => item.harnessId), ['codex']);
  assert.ok(codex.rulesAndGuides.every(doc => doc.harnessId !== 'antigravity'));
  const library = selectedEnvironment(scan, []);
  assert.deepEqual(library.skills.map(skill => skill.name), ['common']);
  assert.deepEqual(library.skills[0].harnessIds, []);
  assert.equal(library.mcpServers.length + library.plugins.length + library.harnesses.length, 0);
  assert.equal(scan.harnesses.length, 4);
  assert.equal(scan.mcpServers[0].connections.length, 2);
  assert.equal(scan.skills.length, 2);
});

test('search combines Russian words across fields and prioritizes direct command matches', () => {
  assert.ok(matches('КОД упро', 'Упрости', 'код'));
  assert.ok(matches('еще UI проверка', 'Ещё', 'проверка-UI'));
  assert.ok(matches('api дизайн', 'Дизайн_API'));
  assert.equal(matches('код запрос', 'Упрости код'), false);
  assert.ok(searchRank('КОД', 'код') < searchRank('КОД', 'Код приложения'));
  assert.ok(searchRank('код', 'Код приложения') < searchRank('код', 'Упрости код'));
});

test('scan uses unique keys across Codex marketplaces and builtin skill directories', async t => {
  const { at, get, write } = await start(t);
  const marketplaces = ['openai-bundled', 'openai-curated-remote'];
  await write(at('codex', 'config.toml'),
    marketplaces.map(market => '[plugins."uncached@' + market + '"]\nenabled = true').join('\n'));
  for (const market of marketplaces) {
    const plugin = at('codex', 'plugins', 'cache', market, 'visualize', '1.0.0');
    await write(plugin + sep + '.codex-plugin' + sep + 'plugin.json', { name: 'Visualize' });
    await write(plugin + sep + 'skills' + sep + 'visualize' + sep + 'SKILL.md', '---\nname: visualize\n---\n');
  }
  for (const folder of ['swarm-a', 'swarm-b']) {
    await write(at('gemini', 'builtin', folder, 'SKILL.md'), '---\nname: swarm\n---\n');
  }

  const scan = await get<ScanSnapshot>('/api/scan?includeBuiltin=true');
  assert.equal(new Set(scan.skills.map(skill => skill.id)).size, scan.skills.length);
  assert.equal(new Set(scan.plugins.map(plugin => plugin.noteKey)).size, scan.plugins.length);
  for (const slug of ['visualize', 'uncached']) {
    assert.deepEqual(scan.plugins.filter(plugin => plugin.slug === slug).map(plugin => plugin.noteKey).sort(),
      marketplaces.map(market => 'plugin:codex:' + slug + '@' + market));
  }
  assert.deepEqual(scan.skills.filter(skill => skill.name === 'visualize').map(skill => skill.pluginName).sort(),
    marketplaces.map(market => 'visualize@' + market));
  assert.deepEqual(scan.skills.filter(skill => skill.name === 'swarm').map(skill => skill.noteKey).sort(),
    ['skill:antigravity/swarm-a', 'skill:antigravity/swarm-b']);
});

test('scan joins an app-backed release by its normalized ID even when labels differ', async t => {
  const { at, config, get, write } = await start(t);
  await write(at('codex', 'plugins', 'cache', 'created-by-me-remote', 'dev-local-files', '1.0.0',
    '.codex-plugin', 'plugin.json'), { name: 'Local Files MCP' });
  await write(config.paths.accountReleasesFile, {
    app_backed_inventory: [{
      label: 'Workshop alias', plugin_id: 'plugin_asdk_app_local-files', release_id: 'release-local-files',
    }],
  });
  const scan = await get<ScanSnapshot>('/api/scan');
  const app = scan.plugins.find(plugin => plugin.slug === 'dev-local-files');
  assert.equal(app?.displayName, 'Local Files MCP');
  assert.equal(app?.workshopRelease?.releaseId, 'release-local-files');
});

test('a malformed kit header reports the exact file and keeps the bundled skill browsable', async t => {
  const { at, write, get } = await start(t);
  const path = at('kits', 'fixture-kit', 'skills', 'sample', 'SKILL.md');
  await write(path, '---\nname: [not-closed\n---\n# Sample');
  const result = await get<PlaybooksResponse>('/api/playbooks');
  assert.equal(result.kits[0].skills[0].name, 'sample');
  assert.ok(result.warnings.some(w => w.path === path && w.message.includes('Invalid skill metadata')));
});

test('API protects file reads, handles failures in JSON, and rejects foreign origins', async t => {
  const { base, get, at } = await start(t);
  const codex = await get<FileViewResponse>(fileQuery(at('codex', 'config.toml')));
  const gemini = await get<FileViewResponse>(fileQuery(at('gemini', 'config', 'mcp_config.json')));
  for (const result of [codex, gemini]) {
    assert.equal(result.isRedacted, true);
    assert.ok(result.redactedFieldsCount > 0);
    assert.doesNotMatch(result.content, /opaque-/);
  }
  const tests = [
    [fileQuery(at('agents', 'skills') + sep + '..' + sep + 'AGENTS.md'), 403, 'PATH_NOT_ALLOWED'],
    [fileQuery(at('agents', 'skills', '.env')), 403, 'FILE_BLOCKED'],
    [fileQuery(at('agents', 'skills', 'no-file.md')), 404, 'NOT_FOUND'],
    ['/api/file?path=%E0', 400, 'BAD_REQUEST'],
    ['/api/projects?page=0', 400, 'BAD_REQUEST'],
    ['/api/scan?includeBuiltin=maybe', 400, 'BAD_REQUEST'],
    ['/api/unknown', 404, 'NOT_FOUND'],
  ] as const;
  for (const [path, status, code] of tests) {
    const response = await fetch(base + path);
    assert.equal(response.status, status);
    assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await response.json() as ApiErrorResponse).error.code, code);
  }
  const foreign = await fetch(base + '/api/health', { headers: { Origin: 'https://foreign.invalid' } });
  assert.equal(foreign.status, 403);
  const wrongMethod = await fetch(base + '/api/file', { method: 'POST' });
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get('allow'), 'GET');
  const spa = await fetch(base + '/projects/example');
  assert.equal(spa.status, 200);
  assert.match(await spa.text(), /Fixture/);
  const manifest = await fetch(base + '/site.webmanifest');
  assert.equal(manifest.status, 200);
  assert.equal(manifest.headers.get('content-type'), 'application/manifest+json; charset=utf-8');
});

test('catalog mutation endpoints are absent, even with old same-origin editor headers', async t => {
  const { base, get, at, config, write } = await start(t);
  const marker = at('agents', 'kits', 'example', 'KIT.md');
  await write(marker, '# Карточка');
  await write(config.paths.catalogNotesFile, {
    version: 1, updatedAt: '2026-01-01',
    notes: { 'skill:common': { status: 'active', comment: 'Сохрани', updatedBy: 'agent', updatedAt: '2026-01-01' } },
  });
  const originals = () => Promise.all([config.paths.playbooksFile, config.paths.catalogNotesFile, marker]
    .map(path => readFile(path, 'utf8')));
  const before = await originals();
  const routes = [
    ['POST', 'kits'], ['PATCH', 'kits/example'], ['DELETE', 'kits/example'], ['POST', 'kits/export'],
    ['POST', 'kits/migrate'], ['POST', 'playbooks/edit'], ['POST', 'notes/prune'],
    ['PATCH', 'notes/skill%3Acommon'], ['DELETE', 'notes/skill%3Acommon'],
  ];
  for (const [method, route] of routes) {
    const response = await fetch(base + '/api/' + route, {
      method, body: JSON.stringify({ comment: 'modified' }),
      headers: { Origin: base, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json',
        'X-Radar-Editor': route.startsWith('playbooks') ? 'playbooks' : 'kits',
        'X-Radar-Exporter': 'kits', 'X-Radar-Library': 'default' },
    });
    assert.equal(response.status, 404, method + ' ' + route);
  }
  assert.equal((await get<ScanSnapshot>('/api/scan')).notes.notes['skill:common'].comment, 'Сохрани');
  const books = await get<PlaybooksResponse>('/api/playbooks');
  assert.equal('kitsWritable' in books, false);
  assert.equal('revision' in books, false);
  assert.deepEqual(await originals(), before);
});

test('config normalizes localhost, merges overrides and rejects other addresses', async t => {
  const { root, config, at, write } = await makeFixture(t);
  const override = at('radar.local.json');
  await write(at('radar.config.json'), { ...config });
  await write(override, { server: { host: 'localhost', port: 4999 } });
  const loaded = await loadConfig(root);
  assert.deepEqual(loaded.server, { host: '127.0.0.1', port: 4999 });
  assert.equal(loaded.paths.globalAgentsDir, config.paths.globalAgentsDir);
  await write(override, { server: { host: '0.0.0.0' } });
  await assert.rejects(loadConfig(root), /127.0.0.1/);
});
