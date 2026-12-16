import assert from 'node:assert/strict';
import test from 'node:test';
import { compatibleCatalog } from '../../shared/catalogSchema.js';
import { categoryLabel, scenarioModeLabel } from '../../shared/labels.js';
import { matchesSkill, skillCommand } from '../../shared/library.js';
import { scanGlobalLibrary } from '../scanners/globalLibraryScanner.js';
import { createRedactor } from '../security/redact.js';
import { createScanService } from '../services/scanService.js';
import { skillMetadata } from '../utils/frontmatter.js';
import { makeFixture } from './fixtures.js';

function document(metadata: Record<string, unknown>, type = 'scenario') {
  const entries = Object.entries({ 'radar-type': type, ...metadata });
  return ['---', 'metadata:', ...entries.map(([key, value]) => '  ' + key + ': ' + JSON.stringify(value)),
    '---', '# Private body'].join('\n');
}

test('only tagged scenarios may provide optional card details, without changing old cards or command names', async t => {
  const { config, at, write } = await makeFixture(t);
  const details = {
    'radar-category': 'Фронтенд',
    'radar-mode': 'setup',
    'radar-when': 'Когда уже есть рабочая папка',
    'radar-steps': ' Определить стек | Создать каркас | Записать правила ',
  };
  for (const [name, text] of [
    ['new-ui', document(details)],
    ['helper', document(details, 'radar')],
    ['regular', document(details, 'skill')],
    ['old', document({})],
    ['movie', document({ 'radar-mode': 'task', 'radar-category': 'Видео' })],
  ]) await write(at('agents', 'skills', 'design', name, 'SKILL.md'), text);
  const { skills, warnings } = await scanGlobalLibrary(config);
  assert.deepEqual(warnings, []);
  const skill = (name: string) => skills.find(item => item.name === name)!;
  for (const key of ['helper', 'regular', 'old']) {
    assert.equal(skill(key).category, 'design');
    assert.equal(scenarioModeLabel(skill(key).scenarioMode), '');
    assert.equal(skill(key).scenarioSteps, undefined);
    assert.equal(skill(key).scenarioWhen, undefined);
  }
  assert.equal(skill('old').isScenario, true);
  assert.equal(skill('helper').isRadar, true);
  assert.equal(skill('movie').category, 'video');
  assert.equal(categoryLabel(skill('movie').category!), 'Видео');
  assert.equal(scenarioModeLabel(skill('movie').scenarioMode), 'Разовая задача');
  const item = skill('new-ui');
  assert.equal(item.category, 'Фронтенд');
  assert.equal(skillCommand(item), '$new-ui');
  assert.equal(scenarioModeLabel(item.scenarioMode), 'Настройка проекта');
  assert.deepEqual(item.scenarioSteps, ['Определить стек', 'Создать каркас', 'Записать правила']);
  assert.equal(item.scenarioWhen, 'Когда уже есть рабочая папка');
  assert.ok(matchesSkill('настройка фронтенд папка каркас', item));
  assert.ok(!matchesSkill('разовая задача', item));
  assert.ok(!JSON.stringify(skills).includes('Private body'));
});

test('unsafe, oversized and non-string fields are discarded, never a partial list of steps', () => {
  const old = skillMetadata(document({}), 'item');
  for (const invalid of ['\u202eopaque', 'first\nsecond', 'sk-opaque', 'token: opaque', 'https://a/?key=opaque',
    'httpHeaders: opaque', 'A'.repeat(361), ['not a string'], { value: 'unknown' }, 1, false]) {
    const raw = document({
      'radar-category': invalid, 'radar-mode': invalid, 'radar-when': invalid, 'radar-steps': invalid,
    });
    assert.deepEqual(skillMetadata(raw, 'item'), old);
  }
  for (const steps of ['One | | Two', 'One|API_KEY=opaque', 'One|sk-opaque', 'One|' + 'x'.repeat(241),
    Array(11).fill('X').join('|')]) {
    assert.deepEqual(skillMetadata(document({ 'radar-steps': steps }), 'item'), old);
  }
  for (const category of ['../other', 'tools/unsafe', '/', 'A'.repeat(65)]) {
    assert.deepEqual(skillMetadata(document({ 'radar-category': category }), 'item'), old);
  }
});

test('scenario links resolve to skills only, report nested references and keep absent skills visible', async t => {
  const { config, at, write } = await makeFixture(t);
  const path = at('agents', 'skills', 'source', 'SKILL.md');
  await write(path, document({ 'radar-skills': 'ordinary, CHILD, helper, missing, backup:remote' }));
  await write(at('agents', 'skills', 'helper', 'SKILL.md'), document({}, 'radar'));
  await write(at('agents', 'skills', 'ordinary', 'SKILL.md'), '# Skill');
  await write(at('agents', 'skills', 'child', 'SKILL.md'), document({ 'radar-skills': 'source' }));
  await write(at('gemini', 'builtin', 'ordinary', 'SKILL.md'), document({}));
  const plugin = ['codex', 'plugins', 'cache', 'demo', 'backup', '1'];
  await write(at(...plugin, '.codex-plugin', 'plugin.json'), { name: 'backup' });
  await write(at(...plugin, 'skills', 'remote', 'SKILL.md'), document({}));
  const local = await scanGlobalLibrary(config);
  assert.deepEqual(local.skills.find(s => s.name === 'source')?.skillRefs, ['ordinary', 'missing', 'backup:remote']);
  assert.deepEqual(local.skills.find(s => s.name === 'child')?.skillRefs, []);
  assert.equal(local.warnings.length, 2);
  assert.ok(local.warnings.some(w => w.path === path && w.message.includes('CHILD')));
  const scanner = createScanService(config, createRedactor(config.security));
  const all = await scanner.getScan({ includeBuiltin: true });
  assert.ok(all.skills.some(s => s.origin === 'harness-builtin' && s.name === 'ordinary'));
  assert.deepEqual(all.skills.find(s => s.name === 'source')?.skillRefs, ['ordinary', 'missing']);
  assert.equal(all.warnings.filter(w => w.source === 'scenario').length, 3);
  const refreshed = await scanner.getScan({ refresh: true });
  assert.deepEqual(refreshed.warnings, all.warnings);
});

test('a same-version server without scenario cards is no longer compatible', () => {
  const legacy = { app: 'skills-radar', status: 'ok', version: '0.5.0',
    nodeVersion: '24', host: '127.0.0.1', port: 4387, uptimeMs: 2000, catalogSchema: 2 } as const;
  assert.equal(compatibleCatalog(legacy, legacy.version), false);
  assert.equal(compatibleCatalog({ ...legacy, catalogSchema: 3 }, legacy.version), false);
  assert.equal(compatibleCatalog({ ...legacy, catalogSchema: 4 }, legacy.version), true);
});
