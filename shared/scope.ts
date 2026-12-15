import { sharedMcp } from './availability.js';
import type { HarnessId, ScanSnapshot } from './contracts/index.js';

export const harnessIds: HarnessId[] = ['antigravity', 'codex', 'claudeCode', 'cursor'];

export function selectedEnvironment(scan: ScanSnapshot, selection: HarnessId[] | null): ScanSnapshot {
  const harnesses = scan.harnesses.filter(h => selection ? selection.includes(h.id) : h.status !== 'not-found');
  const ids = new Set(harnesses.map(h => h.id));
  const plugins = scan.plugins.filter(plugin => ids.has(plugin.harnessId));
  const skills = scan.skills.flatMap(skill => {
    const harnessIds = skill.harnessIds.filter(id => ids.has(id));
    // The user's library remains browsable even if no harness reports a link to it.
    return skill.origin === 'global' || harnessIds.length ? [{ ...skill, harnessIds }] : [];
  });
  const mcpServers = scan.mcpServers.flatMap(entry => {
    const connections = entry.connections.filter(connection => ids.has(connection.harnessId));
    return connections.length ? [{
      ...entry, connections, isSharedAcrossInstalled: sharedMcp(connections, harnesses, plugins),
    }] : [];
  });
  const rulesAndGuides = scan.rulesAndGuides.filter(doc => !doc.harnessId || ids.has(doc.harnessId));
  const hooks = (scan.hooks ?? []).filter(hook => hook.source === 'shared' || ids.has(hook.source));
  return {
    ...scan, skills, plugins, mcpServers, hooks, harnesses, rulesAndGuides,
    stats: {
      ...scan.stats, harnessCount: harnesses.length, installedHarnessCount: harnesses.filter(h => h.status === 'installed').length,
      pluginCount: plugins.length, mcpCount: mcpServers.length, hookCount: hooks.length, skillCount: skills.length,
      builtinSkillCount: skills.filter(item => item.origin === 'harness-builtin').length,
    },
  };
}
