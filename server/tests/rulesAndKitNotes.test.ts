import assert from 'node:assert/strict';
import { once } from 'node:events';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import type {
  ApiErrorResponse, FileViewResponse, PlaybooksResponse, RadarConfig, ScanSnapshot,
} from '../../shared/contracts/index.js';
import { createRadarServer, listenRadar } from '../index.js';
import { createSystemOpenService } from '../services/systemOpen.js';
import { makeFixture } from './fixtures.js';

async function serve(t: TestContext, config: RadarConfig) {
  const server = createRadarServer(config);
  await listenRadar(server, 0);
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    await closed;
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  async function get<T>(path: string, headers?: Record<string, string>) {
    const response = await fetch(base + path, { headers });
    assert.equal(response.status, 200);
    return response.json() as Promise<T>;
  }
  return { base, get };
}

const fileQuery = (path: string) => '/api/file?' + new URLSearchParams({ path });

test('harness rule files live in rulesAndGuides (not configPaths) and stay readable via /api/file and systemOpen', async t => {
  const { config, at, write } = await makeFixture(t);
  const globalAgents = at('agents', 'AGENTS.md');
  const globalClaude = at('agents', 'CLAUDE.md');
  const retiredGuide = at('agents', 'guides', 'SKILL_COMMANDS.md');
  const linkLine = 'Shared: ' + globalAgents.replaceAll('\\', '/');
  const geminiAgents = at('gemini', 'config', 'AGENTS.md');
  const geminiSkills = at('gemini', 'config', 'skills.json');
  const geminiMcp = at('gemini', 'config', 'mcp_config.json');
  const codexAgents = at('codex', 'AGENTS.md');
  const codexConfig = at('codex', 'config.toml');
  const claudeRules = at('claude', 'CLAUDE.md');

  await write(globalAgents, '# Global AGENTS');
  await write(globalClaude, '# Global CLAUDE');
  await write(retiredGuide, '| Команда | Скилл | Для чего |\n| --- | --- | --- |\n| Тест | `demo` | Игнор |');
  await write(at('agents', 'skills', 'demo', 'SKILL.md'), '---\nname: demo\n---\n');
  await write(geminiAgents, linkLine);
  await write(geminiSkills, { entries: [{ path: at('agents', 'skills') }] });
  await write(geminiMcp, { mcpServers: {} });
  await write(codexAgents, linkLine);
  await write(codexConfig, '');
  await write(claudeRules, linkLine);

  const { base, get } = await serve(t, config);
  const scan = await get<ScanSnapshot>('/api/scan');

  const docs = scan.rulesAndGuides.map(doc => ({ name: doc.name, path: doc.path, harnessId: doc.harnessId ?? null }));
  assert.deepEqual(docs, [
    { name: 'AGENTS.md', path: globalAgents, harnessId: null },
    { name: 'CLAUDE.md', path: globalClaude, harnessId: null },
    { name: 'AGENTS.md', path: geminiAgents, harnessId: 'antigravity' },
    { name: 'AGENTS.md', path: codexAgents, harnessId: 'codex' },
    { name: 'CLAUDE.md', path: claudeRules, harnessId: 'claudeCode' },
  ]);

  const byId = new Map(scan.harnesses.map(h => [h.id, h]));
  assert.deepEqual(byId.get('antigravity')?.configPaths.sort(), [geminiMcp, geminiSkills].sort());
  assert.deepEqual(byId.get('codex')?.configPaths, [codexConfig]);
  assert.deepEqual(byId.get('claudeCode')?.configPaths, []);
  assert.equal(byId.get('claudeCode')?.status, 'installed');
  assert.equal(byId.get('claudeCode')?.isGlobalAgentsLinked, true);

  for (const allowed of [globalAgents, globalClaude, geminiAgents, codexAgents, claudeRules]) {
    const viewed = await get<FileViewResponse>(fileQuery(allowed));
    assert.ok(viewed.content.length > 0);
  }
  const blockedGuide = await fetch(base + fileQuery(retiredGuide));
  assert.equal(blockedGuide.status, 403);
  assert.equal((await blockedGuide.json() as ApiErrorResponse).error.code, 'PATH_NOT_ALLOWED');

  const opened: string[] = [];
  const open = createSystemOpenService(async cmd => { opened.push(cmd.args.join(' ')); }, 'linux');
  for (const ruleFile of [globalAgents, globalClaude, geminiAgents, codexAgents, claudeRules]) {
    assert.equal((await open.open({ path: ruleFile, mode: 'file' }, config)).ok, true);
    assert.equal((await open.open({ path: ruleFile, mode: 'reveal' }, config)).ok, true);
  }
  assert.equal(opened.length, 10);
});

test('GET /api/playbooks exposes personalKitsDir only when primary agents/kits exists and allows revealing it', async t => {
  const { config, at, write } = await makeFixture(t);
  const team = at('team');
  await write(join(team, 'AGENTS.md'), '# Team');
  config.libraries = [{ id: 'team', label: 'Team', path: team }];
  const { get } = await serve(t, config);

  const absent = await get<PlaybooksResponse>('/api/playbooks');
  assert.equal(absent.personalKitsDir, null);

  const kitsDir = at('agents', 'kits');
  await write(join(kitsDir, 'scroll-site', 'KIT.md'), '# Scroll Site');
  const present = await get<PlaybooksResponse>('/api/playbooks');
  assert.equal(present.personalKitsDir, kitsDir);

  const secondary = await get<PlaybooksResponse>('/api/playbooks', { 'X-Radar-Library': 'team' });
  assert.equal(secondary.personalKitsDir, null);

  const open = createSystemOpenService(async () => undefined, 'linux');
  assert.equal((await open.open({ path: kitsDir, mode: 'reveal' }, config)).ok, true);
});
