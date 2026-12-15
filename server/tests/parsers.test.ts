import assert from 'node:assert/strict';
import test from 'node:test';

import { scanKits, scanKitSources } from '../scanners/kitsScanner.js';
import { readAccountReleases } from '../scanners/accountReleases.js';
import { scanGlobalLibrary } from '../scanners/globalLibraryScanner.js';
import { skillMetadata } from '../utils/frontmatter.js';
import { parseKitSkillTable } from '../utils/markdownTables.js';
import { makeFixture } from './fixtures.js';

test('parsers handle frontmatter BOM, CRLF, and folded YAML descriptions', () => {
  const rule = '\uFEFF---\r\nname: test-skill\r\ndescription: >-\r\n  test\r\n  description\r\n---\r\n# Body';
  assert.deepEqual(skillMetadata(rule, 'fallback'), { name: 'test-skill', description: 'test description' });
  assert.deepEqual(skillMetadata('# No YAML', 'fallback'), { name: 'fallback', description: '' });
});

test('parsers read kit link tables with escaped pipes', () => {
  const links = parseKitSkillTable('| Навык | Ссылка | Для чего |\n| --- | --- | --- |\n| `sample` · Demo | [Repo](https://example.com/skill) | Один \\| два |');
  assert.deepEqual(links, [{ name: 'sample', url: 'https://example.com/skill', summary: 'Один | два' }]);
});

test('scanners read only explicit global paths, flat and grouped kits, and workshop releases', async t => {
  const { config, at, write } = await makeFixture(t);
  await write(at('agents', 'skills', 'development', 'local', 'SKILL.md'), '---\nname: local\ndescription: A local fixture\n---\n');
  await write(at('agents', 'skills', 'development', 'local', 'SOURCE.md'), 'Upstream metadata');
  await write(at('agents', 'tools', 'unexpected', 'SKILL.md'), '---\nname: unexpected\n---\n');
  await write(at('kits', 'interactive-scroll-site', 'SKILLS.md'),
    '# Interactive\n\n| Ref | Link | Use |\n| --- | --- | --- |\n| `local` | [Link](https://example.com/) | Test |\n');
  await write(at('kits', 'interactive-scroll-site', 'PROMPT-ORBIT.txt'), 'prompt');
  await write(at('kits', 'hallmark-prompts', 'Hallmark_Prompts_Paragon.md'), '# Hallmark\n');
  await write(at('kits', 'gamedev', 'kickoff-kit-v2', 'README.md'), '# Kickoff\n');
  await write(at('kits', 'gamedev', 'kickoff-kit-v2', 'skills', 'universal', 'local', 'SKILL.md'), '# Local');
  await write(config.paths.accountReleasesFile, {
    plugins: [{ slug: 'fixture', release_id: 'fixture-release', package: 'archives/fixture.zip' }],
    app_backed_inventory: [{ label: 'Fixture App', plugin_id: 'plugin-fixture' }],
  });

  const library = await scanGlobalLibrary(config);
  assert.deepEqual(library.skills.map(skill => skill.name), ['local']);
  assert.equal(library.skills[0].isLocalFork, true);
  const result = await scanKits(config.paths.kitsDir, library.skills);
  const kits = new Map(result.kits.map(kit => [kit.id, kit]));
  assert.equal(kits.size, 3);
  assert.equal(kits.get('interactive-scroll-site')?.skills[0].isInstalledGlobally, true);
  assert.equal(kits.get('hallmark-prompts')?.title, 'Hallmark');
  assert.equal(kits.get('gamedev/kickoff-kit-v2')?.skills[0].source, 'bundled');
  const releases = await readAccountReleases(config.paths.accountReleasesFile, []);
  assert.equal(releases.get('fixture')?.workshopRelease.releaseId, 'fixture-release');
  assert.equal(releases.get('dev-plugin-fixture')?.label, 'Fixture App');
});

test('globalLibraryScanner returns only root AGENTS.md and CLAUDE.md and ignores guides/ and SKILL_COMMANDS.md', async t => {
  const { config, at, write } = await makeFixture(t);
  const agentsMd = at('agents', 'AGENTS.md');
  const claudeMd = at('agents', 'CLAUDE.md');
  await write(agentsMd, '# Global Rules');
  await write(claudeMd, '# Claude Rules');
  await write(at('agents', 'skills', 'development', 'demo', 'SKILL.md'), '---\nname: demo\ndescription: Demo\n---\n');
  await write(at('agents', 'guides', 'MODEL_ROUTING.md'), '# Retired guide');
  await write(at('agents', 'guides', 'SKILL_COMMANDS.md'), '| Команда | Скилл | Для чего |\n| --- | --- | --- |\n| Запуск | `demo` | Тест |');
  await write(at('agents', 'guides', 'nested', 'OVERVIEW.md'), '# Retired nested guide');
  await write(at('agents', 'tools', 'ignored.md'), '# Outside rules');

  const { skills, documents, warnings } = await scanGlobalLibrary(config);
  assert.deepEqual(warnings, []);
  assert.deepEqual(documents.map(doc => ({ name: doc.name, path: doc.path, folder: doc.folder })), [
    { name: 'AGENTS.md', path: agentsMd, folder: null },
    { name: 'CLAUDE.md', path: claudeMd, folder: null },
  ]);
  assert.equal(skills.length, 1);
  assert.equal(skills[0].russianCommand, null);
  assert.equal(skills[0].commandHint, null);
});

test('kitsDir emits no false warning when empty or default archive is absent, but warns on missing custom kitsDir', async t => {
  const { config, at, write } = await makeFixture(t);
  const defaultArchive = { ...config, paths: { ...config.paths, kitsDir: at('agents', 'kits-archive') } };
  assert.deepEqual((await scanKitSources(defaultArchive, [])).warnings, []);

  const emptyKits = { ...config, paths: { ...config.paths, kitsDir: '' } };
  assert.deepEqual((await scanKitSources(emptyKits, [])).warnings, []);

  const missingCustom = { ...config, paths: { ...config.paths, kitsDir: at('custom-kits-missing') } };
  const customResult = await scanKitSources(missingCustom, []);
  assert.equal(customResult.warnings.length, 1);
  assert.match(customResult.warnings[0].message, /Kits directory is unavailable/);

  const notADir = at('agents', 'kits-archive');
  await write(notADir, 'not a folder');
  const fileResult = await scanKitSources(defaultArchive, []);
  assert.equal(fileResult.warnings.length, 1);
});
