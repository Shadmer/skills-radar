import type { NoteEntry, PluginItem, ScanSnapshot, SkillItem } from '../../../shared/contracts/index.js';
import { isActivePlugin } from '../../../shared/availability.js';
import { categoryLabel, pluginSummary, scenarioModeLabel } from '../../../shared/labels.js';
import { catalogTags, tagKey } from '../../../shared/tags.js';
import { matchesSkill, skillTitle } from '../../../shared/library.js';
import { matches, searchRank } from '../../../shared/search.js';
import { harnessLabel, pluginGroupLabel } from './format.js';
import { scenariosBySkill } from './skillRelations.js';

export interface CatalogFilterCriteria {
  tags: string[];
  sort: 'auto' | 'asc' | 'desc';
  category: string;
  withoutScenarios: boolean;
  scenarioMode: NonNullable<SkillItem['scenarioMode']> | '';
  pluginHarness: string;
  pluginGroup: string;
  enabledOnly: boolean;
}

export const emptyFilters: CatalogFilterCriteria = {
  tags: [], sort: 'auto', category: '', scenarioMode: '', withoutScenarios: false,
  pluginHarness: '', pluginGroup: '', enabledOnly: false,
};
export type SkillSourceTab = 'mine' | 'skill' | 'scenario' | 'radar' | 'builtin';
export type PluginSourceTab = 'authored' | 'app-backed' | 'all';

export interface CatalogVisit {
  section: string;
  filters: CatalogFilterCriteria;
  scope: SkillSourceTab | PluginSourceTab;
  selected?: string;
  selectedQuery?: string;
}

export function initialCatalogVisit(
  section: string, defaultScope: CatalogVisit['scope'], saved?: CatalogVisit,
  target?: SkillItem | PluginItem, initialScope?: SkillSourceTab,
  notes: Record<string, NoteEntry> = {},
  skills: SkillItem[] = [], query = '',
): CatalogVisit {
  if (!target && !initialScope && saved) return saved;
  if (target && 'harnessId' in target) {
    const scope = target.group === 'authored' || target.group === 'app-backed' ? target.group : 'all';
    return { section, scope, filters: emptyFilters, selected: target.id };
  }
  const scope = target && (!initialScope || !matchesSkillScope(target, initialScope, query))
    ? skillSection(target) : initialScope;
  // Keep the table's filters when opening a row, but never let a saved filter hide a linked card.
  const filters = saved && saved.scope === scope && (!target || (
    matchesCategory(target, saved.filters.category)
    && (!saved.filters.withoutScenarios || !scenariosBySkill(skills).has(target.name.toLowerCase()))
    && matchesScenarioMode(target, saved.filters.scenarioMode)
    && matchesTags(catalogTags(target, notes[target.noteKey]), saved.filters.tags)
  )) ? saved.filters : emptyFilters;
  return { section, scope: scope ?? defaultScope, filters, selected: target?.id };
}

export function collectNoteTags(notes: Record<string, NoteEntry>, keys?: Iterable<string>): string[] {
  const set = new Set<string>();
  const list = keys ? [...keys].map((key) => notes[key]).filter(Boolean) : Object.values(notes);
  for (const note of list) {
    for (const tag of note?.tags ?? []) {
      const clean = tag.trim();
      if (clean) set.add(clean);
    }
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'ru'));
}

export function availableCatalogTags(items: (SkillItem | PluginItem)[], notes: Record<string, NoteEntry>) {
  return catalogTags({ tags: items.flatMap(item => catalogTags(item, notes[item.noteKey])) });
}

export function toggleCatalogTag(selected: string[], tag: string) {
  const others = selected.filter(item => tagKey(item) !== tagKey(tag));
  return selected.length === others.length ? [...selected, tag] : others;
}

function matchesTags(tags: string[], selected: string[]): boolean {
  return selected.every(tag => tags.some(item => tagKey(item) === tagKey(tag)));
}

