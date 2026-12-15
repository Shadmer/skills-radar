import type { HarnessId, HookItem, HookScope, HookSourceKind, NoteEntry, ScanSnapshot } from '../../../shared/contracts/index.js';
import { matches, searchRank } from '../../../shared/search.js';
import { harnessLabel } from './format.js';

export type HookSourceTab = 'all' | HookSourceKind;

export interface HookFilterCriteria {
  scope: '' | HookScope;
  event: string;
  enabledOnly: boolean;
  tags: string[];
}

export const emptyHookFilters: HookFilterCriteria = {
  scope: '',
  event: '',
  enabledOnly: false,
  tags: [],
};

export function hookSourceLabel(source: HookSourceKind): string {
  return source === 'shared' ? 'Скрипты (~/.agents/hooks)' : harnessLabel(source);
}

export function hookLocation(hook: HookItem): string {
  if (!hook.projectName) return hookScopeLabel(hook.scope);
  const parent = hook.projectPath?.split(/[\\/]+/).filter(Boolean).at(-2);
  return 'Проект · ' + (parent ? parent + ' / ' : '') + hook.projectName;
}

export function hookScopeLabel(scope: HookScope): string {
  switch (scope) {
    case 'global': return 'Глобальный';
    case 'project': return 'В проекте';
    case 'shared-script': return 'Общий скрипт';
  }
}

export function buildHookTabs(scan: ScanSnapshot): { id: HookSourceTab; label: string; count: number }[] {
  const hooks = scan.hooks ?? [];
  const tabs: { id: HookSourceTab; label: string; count: number }[] = [];
  for (const harness of scan.harnesses) {
    const count = hooks.filter((item) => item.source === harness.id).length;
    if (count > 0) tabs.push({ id: harness.id, label: harness.displayName, count });
  }
  const sharedCount = hooks.filter((item) => item.source === 'shared').length;
  if (sharedCount > 0) tabs.push({ id: 'shared', label: 'Общие скрипты', count: sharedCount });
  if (tabs.length > 1) tabs.push({ id: 'all', label: 'Все', count: hooks.length });
  return tabs;
}

export function hooksInSource(hooks: readonly HookItem[], tab: HookSourceTab): HookItem[] {
  if (tab === 'all') return [...hooks];
  return hooks.filter((item) => item.source === tab);
}

function matchesNoteTags(note: NoteEntry | undefined, tags: string[]): boolean {
  if (!tags.length) return true;
  const existing = note?.tags ?? [];
  return tags.every((tag) => existing.includes(tag));
}

export function filterHooks(
  scan: ScanSnapshot,
  criteria: HookFilterCriteria,
  query: string,
  sourceTab: HookSourceTab,
): HookItem[] {
  const hooks = hooksInSource(scan.hooks ?? [], sourceTab);
  const results = hooks.filter((hook) => {
    if (criteria.scope && hook.scope !== criteria.scope) return false;
    if (criteria.event && hook.event !== criteria.event) return false;
    if (criteria.enabledOnly && hook.isEnabled === false) return false;
    const note = scan.notes.notes[hook.noteKey];
    if (!matchesNoteTags(note, criteria.tags)) return false;
    return !query || matches(
      query,
      hook.name,
      hook.event,
      hook.matcher,
      hook.command,
      hook.projectName,
      hook.projectPath,
      hookSourceLabel(hook.source),
      hookScopeLabel(hook.scope),
      note?.comment,
      ...(note?.tags ?? []),
    );
  });
  if (query) {
    results.sort((a, b) => {
      const rankA = searchRank(query, a.name, a.event);
      const rankB = searchRank(query, b.name, b.event);
      return rankA - rankB;
    });
  }
  return results;
}

export function isHarnessSource(source: HookSourceKind): source is HarnessId {
  return source !== 'shared';
}
