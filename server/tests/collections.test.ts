import assert from 'node:assert/strict';
import test from 'node:test';

import {
  collectionCategory, collectionNoteKey, collectionPreview, collectionsForSkill, matchesCollection,
} from '../../shared/collections/catalog.js';
import { isNoteKey } from '../../shared/noteKey.js';
import { collectionCoverage, collectionIssues } from '../../shared/collections/coverage.js';
import { mcpWarning, resolveCollectionMcps } from '../../shared/availability.js';
import { mcpPreview, skillCategory } from '../../shared/labels.js';
import { childMarkdown, splitFrontmatter } from '../../shared/markdown.js';
import type {
  ExternalKit, HarnessId, HarnessMcp, HarnessReport, McpMatrixEntry, PluginItem, ResolvedPlaybook, SkillItem,
} from '../../shared/contracts/index.js';

const playbook: ResolvedPlaybook = {
  id: 'new-web-app', title: 'Веб-приложение', summary: 'Начало работы', category: 'development',
  promptTemplate: 'Опиши {{экран}}', placeholders: ['экран'], steps: ['Составить план'],
  skills: [{ name: 'design', isAvailable: true, origins: [], russianCommand: 'Проверь макет' }],
  mcps: [{ name: 'pencil', isAvailable: true, harnesses: ['codex'] }],
  updatedAt: '2026-12-10', updatedBy: 'user',
};

const kit: ExternalKit = {
  id: 'interactive-scroll-site', title: 'Scroll', summary: '', path: '/kits/scroll', group: null,
  docs: [], assets: [], prompts: [{ name: 'ORBIT.txt', path: '/kits/scroll/ORBIT.txt', sizeBytes: 15 }],
  skills: [{ name: 'design', summary: '', source: 'bundled', isInstalledGlobally: false, installedInHarnesses: [] }],
};

function harness(id: HarnessId): HarnessReport {
  return {
    id, displayName: id, status: 'installed', skillCount: 0, mcpCount: 0, trustedProjectCount: 0,
    pluginCount: 0, configPaths: [], isGlobalAgentsLinked: true,
  };
}

function plugin(isEnabled: boolean | null, marketplace = 'store'): PluginItem {
  const id = 'plugin:codex:tools@' + marketplace;
  return {
    id, slug: 'tools', displayName: 'Tools', harnessId: 'codex', marketplace, group: 'authored',
    version: '1', isEnabled, shortDescription: '', defaultPrompt: null,
    skillNames: ['design'], manifestPath: 'plugin.json', noteKey: 'plugin:codex:tools@store',
  };
}

const skill: SkillItem = {
  id: 'design', name: 'Design', origin: 'harness-plugin', pluginName: 'tools@store',
  category: null, description: '', russianCommand: null, commandHint: null, isLocalFork: false,
  sourceNote: null, harnessIds: ['codex'], filePath: 'SKILL.md', noteKey: 'plugin-skill:codex:tools@store:design',
};

const connection: HarnessMcp = {
  harnessId: 'codex', transport: 'stdio', source: 'config', command: 'tool', argsPreview: [],
  urlHost: null, isEnabled: true, envKeys: [], headerKeys: [],
};

function mcp(...connections: HarnessMcp[]): McpMatrixEntry {
  return { name: 'pencil', connections, isSharedAcrossInstalled: false, noteKey: 'mcp:pencil' };
}

const scan = {
  harnesses: [harness('codex'), harness('antigravity')],
  skills: [skill], plugins: [plugin(true)], mcpServers: [mcp(connection)],
};

test('category aliases match without changing stored names, and disabled MCP is flagged before selection', () => {
  const localized = { ...playbook, category: 'Дизайн' };
  assert.equal(collectionCategory(localized), collectionCategory(kit));
  assert.ok(matchesCollection('', localized, 'design'));
  assert.ok(matchesCollection('', kit, 'Дизайн'));
  assert.equal(localized.category, 'Дизайн');
  const disabled = { ...connection, isEnabled: false };
  assert.equal(mcpWarning([], [disabled]), 'Отключён');
  assert.equal(mcpWarning([plugin(false)], [{ ...connection, source: 'plugin', pluginName: 'tools' }]), 'Отключён');
  assert.equal(mcpWarning([], [connection]), '');
  assert.match(mcpWarning([], [disabled, connection]), /Часть/);
});

