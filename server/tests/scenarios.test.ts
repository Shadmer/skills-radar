import assert from 'node:assert/strict';
import { link, readdir, readFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { legacyCollections, libraryCards, matchesSkill, migrateFavorites, skillCommand } from '../../shared/library.js';
import { inspectCatalog } from '../cli/catalog.js';
import { scanGlobalLibrary } from '../scanners/globalLibraryScanner.js';
import { guardFile, isAllowedPath } from '../security/pathGuard.js';
import { createRedactor } from '../security/redact.js';
import { createLibrariesService, libraryPreview } from '../services/librariesService.js';
import { createNotesService } from '../services/notesService.js';
import { getPlaybooks } from '../services/playbooksService.js';
import { createScanService } from '../services/scanService.js';
import { buildSummary } from '../services/summaryService.js';
import { createSystemOpenService } from '../services/systemOpen.js';
import { skillMetadata } from '../utils/frontmatter.js';
import { makeFixture } from './fixtures.js';

const source = [
  '---', 'name: tour', 'description: Создать 3D-сайт для выставки.', 'metadata:',
  '  radar-type: scenario', '  radar-skills: "scene, layout, SCENE, tour, ../../private, sk-mask-me, render now"',
  '  ignored: private-metadata', '---', '# Action', '[Read](other.md)',
].join('\n');

test('only the nested metadata marker makes a skill a scenario, references must be names', () => {
  assert.deepEqual(skillMetadata(source, 'fallback'), {
    name: 'tour', description: 'Создать 3D-сайт для выставки.', isScenario: true, skillRefs: ['scene', 'layout'],
  });
  for (const header of ['radar-type: scenario', 'metadata: scenario', 'metadata: {radar-type: [scenario]}',
    'metadata: {radar-skills: tour}', 'description: scenario']) {
    const skill = skillMetadata('---\n' + header + '\n---\nmetadata: {radar-type: scenario}', 'scenario');
    assert.equal(skill.isScenario, undefined);
    assert.equal(skill.skillRefs, undefined);
  }
  const nonString = skillMetadata('---\nmetadata: {radar-type: scenario, radar-skills: [a, b]}\n---', 'test');
  assert.equal(nonString.isScenario, true);
  assert.deepEqual(nonString.skillRefs, []);
});

test('references keep first spelling and distinguish qualified plugin names from plain names', () => {
  const contents = [
    '---', 'name: tour', 'metadata:', '  radar-type: scenario',
    '  radar-skills: "paint, Paint, demo:paint, DEMO:Paint, Ink, ink, TOUR"', '---',
  ].join('\n');
  assert.deepEqual(skillMetadata(contents, 'fallback').skillRefs, ['paint', 'demo:paint', 'Ink']);
});

test('an absent library and a fresh SKILL.md without Radar files both stay untouched', async t => {
  const { config, root, at, write } = await makeFixture(t);
  const dir = at('fresh', '.agents');
  Object.assign(config.paths, {
    globalAgentsDir: dir, playbooksFile: join(dir, 'playbooks.json'), catalogNotesFile: join(dir, 'catalog-notes.json'),
    kitsDir: join(dir, 'kits-archive'), pluginsWorkshopDir: join(dir, 'plugins-workshop'),
    accountReleasesFile: join(dir, 'plugins-workshop', 'account-releases.json'),
  });
  config.projects.roots = [];
  const before = await readdir(root, { recursive: true });
  const libraries = createLibrariesService(config, createRedactor(config.security), createNotesService(config));
  const { scan } = await libraries.context('default');
  const snapshot = await scan.getScan();
  assert.deepEqual(snapshot.skills, []);
  assert.deepEqual(snapshot.warnings, []);
  assert.deepEqual((await getPlaybooks(config, snapshot)).kits, []);
  const summary = await inspectCatalog(config, 'summary', '', false);
  assert.equal(summary.counts.scenarios, 0);
  assert.deepEqual(summary.warnings, []);
  assert.deepEqual(await readdir(root, { recursive: true }), before);
  const entry = join(dir, 'skills', 'tour', 'SKILL.md');
  await write(entry, source);
  const added = await readdir(root, { recursive: true });
  const [skill] = (await scan.getScan({ refresh: true })).skills;
  assert.equal(skillCommand(skill), '$tour');
  assert.equal(skill.isScenario, true);
  assert.equal(skill.category, null);
  assert.deepEqual(skill.relatedFiles, []);
  assert.deepEqual(await readdir(root, { recursive: true }), added);
  assert.equal(await readFile(entry, 'utf8'), source);
});

test('the card uses source labels and allows search by task, command, dependency and reference name', async t => {
  const { config, at, write } = await makeFixture(t);
  const dir = at('agents', 'skills', 'design', 'tour');
  await write(join(dir, 'SKILL.md'), source);
  await write(join(dir, 'agents', 'openai.yaml'),
    'interface:\n  display_name: Парагон\n  short_description: Сделать сцену\n  default_prompt: private-prompt');
  await write(join(dir, 'references', 'orbit.md'), 'private-body');
  await write(at('agents', 'skills', 'scenarios', 'plain', 'SKILL.md'), '# Scenario');
  await write(at('agents', 'skills', 'scenarios', 'plain', 'references', 'plain.md'), '# Unrelated');
  const scan = await scanGlobalLibrary(config);
  const [card, plain] = libraryCards(scan, null);
  assert.equal(card.title, 'Парагон');
  assert.equal(card.summary, 'Сделать сцену');
  assert.equal(card.command, '$tour');
  assert.equal(card.key, 'skill:tour');
  assert.equal(scan.skills[1].relatedFiles, undefined);
  assert.equal(plain.key, 'skill:plain');
  assert.doesNotMatch(JSON.stringify(scan), /private-/);
  for (const q of ['хочу создать 3д сайт', 'сценарий paragon', '$tour', 'orbit', 'layout', 'дизайн']) {
    assert.ok(matchesSkill(q, scan.skills[0]), q);
  }
  assert.ok(!matchesSkill('private-body', scan.skills[0]));
});

test('reference previews are limited to regular Markdown in references for both library types', async t => {
  const { config, at, write } = await makeFixture(t);
  const library = at('team');
  const dir = join(library, 'skills', 'tour');
  const refs = join(dir, 'references');
  const valid = join(refs, 'prompts', 'tour.MD');
  const unrelated = join(dir, 'other.md');
  config.libraries = [{ id: 'team', label: 'Team', path: library }];
  config.security.maxFileBytes = 512;
  await write(join(dir, 'SKILL.md'), source);
  for (const path of [valid, unrelated, join(refs, 'private.txt'), join(refs, '.private.md'),
    join(refs, 'tools', 'notes.md'), join(refs, 'nested', 'a', 'b', 'c.md')]) await write(path, '# Reference');
  await write(join(refs, 'large.md'), 'a'.repeat(513));
  await link(unrelated, join(refs, 'hard.md'));
  await symlink(dir, join(refs, 'cycle'), process.platform === 'win32' ? 'junction' : 'dir');
  const service = createLibrariesService(config, createRedactor(config.security), createNotesService(config));
  const context = await service.context('team');
  const [skill] = (await context.scan.getScan()).skills;
  assert.deepEqual(skill.relatedFiles, [{ name: 'prompts/tour.MD', path: valid }]);
  const preview = await libraryPreview(context);
  await guardFile(config, valid, preview);
  await assert.rejects(guardFile(config, unrelated, preview), { code: 'PATH_NOT_ALLOWED' });
  await assert.rejects(guardFile(config, valid), { code: 'PATH_NOT_ALLOWED' });
  const primary = { ...config, paths: { ...config.paths, globalAgentsDir: library } };
  assert.deepEqual((await scanGlobalLibrary(primary)).skills[0].relatedFiles, skill.relatedFiles);
  await link(valid, at('other.md'));
  await assert.rejects(guardFile(config, valid, preview), { code: 'PATH_NOT_ALLOWED' });
  await assert.rejects(guardFile(primary, valid), { code: 'PATH_NOT_ALLOWED' });
  const opener = createSystemOpenService(async () => assert.fail('must not open linked references'));
  await assert.rejects(opener.open({ mode: 'file', path: valid }, primary), { code: 'PATH_NOT_ALLOWED' });
});

test('direct Markdown links and native open cannot bypass the scanner exclusions in references', async t => {
  const { config, at, write } = await makeFixture(t);
  const dir = at('agents', 'skills', 'design', 'tour');
  const root = join(dir, 'references');
  const denied = ['tools/notes.md', 'ignored/guide.md', '.hidden/guide.md', 'a/b/c/guide.md', 'sample.txt'];
  config.projects.excludePaths.push(join(root, 'ignored'));
  await write(join(dir, 'SKILL.md'), source + '\n[Skip](references/tools/notes.md)');
  for (const path of [...denied, 'a/b/guide.md']) await write(join(root, path), '# Reference');
  const valid = join(root, 'a', 'b', 'guide.md');
  const [skill] = (await scanGlobalLibrary(config)).skills;
  assert.deepEqual(skill.relatedFiles, [{ name: 'a/b/guide.md', path: valid }]);
  const opener = createSystemOpenService(async () => undefined);
  await guardFile(config, valid);
  await opener.open({ mode: 'file', path: valid }, config);
  for (const relative of denied) {
    const path = join(root, relative);
    assert.equal(isAllowedPath(config, path), false, path);
    await assert.rejects(guardFile(config, path), { code: 'PATH_NOT_ALLOWED' });
    for (const mode of ['file', 'reveal'] as const) {
      await assert.rejects(opener.open({ mode, path }, config), { code: 'PATH_NOT_ALLOWED' });
    }
  }
  await assert.rejects(opener.open({ mode: 'reveal', path: join(root, 'tools') }, config), { code: 'PATH_NOT_ALLOWED' });
});

test('one personal KIT is superseded by a global scenario while archives and ambiguous favorites stay independent', async t => {
  const { config, at, write } = await makeFixture(t);
  await write(at('agents', 'skills', 'tour', 'SKILL.md'), source);
  await write(at('agents', 'kits', 'tour', 'KIT.md'), '# Former personal kit');
  await write(at('kits', 'tour', 'README.md'), '# Unrelated archive');
  const redactor = createRedactor(config.security);
  const scan = createScanService(config, redactor);
  const snapshot = await scan.getScan();
  const books = await getPlaybooks(config, snapshot);
  assert.equal(books.kits.length, 2);
  assert.deepEqual(libraryCards(snapshot, books).map(card => card.key), ['kit:tour', 'skill:tour']);
  const old = ['kit:tour', 'kit:personal:tour', 'skill:tour', 'kit:personal:unknown', 'playbook:tour'];
  assert.deepEqual(migrateFavorites(old, snapshot.skills), ['kit:tour', 'skill:tour', 'kit:personal:unknown', 'playbook:tour']);
  const summary = await buildSummary(config, scan, redactor, {
    includeNotes: false, includeProjects: false, includePlaybooks: true,
  });
  assert.doesNotMatch(summary.content, /Former personal kit/);
  assert.match(summary.content, /## Сценарии/);
  assert.match(summary.content, /Unrelated archive/);
  await write(at('agents', 'skills', 'other', 'tour', 'SKILL.md'), source);
  const ambiguous = await scan.getScan({ refresh: true });
  assert.deepEqual(migrateFavorites(old, ambiguous.skills), old);
  assert.equal(legacyCollections(ambiguous, books).length, 2);
});
