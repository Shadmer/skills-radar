import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import test, { type TestContext } from 'node:test';

import { makeFixture } from './fixtures.js';

const cli = fileURLToPath(new URL('../cli.js', import.meta.url));

async function setup(t: TestContext) {
  const { config, root, at, write } = await makeFixture(t);
  await write(at('radar.config.json'), { ...config });
  await write(at('agents', 'skills', 'design', 'scene', 'SKILL.md'), '---\nname: scene\ndescription: Scene builder\n---');
  await write(at('agents', 'skills', 'design', 'scene', 'agents', 'openai.yaml'),
    'interface:\n  display_name: Сделать сцену\n  short_description: Разобрать кадр\n  default_prompt: sensitive-value');
  await write(at('agents', 'kits', 'demo', 'KIT.md'), '# Тестовый проект\n\nРазработать 3D-сайт.\n\n{{ОСТАТОК}}');
  await write(at('agents', 'kits', 'demo', 'SKILLS.md'), 'В общей библиотеке доступны `scene`.');
  await write(at('agents', 'catalog-notes.json'), { private: 'opaque-notes' });
  await write(at('codex', 'config.toml'), [
    '[mcp_servers.office]', 'command = "private-tool"', 'args = ["hidden-value"]',
    '[mcp_servers.office.env]', 'API_KEY = "private-key"',
  ].join('\n'));
  await write(at('gemini', 'builtin', 'native', 'SKILL.md'), '# System');
  await write(at('projects', 'example', 'AGENTS.md'), '# Project');

  function run(...args: string[]) {
    const result = spawnSync(process.execPath, [cli, '--config-dir', root, ...args], { cwd: at('projects'), encoding: 'utf8' });
    assert.ifError(result.error);
    assert.doesNotMatch(result.stdout + result.stderr, /opaque-notes|sensitive-value|private-tool|private-key|hidden-value/);
    return result;
  }
  function json(...args: string[]) {
    const result = run(...args, '--json');
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(result.stderr, '');
    return JSON.parse(result.stdout);
  }
  return { root, run, json, at, write };
}

test('standalone CLI uses the chosen config directory, no HTTP server and no catalog or preferences writes', async t => {
  const { root, json, at } = await setup(t);
  const files = await readdir(root, { recursive: true });
  const result = json('summary');
  assert.deepEqual(result.counts, { skills: 1, scenarios: 1, plugins: 0, mcp: 1, hooks: 0, projects: 1 });
  assert.equal(json('skills', '--builtin').results.length, 2);
  assert.deepEqual(await readdir(root, { recursive: true }), files);
  assert.equal(await readFile(at('agents', 'catalog-notes.json'), 'utf8'), '{"private":"opaque-notes"}');
});

test('CLI searches across Russian aliases and exact source labels, with copy-ready commands', async t => {
  const { json, run } = await setup(t);
  const item = json('search', '3д', 'сайт').results[0];
  assert.equal(item.name, 'demo');
  assert.match(item.command, /Сценарий demo.*kits\/demo\/KIT\.md.*SKILLS\.md/);
  assert.equal(json('show', 'scene').results[0].command, '$scene');
  assert.equal(json('skills', 'сцену').results[0].title, 'Сделать сцену');
  assert.deepEqual(json('show', 'kit:personal:demo').results[0].skills, ['scene']);
  assert.doesNotMatch(run('show', 'demo').stdout, /ОСТАТОК/);
});

test('CLI lists metadata scenarios once with short commands, references and the old kits alias', async t => {
  const { json, at, write } = await setup(t);
  await write(at('agents', 'skills', 'demo', 'SKILL.md'), [
    '---', 'name: demo', 'description: Проверить страницу.', 'metadata:', '  radar-type: scenario',
    '  radar-skills: "scene, layout"', '---', 'private-key',
  ].join('\n'));
  const scenarios = json('scenarios').results;
  assert.equal(scenarios.length, 1);
  assert.deepEqual(scenarios, json('kits').results);
  assert.deepEqual(scenarios, json('search', 'сценарий', 'layout').results);
  assert.deepEqual(scenarios, json('show', '$demo').results);
  assert.equal(scenarios[0].group, 'scenarios');
  assert.equal(scenarios[0].id, 'skill:demo');
  assert.equal(scenarios[0].command, '$demo');
  assert.deepEqual(scenarios[0].skills, ['scene', 'layout']);
  assert.equal(json('skills').results.length, 1);
  assert.equal(json('summary').counts.scenarios, 1);
});

test('CLI show presents the mode, category, use case and ordered steps when provided', async t => {
  const { json, run, at, write } = await setup(t);
  await write(at('agents', 'skills', 'one-off', 'SKILL.md'), [
    '---', 'metadata:', '  radar-type: scenario', '  radar-mode: task', '  radar-category: Проверка качества',
    '  radar-when: Перед выпуском', '  radar-steps: Сравнить изменения | Пройти по шагам',
    '  unrecognized: private-key', '---', 'sensitive-value',
  ].join('\n'));
  const [item] = json('show', 'one-off').results;
  assert.equal(item.scenarioMode, 'task');
  assert.equal(item.category, 'Проверка качества');
  assert.equal(item.scenarioWhen, 'Перед выпуском');
  assert.deepEqual(item.scenarioSteps, ['Сравнить изменения', 'Пройти по шагам']);
  assert.deepEqual(json('search', 'разовая', 'выпуском', 'изменения').results, [item]);
  const show = run('show', 'one-off');
  assert.equal(show.status, 0);
  assert.match(show.stdout, /Проверка качества · Разовая задача/);
  assert.match(show.stdout, /Когда использовать · Перед выпуском/);
  assert.match(show.stdout, /1\. Сравнить изменения\s+2\. Пройти по шагам/);
  assert.match(show.stdout, /\$one-off/);
});