test('related collections use declared skill names, including kits, without substring or prose matches', () => {
  const library = { data: [playbook, { ...playbook, id: 'other', skills: [], summary: 'design' }], kits: [kit] };
  assert.deepEqual(collectionsForSkill(library, ' Design '), [playbook, kit]);
  assert.deepEqual(collectionsForSkill(library, 'des'), []);
  assert.deepEqual(collectionsForSkill(null, 'design'), []);
});

test('skill topics combine known plugins with explicit categories and keep unknown plugins unclassified', () => {
  assert.equal(skillCategory({ ...skill, pluginName: 'figma@store' }), 'design');
  assert.equal(skillCategory({ ...skill, pluginName: 'dnd-workshop@personal' }), 'gamedev');
  assert.equal(skillCategory({ ...skill, name: 'adobe-edit-quick-cut' }), 'video');
  assert.equal(skillCategory({ ...skill, category: 'custom', pluginName: 'figma@store' }), 'custom');
  assert.equal(skillCategory(skill), null);
});

test('references stay inside the current directory and open only Markdown', () => {
  const path = 'C:\\skills\\demo\\SKILL.md';
  assert.equal(childMarkdown(path, './modules/demo/GUIDE.md'), 'C:\\skills\\demo\\modules\\demo\\GUIDE.md');
  assert.equal(childMarkdown('/skills/demo/SKILL.md', 'intro.md'), '/skills/demo/intro.md');
  for (const href of ['../test.md', 'C:/test.md', '//host/test.md', 'a/../b.md', 'a\\b.md', '%2e%2e/test.md',
    'https://example.com/doc.md', 'script.js', '.env', '/api/scan']) {
    assert.equal(childMarkdown(path, href), null);
  }
});

test('category filter and Russian search cover scenarios, grouped kits and both flat design kits', () => {
  const game = { ...kit, id: 'gamedev/demo', group: 'gamedev' };
  const unknown = { ...kit, id: 'custom' };
  const items = [playbook, kit, { ...kit, id: 'hallmark-prompts' }, game, unknown];
  const ids = (category: string, query = '') =>
    items.filter(item => matchesCollection(query, item, category)).map(item => item.id);
  assert.deepEqual(ids('design'), ['interactive-scroll-site', 'hallmark-prompts']);
  assert.deepEqual(ids('gamedev', 'игры'), [game.id]);
  assert.deepEqual(ids('development'), [playbook.id]);
  assert.deepEqual(ids('', 'дизайн'), ids('design'));
  assert.deepEqual(ids('design', 'геймдев'), []);
  assert.equal(collectionCategory(unknown), '');
  assert.equal(ids('').length, items.length);
});

test('collection preview and search use Russian purposes and original metadata', () => {
  assert.ok(matchesCollection('первые экраны', playbook));
  assert.ok(matchesCollection('проверь макет', playbook));
  assert.ok(matchesCollection('составить план', playbook));
  assert.ok(matchesCollection('ПРОКРУТКУ', kit));
  assert.ok(matchesCollection('ORBIT', kit));
  assert.equal(matchesCollection('неизвестный термин', kit), false);
  assert.equal(collectionPreview({ ...playbook, id: 'custom' }).summary, playbook.summary);
  assert.equal(collectionPreview({ ...kit, id: 'custom' }).title, kit.title);
  const withCode = { ...kit, id: 'custom-code', summary: 'Сборка с `frontend-design` и ``npm test``  внутри.' };
  assert.equal(collectionPreview(withCode).summary, 'Сборка с frontend-design и npm test внутри.');
  assert.ok(matchesCollection('frontend-design', withCode));
  assert.equal(collectionPreview({ ...playbook, id: 'custom-book', summary: 'Запусти `context7`.' }).summary, 'Запусти context7.');
});

