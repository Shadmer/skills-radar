import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { collectionNoteKey } from '../../shared/collections/catalog.js';
import { collectionIssues } from '../../shared/collections/coverage.js';
import type { ExternalKit, ResolvedPlaybook } from '../../shared/contracts/index.js';
import { claudeCodeDetector } from '../harnesses/claudeCodeDetector.js';
import { codexDetector } from '../harnesses/codexDetector.js';
import { cursorDetector } from '../harnesses/cursorDetector.js';
import { scanGlobalLibrary } from '../scanners/globalLibraryScanner.js';
import { scanKits, scanKitSources } from '../scanners/kitsScanner.js';
import { createRedactor } from '../security/redact.js';
import { windowsFolderPicker } from '../services/folderPicker.js';
import { isNoteKey } from '../../shared/noteKey.js';
import { createScanService } from '../services/scanService.js';
import { markdownIntro } from '../utils/frontmatter.js';
import { createRefreshCache } from '../utils/refreshCache.js';
import { makeFixture } from './fixtures.js';

test('codexDetector scopes plugin MCPs by configKey across marketplaces and normalizes \\\\?\\ trusted paths', async t => {
  const { config, at, write } = await makeFixture(t);
  const projectDir = at('projects', 'WinApp');
  await write(join(projectDir, 'AGENTS.md'), '# WinApp');
  const verbatimPath = process.platform === 'win32' ? '\\\\?\\' + projectDir : projectDir;
  await write(at('codex', 'config.toml'), [
    `[projects.'${verbatimPath}']`,
    'trust_level = "trusted"',
    '[plugins."tools@market-a"]',
    'enabled = true',
    '[plugins."tools@market-b"]',
    'enabled = false',
  ].join('\n'));
  for (const market of ['market-a', 'market-b']) {
    const pluginDir = at('codex', 'plugins', 'cache', market, 'tools', '1.0.0');
    await write(join(pluginDir, '.codex-plugin', 'plugin.json'), { name: 'Tools ' + market, version: '1.0.0' });
    await write(join(pluginDir, '.mcp.json'), {
      mcpServers: { ['svc-' + market]: { command: 'node' } },
    });
  }

  const redactor = createRedactor(config.security);
  const service = createScanService(config, redactor);
  const scan = await service.getScan();
  const projects = await service.getProjects();
  assert.equal(projects.data.find(p => p.name === 'WinApp')?.isCodexTrusted, true);

  const svcA = scan.mcpServers.find(m => m.name === 'svc-market-a');
  const svcB = scan.mcpServers.find(m => m.name === 'svc-market-b');
  assert.equal(svcA?.connections[0].pluginName, 'tools@market-a');
  assert.equal(svcA?.connections[0].isEnabled, true);
  assert.equal(svcB?.connections[0].pluginName, 'tools@market-b');
  assert.equal(svcB?.connections[0].isEnabled, false);
});

