import assert from 'node:assert/strict';
import { link, symlink, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { collectionPreview, matchesCollection } from '../../shared/collections/catalog.js';
import { scanKitSources } from '../scanners/kitsScanner.js';
import { guardFile } from '../security/pathGuard.js';
import { createRedactor } from '../security/redact.js';
import { viewFile } from '../services/fileService.js';
import { makeFixture } from './fixtures.js';

test('personal and archived kits with the same slug keep distinct identities and source files', async t => {
  const { config, at, write } = await makeFixture(t);
  const slug = 'interactive-scroll-site';
  const kit = at('agents', 'kits', slug);
  await write(at('kits', slug, 'SKILLS.md'), '# Archive');
  assert.deepEqual((await scanKitSources(config, [])).warnings, []);
  await write(join(kit, 'KIT.md'), '# Мой проект\n\nЗадача для сайта.');
  await write(join(kit, 'README.md'), '# Подробнее');
  await write(join(kit, 'SKILLS.md'), [
    '| Навык | Ссылка | Описание |', '| --- | --- | --- |',
    '| `orbit` | [Источник](https://example.invalid/skill) | Орбита |',
  ].join('\n'));
  await write(join(kit, 'prompts', 'PROMPT-ORBIT.txt'), 'Орбита');
  await write(join(kit, 'PROMPT-START.md'), 'Старт');
  await write(join(kit, 'references', 'Памятка.png'), 'Image');

  const { kits, warnings } = await scanKitSources(config, []);
  assert.deepEqual(warnings, []);
  assert.deepEqual(kits.map(item => [item.id, item.origin]), [['personal:' + slug, 'personal'], [slug, 'archive']]);
  const [personal, archive] = kits;
  assert.deepEqual(collectionPreview(personal), { title: 'Мой проект', summary: 'Задача для сайта.' });
  assert.equal(collectionPreview(archive).title, 'Archive');
  for (const q of ['Парагон', 'Paragon', '3д сайт', '3D анимация']) assert.ok(matchesCollection(q, personal, 'design'));
  assert.deepEqual(personal.skills.map(skill => [skill.name, skill.isInstalledGlobally]), [['orbit', false]]);
  assert.deepEqual(personal.prompts.map(file => file.name), ['PROMPT-START.md', 'PROMPT-ORBIT.txt']);
  assert.deepEqual(personal.assets.map(file => file.name), ['Памятка.png']);
  const redactor = createRedactor(config.security);
  for (const file of [...personal.prompts, ...personal.docs]) {
    assert.equal((await viewFile(config, redactor, file.path)).sizeBytes, file.sizeBytes);
  }
  const other = await scanKitSources({ ...config, activeLibraryId: 'other' }, []);
  assert.deepEqual(other.kits, [archive]);
  await assert.rejects(guardFile(config, personal.prompts[0].path, { root: at('other'), documents: new Set() }),
    { code: 'PATH_NOT_ALLOWED' });
});

test('personal kit previews only accept declared file layouts while a regular KIT.md exists', async t => {
  const { config, at, write } = await makeFixture(t);
  const root = at('agents', 'kits');
  const marker = join(root, 'demo', 'KIT.md');
  const prompt = join(root, 'demo', 'prompts', 'PROMPT-OK.md');
  await write(marker, '# Demo');
  await write(prompt, 'OK');
  const reference = join(root, 'demo', 'references', 'guide.md');
  await write(reference, 'Материал');
  await guardFile(config, reference);
  for (const relative of [
    'demo/config.toml', 'demo/PROMPT-X.json', 'demo/private.md', 'demo/prompts/SKILLS.md',
    'demo/prompts/nested/PROMPT-OK.md', 'demo/references/sub/guide.md', 'demo/references/config.json', 'demo/references/.private.md', 'demo/references/screenshot.png',
    'demo/skills/sample/SKILL.md', '.git/KIT.md', 'node_modules/KIT.md', 'other/SKILLS.md',
  ]) {
    const path = join(root, relative);
    await write(path, 'Other file');
    await assert.rejects(guardFile(config, path), { code: 'PATH_NOT_ALLOWED' });
  }
  const { kits } = await scanKitSources(config, []);
  assert.deepEqual(kits.map(item => item.id), ['personal:demo']);
  assert.deepEqual(kits[0].docs.map(file => file.path), [marker, reference]);
  assert.deepEqual(kits[0].prompts.map(file => file.path), [prompt]);
  await unlink(marker);
  await assert.rejects(guardFile(config, reference), { code: 'PATH_NOT_ALLOWED' });
  await assert.rejects(guardFile(config, prompt), { code: 'PATH_NOT_ALLOWED' });
  assert.deepEqual((await scanKitSources(config, [])).kits, []);
});

test('personal kits reject linked folders even if their targets are otherwise readable', async t => {
  const { config, at, write } = await makeFixture(t);
  const root = at('agents', 'kits');
  await write(join(root, 'demo', 'KIT.md'), '# Demo');
  await write(at('kits', 'archive', 'KIT.md'), '# Archive');
  await write(at('kits', 'archive', 'PROMPT-ARCHIVE.md'), 'Archive prompt');
  for (const folder of [join(root, 'linked'), join(root, 'demo', 'prompts')]) {
    await symlink(at('kits', 'archive'), folder, process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(guardFile(config, join(folder, 'PROMPT-ARCHIVE.md')), { code: 'PATH_NOT_ALLOWED' });
  }
  const { kits } = await scanKitSources(config, []);
  assert.deepEqual(kits.map(item => item.id), ['personal:demo', 'archive']);
  assert.deepEqual(kits[0].prompts, []);
});

test('personal kit previews and discovery skip hardlinked documents and markers', async t => {
  const { config, at, write } = await makeFixture(t);
  const kit = at('agents', 'kits', 'demo');
  const original = at('unrelated.txt');
  const marker = join(kit, 'KIT.md');
  const prompt = join(kit, 'PROMPT-MAIN.txt');
  await write(original, 'Unrelated');
  await write(marker, '# Demo');
  await link(original, prompt);
  await assert.rejects(guardFile(config, prompt), { code: 'PATH_NOT_ALLOWED' });
  assert.deepEqual((await scanKitSources(config, [])).kits[0].prompts, []);
  await link(marker, at('alias.md'));
  await assert.rejects(guardFile(config, marker), { code: 'PATH_NOT_ALLOWED' });
  assert.deepEqual((await scanKitSources(config, [])).kits, []);
});

test('scanKitSources avoids duplicating kits when kitsDir resolves to globalAgentsDir/kits', async t => {
  const { config, at, write } = await makeFixture(t);
  const sharedRoot = at('agents', 'kits');
  await write(join(sharedRoot, 'demo', 'KIT.md'), '# Demo\n\nИспользует `frontend-design`.');
  await write(join(sharedRoot, 'demo', 'PROMPT-START.md'), 'Start');
  const duplicateDir = process.platform === 'win32' ? sharedRoot.toUpperCase() + '\\' : sharedRoot + '/';
  const sameConfig = { ...config, paths: { ...config.paths, kitsDir: duplicateDir } };

  const primary = await scanKitSources(sameConfig, []);
  assert.deepEqual(primary.warnings, []);
  assert.deepEqual(primary.kits.map(item => [item.id, item.origin]), [['personal:demo', 'personal']]);

  const secondary = await scanKitSources({ ...sameConfig, activeLibraryId: 'extra' }, []);
  assert.deepEqual(secondary.kits.map(item => [item.id, item.origin]), [['demo', 'archive']]);
});
