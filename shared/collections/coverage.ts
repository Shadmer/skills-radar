import type { HarnessId, ScanSnapshot } from '../contracts/index.js';
import { combineStates, connectionState, ownerState, pluginState, type CoverageState } from '../availability.js';
import type { Collection } from './catalog.js';

type Sources = Pick<ScanSnapshot, 'harnesses' | 'skills' | 'plugins' | 'mcpServers'>;
export type { CoverageState };
type Requirement = { type: 'skill' | 'plugin' | 'mcp'; name: string; command?: string | null };

function normalized(name: string) {
  return name.trim().toLowerCase();
}

function checkSource(requirement: Requirement, id: HarnessId, scan: Sources): CoverageState {
  const { plugins } = scan;
  const name = normalized(requirement.name);
  if (requirement.type === 'plugin') return pluginState(plugins, id, name);
  if (requirement.type === 'mcp') {
    const entry = scan.mcpServers.find(server => normalized(server.name) === name);
    return combineStates((entry?.connections ?? [])
      .filter(connection => connection.harnessId === id)
      .map(connection => connectionState(plugins, connection)));
  }
  return combineStates(scan.skills
    .filter(skill => normalized(skill.name) === name && skill.harnessIds.includes(id))
    .map(skill => skill.origin === 'harness-plugin' ? ownerState(plugins, id, skill.pluginName) : 'found'));
}

// Compare sources within each harness. A match in a different harness never completes this one.
export function collectionCoverage(item: Collection, scan: Sources) {
  const targets = 'promptTemplate' in item ? item.harnesses ?? [] : [];
  const matchesHarness = (name: string, id: HarnessId, label: string) =>
    [normalized(id), normalized(label)].includes(normalized(name));
  const harnesses = scan.harnesses.filter(harness => harness.status !== 'not-found' &&
    (!targets.length || targets.some(target => matchesHarness(target, harness.id, harness.displayName))));
  const unavailable = targets.filter(target =>
    !harnesses.some(harness => matchesHarness(target, harness.id, harness.displayName)));

  const requirements: Requirement[] = item.skills.map(skill => ({
    type: 'skill', name: skill.name, command: 'russianCommand' in skill ? skill.russianCommand : null,
  }));
  if ('promptTemplate' in item) {
    for (const name of item.plugins ?? []) requirements.push({ type: 'plugin', name });
    for (const { name } of item.mcps) requirements.push({ type: 'mcp', name });
  } else if (item.mcps?.length) {
    for (const { name } of item.mcps) requirements.push({ type: 'mcp', name });
  }
  const rows = requirements.map(requirement => ({
    ...requirement,
    states: harnesses.map(harness => checkSource(requirement, harness.id, scan)),
  }));
  return { harnesses, unavailable, rows };
}

export interface CollectionIssues {
  missingSkills: string[];
  externalSkills: string[];
  disabledSkills: string[];
  missingMcps: string[];
  disabledMcps: string[];
  missingPlugins: string[];
  disabledPlugins: string[];
  unavailableHarnesses: string[];
  missingCount: number;
  disabledCount: number;
  total: number;
}

export function collectionIssues(item: Collection, scan: Sources): CollectionIssues {
  const { harnesses, unavailable, rows } = collectionCoverage(item, scan);
  const bundledSkills = new Set(
    'prompts' in item
      ? item.skills.filter(s => s.source === 'bundled' && s.bundledFilePath).map(s => normalized(s.name))
      : [],
  );
  const tableRefSkills = new Map(
    'prompts' in item
      ? item.skills.filter(s => s.source === 'table-ref').map(s => [normalized(s.name), s] as const)
      : [],
  );
  const missingSkills: string[] = [];
  const externalSkills: string[] = [];
  const disabledSkills: string[] = [];
  const missingMcps: string[] = [];
  const disabledMcps: string[] = [];
  const missingPlugins: string[] = [];
  const disabledPlugins: string[] = [];

  for (const row of rows) {
    const key = normalized(row.name);
    if (row.type === 'skill' && bundledSkills.has(key)) continue;
    const tableRef = row.type === 'skill' ? tableRefSkills.get(key) : undefined;
    const inScanSkills = row.type === 'skill' && scan.skills.some(skill => normalized(skill.name) === key);
    if (harnesses.length === 0) {
      if (row.type === 'skill') {
        if (!inScanSkills) {
          if (tableRef) {
            if (!tableRef.isInstalledGlobally) externalSkills.push(row.name);
          } else {
            missingSkills.push(row.name);
          }
        }
      } else if (row.type === 'mcp') {
        missingMcps.push(row.name);
      } else {
        missingPlugins.push(row.name);
      }
      continue;
    }
    if (row.states.some(state => state === 'found' || state === 'ambiguous')) continue;
    if (row.states.some(state => state === 'disabled')) {
      if (row.type === 'skill') disabledSkills.push(row.name);
      else if (row.type === 'mcp') disabledMcps.push(row.name);
      else disabledPlugins.push(row.name);
      continue;
    }
    if (row.states.every(state => state === 'missing')) {
      if (row.type === 'skill') {
        if (tableRef) {
          if (!tableRef.isInstalledGlobally && !inScanSkills) externalSkills.push(row.name);
        } else {
          missingSkills.push(row.name);
        }
      } else if (row.type === 'mcp') {
        missingMcps.push(row.name);
      } else {
        missingPlugins.push(row.name);
      }
    }
  }

  const missingCount = missingSkills.length + missingMcps.length + missingPlugins.length + unavailable.length;
  const disabledCount = disabledSkills.length + disabledMcps.length + disabledPlugins.length;
  return {
    missingSkills,
    externalSkills,
    disabledSkills,
    missingMcps,
    disabledMcps,
    missingPlugins,
    disabledPlugins,
    unavailableHarnesses: unavailable,
    missingCount,
    disabledCount,
    total: missingCount + disabledCount,
  };
}
