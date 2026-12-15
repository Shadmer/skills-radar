import assert from 'node:assert/strict';
import test from 'node:test';

import { combineStates, connectionState, isActivePlugin, pluginState } from '../../shared/availability.js';
import { collectionCoverage } from '../../shared/collections/coverage.js';
import type { HarnessMcp, PluginItem } from '../../shared/contracts/index.js';
import { selectedEnvironment } from '../../shared/scope.js';
import { createRedactor } from '../security/redact.js';
import { getPlaybooks } from '../services/playbooksService.js';
import { createScanService } from '../services/scanService.js';
import { buildSummary } from '../services/summaryService.js';
import { makeFixture } from './fixtures.js';

test('a disabled Antigravity plugin overrides an enabled MCP in the scan, summary and playbook', async t => {
  const { config, at, write } = await makeFixture(t);
  await write(at('gemini', 'config', 'skills.json'), { entries: [] });
  await write(at('gemini', 'config', 'mcp_config.json'), { mcpServers: {} });
  await write(at('gemini', 'config', 'plugins', 'maps', 'plugin.json'), { enabled: false });
  await write(at('gemini', 'config', 'plugins', 'maps', 'mcp_config.json'), {
    mcpServers: { terrain: { command: 'maps', enabled: true } },
  });
  await write(at('codex', 'config.toml'), '[mcp_servers.terrain]\nenabled = true');
  await write(config.paths.playbooksFile, {
    playbooks: [{
      id: 'map', title: 'Map', category: 'work', summary: 'Map', skills: [], mcps: ['terrain'],
      steps: [], promptTemplate: 'Map', updatedBy: 'user', updatedAt: '2026-12-12',
    }],
  });
  const redactor = createRedactor(config.security);
  const service = createScanService(config, redactor);
  const scan = await service.getScan();
  const [entry] = scan.mcpServers;
  assert.equal(entry.connections.find(c => c.harnessId === 'antigravity')?.isEnabled, false);
  assert.equal(entry.connections.find(c => c.harnessId === 'codex')?.isEnabled, true);
  assert.equal(entry.isSharedAcrossInstalled, false);
  assert.equal(selectedEnvironment(scan, null).mcpServers[0].isSharedAcrossInstalled, false);
  const [book] = (await getPlaybooks(config, scan)).data;
  assert.deepEqual(book.mcps[0].harnesses, ['codex']);
  const coverage = collectionCoverage(book, scan);
  assert.deepEqual(coverage.rows[0].states, coverage.harnesses.map(h => h.id === 'codex' ? 'found' : 'disabled'));
  const summary = await buildSummary(config, service, redactor, {
    includeNotes: false, includePlaybooks: false, includeProjects: false,
  });
  assert.match(summary.content, /terrain · .*antigravity \(выкл\.\)/);
});

test('MCP status is scoped by harness and preserves unknown and ambiguous sources', () => {
  const link: HarnessMcp = {
    harnessId: 'antigravity', source: 'plugin', pluginName: 'maps', isEnabled: true,
    transport: 'stdio', command: 'maps', argsPreview: [], urlHost: null, envKeys: [], headerKeys: [],
  };
  const plugin: PluginItem = {
    id: 'plugin:antigravity:maps', noteKey: 'plugin:antigravity:maps', harnessId: 'antigravity',
    slug: 'maps', displayName: 'Maps', marketplace: null, group: 'antigravity-plugin', isEnabled: false,
    manifestPath: 'plugin.json', version: '1', shortDescription: '', defaultPrompt: null, skillNames: [],
  };
  const active = { ...plugin, isEnabled: true };
  const unknownPlugin = { ...plugin, isEnabled: null };
  assert.equal(isActivePlugin(plugin), false);
  assert.equal(isActivePlugin(unknownPlugin), false);
  assert.equal(isActivePlugin(active), true);
  const others: PluginItem[] = [{ ...active, harnessId: 'codex' }];
  assert.equal(connectionState(others, link), 'unknown');
  assert.equal(connectionState([...others, plugin], link), 'disabled');
  assert.equal(connectionState([active], link), 'found');
  assert.equal(connectionState([active], { ...link, isEnabled: null }), 'found');
  assert.equal(connectionState([unknownPlugin], { ...link, isEnabled: null }), 'found');
  assert.equal(connectionState([{ ...active, manifestPath: null }], link), 'unknown');
  assert.equal(connectionState([{ ...unknownPlugin, manifestPath: null }], link), 'unknown');
  assert.equal(connectionState([active, plugin], link), 'ambiguous');
  assert.equal(connectionState([active, plugin], { ...link, isEnabled: false }), 'disabled');
  assert.equal(connectionState([plugin], { ...link, source: 'config' }), 'found');
  assert.equal(connectionState([], { ...link, source: 'config', isEnabled: null }), 'found');
  assert.equal(connectionState([], { ...link, source: 'config', isEnabled: false }), 'disabled');
  assert.equal(combineStates(['disabled', 'found']), 'ambiguous');
  assert.equal(combineStates(['disabled', 'disabled']), 'disabled');
});

