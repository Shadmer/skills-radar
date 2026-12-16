import assert from 'node:assert/strict';
import { lstat, mkdir, readFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import { scanKitSources } from '../scanners/kitsScanner.js';
import { guardFile } from '../security/pathGuard.js';
import { createRedactor } from '../security/redact.js';
import { inspectInbox } from '../services/inbox.js';
import { createLibrariesService } from '../services/librariesService.js';
import { createNotesService } from '../services/notesService.js';
import { getPlaybooks } from '../services/playbooksService.js';
import { createSystemOpenService, type OpenCommand } from '../services/systemOpen.js';
import { makeFixture } from './fixtures.js';

const directoryLink = process.platform === 'win32' ? 'junction' : 'dir';
const denied = { code: 'PATH_NOT_ALLOWED' };

test('an absent library and Inbox stay absent, while a name collision is unavailable', async t => {
  const { config, at, write } = await makeFixture(t);
  const root = at('New library');
  const path = join(root, 'inbox');
  config.paths.globalAgentsDir = root;
  assert.deepEqual(await inspectInbox(config), { path, status: 'missing', count: 0 });
  await assert.rejects(lstat(root), { code: 'ENOENT' });
  await mkdir(root);
  assert.equal((await inspectInbox(config)).status, 'missing');
  await assert.rejects(lstat(path), { code: 'ENOENT' });
  await write(path, 'keep');
  assert.deepEqual(await inspectInbox(config), { path, status: 'unavailable', count: 0 });
  await assert.rejects(createSystemOpenService(async () => assert.fail()).open({ path, mode: 'reveal' }, config), denied);
  assert.equal(await readFile(path, 'utf8'), 'keep');
});

test('Inbox counts top-level packages, omits links and metadata, and exposes no names', async t => {
  const { config, at, write } = await makeFixture(t);
  const path = at('agents', 'inbox');
  await mkdir(path);
  assert.deepEqual(await inspectInbox(config), { path, status: 'ready', count: 0 });
  const original = join(path, 'My kit', 'SKILL.md');
  await write(original, '# Original');
  await write(join(path, 'My kit', 'prompts', 'intro.md'), 'Extra');
  await write(join(path, 'download.zip'), 'Archive');
  for (const name of ['desktop.ini', 'Thumbs.db', '.DS_Store', '.gitkeep']) await write(join(path, name), '');
  await symlink(at('agents'), join(path, 'loop'), directoryLink);
  assert.deepEqual(await inspectInbox(config), { path, status: 'ready', count: 2 });
  await write(join(path, 'more.txt'), 'Material');
  assert.equal((await inspectInbox(config)).count, 3);
  assert.equal(await readFile(original, 'utf8'), '# Original');
});

test('a legacy archive cannot index the Inbox or its children, even in a different library', async t => {
  const { config, at, write } = await makeFixture(t);
  const inbox = at('agents', 'inbox');
  const original = join(inbox, 'group', 'pending', 'KIT.md');
  await write(original, '# Pending');
  await write(join(inbox, 'other', 'KIT.md'), '# Other');
  await write(at('agents', 'inbox-old', 'KIT.md'), '# Archive');
  config.paths.kitsDir = at('agents');
  assert.deepEqual((await scanKitSources(config, [])).kits.map(kit => kit.id), ['inbox-old']);
  config.paths.kitsDir = join(inbox, 'group');
  assert.deepEqual((await scanKitSources(config, [])).kits, []);
  config.paths.kitsDir = inbox;
  config.libraries = [{ id: 'team', label: 'Team', path: at('team') }];
  await write(at('team', 'AGENTS.md'), '# Team');
  const libraries = createLibrariesService(config, createRedactor(config.security), createNotesService(config));
  for (const id of ['default', 'team']) {
    const context = await libraries.context(id);
    const books = await getPlaybooks(context.config, await context.scan.getScan());
    assert.deepEqual(books.kits, []);
  }
  assert.equal((await inspectInbox(config)).count, 2);
  assert.equal(await readFile(original, 'utf8'), '# Pending');
});

test('bundled archive skills skip a nested Inbox but retain adjacent skills', async t => {
  const { config, at, write } = await makeFixture(t);
  const root = at('kits', 'mixed', 'skills', 'library');
  config.paths.globalAgentsDir = root;
  await write(join(root, 'inbox', 'pending', 'SKILL.md'), '# Pending');
  await write(join(root, 'existing', 'SKILL.md'), '# Existing');
  const { kits } = await scanKitSources(config, []);
  assert.deepEqual(kits.flatMap(kit => kit.skills.map(skill => skill.name)), ['existing']);
});

test('native reveal is limited to the exact Inbox folder even with an overlapping source', async t => {
  const { config, at, write } = await makeFixture(t);
  const path = at('agents', 'inbox');
  const nested = join(path, 'package');
  const file = join(nested, 'SKILL.md');
  await write(file, 'Pending review');
  config.paths.kitsDir = path;
  const calls: OpenCommand[] = [];
  const service = createSystemOpenService(async cmd => { calls.push(cmd); }, 'win32');
  const opened = await service.open({ path, mode: 'reveal' }, config);
  assert.equal(opened.path, path);
  assert.deepEqual(calls[0].args, [path]);
  assert.match(calls[0].command, /explorer\.exe$/i);
  await assert.rejects(service.open({ path, mode: 'file' }, config), denied);
  for (const item of [nested, file]) {
    await assert.rejects(guardFile(config, item), denied);
    await assert.rejects(service.open({ path: item, mode: 'reveal' }, config), denied);
    await assert.rejects(service.open({ path: item, mode: 'file' }, config), denied);
  }
  const alias = at('agents', 'skills', 'alias');
  await mkdir(at('agents', 'skills'));
  await symlink(path, alias, directoryLink);
  await assert.rejects(service.open({ path: alias, mode: 'reveal' }, config), denied);
  await assert.rejects(guardFile(config, join(alias, 'package', 'SKILL.md')), denied);
  assert.equal(calls.length, 1);
});

test('a secondary library cannot expose or substitute either Inbox', async t => {
  const { config, at, write } = await makeFixture(t);
  const root = at('team');
  const selected = { ...config, activeLibraryId: 'team', paths: { ...config.paths, globalAgentsDir: root } };
  const library = { root, documents: new Set<string>() };
  const service = createSystemOpenService(async () => assert.fail());
  for (const path of [at('team', 'inbox'), at('agents', 'inbox')]) {
    const pending = join(path, 'SKILL.md');
    await write(pending, '# Pending');
    await assert.rejects(service.open({ path, mode: 'reveal' }, config, selected, library), denied);
    await assert.rejects(guardFile(config, pending, library), denied);
  }
});

test('an Inbox redirected into an otherwise trusted folder is neither counted nor opened', async t => {
  const { config, at, write } = await makeFixture(t);
  const path = at('agents', 'inbox');
  const skills = at('agents', 'skills');
  await write(join(skills, 'sample', 'SKILL.md'), 'Sample');
  await symlink(skills, path, directoryLink);
  assert.deepEqual(await inspectInbox(config), { path, status: 'unavailable', count: 0 });
  const service = createSystemOpenService(async () => assert.fail());
  await assert.rejects(service.open({ path, mode: 'reveal' }, config), denied);
  await assert.rejects(guardFile(config, join(path, 'sample', 'SKILL.md')), denied);
  await symlink(at('agents'), at('alias'), directoryLink);
  config.paths.globalAgentsDir = at('alias');
  assert.equal((await inspectInbox(config)).status, 'unavailable');
});
