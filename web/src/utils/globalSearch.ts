import {
  collectionNoteKey, collectionPreview, collectionSource, matchesCollection, type Collection,
} from '../../../shared/collections/catalog.js';
import type { NoteKey, PlaybooksResponse, ProjectsResponse, ScanSnapshot } from '../../../shared/contracts/index.js';
import { mcpPreview, pluginSummary, skillSummary } from '../../../shared/labels.js';
import { matchesProject, projectLocation } from '../../../shared/projectCatalog.js';
import { matches, matchesMcp, searchRank } from '../../../shared/search.js';
import { catalogTags } from '../../../shared/tags.js';
import { collectionCommand, collectionName, favoriteKey, legacyCollections, skillCommand, skillTitle } from '../../../shared/library.js';
import type { Section } from '../state/useNavigation.js';
import { emptyFilters, filterPlugins, filterSkills, scenarioBadge, skillKind } from './catalogFilter.js';
import { harnessLabel, ruleOwnerLabel } from './format.js';
import { guideTitle } from './guideTitle.js';
import { emptyHookFilters, filterHooks, hookLocation, hookSourceLabel } from './hooksFilter.js';

export type ResultAction =
  | { kind: 'file'; path: string; title: string; noteKey?: NoteKey }
  | { kind: 'go'; section: Section; query: string; pluginId?: string }
  | { kind: 'collection'; item: Collection }
  | { kind: 'hook'; id: string }
  | { kind: 'skill'; id: string }
  | { kind: 'project'; id: string; path: string };

export interface SearchResult {
  id: string;
  type: string;
  location?: string;
  title: string;
  summary: string;
  tags?: string[];
  invokeText?: string;
  canFavorite?: boolean;
  name?: string;
  isCommand?: boolean;
  action: ResultAction;
}

export function findGlobalResults(
  scan: ScanSnapshot,
  playbooks: PlaybooksResponse | null,
  projects: ProjectsResponse | null,
  query: string,
): SearchResult[] {
  const rows: SearchResult[] = [];
  const notes = scan.notes.notes;
  for (const skill of filterSkills(scan, emptyFilters, query, 'all')) {
    const title = skillTitle(skill);
    const invokeText = skillCommand(skill);
    rows.push({
      id: favoriteKey(skill), type: skillKind(skill), location: scenarioBadge(skill)?.text,
      title,
      tags: catalogTags(skill, notes[skill.noteKey]),
      summary: (title !== skill.name ? skill.name + ' · ' : '') + skillSummary(skill),
      invokeText,
      canFavorite: true, name: skill.name,
      isCommand: true,
      action: { kind: 'skill', id: skill.id },
    });
  }
  for (const plugin of filterPlugins(scan, emptyFilters, query, 'all')) {
    const defaultPrompt = Array.isArray(plugin.defaultPrompt) ? plugin.defaultPrompt.join('\n') : plugin.defaultPrompt;
    rows.push({
      id: 'plugin:' + plugin.id, type: 'Плагин · ' + harnessLabel(plugin.harnessId),
      title: plugin.displayName,
      tags: catalogTags(plugin, notes[plugin.noteKey]),
      summary: pluginSummary(plugin),
      invokeText: defaultPrompt || undefined,
      action: { kind: 'go', section: 'plugins', query: '', pluginId: plugin.id },
    });
  }
  for (const mcp of scan.mcpServers) {
    const { title, summary, sources } = mcpPreview(mcp, scan.plugins);
    const note = notes[mcp.noteKey];
    if (matchesMcp(query, mcp.name, title, summary, ...sources,
      note?.comment, ...note?.tags ?? [],
      ...mcp.connections.map((c) => harnessLabel(c.harnessId)))) {
      rows.push({
        id: 'mcp:' + mcp.name, type: 'MCP', title, summary,
        action: { kind: 'go', section: 'mcp', query: mcp.name },
      });
    }
  }
  for (const hook of filterHooks(scan, emptyHookFilters, query, 'all')) {
    const title = hook.name;
    rows.push({
      id: 'hook:' + hook.id, type: 'Хук',
      location: hookSourceLabel(hook.source) + ' · ' + hookLocation(hook),
      title,
      summary: `${hook.event} · ${hook.command}`,
      action: { kind: 'hook', id: hook.id },
    });
  }
  for (const item of legacyCollections(scan, playbooks)) {
    const note = notes[collectionNoteKey(item)];
    if (matchesCollection(query, item, '', note)) {
      const preview = collectionPreview(item);
      rows.push({
        id: favoriteKey(item), type: 'Старый формат', location: collectionSource(item),
        title: preview.title, summary: preview.summary, name: collectionName(item),
        invokeText: collectionCommand(item), canFavorite: true,
        action: { kind: 'collection', item },
      });
    }
  }
  for (const doc of scan.rulesAndGuides) {
    const owner = ruleOwnerLabel(doc, 'Общая библиотека');
    const title = guideTitle(doc.name);
    if (matches(query, title, doc.name, owner, 'правила')) {
      rows.push({
        id: 'doc:' + owner + ':' + doc.path, type: 'Правила',
        location: owner,
        title,
        summary: `${owner} · ${doc.name}`,
        action: { kind: 'file', path: doc.path, title: `${owner} · ${doc.name}` },
      });
    }
  }
  for (const project of projects?.data ?? []) {
    if (matchesProject(query, project)) {
      rows.push({
        id: 'project:' + project.path, type: 'Проект', title: project.name, summary: project.path,
        action: { kind: 'project', id: project.id, path: project.path },
        location: projectLocation(project),
      });
    }
  }
  const score = (result: SearchResult) => searchRank(query, result.title, result.name,
    result.type === 'MCP' ? 'MCP ' + result.title : null, result.isCommand ? result.invokeText : null);
  return rows.sort((a, b) => score(a) - score(b));
}
