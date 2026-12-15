import assert from 'node:assert/strict';
import { link, realpath } from 'node:fs/promises';
import test from 'node:test';
import { helperPrompt } from '../../shared/helperPrompt.js';
import { bundledHelper } from '../services/bundledHelper.js';
import { makeFixture } from './fixtures.js';

test('helper points only at the bundled regular file', async t => {
  const { at, write } = await makeFixture(t);
  const file = at('radar', 'resources', 'skills', 'radar-library', 'SKILL.md');
  assert.equal(await bundledHelper(at('radar')), undefined);
  await write(file, 'Example');
  const root = await realpath(at('radar'));
  assert.equal(await bundledHelper(root), await realpath(file));
  await link(file, at('other.md'));
  assert.equal(await bundledHelper(root), undefined);
});

test('first start uses local paths, refuses control characters, and keeps Starter read-only', () => {
  const path = 'C:/Apps/Skills Radar/resources/skills/radar-library/SKILL.md';
  const user = helperPrompt(path, 'D:\\Папка\\.agents\\');
  assert.equal(user?.mode, 'install');
  assert.ok(user?.text.includes('D:/Папка/.agents/skills/'));
  assert.ok(user?.text.includes(path));
  const compare = helperPrompt(path, 'D:/Моя библиотека', true);
  assert.equal(compare?.mode, 'compare');
  assert.match(compare!.text, /Ничего не меняй/);
  assert.doesNotMatch(compare!.text, /Подключи/);
  const demo = helperPrompt(path, 'C:/Apps/Skills Radar/example/library', true);
  assert.equal(demo?.mode, 'demo');
  assert.match(demo!.text, /Ничего не меняй/);
  assert.equal(helperPrompt(undefined, '/example'), undefined);
  for (const bad of ['relative', '../test', 'C:/bad\npath', '/example/`', '/foo/../x', '//server/folder']) {
    assert.equal(helperPrompt(path, bad), undefined);
  }
});