export function skillSection(skill: SkillItem): SkillSourceTab | null {
  if (skill.origin === 'harness-builtin') return 'builtin';
  if (skill.origin !== 'global') return null;
  if (skill.isRadar) return 'radar';
  return skill.isScenario ? 'scenario' : 'skill';
}

export function skillKind(skill: SkillItem) {
  if (skill.bundledFor) return 'В комплекте Radar';
  switch (skillSection(skill)) {
    case 'builtin': return 'Встроенный скилл';
    case 'scenario': return 'Сценарий';
    case 'radar': return 'Radar';
    case null: return skill.pluginName || 'Из плагина';
    default: return 'Скилл';
  }
}

export function skillSourceLabel(skill: SkillItem) {
  const kind = skillKind(skill);
  if (skill.bundledFor) return kind;
  if (skill.isRadar && skill.origin === 'global') return 'В личной библиотеке';
  return skill.category ? kind + ' · ' + categoryLabel(skill.category) : kind;
}

export function scenarioBadge(skill: SkillItem) {
  if (skillSection(skill) !== 'scenario') return;
  const text = scenarioModeLabel(skill.scenarioMode);
  if (text) return { text, tone: skill.scenarioMode === 'setup' ? 'ok' : 'info' } as const;
}

export function matchesSkillScope(skill: SkillItem, scope: SkillSourceTab | 'all', query = ''): boolean {
  const section = skillSection(skill);
  if (scope === 'mine') return section === 'skill' || section === 'scenario' || (section === 'radar' && !!query.trim());
  if (scope === 'all') return section !== null;
  return section === scope;
}

// A reset clears the query. Choose a populated tab even when the only entries are helpers.
export function skillLanding(skills: SkillItem[]) {
  const empty = !skills.some(skill => matchesSkillScope(skill, 'mine'));
  const helpersOnly = empty && skills.some(skill => matchesSkillScope(skill, 'radar'));
  return { empty, scope: helpersOnly ? 'radar' : 'mine' } as const;
}

const collator = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });

// An empty filter means all folders. '/' cannot collide with an actual folder name.
const rootFolder = '/';

export function matchesCategory(skill: SkillItem, category: string): boolean {
  return !category || (skill.category || rootFolder) === category;
}

function matchesScenarioMode(skill: SkillItem, mode: CatalogFilterCriteria['scenarioMode']) {
  return !mode || (skillSection(skill) === 'scenario' && skill.scenarioMode === mode);
}

export function scenarioModeOptions(skills: SkillItem[], scope: SkillSourceTab, category: string) {
  if (scope !== 'mine' && scope !== 'scenario') return [];
  const options = (['setup', 'task'] as const).flatMap(value => {
    const items = skills.filter(skill => matchesScenarioMode(skill, value));
    if (!items.length) return [];
    const count = items.filter(skill => matchesCategory(skill, category)).length;
    return [{ value, label: scenarioModeLabel(value) + ' (' + count + ')', disabled: !count }];
  });
  return options.length ? [{ value: '', label: 'Все назначения' }, ...options] : [];
}

export function skillCategories(skills: SkillItem[], scope: SkillSourceTab, selected = '', query = '') {
  if (scope === 'builtin' || scope === 'radar') return [];
  const folders = new Map<string, number>();
  let total = 0;
  for (const skill of skills) {
    if (!matchesSkillScope(skill, 'mine', query)) continue;
    const folder = skill.category || rootFolder;
    // Keep an empty category selected when changing from all entries to scenarios.
    const count = matchesSkillScope(skill, scope, query) ? 1 : 0;
    if (!count && folder !== selected) continue;
    folders.set(folder, (folders.get(folder) ?? 0) + count);
    total += count;
  }
  if (!folders.size) return [];
  const options = [...folders].map(([value, count]) => ({
    value, label: (value === rootFolder ? 'Без категории' : categoryLabel(value)) + ' (' + count + ')',
  })).sort((a, b) => collator.compare(a.label, b.label));
  return [{ value: '', label: 'Все категории (' + total + ')' }, ...options];
}