test('CLI prints MCP and project names without source commands, config data or absolute project paths', async t => {
  const { json, at } = await setup(t);
  const mcp = json('mcp').results[0];
  assert.equal(mcp.name, 'office');
  assert.equal(mcp.command, undefined);
  const project = json('projects').results[0];
  assert.equal(project.name, 'example');
  assert.ok(!JSON.stringify(project).includes(JSON.stringify(at('projects')).slice(1, -1)));
});

test('CLI reports explicit plugin settings independently of cached files and MCP connections', async t => {
  const { json, run, at, write } = await setup(t);
  await write(at('codex', 'config.toml'), [
    '[plugins."configured@store"]', 'enabled = true',
    '[plugins."off@store"]', 'enabled = false',
  ].join('\n'));
  for (const slug of ['cached', 'off']) {
    await write(at('codex', 'plugins', 'cache', 'store', slug, '1', '.codex-plugin', 'plugin.json'), { enabled: true });
  }
  await write(at('gemini', 'config', 'plugins', 'maps', 'plugin.json'), { name: 'Maps' });
  await write(at('gemini', 'config', 'plugins', 'maps', 'mcp_config.json'), { mcpServers: { terrain: { enabled: true } } });
  await write(at('gemini', 'config', 'plugins', 'photos', 'plugin.json'), { enabled: true });

  const rows: { name: string; summary: string }[] = json('plugins').results;
  assert.deepEqual(Object.fromEntries(rows.map(row => [row.name, row.summary.split(' · ')[1]])), {
    cached: 'Статус неизвестен', off: 'Выключен', configured: 'Включён в настройках',
    maps: 'Статус неизвестен', photos: 'Включён в настройках',
  });
  assert.match(run('show', 'cached').stdout, /кэше Codex/);
  assert.match(run('show', 'configured').stdout, /config\.toml.*недоступен/);
  assert.match(run('show', 'maps').stdout, /plugin\.json.*Antigravity/);
});

test('CLI searches MCP servers by type in Russian and English without looking at raw commands', async t => {
  const { json, run } = await setup(t);
  assert.equal(json('search', 'мсп').results[0].name, 'office');
  assert.equal(json('search', 'MCP', 'office').results[0].group, 'mcp');
  assert.equal(run('search', 'MCP', 'private-tool').status, 1);
});

test('show identifies each duplicate by the ID returned by a group search', async t => {
  const { run, json, at, write } = await setup(t);
  await write(at('agents', 'skills', 'other', 'scene', 'SKILL.md'), '---\nname: scene\n---');
  const matches = json('skills', 'scene').results;
  assert.equal(matches.length, 2);
  assert.notEqual(matches[0].id, matches[1].id);
  assert.equal(run('show', 'scene').status, 1);
  for (const match of matches) assert.equal(json('show', match.id).results[0].command, match.command);
});

test('CLI filters scenarios by mode, excluding unmarked kits and preserving text queries', async t => {
  const { run, json, at, write } = await setup(t);
  for (const mode of ['setup', 'task']) {
    await write(at('agents', 'skills', mode, 'SKILL.md'), [
      '---', 'name: ' + mode, 'description: Фронтенд', 'metadata:', '  radar-type: scenario',
      '  radar-mode: ' + mode, '---',
    ].join('\n'));
  }
  assert.equal(json('scenarios').results.length, 3);
  assert.equal(json('scenarios', '--mode', 'setup').results.length, 1);
  assert.equal(json('scenarios', '--mode', 'setup').results[0].name, 'setup');
  assert.equal(json('scenarios', 'фронтенд', '--mode=task').results[0].name, 'task');
  assert.equal(run('scenarios', 'setup', '--mode', 'task').status, 1);
  assert.equal(run('scenarios', '--mode', 'other').status, 2);
  assert.equal(run('skills', '--mode', 'task').status, 2);
});

test('CLI distinguishes invalid options, an empty result and an ambiguous exact match', async t => {
  const { run, at, write } = await setup(t);
  const invalid = run('show', '--json');
  assert.equal(invalid.status, 2);
  assert.ok(JSON.parse(invalid.stdout).error);
  assert.equal(run('--unknown').status, 2);
  const empty = run('search', 'nothing-matches', '--json');
  assert.equal(empty.status, 1);
  assert.deepEqual(JSON.parse(empty.stdout).results, []);
  await write(at('agents', 'skills', 'demo', 'SKILL.md'), '# demo');
  const ambiguous = run('show', 'demo', '--json');
  assert.equal(ambiguous.status, 1);
  assert.match(JSON.parse(ambiguous.stdout).error, /kit:personal:demo/);
});

test('CLI strips terminal control sequences and reports parse failures without echoing private config', async t => {
  const { run, at, write } = await setup(t);
  await write(at('agents', 'kits', 'demo', 'KIT.md'), '# Title\x1b[2J\n\nExample\u202eabc');
  const output = run('kits');
  assert.equal(output.status, 0);
  assert.doesNotMatch(output.stdout, /[\x1b\u202e]/);
  await write(at('radar.local.json'), '{"private-key":');
  assert.equal(run('summary', '--json').status, 1);
  assert.equal(run('--version').status, 0);
});
