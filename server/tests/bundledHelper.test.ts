import assert from 'node:assert/strict';
import { copyFile, link, mkdir, realpath } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { LibrariesResponse, SkillItem } from '../../shared/contracts/index.js';
import { helperSetup, localPath, missingHelpers } from '../../shared/helperPrompt.js';
import { skillCommand } from '../../shared/library.js';
import { bundledHelpers } from '../services/bundledHelper.js';
import { inspectInbox } from '../services/inbox.js';
import { scanGlobalLibrary } from '../scanners/globalLibraryScanner.js';
import { makeFixture } from './fixtures.js';

test('only complete, regular resources with the expected name appear', async t => {
  const { at, write } = await makeFixture(t);
  const file = at('radar', 'resources', 'skills', 'library-care', 'SKILL.md');
  await write(file, '---\nname: library-care\ndescription: Check\nmetadata:\n  radar-type: radar\n---\n');
  const app = await realpath(at('radar'));
  const load = () => bundledHelpers(app, at('agents'), 'missing');
  assert.deepEqual(await load(), []);
  await write(at('radar', 'resources', 'skills', 'library-care', 'agents', 'openai.yaml'),
    'interface:\n  display_name: Inbox\n  short_description: Check inbox\n');
  assert.deepEqual((await load()).map(item => item.name), ['library-care']);
  await link(file, at('other.md'));
  assert.deepEqual(await load(), []);
});

async function fixture() {
  const root = process.platform === 'win32' ? 'D:/Моя папка/.agents' : '/tmp/Моя папка/.agents';
  const app = fileURLToPath(new URL('../../../../', import.meta.url));
  const bundled = await bundledHelpers(app, root, 'missing');
  assert.deepEqual(bundled.map(item => item.name), ['kit-curator', 'library-care']);
  const library: LibrariesResponse = {
    libraries: [{ id: 'default', path: process.platform === 'win32' ? 'D:\\Моя папка\\.agents\\' : root, label: 'Default' }],
    inbox: { path: root + '/inbox', status: 'missing', count: 0 },
    bundledHelpers: bundled,
  };
  const installed = bundled.map((item): SkillItem => ({
    ...item, bundledFor: undefined, id: `skill:${item.name}`, noteKey: `skill:${item.name}`,
    filePath: root + '/skills/planning/' + item.name + '/SKILL.md',
  }));
  return { root, bundled, installed, library };
}

test('fresh install offers two direct read-only requests and a separate, explicit setup prompt', async () => {
  const { root, library, bundled } = await fixture();
  assert.equal(helperSetup({ libraries: [] }, []), undefined);
  assert.deepEqual(missingHelpers([], bundled), bundled);
  for (const helper of bundled) {
    const command = skillCommand(helper);
    assert.ok(command.includes(helper.filePath.replaceAll('\\', '/')));
    assert.ok(command.includes(root + (helper.name === 'library-care' ? '/inbox/' : '/skills/')));
    assert.match(command, /без изменений/);
    assert.ok(!command.includes('$' + helper.name));
  }
  const plan = helperSetup(library, []);
  assert.equal(plan?.missing, 2);
  assert.ok(plan?.prompt);
  assert.ok(plan.prompt.includes(root + '/skills/radar/'));
  assert.ok(plan.prompt.includes(root + '/inbox/'));
  assert.match(plan.prompt, /\$kit-curator и \$library-care/);
  assert.match(plan.prompt, /Не дублируй/);
});

test('personal helpers win and only the missing helper or inbox is proposed', async () => {
  const { library, bundled, installed } = await fixture();
  assert.deepEqual(missingHelpers(installed, bundled), []);
  assert.deepEqual(installed.map(skillCommand), ['$kit-curator', '$library-care']);
  assert.deepEqual(missingHelpers([installed[0]], bundled), [bundled[1]]);
  const partial = helperSetup(library, [installed[0]]);
  assert.equal(partial?.missing, 1);
  assert.match(partial!.prompt!, /Подключи \$library-care/);
  assert.doesNotMatch(partial!.prompt!, /kit-curator/);
  const both = helperSetup(library, installed);
  assert.equal(both?.missing, 0);
  assert.doesNotMatch(both!.prompt!, /Подключи|skills/);
  assert.match(both!.prompt!, /inbox/);
  library.inbox!.status = 'ready';
  assert.equal(helperSetup(library, installed)?.prompt, undefined);
});

test('connecting both actual resources to an empty profile then rescanning yields two short commands', async t => {
  const { config, at, write } = await makeFixture(t);
  const { bundled } = await fixture();
  assert.equal((await inspectInbox(config)).status, 'missing');
  assert.equal((await scanGlobalLibrary(config)).skills.length, 0);
  for (const helper of bundled) {
    const files = ['SKILL.md', 'agents/openai.yaml'];
    if (helper.name === 'kit-curator') files.push('references/format.md');
    for (const file of files) {
      const target = at('agents', 'skills', 'radar', helper.name, file);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(join(dirname(helper.filePath), file), target);
    }
  }
  await write(at('agents', 'inbox', 'sample', 'notes.md'), 'Test');
  const { skills } = await scanGlobalLibrary(config);
  assert.deepEqual(skills.map(skillCommand).sort(), ['$kit-curator', '$library-care']);
  assert.deepEqual(missingHelpers(skills, bundled), []);
  const inbox = await inspectInbox(config);
  assert.equal(inbox.count, 1);
  const libraries = [{ id: 'default', path: config.paths.globalAgentsDir, label: 'Default' }];
  assert.equal(helperSetup({ libraries, inbox, bundledHelpers: bundled }, skills)?.prompt, undefined);
});

test('old umbrella, duplicates and unrelated namesakes get comparison only', async () => {
  const { library, installed, bundled } = await fixture();
  const ordinary = { ...installed[0], isRadar: false };
  for (const existing of [ordinary, { ...installed[0], name: 'radar-library' },
    { ...installed[0], duplicatePath: '/duplicate/SKILL.md' }]) {
    const plan = helperSetup(library, [existing]);
    assert.ok(plan?.conflict);
    assert.match(plan.prompt!, /Ничего не меняй/);
    assert.doesNotMatch(plan.prompt!, /Подключи|Создай/);
  }
  assert.equal(missingHelpers([ordinary], bundled)[0].id, 'skill:bundled/kit-curator');
  assert.notEqual(ordinary.id, bundled[0].id);
});

test('unsafe, missing and inconsistent paths cannot produce installation prompts', async () => {
  assert.equal(localPath('D:\\Моя папка\\.agents\\'), 'D:/Моя папка/.agents');
  const { root, library, bundled } = await fixture();
  for (const value of ['relative', '../test', 'C:/bad\npath', '/example/`', '/foo/../x', '//server/folder', '/a\\b']) {
    assert.equal(localPath(value), undefined);
    assert.equal(skillCommand({ ...bundled[0], filePath: value }), '');
  }
  assert.equal(helperSetup({ ...library, bundledHelpers: [bundled[1]] }, [])?.prompt, undefined);
  assert.equal(helperSetup({ ...library, inbox: { ...library.inbox!, path: '/other' } }, [])?.prompt, undefined);
  library.inbox!.status = 'unavailable';
  assert.equal(helperSetup(library, [])?.prompt, undefined);
  assert.equal(skillCommand({ ...bundled[1], bundledFor: { root, inboxStatus: 'unavailable' } }), '');
});