export function buildSkillTabs(skills: SkillItem[], category = '', query = '') {
  const labels = { mine: 'Все', skill: 'Скиллы', scenario: 'Сценарии', radar: 'Radar', builtin: 'Системные' };
  return (Object.keys(labels) as SkillSourceTab[]).map(id => {
    const secondary = id === 'radar' || id === 'builtin';
    const count = skills.filter(skill => matchesSkillScope(skill, id, query) && (secondary || matchesCategory(skill, category))).length;
    return { id, label: labels[id], secondary, count };
  }).filter(tab => tab.count || !tab.secondary);
}

function sorted<T>(
  items: T[], sort: CatalogFilterCriteria['sort'], query: string, title: (item: T) => string, rank: (item: T) => number,
): T[] {
  const byMatch = sort === 'auto' && query.trim();
  const direction = sort === 'desc' ? -1 : 1;
  return items.sort((a, b) => (byMatch && rank(a) - rank(b)) || direction * collator.compare(title(a), title(b)));
}

export function skillResults(
  scan: ScanSnapshot,
  criteria: CatalogFilterCriteria,
  query: string,
  scope: SkillSourceTab | 'all' = 'mine',
) {
  const links = scope === 'skill' ? scenariosBySkill(scan.skills) : undefined;
  let withoutScenarios = 0;
  const results: SkillItem[] = [];
  for (const skill of scan.skills) {
    if (!matchesSkillScope(skill, scope, query) || !matchesCategory(skill, criteria.category)) continue;
    if (!matchesScenarioMode(skill, criteria.scenarioMode)) continue;
    const note = scan.notes.notes[skill.noteKey];
    const tags = catalogTags(skill, note);
    if (!matchesTags(tags, criteria.tags)) continue;
    if (query && !matchesSkill(query, skill,
      ...skill.harnessIds.map(harnessLabel), note?.comment, ...tags.map(tag => '#' + tag),
    )) continue;
    if (links) {
      if (!links.has(skill.name.toLowerCase())) withoutScenarios++;
      else if (criteria.withoutScenarios) continue;
    }
    results.push(skill);
  }
  const skills = sorted(results, criteria.sort, query, skillTitle, s => searchRank(query, s.name, '$' + s.name, s.displayName));
  // Keep the strongest match first and each group together, even for a one-letter query.
  const helpers = scope === 'mine' ? skills.filter(skill => skill.isRadar) : [];
  if (helpers.length) {
    const library = skills.filter(skill => !skill.isRadar);
    return { skills: skills[0].isRadar ? [...helpers, ...library] : [...library, ...helpers], grouped: true };
  }
  return { skills, grouped: false, withoutScenarios: links ? withoutScenarios : undefined };
}

export function skillGroup(skill: SkillItem) {
  return skill.isRadar ? 'Помощники Radar' : 'Скиллы и сценарии';
}

export function filterSkills(
  scan: ScanSnapshot, criteria: CatalogFilterCriteria, query: string, scope: SkillSourceTab | 'all' = 'mine',
) {
  return skillResults(scan, criteria, query, scope).skills;
}

export function pluginsInScope(plugins: readonly PluginItem[], scope: PluginSourceTab): PluginItem[] {
  return plugins.filter(plugin => scope === 'all' || plugin.group === scope);
}

export function buildPluginTabs(plugins: PluginItem[]) {
  const labels = { authored: 'Авторские', 'app-backed': 'Подключения', all: 'Все' };
  return (Object.keys(labels) as PluginSourceTab[]).map(id => ({
    id, label: labels[id], secondary: false, count: pluginsInScope(plugins, id).length,
  })).filter(tab => tab.count || tab.id === 'all');
}

export function defaultPluginScope(plugins: PluginItem[]): PluginSourceTab {
  return plugins.some(plugin => plugin.group === 'authored') ? 'authored' : 'all';
}

