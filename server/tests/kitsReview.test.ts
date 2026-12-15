import assert from 'node:assert/strict';
import test from 'node:test';

import { collectionsForSkill, matchesCollection } from '../../shared/collections/catalog.js';
import { normalizeSearch } from '../../shared/search.js';
import { scanGlobalLibrary } from '../scanners/globalLibraryScanner.js';
import { scanKits } from '../scanners/kitsScanner.js';
import { makeFixture } from './fixtures.js';

test('SKILLS.md library declarations link skills by exact name and verify their availability', async t => {
  const { config, at, write } = await makeFixture(t);
  const names = ['api-and-interface-design', 'database-schema-designer', 'security-and-hardening'];
  await write(at('agents', 'skills', names[0], 'SKILL.md'), '# API');
  await write(at('kits', 'development', 'first-api', 'SKILLS.md'), [
    '# Первая операция API',
    'В общей библиотеке доступны `api-and-interface-design`, `database-schema-designer` и `security-and-hardening`. Используй их по задаче.',
    'Для примера посмотри `unused`.',
    'В общей библиотеке доступен `API-AND-INTERFACE-DESIGN`.',
    'В общей библиотеке доступен `sk-masked-value`.',
    '```md',
    'В общей библиотеке доступны `example` и `other`.',
    '```',
  ].join('\r\n'));
  const library = await scanGlobalLibrary(config);
  const { kits, warnings } = await scanKits(config.paths.kitsDir, library.skills);
  assert.deepEqual(warnings, []);
  const [kit] = kits;
  assert.deepEqual(kit.skills.map(skill => skill.name), names);
  assert.ok(kit.skills.every(skill => skill.source === 'library-ref' && !skill.url && !skill.bundledFilePath));
  assert.deepEqual(kit.skills.map(skill => skill.isInstalledGlobally), [true, false, false]);
  assert.ok(matchesCollection('database schema', kit));
  assert.deepEqual(collectionsForSkill({ data: [], kits }, names[0]), [kit]);
  assert.deepEqual(collectionsForSkill({ data: [], kits }, 'design'), []);
});

test('explicit links and bundled instructions take priority over repeated library declarations', async t => {
  const { config, at, write } = await makeFixture(t);
  await write(at('kits', 'mixed', 'SKILLS.md'), [
    'В общей библиотеке доступны: `example`, `local` и `third`.',
    '| Навык | Ссылка | Для чего |',
    '|---|---|---|',
    '| `example` | [Источник](https://example.com/skill) | Ссылка |',
  ].join('\n'));
  await write(at('kits', 'mixed', 'skills', 'local', 'SKILL.md'), '# Local');
  const { kits: [kit] } = await scanKits(config.paths.kitsDir, []);
  assert.deepEqual(kit.skills.map(skill => [skill.name, skill.source]), [
    ['example', 'table-ref'], ['local', 'bundled'], ['third', 'library-ref'],
  ]);
  assert.ok(kit.skills.every(skill => !skill.isInstalledGlobally && !skill.installedInHarnesses.length));
});

test('3D site search understands Russian spelling and task aliases without inventing dependencies', async t => {
  const { config, at, write } = await makeFixture(t);
  await write(at('kits', 'interactive-scroll-site', 'SKILLS.md'), '# Scroll');
  const { kits } = await scanKits(config.paths.kitsDir, []);
  const [kit] = kits;
  for (const query of ['3Д сайт', '3D анимация', '3д-анимация', 'хочу сделать 3д сайт', 'Paragon', 'Парагон']) {
    assert.ok(matchesCollection(query, kit, 'design'), query);
  }
  assert.equal(matchesCollection('Paragon', kit, 'gamedev'), false);
  assert.equal(matchesCollection('Paragon', { ...kit, id: 'unrelated' }), false);
  assert.deepEqual(collectionsForSkill({ data: [], kits }, 'paragon'), []);
  assert.equal(normalizeSearch('3дня'), '3дня');
});