test('Markdown preview separates complete metadata without hiding incomplete or ordinary Markdown', () => {
  const body = '# Заголовок\n\nТекст\n---\n';
  assert.deepEqual(splitFrontmatter('\uFEFF---\r\nname: test\r\n---\r\n' + body), { yaml: 'name: test\r\n', body });
  assert.deepEqual(splitFrontmatter(body), { yaml: null, body });
  const incomplete = '---\nname: example\n';
  assert.equal(splitFrontmatter(incomplete).body, incomplete);
});

test('app MCP labels use the unique source and avoid guessing when two plugins share the same name', () => {
  const app = { ...mcp({ ...connection, source: 'plugin', pluginName: 'tools' }), name: 'chatgpt_app_mcp' };
  const info = mcpPreview(app, [{ ...plugin(true), displayName: 'Dropbox' }]);
  assert.equal(info.title, 'Dropbox');
  assert.match(info.summary, /файлы/);
  assert.equal(mcpPreview(app, [plugin(true), plugin(true, 'second')]).title, app.name);
});

test('coverage never combines skills and MCPs from different harnesses or hides builtins', () => {
  const builtin: SkillItem = { ...skill, origin: 'harness-builtin', pluginName: null, harnessIds: ['antigravity'] };
  const { rows } = collectionCoverage(playbook, { ...scan, skills: [builtin] });
  assert.deepEqual(rows.map(row => row.states), [['missing', 'found'], ['found', 'missing']]);
  assert.equal(rows[0].command, 'Проверь макет');
  const limited = collectionCoverage({ ...playbook, harnesses: ['Codex', 'other'] }, scan);
  assert.deepEqual(limited.harnesses.map(report => report.id), ['codex']);
  assert.deepEqual(limited.unavailable, ['other']);
});

test('plugin status applies to playbooks, bundled kit matches and MCPs from the plugin', () => {
  const fromPlugin = mcp({ ...connection, source: 'plugin', pluginName: 'tools' });
  for (const [flag, expected, mcpExpected] of [
    [true, 'found', 'found'], [false, 'disabled', 'disabled'], [null, 'unknown', 'found'],
  ] as const) {
    const current = { ...scan, plugins: [plugin(flag)], mcpServers: [fromPlugin] };
    const { rows } = collectionCoverage({ ...playbook, plugins: ['tools'] }, current);
    assert.deepEqual(rows.map(row => row.states[0]), [expected, expected, mcpExpected]);
    assert.equal(collectionCoverage(kit, current).rows[0].states[0], expected);
  }
  const noManifest = { ...scan, plugins: [{ ...plugin(null), manifestPath: null }], mcpServers: [fromPlugin] };
  assert.equal(collectionCoverage(playbook, noManifest).rows[1].states[0], 'unknown');
  const orphan = collectionCoverage(playbook, { ...scan, plugins: [], mcpServers: [fromPlugin] });
  assert.deepEqual(orphan.rows.map(row => row.states[0]), ['unknown', 'unknown']);
});

test('legacy collections separate disabled tools from missing tools and use the owning plugin state', () => {
  const links = mcp({ ...connection, source: 'plugin', pluginName: 'tools@store' });
  const plugins = [plugin(false)];
  const check = { ...scan, plugins, mcpServers: [links] };
  const names = ['pencil', 'absent'];
  const mcps = resolveCollectionMcps(names, check.mcpServers, plugins);
  assert.deepEqual(mcps.map(item => item.isAvailable), [false, false]);
  const issues = collectionIssues({ ...playbook, mcps, plugins: ['tools', 'missing'] }, check);
  assert.deepEqual(issues.disabledMcps, ['pencil']);
  assert.deepEqual(issues.missingMcps, ['absent']);
  assert.deepEqual(issues.disabledPlugins, ['tools']);
  assert.deepEqual(issues.missingPlugins, ['missing']);
  assert.deepEqual(resolveCollectionMcps(['pencil'], [links], [plugin(true)]),
    [{ name: 'pencil', isAvailable: true, harnesses: ['codex'] }]);
});