export function pluginFilterOptions(plugins: PluginItem[], scope: PluginSourceTab, filters: CatalogFilterCriteria) {
  const items = pluginsInScope(plugins, scope);
  const sources = scope === 'all' ? items : [];
  const groups = [...new Set(sources.map(item => item.group))];
  const programs = [...new Set(sources.map(item => item.harnessId))];
  const showEnabledOnly = items.some(plugin => typeof plugin.isEnabled === 'boolean');
  // Hidden controls must not keep filtering after a tab change or a rescan.
  return {
    items, controls: { groups, programs, showEnabledOnly },
    criteria: {
      pluginGroup: groups.length > 1 && groups.some(group => group === filters.pluginGroup) ? filters.pluginGroup : '',
      pluginHarness: programs.length > 1 && programs.some(id => id === filters.pluginHarness) ? filters.pluginHarness : '',
      enabledOnly: showEnabledOnly && filters.enabledOnly,
    },
  };
}

export function filterPlugins(
  scan: ScanSnapshot,
  criteria: CatalogFilterCriteria,
  query: string,
  scope: PluginSourceTab = 'all',
): PluginItem[] {
  const results = pluginsInScope(scan.plugins, scope).filter((plugin) => {
    if (criteria.enabledOnly && !isActivePlugin(plugin)) return false;
    if (criteria.pluginHarness && plugin.harnessId !== criteria.pluginHarness) return false;
    if (criteria.pluginGroup && plugin.group !== criteria.pluginGroup) return false;
    const note = scan.notes.notes[plugin.noteKey];
    const tags = catalogTags(plugin, note);
    if (!matchesTags(tags, criteria.tags)) return false;
    return !query || matches(
      query, plugin.displayName, plugin.slug, pluginSummary(plugin), plugin.shortDescription, plugin.marketplace,
      pluginGroupLabel(plugin.group), harnessLabel(plugin.harnessId), ...plugin.skillNames, note?.comment,
      ...tags.map(tag => '#' + tag),
    );
  });
  return sorted(results, criteria.sort, query, p => p.displayName, p => searchRank(query, p.displayName, p.slug));
}

// Show a wider search only when that exact combination of filters will return results.
export function catalogAlternative(
  scan: ScanSnapshot, scope: CatalogVisit['scope'], filters: CatalogFilterCriteria, query: string,
) {
  if (scope === 'authored' || scope === 'app-backed' || scope === 'all') {
    if (scope === 'all' && !filters.pluginGroup && !filters.pluginHarness) return;
    const wider = { ...filters, pluginGroup: '', pluginHarness: '' };
    const count = filterPlugins(scan, wider, query).length;
    if (count) return { scope: 'all' as const, filters: wider, count, label: 'Показать во всех плагинах' };
    return;
  }
  if (filters.withoutScenarios) {
    const anyLink = { ...filters, withoutScenarios: false };
    const count = filterSkills(scan, anyLink, query, scope).length;
    if (count) return { scope, filters: anyLink, count, label: 'Снять фильтр «Без сценариев»' };
  }
  if (filters.scenarioMode) {
    const anyMode = { ...filters, scenarioMode: '' as const };
    const count = filterSkills(scan, anyMode, query, scope).length;
    if (count) return { scope, filters: anyMode, count, label: 'Показать все назначения' };
  }
  const wider = { ...filters, category: '' };
  if (filters.category) {
    const count = filterSkills(scan, wider, query, scope).length;
    if (count) return { scope, filters: wider, count, label: 'Показать во всех категориях' };
  }
  if (!query.trim()) return;
  const anyScope = { ...wider, scenarioMode: '' as const, withoutScenarios: false };
  const labels = { mine: 'Показать в каталоге', radar: 'Показать в Radar', builtin: 'Показать в системных' };
  for (const id of ['mine', 'radar', 'builtin'] as const) {
    if (id === scope) continue;
    const matches = filterSkills(scan, anyScope, query, id);
    if (id === 'mine' && matches.every(skill => skill.isRadar)) continue;
    if (matches.length) return { scope: id, filters: anyScope, count: matches.length, label: labels[id] };
  }
}