test('claudeCodeDetector and cursorDetector detect settings MCPs, tilde/CLAUDE.md rule links, and cursor/mcp.json', async t => {
  const { config, at, write } = await makeFixture(t);
  const redactor = createRedactor(config.security);

  // 1) Claude Code with @~/.agents/AGENTS.md and settings.json MCPs.
  await write(at('claude', 'CLAUDE.md'), '@~/.agents/AGENTS.md\n');
  await write(at('claude', 'settings.json'), {
    mcpServers: { docs: { command: 'npx', env: { API_KEY: 'secret' } } },
  });
  const tildeConfig = { ...config, paths: { ...config.paths, globalAgentsDir: join(homedir(), '.agents') } };
  const claudeTilde = await claudeCodeDetector.detect({ config: tildeConfig, redactor });
  assert.equal(claudeTilde.report.status, 'installed');
  assert.equal(claudeTilde.report.isGlobalAgentsLinked, true);
  assert.deepEqual(claudeTilde.mcps.map(m => m.name), ['docs']);
  assert.deepEqual(claudeTilde.mcps[0].envKeys, ['API_KEY']);

  // 2) Claude Code linking ~/.agents/CLAUDE.md (both tilde and absolute global CLAUDE.md).
  await write(at('claude', 'CLAUDE.md'), 'See ~/.agents/CLAUDE.md for shared rules.\n');
  const claudeTildeMd = await claudeCodeDetector.detect({ config: tildeConfig, redactor });
  assert.equal(claudeTildeMd.report.isGlobalAgentsLinked, true);

  await write(at('claude', 'CLAUDE.md'), 'See ' + at('agents', 'CLAUDE.md').replaceAll('\\', '/'));
  const claudeAbsMd = await claudeCodeDetector.detect({ config, redactor });
  assert.equal(claudeAbsMd.report.isGlobalAgentsLinked, true);

  // 3) Cursor with mcp.json and rules/.
  await write(at('cursor', 'mcp.json'), {
    mcpServers: { linear: { url: 'https://mcp.linear.app/sse', headers: { Authorization: 'Bearer secret' } } },
  });
  await write(at('cursor', 'rules', 'style.mdc'), '# Style');
  const cursorRes = await cursorDetector.detect({ config, redactor });
  assert.equal(cursorRes.report.status, 'installed');
  assert.deepEqual(cursorRes.mcps.map(m => ({ name: m.name, transport: m.transport, host: m.urlHost })), [
    { name: 'linear', transport: 'sse', host: 'mcp.linear.app' },
  ]);
  assert.ok(cursorRes.report.configPaths.some(p => p.endsWith('mcp.json')));
  assert.ok(cursorRes.report.configPaths.some(p => p.endsWith('rules')));

  // codexDetector also accepts CLAUDE.md reference in AGENTS.md.
  await write(at('codex', 'AGENTS.md'), 'Read ' + at('agents', 'CLAUDE.md'));
  const codexRes = await codexDetector.detect({ config, redactor });
  assert.equal(codexRes.report.isGlobalAgentsLinked, true);
});

test('kitsScanner handles lowercase kit.md/skill.md, deduplicates skills by precedence, and collectionNoteKey avoids Cyrillic collisions', async t => {
  const { config, at, write } = await makeFixture(t);
  await write(at('agents', 'kits', 'лендинг', 'kit.md'), '---\ntitle: ignored\n---\n# Лендинг\n\nОписание лендинга.');
  await write(at('agents', 'kits', 'игра', 'KIT.md'), '# Игра\n\nОписание игры.');
  const { kits: personalKits } = await scanKitSources(config, []);
  assert.deepEqual(personalKits.map(k => k.id).sort(), ['personal:игра', 'personal:лендинг']);
  const [kitA, kitB] = personalKits;
  const keyA = collectionNoteKey(kitA);
  const keyB = collectionNoteKey(kitB);
  assert.notEqual(keyA, keyB);
  assert.ok(isNoteKey(keyA));
  assert.ok(isNoteKey(keyB));
  assert.equal(collectionNoteKey({ ...kitA, id: 'personal:ascii-slug' }), 'kit:personal:ascii-slug');

  // Skill deduplication precedence: bundled > table-ref > library-ref (case-insensitive).
  await write(at('kits', 'dedup', 'SKILLS.md'), [
    'В общей библиотеке доступны: `Alpha`, `Beta`, `Gamma`.',
    '| Навык | Ссылка | Описание |',
    '| --- | --- | --- |',
    '| `alpha` | [A](https://example.com/a) | Table A |',
    '| `Beta` | [B](https://example.com/b) | Table B |',
    '| `beta` | [B2](https://example.com/b2) | Duplicate table |',
  ].join('\n'));
  await write(at('kits', 'dedup', 'skills', 'Alpha', 'SKILL.md'), '---\nname: alpha\n---\n# Alpha');
  const { kits: [dedup] } = await scanKits(config.paths.kitsDir, []);
  assert.deepEqual(dedup.skills.map(s => [s.name.toLowerCase(), s.source]), [
    ['beta', 'table-ref'],
    ['alpha', 'bundled'],
    ['gamma', 'library-ref'],
  ]);

  if (process.platform === 'win32') {
    await write(at('agents', 'skills', 'lower-skill', 'skill.md'), '---\nname: lower-skill\n---\n# Lower');
    const lib = await scanGlobalLibrary(config);
    const found = lib.skills.find(s => s.name === 'lower-skill');
    assert.ok(found);
    assert.equal(found.category, null);
    assert.ok(found.filePath.endsWith('skill.md'));
  }
});

