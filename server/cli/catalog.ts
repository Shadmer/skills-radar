import { mcpWarning, pluginStatusDetail, pluginStatusLabel } from '../../shared/availability.js';
import { matchesCollection } from '../../shared/collections/catalog.js';
import type { RadarConfig, SkillItem } from '../../shared/contracts/index.js';
import { mcpPreview, pluginSummary } from '../../shared/labels.js';
import { libraryCards, matchesSkill } from '../../shared/library.js';
import { matches, matchesMcp, searchRank } from '../../shared/search.js';
import { createRedactor } from '../security/redact.js';
import { getPlaybooks } from '../services/playbooksService.js';
import { createScanService } from '../services/scanService.js';

export const types = {
  skills: 'Скиллы', scenarios: 'Сценарии', plugins: 'Плагины', mcp: 'MCP', hooks: 'Хуки', projects: 'Проекты',
};
export type Group = keyof typeof types;
export type Command = Group | 'summary' | 'search' | 'show';

export interface Row extends Pick<SkillItem, 'scenarioMode' | 'scenarioWhen' | 'scenarioSteps'> {
  group: Group;
  id: string;
  name: string;
  title: string;
  summary: string;
  command?: string;
  tags?: string[];
  isRadar?: boolean;
  category?: string;
  skills?: string[];
  mcps?: string[];
}

interface Candidate extends Row {
  matchesQuery?: boolean;
  replaces?: string;
}

export function cleanText(value: string) {
  return value.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();
}

export async function inspectCatalog(config: RadarConfig, command: Command, query: string, builtin: boolean) {
  const redactor = createRedactor(config.security);
  // No HTTP listener, folder picker, hook execution, note fields or raw MCP commands in the CLI.
  const scanner = createScanService(config, redactor);
  const scan = await scanner.getScan({ includeBuiltin: builtin, includeNotes: false });
  const grouped = Object.hasOwn(types, command);
  const wants = (group: Group) => !grouped || command === group;
  const [books, projects] = await Promise.all([
    wants('scenarios') ? getPlaybooks(config, scan) : null,
    wants('projects') ? scanner.getProjects() : null,
  ]);

  const counts: Record<Group, number> = { skills: 0, scenarios: 0, plugins: 0, mcp: 0, hooks: 0, projects: 0 };
  const rows: Row[] = [];
  const clean = (value: string) => cleanText(redactor.redactText(value, '.md').content);
  function add(row: Candidate) {
    if (!wants(row.group)) return;
    counts[row.group]++;
    if (command === 'summary') return;
    const target = query.toLowerCase();
    if (command === 'show') {
      const previous = row.replaces ? [row.replaces, '$' + row.replaces, 'skill:' + row.replaces] : [];
      if (![row.id, row.name, row.title, row.command?.startsWith('$') ? row.command : undefined, ...previous]
        .some(value => value?.toLowerCase() === target)) return;
    } else if (query && !row.matchesQuery && !matches(query, row.name, row.title, row.summary,
      row.command, ...row.tags ?? [], ...row.skills ?? [], ...row.mcps ?? [])) return;
    const { id, group, name, title, summary } = row;
    rows.push({
      id: clean(id), group, name: clean(name), title: clean(title), summary: clean(summary),
      ...(row.command && { command: clean(row.command) }),
      ...(row.tags?.length && { tags: row.tags.map(clean) }),
      ...(row.isRadar && { isRadar: true }),
      ...(row.category && { category: clean(row.category) }),
      ...(row.scenarioMode && { scenarioMode: row.scenarioMode }),
      ...(row.scenarioWhen && { scenarioWhen: clean(row.scenarioWhen) }),
      ...(row.scenarioSteps && { scenarioSteps: row.scenarioSteps.map(clean) }),
      ...(row.skills?.length && { skills: row.skills.map(clean) }),
      ...(row.mcps?.length && { mcps: row.mcps.map(clean) }),
    });
  }

  if (wants('scenarios') || wants('skills')) {
    for (const card of libraryCards(scan, books)) {
      const row = { name: card.name, title: card.title, summary: card.summary, command: card.command };
      if (card.kind === 'kit') {
        add({
          ...row, group: 'scenarios', id: card.key, skills: card.item.skills.map(ref => ref.name),
          mcps: card.item.mcps?.map(ref => ref.name),
          matchesQuery: !!query && matchesCollection(query, card.item),
        });
      } else {
        add({
          ...row, group: card.item.isScenario ? 'scenarios' : 'skills', id: card.item.id, skills: card.item.skillRefs,
          category: card.item.isScenario ? card.item.category ?? undefined : undefined,
          scenarioMode: card.item.scenarioMode, scenarioWhen: card.item.scenarioWhen, scenarioSteps: card.item.scenarioSteps,
          tags: card.item.tags, isRadar: card.item.isRadar, replaces: card.item.replaces,
          matchesQuery: !!query && matchesSkill(query, card.item, ...card.item.harnessIds),
        });
      }
    }
  }
  for (const p of scan.plugins) add({
    group: 'plugins', id: p.id, name: p.slug, title: p.displayName, skills: p.skillNames, tags: p.tags,
    summary: [p.harnessId, pluginStatusLabel(p), pluginSummary(p), command === 'show' && pluginStatusDetail(p)]
      .filter(Boolean).join(' · '),
  });
  for (const m of scan.mcpServers) {
    const { title, summary, sources: labels } = mcpPreview(m, scan.plugins);
    const sources = [...new Set(m.connections.map(c => c.harnessId))];
    add({ group: 'mcp', id: m.noteKey, name: m.name, title,
      matchesQuery: !!query && matchesMcp(query, m.name, title, summary, ...sources, ...labels),
      summary: [...sources, mcpWarning(scan.plugins, m.connections)].filter(Boolean).join(' · ') });
  }
  for (const hook of scan.hooks ?? []) add({
    group: 'hooks', id: hook.noteKey, name: hook.name, title: hook.name,
    summary: [hook.source, hook.event, hook.projectName].filter(Boolean).join(' · '),
  });
  for (const project of projects?.data ?? []) add({
    group: 'projects', id: 'project:' + project.id, name: project.name, title: project.name,
    summary: [project.rootId, ...project.markers].join(' · '),
  });

  const rank = (row: Row) => searchRank(query, row.title, row.name, row.group === 'mcp' ? 'MCP ' + row.title : null);
  rows.sort((a, b) => (query ? rank(a) - rank(b) : 0) || a.title.localeCompare(b.title, 'ru'));
  const warnings = [...scan.warnings, ...books?.warnings ?? [], ...projects?.warnings ?? []]
    .map(w => clean(w.source + ' · ' + w.message));
  return { rows, counts, warnings: [...new Set(warnings)] };
}
