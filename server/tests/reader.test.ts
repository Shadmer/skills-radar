import assert from 'node:assert/strict';
import { link, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { collectionPreview, matchesCollection } from '../../shared/collections/catalog.js';
import { collectionCommand, favoriteKey, libraryCards, parseFavorites, skillCommand, skillTitle } from '../../shared/library.js';
import { matches, matchesMcp, searchRank } from '../../shared/search.js';
import { skillSummary } from '../../shared/labels.js';
import { scanGlobalLibrary } from '../scanners/globalLibraryScanner.js';
import { scanKitSources } from '../scanners/kitsScanner.js';
import { guardFile } from '../security/pathGuard.js';
import { createRedactor } from '../security/redact.js';
import { getPlaybooks } from '../services/playbooksService.js';
import { createScanService } from '../services/scanService.js';
import { portablePath } from '../utils/fsSafe.js';
import { makeFixture } from './fixtures.js';

test('a command refers to the actual kit, includes adjacent metadata and never blindly copies a third-party prompt', async t => {
  const { config, at, write } = await makeFixture(t);
  const dir = at('agents', 'kits', 'web');
  await write(join(dir, 'KIT.md'), '# Моя сборка\n\nПолезное описание.\n\nВыполни пример {{ПУТЬ}}');
  await write(join(dir, 'SKILLS.md'), 'В общей библиотеке доступны `design`.');
  await write(join(dir, 'prompts', 'PROMPT-MAIN.md'), 'Скопируй пароль {{КЛЮЧ}}.');
  const { kits: [entry] } = await scanKitSources(config, []);
  const command = collectionCommand(entry);
  assert.ok(command.startsWith('Сценарий web. Прочитай '));
  assert.ok(command.includes(portablePath(join(dir, 'KIT.md'))));
  assert.ok(command.includes('соседний SKILLS.md'));
  assert.doesNotMatch(command, /пример|\{\{|пароль|КЛЮЧ/);
  assert.equal(collectionPreview(entry).title, 'Моя сборка');
  assert.equal(collectionCommand({ ...entry, entryPath: 'unsafe\ncommand' }), '');
  assert.equal(favoriteKey(entry), favoriteKey({ ...entry, title: 'Новое название' }));
});

test('task search accepts Russian game forms and transliterated engines while matching every term', () => {
  for (const query of ['игра', 'игры', 'игру', 'геймдев', 'game']) {
    assert.ok(matches(query, 'Собрать игру для браузера'));
    assert.ok(matches(query, 'Игровой сценарий'));
    assert.ok(matches(query, 'game-development'));
    assert.ok(!matches(query, 'Проверить интеграцию и миграции'));
  }
  assert.ok(matches('игра 2д годот', 'Игра на Godot в 2D'));
  assert.ok(matches('юнити', 'Unity'));
  assert.ok(matches('мсп', 'mcp-builder'));
  assert.ok(!matches('игра 3д годот', 'Игра на Godot в 2D'));
  assert.ok(!matches('игра', 'Миграция игреков'));
});

test('searching for MCP includes named servers even when their summaries do not mention the protocol', () => {
  for (const prefix of ['MCP', 'мсп', 'МЦП', 'сервер']) {
    assert.ok(matchesMcp(prefix + ' context7', 'context7', 'Документация'));
    assert.ok(!matchesMcp(prefix + ' figcraft', 'context7', 'Документация'));
  }
  assert.equal(searchRank('мсп context7', 'MCP context7'), 0);
  assert.ok(matches('rust', 'Игра на Rust + Bevy'));
  assert.ok(!matches('rust', 'trust boundary'));
});

test('paths under the home directory are reusable across machines and paths under similar roots remain absolute', () => {
  assert.equal(portablePath(join(homedir(), '.agents', 'kits', 'web', 'KIT.md')), '~/.agents/kits/web/KIT.md');
  assert.ok(!portablePath(join(homedir() + '-elsewhere', 'KIT.md')).startsWith('~'));
});

test('the card for a legacy managed kit keeps its source, declared skills, reminders and examples', async t => {
  const { at, config, write } = await makeFixture(t);
  const root = at('agents', 'kits', 'historic');
  const source = [
    '---', 'managed-by: skills-radar', 'schema: 1', 'mode: project',
    'project-rule: Legacy rule', 'migrated-category: gamedev', 'prompts:',
    '  - file: prompts/PROMPT-MAIN.md', '    title: Example', '---',
    '# Original', '', 'A project', '', '<!-- skills-radar:auto -->',
  ].join('\n');
  await write(join(root, 'KIT.md'), source);
  await write(join(root, 'SKILLS.md'), 'В общей библиотеке доступны `local`.');
  await write(join(root, 'prompts', 'PROMPT-MAIN.md'), 'Example {{target}}');
  const { kits: [item] } = await scanKitSources(config, []);
  assert.equal(item.title, 'Original');
  assert.equal(item.projectRule, 'Legacy rule');
  assert.equal(item.skills[0].name, 'local');
  assert.equal(item.promptEntries?.[0].text, 'Example {{target}}');
  assert.ok(matchesCollection('игры', item));
  assert.doesNotMatch(collectionCommand(item), /Legacy|target|project/);
  assert.equal(await readFile(join(root, 'KIT.md'), 'utf8'), source);
});

test('an archive and a personal kit with the same slug get different commands and favorite keys', async t => {
  const { config, at, write } = await makeFixture(t);
  await write(at('agents', 'kits', 'web', 'kit.md'), '# Personal');
  await write(at('kits', 'web', 'README.md'), '# Archive');
  const { kits } = await scanKitSources(config, []);
  assert.ok(kits[0].entryPath?.endsWith('/kit.md'));
  await guardFile(config, kits[0].docs[0].path);
  assert.notEqual(favoriteKey(kits[0]), favoriteKey(kits[1]));
  assert.match(collectionCommand(kits[1]), /README\.md/);
  assert.doesNotMatch(collectionCommand(kits[0]), /SKILLS/);
});

test('a mixed-case kit marker allows its reference only while the marker is a single regular file', async t => {
  const { config, at, write } = await makeFixture(t);
  const marker = at('agents', 'kits', 'web', 'Kit.MD');
  const reference = at('agents', 'kits', 'web', 'references', 'guide.md');
  await write(marker, '# Personal');
  await write(reference, '# Guide');
  assert.equal((await guardFile(config, reference)).canonical, reference);
  await link(marker, at('other.md'));
  await assert.rejects(guardFile(config, reference), { code: 'PATH_NOT_ALLOWED' });
});

test('favorite preferences handle unknown storage, repeated keys and multiple types without executing stored data', () => {
  assert.deepEqual(parseFavorites(null), []);
  assert.deepEqual(parseFavorites('{bad'), []);
  assert.deepEqual(parseFavorites('{}'), []);
  assert.deepEqual(parseFavorites(JSON.stringify([
    'kit:personal:web', 5, 'skill:web', 'unknown:data', 'skill:web', {}, 'playbook:web', 'kit:' + 'a'.repeat(1024),
  ])), ['kit:personal:web', 'skill:web', 'playbook:web']);
});

test('source labels describe skills, stable commands always use technical names', async t => {
  const { at, config, write } = await makeFixture(t);
  const root = at('agents', 'skills', 'design', 'example');
  await write(join(root, 'SKILL.md'), '---\nname: build-demo\ndescription: Long description\n---\n# Ignored');
  await write(join(root, 'agents', 'openai.yaml'),
    'interface:\n  display_name: Демо\n  short_description: Проверить страницу\n  default_prompt: do-not-copy\n');
  const library = await scanGlobalLibrary(config);
  const [skill] = library.skills;
  assert.equal(skillTitle(skill), 'Демо');
  assert.equal(skillSummary(skill), 'Проверить страницу');
  assert.equal(skillCommand(skill), '$build-demo');
  assert.doesNotMatch(JSON.stringify(skill), /do-not-copy/);
  const [card] = libraryCards(library, null);
  assert.equal(card.title, skillTitle(skill));
  assert.equal(card.command, '$build-demo');
});

test('duplicate skill names keep separate favorites and unambiguous calls without choosing an arbitrary copy', async t => {
  const { config, at, write } = await makeFixture(t);
  for (const folder of ['design', 'review']) {
    await write(at('agents', 'skills', folder, 'card', 'SKILL.md'), '---\nname: card\ndescription: Check\n---');
  }
  const library = await scanGlobalLibrary(config);
  const [first, second] = libraryCards(library, null);
  assert.notEqual(first.key, second.key);
  assert.notEqual(first.title, second.title);
  assert.match(first.command, /design\/card\/SKILL\.md/);
  assert.match(second.command, /review\/card\/SKILL\.md/);
  assert.equal(first.key, libraryCards(await scanGlobalLibrary(config), null)[0].key);
  assert.ok(library.warnings.some(w => w.source === 'global-library'));
});

test('a broken or linked interface label never hides the original SKILL.md', async t => {
  const { at, config, write } = await makeFixture(t);
  const root = at('agents', 'skills', 'sample');
  await write(join(root, 'SKILL.md'), '---\nname: sample\ndescription: Source description\n---');
  await write(join(root, 'agents', 'openai.yaml'), 'interface: [');
  const other = at('agents', 'skills', 'second');
  await write(join(other, 'SKILL.md'), '# Another');
  await write(join(other, 'agents', 'other.txt'), 'interface:\n  display_name: linked');
  await link(join(other, 'agents', 'other.txt'), join(other, 'agents', 'openai.yaml'));
  const library = await scanGlobalLibrary(config);
  assert.deepEqual(library.skills.map(skillTitle), ['sample', 'second']);
  assert.equal(skillSummary(library.skills[0]), 'Source description');
  assert.ok(library.warnings.some(w => w.source === 'global-library'));
});

test('legacy records retain readable steps and project bindings while ambiguous entries are excluded', async t => {
  const { config, write } = await makeFixture(t);
  const base = { id: 'legacy', title: 'Old', summary: 'Overview', category: 'work', skills: [], mcps: [],
    steps: ['Start'], promptTemplate: '{{name}}', updatedBy: 'agent', updatedAt: '', opaque: 'not-for-api' };
  const duplicate = { ...base, id: 'dup' };
  const binding = { id: 'bind', kind: 'playbook', targetId: 'legacy', projectId: 'sample', condition: 'when requested', instructions: '' };
  await write(config.paths.playbooksFile, { playbooks: [base, duplicate, duplicate, {}], radarBindings: [binding] });
  const scan = await createScanService(config, createRedactor(config.security)).getScan();
  const result = await getPlaybooks(config, scan);
  assert.deepEqual(result.data.map(d => d.id), ['legacy']);
  assert.equal(result.data[0].steps[0], 'Start');
  assert.deepEqual(result.bindings, [binding]);
  assert.match(collectionCommand(result.data[0]), /legacy.*playbooks\.json/);
  assert.doesNotMatch(JSON.stringify(result), /not-for-api/);
  assert.ok(result.warnings.some(w => w.source === 'playbooks'));
});
