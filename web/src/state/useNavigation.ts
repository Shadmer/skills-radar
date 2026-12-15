import { availableSection } from './demo.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Collection } from '../../../shared/collections/catalog.js';
import type { CatalogVisit, SkillSourceTab } from '../utils/catalogFilter.js';
import { Archive, FolderOpen, Home, Layers, Package, Plug, Settings2, Webhook } from 'lucide-react';

export const destinations = {
  home: { title: 'Главная', icon: Home, placeholder: 'Поиск по всей библиотеке' },
  skills: { title: 'Каталог', icon: Layers, placeholder: 'Скилл, сценарий или задача' },
  playbooks: { title: 'Старые форматы', icon: Archive, placeholder: 'Задача, название или скилл' },
  plugins: { title: 'Плагины', icon: Package, placeholder: 'Название плагина или скилла' },
  mcp: { title: 'MCP-серверы', icon: Plug, placeholder: 'Название сервера или агента' },
  hooks: { title: 'Хуки', icon: Webhook, placeholder: 'Имя хука, событие, команда или проект' },
  projects: { title: 'Проекты', icon: FolderOpen, placeholder: 'Проект, папка или файл' },
  sources: { title: 'Источники', icon: Settings2, placeholder: '' },
};

export type Section = keyof typeof destinations;
export type Go = (where: Section, query?: string, pluginId?: string) => void;
export type CollectionTarget = { id: string; kit: boolean };
type Target = ({ section: 'playbooks' } & CollectionTarget)
  | { section: 'projects'; id: string; path?: string }
  | { section: 'skills'; id: string; scope?: SkillSourceTab }
  | { section: 'hooks' | 'home' | 'plugins'; id: string };

interface HistoryEntry {
  __radar: true;
  index: number;
  section: Section;
  query: string;
  target: Target | null;
  returnSection: Section | null;
}

function locationSection(): Section {
  const name = window.location.hash.replace(/^#\/?/, '');
  if (!availableSection(name)) return 'home';
  if (name === 'guides') return 'sources';
  return Object.hasOwn(destinations, name) ? name as Section : 'home';
}

function hashUrl(section: Section): string {
  return '#/' + section;
}

function parseHistoryState(raw: unknown): HistoryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Partial<HistoryEntry>;
  if (data.__radar !== true || typeof data.index !== 'number' || !Number.isInteger(data.index) || data.index < 0) {
    return null;
  }
  if (typeof data.section !== 'string' || !availableSection(data.section) || !Object.hasOwn(destinations, data.section)) return null;
  return {
    __radar: true,
    index: data.index,
    section: data.section as Section,
    query: typeof data.query === 'string' ? data.query : '',
    target: data.target ?? null,
    returnSection: typeof data.returnSection === 'string' && Object.hasOwn(destinations, data.returnSection)
      ? data.returnSection as Section : null,
  };
}

function sameTarget(a: Target | null, b: Target | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.section !== b.section || a.id !== b.id) return false;
  if (a.section === 'projects' && b.section === 'projects') return a.path === b.path;
  if (a.section === 'skills' && b.section === 'skills') return a.scope === b.scope;
  if (a.section !== 'playbooks' && a.section !== 'projects') return true;
  return a.section === 'playbooks' && b.section === 'playbooks' && a.kit === b.kit;
}

