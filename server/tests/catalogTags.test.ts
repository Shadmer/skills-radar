import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';

import { matchesSkill } from '../../shared/library.js';
import { catalogTags, tagKey } from '../../shared/tags.js';
import { inspectCatalog } from '../cli/catalog.js';
import { createRedactor } from '../security/redact.js';
import { createScanService } from '../services/scanService.js';
import { buildSummary } from '../services/summaryService.js';
import { skillMetadata } from '../utils/frontmatter.js';
import { makeFixture } from './fixtures.js';

test('only flat tag fields are public, bounded and merged with prior notes by spelling', () => {
  const parsed = skillMetadata([
    '---', 'name: scene', 'metadata:', '  radar-type: scenario',
    '  radar-tags: "Видео, 3D, видео, WebGL, C++, C#, UI/UX"', '  tags: [WebGL, React]',
    '  keywords: монтаж', '  auth: private-value',
    'tags: [скрипты, "sk-test", "token=abc", "https://foo", { x: never }, "\\u202Eoffset", true]',
    'keywords: "React, Motion Design"', '---', 'tags: hidden',
  ].join('\n'), 'fallback');
  assert.equal(parsed.isScenario, true);
  const tags = ['Видео', '3D', 'WebGL', 'C++', 'C#', 'UI/UX', 'React', 'монтаж', 'скрипты', 'Motion Design'];
  assert.deepEqual(parsed.tags, tags);
  assert.deepEqual(catalogTags(parsed, { tags: ['видео', ' UX ', '3D, WebGL', 'motion  design'] }),
    [...tags, 'UX', '3D, WebGL']);
  assert.equal(tagKey(' Ёж '), tagKey('е\u0308ж'));
  const many = Array.from({ length: 80 }, (_, i) => 't' + i);
  const bounded = skillMetadata('---\ntags: [' + ['x'.repeat(49), ...many].join(',') + ']\n---', 'test');
  assert.deepEqual(bounded.tags, many.slice(0, 24));
  assert.equal(skillMetadata('---\nradar-type: radar\n---', 'radar-library').isRadar, undefined);
});

test('a fresh scan finds 20 scenarios among 64 skills and refresh keeps Radar helpers distinct', async t => {
  const { config, at, write } = await makeFixture(t);
  config.projects.roots = [];
  await Promise.all(Array.from({ length: 64 }, (_, i) =>
    write(at('agents', 'skills', 'design', 'unit-' + i, 'SKILL.md'), [
      '---', 'name: unit-' + i, 'description: Проверить', 'metadata:', '  radar-tags: "тест, видео"',
      ...(i < 20 ? ['  radar-type: scenario'] : []), '---', '# Unit',
    ].join('\r\n'))));
  const redactor = createRedactor(config.security);
  const scanner = createScanService(config, redactor);
  const first = await scanner.getScan();
  assert.equal(first.skills.length, 64);
  assert.equal(first.skills.filter(skill => skill.isScenario).length, 20);
  const folder = at('agents', 'skills', 'planning', 'radar-library');
  await write(join(folder, 'SKILL.md'), '---\nname: radar-library\nmetadata:\n  radar-type: radar\n  radar-tags: локализация\n---');
  await write(join(folder, 'references', 'example.md'), 'private-body');
  const updated = await scanner.getScan({ refresh: true });
  assert.equal(updated.skills.length, 65);
  assert.equal(updated.skills.filter(skill => skill.isScenario).length, 20);
  const helper = updated.skills.find(skill => skill.isRadar);
  assert.ok(helper && !helper.isScenario && matchesSkill('локализация', helper));
  assert.equal(helper.relatedFiles?.[0].name, 'example.md');
  const summary = await buildSummary(config, scanner, redactor, {
    includeNotes: false, includeProjects: false, includePlaybooks: false,
  });
  assert.match(summary.content, /## Сценарии\n- unit-/);
  assert.match(summary.content, /## Radar\n- radar-library/);
  const cli = await inspectCatalog(config, 'search', 'локализация', false);
  assert.equal(cli.counts.scenarios, 20);
  assert.equal(cli.rows.length, 1);
  assert.equal(cli.rows[0].isRadar, true);
  assert.deepEqual(cli.rows[0].tags, ['локализация']);
});

test('both plugin detectors read manifest topics, child skill tags and a group fallback', async t => {
  const { config, at, write } = await makeFixture(t);
  await write(at('codex', 'config.toml'), '[plugins."missing@store"]\nenabled = true');
  const version = at('codex', 'plugins', 'cache', 'store', 'example', '1.0.0');
  await write(join(version, '.codex-plugin', 'plugin.json'), {
    name: 'example', keywords: ['tag', 'sk-secret', 'https://foo'], metadata: { 'radar-tags': 'медиа' },
    interface: { category: 'design', tags: ['React', 'KEY=private'] }, auth: { tags: ['opaque'] },
  });
  await write(join(version, 'skills', 'part', 'SKILL.md'), '---\nname: part\nmetadata:\n  tags: внешний\n---');
  await write(at('gemini', 'config', 'skills.json'), { entries: [] });
  await write(at('gemini', 'config', 'mcp_config.json'), { mcpServers: {} });
  await write(at('gemini', 'config', 'plugins', 'addon', 'plugin.json'), { name: 'addon', tags: 'один, два' });
  const snapshot = await createScanService(config, createRedactor(config.security)).getScan();
  const tags = (slug: string) => snapshot.plugins.find(plugin => plugin.slug === slug)?.tags;
  assert.deepEqual(tags('example'), ['медиа', 'tag', 'React', 'Дизайн', 'внешний']);
  assert.deepEqual(tags('missing'), ['Облачный']);
  assert.deepEqual(tags('addon'), ['один', 'два']);
  const cli = await inspectCatalog(config, 'plugins', 'медиа', false);
  assert.deepEqual(cli.rows.map(row => row.tags), [tags('example')]);
});