test('config MCPs without enabled flag default to active, disabled flags stay false, and plugin configs stay out of harness configPaths', async t => {
  const { config, at, write } = await makeFixture(t);
  const geminiMcp = at('gemini', 'config', 'mcp_config.json');
  const geminiSkills = at('gemini', 'config', 'skills.json');
  const geminiPluginDir = at('gemini', 'config', 'plugins', 'maps');
  const geminiPluginMcp = at('gemini', 'config', 'plugins', 'maps', 'mcp_config.json');
  await write(geminiSkills, { entries: [] });
  await write(geminiMcp, {
    mcpServers: {
      context7: { command: 'npx' },
      stopped: { command: 'node', disabled: true },
    },
  });
  await write(at('gemini', 'config', 'plugins', 'maps', 'plugin.json'), { name: 'Maps' });
  await write(geminiPluginMcp, { mcpServers: { terrain: { command: 'maps' } } });

  const codexConfig = at('codex', 'config.toml');
  const codexPluginDir = at('codex', 'plugins', 'cache', 'created-by-me-remote', 'tools', '1.0.0');
  const codexPluginMcp = at('codex', 'plugins', 'cache', 'created-by-me-remote', 'tools', '1.0.0', '.mcp.json');
  await write(codexConfig, [
    '[plugins."tools@created-by-me-remote"]', 'enabled = true',
    '[plugins."uncached@openai-bundled"]', 'enabled = true',
    '[mcp_servers.context7]', 'url = "https://docs.example.invalid/mcp"',
    '[mcp_servers.stopped]', 'enabled = false', 'command = "node"',
  ].join('\n'));
  await write(at('codex', 'plugins', 'cache', 'created-by-me-remote', 'tools', '1.0.0', '.codex-plugin', 'plugin.json'), {
    name: 'tools', version: '1.0.0',
  });
  await write(codexPluginMcp, { mcpServers: { helper: { command: 'node' } } });

  const scan = await createScanService(config, createRedactor(config.security)).getScan();
  const byName = new Map(scan.mcpServers.map(entry => [entry.name, entry]));
  const c7 = byName.get('context7')!;
  assert.equal(c7.connections.find(c => c.harnessId === 'antigravity')?.isEnabled, true);
  assert.equal(c7.connections.find(c => c.harnessId === 'antigravity')?.configPath, geminiMcp);
  assert.equal(c7.connections.find(c => c.harnessId === 'codex')?.isEnabled, true);
  assert.equal(c7.connections.find(c => c.harnessId === 'codex')?.configPath, codexConfig);
  assert.equal(c7.isSharedAcrossInstalled, true);

  const stopped = byName.get('stopped')!;
  assert.equal(stopped.connections.find(c => c.harnessId === 'antigravity')?.isEnabled, false);
  assert.equal(stopped.connections.find(c => c.harnessId === 'codex')?.isEnabled, false);

  const terrain = byName.get('terrain')!;
  assert.equal(terrain.connections[0].isEnabled, true);
  assert.equal(terrain.connections[0].configPath, geminiPluginMcp);

  const helper = byName.get('helper')!;
  assert.equal(helper.connections[0].isEnabled, true);
  assert.equal(helper.connections[0].configPath, codexPluginMcp);

  const codexReport = scan.harnesses.find(h => h.id === 'codex')!;
  const geminiReport = scan.harnesses.find(h => h.id === 'antigravity')!;
  assert.deepEqual(codexReport.configPaths, [codexConfig]);
  assert.deepEqual(geminiReport.configPaths.sort(), [geminiMcp, geminiSkills].sort());

  const codexPlugin = scan.plugins.find(p => p.harnessId === 'codex' && p.slug === 'tools')!;
  const uncachedPlugin = scan.plugins.find(p => p.harnessId === 'codex' && p.slug === 'uncached')!;
  const geminiPlugin = scan.plugins.find(p => p.harnessId === 'antigravity' && p.slug === 'maps')!;
  assert.equal(codexPlugin.dirPath, codexPluginDir);
  assert.equal(uncachedPlugin.dirPath, null);
  assert.equal(geminiPlugin.dirPath, geminiPluginDir);
  assert.equal(isActivePlugin(uncachedPlugin), true);
  assert.equal(pluginState(scan.plugins, 'codex', 'uncached'), 'unknown');
  assert.equal(isActivePlugin(geminiPlugin), false);
  assert.equal(pluginState(scan.plugins, 'antigravity', 'maps'), 'unknown');
});