export function useNavigation() {
  const [initial] = useState<HistoryEntry>(() => {
    const saved = parseHistoryState(window.history.state);
    if (saved) return saved;
    return {
      __radar: true,
      index: 0,
      section: locationSection(),
      query: '',
      target: null,
      returnSection: null,
    };
  });

  const [section, setSection] = useState<Section>(initial.section);
  const [queries, setQueries] = useState<Partial<Record<Section, string>>>(() => (
    initial.query ? { [initial.section]: initial.query } : {}
  ));
  const [target, setTarget] = useState<Target | null>(initial.target);
  const [freshSearch, setFreshSearch] = useState(false);
  const [returnSection, setReturnSection] = useState<Section | null>(initial.returnSection);
  const [historyIndex, setHistoryIndex] = useState(initial.index);
  const [historyLength, setHistoryLength] = useState(initial.index + 1);
  // Keep filters and selections per history entry in memory, separate from the URL.
  const [catalogHistory] = useState(() => new Map<number, CatalogVisit>());
  const rememberCatalog = useCallback((visit: CatalogVisit) => {
    catalogHistory.set(historyIndex, visit);
  }, [catalogHistory, historyIndex]);

  const stateRef = useRef({ section, queries, target, returnSection, historyIndex, historyLength });
  stateRef.current = { section, queries, target, returnSection, historyIndex, historyLength };

  const query = queries[section] ?? '';

  function replaceCurrent(next: Partial<Pick<HistoryEntry, 'section' | 'query' | 'target' | 'returnSection'>>) {
    const cur = stateRef.current;
    const nextSection = next.section ?? cur.section;
    const entry: HistoryEntry = {
      __radar: true,
      index: cur.historyIndex,
      section: nextSection,
      query: next.query ?? cur.queries[nextSection] ?? '',
      target: next.target !== undefined ? next.target : cur.target,
      returnSection: next.returnSection !== undefined ? next.returnSection : cur.returnSection,
    };
    window.history.replaceState(entry, '', hashUrl(nextSection));
    // The following in-catalog jump may target a row selected earlier in the same list.
    stateRef.current = { ...cur, target: entry.target };
  }

  const commitPush = useCallback((
    nextSection: Section,
    nextQuery: string,
    nextTarget: Target | null,
    nextReturn: Section | null,
    isFreshSearch: boolean,
  ) => {
    const cur = stateRef.current;
    const currentQuery = cur.queries[cur.section] ?? '';
    const unchanged = nextSection === cur.section
      && nextQuery === currentQuery
      && sameTarget(nextTarget, cur.target);

    if (unchanged) {
      const entry: HistoryEntry = {
        __radar: true,
        index: cur.historyIndex,
        section: nextSection,
        query: nextQuery,
        target: nextTarget,
        returnSection: nextReturn,
      };
      window.history.replaceState(entry, '', hashUrl(nextSection));
      setFreshSearch(isFreshSearch);
      setReturnSection(nextReturn);
      return;
    }

    const nextIndex = cur.historyIndex + 1;
    const nextLength = nextIndex + 1;
    catalogHistory.delete(nextIndex);
    const entry: HistoryEntry = {
      __radar: true,
      index: nextIndex,
      section: nextSection,
      query: nextQuery,
      target: nextTarget,
      returnSection: nextReturn,
    };
    window.history.pushState(entry, '', hashUrl(nextSection));
    stateRef.current = {
      ...cur,
      section: nextSection,
      queries: { ...cur.queries, [nextSection]: nextQuery },
      target: nextTarget,
      returnSection: nextReturn,
      historyIndex: nextIndex,
      historyLength: nextLength,
    };
    setSection(nextSection);
    setQueries(old => ({ ...old, [nextSection]: nextQuery }));
    setTarget(nextTarget);
    setReturnSection(nextReturn);
    setFreshSearch(isFreshSearch);
    setHistoryIndex(nextIndex);
    setHistoryLength(nextLength);
  }, [catalogHistory]);

  useEffect(() => {
    if (!parseHistoryState(window.history.state)) {
      window.history.replaceState(initial, '', hashUrl(initial.section));
    }
    const onPopState = (event: PopStateEvent) => {
      const parsed = parseHistoryState(event.state);
      if (parsed) {
        setSection(parsed.section);
        setQueries(old => ({ ...old, [parsed.section]: parsed.query }));
        setTarget(parsed.target);
        setReturnSection(parsed.returnSection);
        setFreshSearch(false);
        setHistoryIndex(parsed.index);
        setHistoryLength(prev => Math.max(prev, parsed.index + 1));
        return;
      }
      const current = locationSection();
      const cur = stateRef.current;
      const nextIndex = cur.historyIndex + 1;
      catalogHistory.delete(nextIndex);
      const fallback: HistoryEntry = {
        __radar: true,
        index: nextIndex,
        section: current,
        query: cur.queries[current] ?? '',
        target: null,
        returnSection: current === 'home' ? cur.returnSection : null,
      };
      window.history.replaceState(fallback, '', hashUrl(current));
      setSection(current);
      setTarget(null);
      if (current !== 'home') setReturnSection(null);
      setFreshSearch(false);
      setHistoryIndex(nextIndex);
      setHistoryLength(nextIndex + 1);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [initial, catalogHistory]);

  function setQuery(text: string) {
    setTarget(null);
    setQueries(old => ({ ...old, [stateRef.current.section]: text }));
    replaceCurrent({ query: text, target: null });
  }

  const go: Go = useCallback((where, text, pluginId) => {
    const cur = stateRef.current;
    const nextQuery = text !== undefined ? text : (cur.queries[where] ?? '');
    const nextReturn = where === 'home' && nextQuery ? cur.returnSection : null;
    const nextTarget = where === 'plugins' && pluginId ? { section: where, id: pluginId } as const : null;
    commitPush(where, nextQuery, nextTarget, nextReturn, text !== undefined);
  }, [commitPush]);

  const enterSearch = useCallback(() => {
    const cur = stateRef.current;
    if (cur.section === 'home') {
      setTarget(null);
      setFreshSearch(false);
      window.history.replaceState(
        {
          __radar: true,
          index: cur.historyIndex,
          section: 'home',
          query: cur.queries.home ?? '',
          target: null,
          returnSection: cur.returnSection,
        } satisfies HistoryEntry,
        '',
        hashUrl('home'),
      );
      return;
    }
    commitPush('home', cur.queries[cur.section] ?? '', null, cur.section, false);
  }, [commitPush]);

  function rememberResult(id: string) {
    // Restore the opened item with this search entry, even after reordering or a rescan.
    replaceCurrent({ target: { section: 'home', id } });
  }

  function returnToPrevious() {
    if (!returnSection) return;
    if (historyIndex > 0) window.history.back();
    else go(returnSection);
  }

  function rememberSkill(id: string, scope: SkillSourceTab) {
    replaceCurrent({ target: { section: 'skills', id, scope } });
  }

  const openSkill = useCallback((id: string, scope?: SkillSourceTab, currentQuery?: string) => {
    // Opening a table row keeps the current search. A cross-link can lead outside it.
    commitPush('skills', currentQuery ?? '', { section: 'skills', id, scope }, null, currentQuery === undefined);
  }, [commitPush]);

  const openCollection = useCallback((item: Collection) => {
    commitPush('playbooks', '', { section: 'playbooks', id: item.id, kit: 'prompts' in item }, null, true);
  }, [commitPush]);

  const openProject = useCallback((id: string, path: string) => {
    commitPush('projects', '', { section: 'projects', id, path }, null, true);
  }, [commitPush]);

  const openHook = useCallback((id: string) => {
    commitPush('hooks', '', { section: 'hooks', id }, null, true);
  }, [commitPush]);

  const back = useCallback(() => {
    if (stateRef.current.historyIndex > 0) window.history.back();
  }, []);

  const forward = useCallback(() => {
    if (stateRef.current.historyIndex + 1 < stateRef.current.historyLength) window.history.forward();
  }, []);

  return {
    section, go, query, setQuery, target, openCollection, openSkill, openProject, openHook, freshSearch,
    returnSection, enterSearch, returnToPrevious, rememberResult, rememberSkill, historyIndex,
    catalogVisit: catalogHistory.get(historyIndex), rememberCatalog,
    canBack: historyIndex > 0,
    canForward: historyIndex + 1 < historyLength,
    back,
    forward,
  };
}