test('coverage marks ambiguous, unknown and explicitly disabled sources', () => {
  const duplicated = {
    ...scan,
    skills: [skill, { ...skill, pluginName: 'tools@second' }],
    plugins: [plugin(true), plugin(true, 'second')],
    mcpServers: [mcp(connection, { ...connection, source: 'plugin', pluginName: 'tools' })],
  };
  const { rows } = collectionCoverage({ ...playbook, plugins: ['tools', 'tools@second'] }, duplicated);
  assert.deepEqual(rows.map(row => row.states[0]), ['ambiguous', 'ambiguous', 'found', 'ambiguous']);
  for (const [isEnabled, expected] of [[null, 'found'], [false, 'disabled']] as const) {
    const result = collectionCoverage(playbook, { ...scan, mcpServers: [mcp({ ...connection, isEnabled })] });
    assert.equal(result.rows[1].states[0], expected);
  }
});

test('collectionNoteKey cover playbooks, personal kits and safe key normalization', () => {
  const baseNote = { status: 'active', comment: '', updatedBy: 'user' as const, updatedAt: '2026-12-14' };
  assert.ok(matchesCollection('парагон правило', kit, '', { ...baseNote, projectRule: 'Парагон правило для 3D-лендинга' }));
  const keys = [
    collectionNoteKey(playbook),
    collectionNoteKey({ ...kit, id: 'personal:interactive-scroll-site', origin: 'personal' }),
    collectionNoteKey({ ...kit, id: 'gamedev/kickoff-kit-v2' }),
    collectionNoteKey({ ...kit, id: 'bad..id with spaces' }),
  ];
  assert.deepEqual(keys, [
    'playbook:new-web-app',
    'kit:personal:interactive-scroll-site',
    'kit:gamedev/kickoff-kit-v2',
    'kit:bad.id-with-spaces',
  ]);
  for (const key of keys) assert.ok(isNoteKey(key));
});

test('collectionIssues separates external table-ref links from missing local skills without counting them in total', () => {
  const paragonKit: ExternalKit = {
    ...kit,
    skills: [
      { name: 'gsap-scroll', source: 'table-ref', url: 'https://github.com/example/gsap', summary: 'Ext', isInstalledGlobally: false, installedInHarnesses: [] },
      { name: 'design', source: 'table-ref', url: 'https://github.com/example/design', summary: 'Local', isInstalledGlobally: false, installedInHarnesses: ['codex'] },
      { name: 'bundled-only', source: 'bundled', summary: 'Bundled', bundledFilePath: '/kits/scroll/skills/bundled-only/SKILL.md', isInstalledGlobally: false, installedInHarnesses: [] },
    ],
  };
  const externalOnly = collectionIssues(paragonKit, scan);
  assert.deepEqual({ ext: externalOnly.externalSkills, miss: externalOnly.missingSkills, total: externalOnly.total },
    { ext: ['gsap-scroll'], miss: [], total: 0 });
  const mixedKit: ExternalKit = {
    ...paragonKit,
    skills: [...paragonKit.skills, { name: 'missing-local', source: 'library-ref', summary: '', isInstalledGlobally: false, installedInHarnesses: [] }],
  };
  for (const env of [scan, { ...scan, harnesses: [] }]) {
    const res = collectionIssues(mixedKit, env);
    assert.deepEqual({ ext: res.externalSkills, miss: res.missingSkills, total: res.total },
      { ext: ['gsap-scroll'], miss: ['missing-local'], total: 1 });
  }
  const book = collectionIssues({ ...playbook, skills: [{ name: 'gone', isAvailable: false, origins: [], russianCommand: null }], mcps: [] }, scan);
  assert.deepEqual({ ext: book.externalSkills, miss: book.missingSkills, total: book.total },
    { ext: [], miss: ['gone'], total: 1 });
});
