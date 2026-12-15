import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesSkill, migrateFavorites, skillCommand } from '../../shared/library.js';
import { inspectCatalog } from '../cli/catalog.js';
import { createRedactor } from '../security/redact.js';
import { createScanService } from '../services/scanService.js';
import { makeFixture } from './fixtures.js';

function renamed(name: string, previous: string) {
  return ['---', 'name: ' + name, 'metadata:', '  radar-replaces: "' + previous + '"', '---'].join('\n');
}

test('retired names lead to the current skill in favorites, search and CLI, including an old personal KIT star', async t => {
  const { config, at, write } = await makeFixture(t);
  await write(at('agents', 'skills', 'planning', 'plan', 'SKILL.md'), renamed('plan', 'choose-steps'));
  const { skills } = await createScanService(config, createRedactor(config.security)).getScan();
  assert.equal(skills.length, 1);
  assert.equal(skillCommand(skills[0]), '$plan');
  assert.equal(matchesSkill('choose-steps', skills[0]), true);
  assert.equal(matchesSkill('$choose-steps', skills[0]), true);
  assert.deepEqual(migrateFavorites(['skill:choose-steps', 'skill:plan', 'kit:personal:choose-steps',
    'skill:absent', 'kit:foreign:choose-steps'], skills), ['skill:plan', 'skill:absent', 'kit:foreign:choose-steps']);
  for (const q of ['choose-steps', '$choose-steps', 'skill:choose-steps']) {
    const { rows } = await inspectCatalog(config, 'show', q, false);
    assert.deepEqual(rows.map(row => row.command), ['$plan']);
  }
});

test('colliding names, multiple replacements, duplicate targets and non-global skills cannot redirect a star', async t => {
  const { config, at, write } = await makeFixture(t);
  for (const [dir, name, previous] of [
    ['one', 'keep', 'keep'], ['two', 'modern', 'keep'], ['three', 'first', 'unavailable'],
    ['four', 'second', 'unavailable'], ['five', 'invalid', '../external'], ['six', 'invalid-key', 'harness:item'],
    ['seven', 'same', 'before'], ['eight', 'same', 'second-before'],
  ]) {
    await write(at('agents', 'skills', dir, 'SKILL.md'), renamed(name, previous));
  }
  await write(at('gemini', 'builtin', 'tool', 'SKILL.md'), renamed('tool', 'other'));
  const { skills } = await createScanService(config, createRedactor(config.security)).getScan({ includeBuiltin: true });
  assert.ok(skills.some(skill => skill.origin === 'harness-builtin'));
  assert.ok(skills.every(skill => !skill.replaces));
  const keys = ['skill:keep', 'skill:unavailable', 'skill:before', 'skill:other', 'kit:personal:keep'];
  assert.deepEqual(migrateFavorites(keys, skills), keys);
});