test('refreshCache ignores stale concurrent refreshes, markdownIntro skips frontmatter/fences/breaks, coverage reports missing MCPs/plugins', async () => {
  let resolveFirst!: (value: string) => void;
  let resolveSecond!: (value: string) => void;
  let calls = 0;
  const cache = createRefreshCache(60_000, () => {
    calls++;
    return new Promise<string>(resolve => {
      if (calls === 1) resolveFirst = resolve;
      else resolveSecond = resolve;
    });
  });
  const first = cache(true);
  const second = cache(true);
  resolveSecond('fresh');
  assert.equal(await second, 'fresh');
  resolveFirst('stale');
  assert.equal(await first, 'stale');
  assert.equal(await cache(false), 'fresh');

  const md = [
    '---',
    'name: sample',
    'description: frontmatter line',
    '---',
    '',
    '```bash',
    '# not a heading',
    'echo not a summary',
    '```',
    '',
    '# Real Heading',
    '',
    '---',
    '***',
    '_ _ _',
    '',
    '~~~yaml',
    'also: skipped',
    '~~~',
    '',
    'Actual intro paragraph.',
  ].join('\n');
  assert.deepEqual(markdownIntro(md), { title: 'Real Heading', summary: 'Actual intro paragraph.' });

  const playbook: ResolvedPlaybook = {
    id: 'demo', title: 'Demo', category: 'dev', summary: '', promptTemplate: '', placeholders: [], steps: [],
    skills: [{ name: 'missing-skill', isAvailable: false, origins: [], russianCommand: null }],
    mcps: [{ name: 'context7', isAvailable: false, harnesses: [] }],
    plugins: ['figma'],
    updatedAt: '2026-01-01', updatedBy: 'user',
  };
  const emptyEnv = { harnesses: [], skills: [], plugins: [], mcpServers: [] };
  const issues = collectionIssues(playbook, emptyEnv);
  assert.deepEqual(issues.missingSkills, ['missing-skill']);
  assert.deepEqual(issues.missingMcps, ['context7']);
  assert.deepEqual(issues.missingPlugins, ['figma']);
  assert.equal(issues.missingCount, 3);
  assert.equal(issues.total, 3);

  // Also ensure ExternalKit with non-ASCII ID still fits <= 160 chars.
  const longKit: ExternalKit = {
    id: 'personal:' + 'a'.repeat(180) + 'тест',
    group: null, title: 'T', summary: '', path: '/k', prompts: [], docs: [], assets: [], skills: [],
  };
  const longKey = collectionNoteKey(longKit);
  assert.ok(longKey.length <= 160);
  assert.ok(isNoteKey(longKey));
});

test('windowsFolderPicker enforces platform, busy lock, and generic failure message without opening a UI dialog', async () => {
  const nonWin = windowsFolderPicker({ platform: 'linux' });
  await assert.rejects(nonWin(), { code: 'BAD_REQUEST' });

  const prevRoot = process.env.SystemRoot;
  let release!: (value: string) => void;
  try {
    process.env.SystemRoot = 'C:\\Windows';
    const blocking = windowsFolderPicker({
      platform: 'win32',
      runner: () => new Promise<string>(resolve => { release = resolve; }),
    });
    const first = blocking('Pick folder');
    await assert.rejects(blocking('Second'), { code: 'CONFLICT' });
    release('F:\\projects');
    assert.equal(await first, 'F:\\projects');

    const failing = windowsFolderPicker({
      platform: 'win32',
      runner: async () => { throw new Error('boom'); },
    });
    await assert.rejects(failing(), { code: 'INTERNAL_ERROR', message: 'Не удалось выбрать папку. Повторите попытку.' });

    process.env.SystemRoot = '';
    await assert.rejects(windowsFolderPicker({ platform: 'win32' })(), { code: 'BAD_REQUEST' });
  } finally {
    if (prevRoot === undefined) delete process.env.SystemRoot;
    else process.env.SystemRoot = prevRoot;
  }
});
