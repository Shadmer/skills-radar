import { useEffect, useState } from 'react';
import type { HelperSetup } from '../../../shared/helperPrompt.js';
import { LibraryHelper } from '../components/LibraryHelper.js';
import type { NoteKey, ScanSnapshot } from '../../../shared/contracts/index.js';
import { tagKey } from '../../../shared/tags.js';
import { ActiveTagChips } from '../components/TagMultiSelect.js';
import { CatalogFilters, FilterBar } from '../components/CatalogFilters.js';
import { ResultList } from '../components/PaginationBar.js';
import { PluginTable } from '../components/PluginTable.js';
import { SkillTable } from '../components/SkillTable.js';
import type { SkillLinks } from '../components/SkillConnections.js';
import { ToolBrowser } from '../components/ToolBrowser.js';
import type { Go } from '../state/useNavigation.js';
import { useViewMode } from '../state/usePreference.js';
import {
  availableCatalogTags, buildPluginTabs, buildSkillTabs, catalogAlternative, defaultPluginScope,
  emptyFilters, filterPlugins, initialCatalogVisit, matchesCategory, matchesSkillScope, pluginFilterOptions, skillResults,
  scenarioModeOptions, skillCategories, skillLanding, toggleCatalogTag, type CatalogFilterCriteria, type CatalogVisit, type SkillSourceTab,
} from '../utils/catalogFilter.js';
import '../styles/library.css';

interface CatalogPageProps extends SkillLinks {
  scan: ScanSnapshot;
  openSkill: (id: string, scope?: SkillSourceTab, currentQuery?: string) => void;
  tab: 'skills' | 'plugins';
  query: string;
  freshSearch: boolean;
  historyVisit?: CatalogVisit;
  rememberCatalog: (visit: CatalogVisit) => void;
  targetId?: string;
  initialScope?: SkillSourceTab;
  rememberSkill: (id: string, scope: SkillSourceTab) => void;
  libraryId?: string;
  setup?: HelperSetup;
  onGo: Go;
  onClearQuery: () => void;
  onOpenFile: (path: string, title: string, noteKey?: NoteKey) => void;
  onNotify: (message: string) => void;
}

// Remember the user's last manual choices, independently for skills and plugins.
const lastVisits = new Map<string, CatalogVisit>();

export function CatalogPage({
  scan, tab, query, libraryId, setup, freshSearch, targetId, onGo, onClearQuery, onOpenFile, onNotify,
  playbooks, openCollection, openSkill, rememberSkill, initialScope, historyVisit, rememberCatalog,
}: CatalogPageProps) {
  const [preference, setViewMode] = useViewMode('skills-radar-catalog-view', 'browse');
  const [showTarget, setShowTarget] = useState(Boolean(targetId));
  const viewMode = showTarget && targetId ? 'browse' : preference;
  const section = [libraryId ?? 'default', tab, ...scan.harnesses.map((item) => item.id)].join(':');
  const isSkills = tab === 'skills';
  const notes = scan.notes.notes;
  const landing = skillLanding(scan.skills);
  const defaultScope = isSkills ? (query.trim() ? 'mine' : landing.scope) : defaultPluginScope(scan.plugins);
  const [visit, setVisit] = useState<CatalogVisit>(() => {
    if (historyVisit?.section === section) return historyVisit;
    const saved = freshSearch ? undefined : lastVisits.get(section);
    const target = targetId ? (isSkills ? scan.skills : scan.plugins).find(item => item.id === targetId) : undefined;
    const start = !isSkills && freshSearch && query.trim() ? 'all' : defaultScope;
    return initialCatalogVisit(section, start, saved, target, initialScope, notes, scan.skills, query);
  });
  useEffect(() => rememberCatalog(visit), [rememberCatalog, visit]);

  const skillTabs = isSkills ? buildSkillTabs(scan.skills, '', query) : [];
  const pluginTabs = isSkills ? [] : buildPluginTabs(scan.plugins);
  const allTabs = isSkills ? skillTabs : pluginTabs;
  const activeTab = allTabs.find(item => item.id === visit.scope) ?? allTabs.find(item => item.id === defaultScope);
  const currentScope = activeTab?.id ?? defaultScope;
  const skillScope = skillTabs.find(item => item.id === currentScope)?.id ?? 'mine';
  const pluginScope = pluginTabs.find(item => item.id === currentScope)?.id ?? 'all';
  const { filters } = visit;
  const categories = isSkills ? skillCategories(scan.skills, skillScope, filters.category, query) : [];
  const pluginOptions = pluginFilterOptions(isSkills ? [] : scan.plugins, pluginScope, filters);
  const category = categories.some(item => item.value === filters.category) ? filters.category : '';
  const modes = isSkills ? scenarioModeOptions(scan.skills, skillScope, category) : [];
  const inScope = isSkills
    ? scan.skills.filter(s => matchesSkillScope(s, skillScope, query) && matchesCategory(s, category))
    : pluginOptions.items.filter(p =>
      (!pluginOptions.criteria.pluginHarness || p.harnessId === pluginOptions.criteria.pluginHarness)
      && (!pluginOptions.criteria.pluginGroup || p.group === pluginOptions.criteria.pluginGroup));
  const options = availableCatalogTags(inScope, notes);
  const effectiveFilters: CatalogFilterCriteria = {
    ...filters, ...pluginOptions.criteria, category,
    withoutScenarios: skillScope === 'skill' && filters.withoutScenarios,
    scenarioMode: modes.some(item => item.value === filters.scenarioMode) ? filters.scenarioMode : '',
    tags: options.filter(tag => filters.tags.some(item => tagKey(item) === tagKey(tag))),
  };
  const tabs = effectiveFilters.category ? buildSkillTabs(scan.skills, effectiveFilters.category, query) : allTabs;
  const results = isSkills ? skillResults(scan, effectiveFilters, query, skillScope) : undefined;
  const skills = results?.skills ?? [];
  const plugins = isSkills ? [] : filterPlugins(scan, effectiveFilters, query, pluginScope);
  const count = skills.length + plugins.length;
  const total = tabs.find(item => item.id === currentScope)?.count ?? 0;
  const alternative = !count && catalogAlternative(scan, currentScope, effectiveFilters, query);
  const active = effectiveFilters.tags.length + [
    effectiveFilters.category, effectiveFilters.scenarioMode, effectiveFilters.pluginHarness,
    effectiveFilters.pluginGroup, effectiveFilters.enabledOnly, effectiveFilters.withoutScenarios,
  ].filter(Boolean).length;

  function update(patch: Partial<CatalogVisit>) {
    const next = { ...visit, scope: currentScope, filters: effectiveFilters, ...patch };
    lastVisits.set(section, next);
    setVisit(next);
  }

  function changeFilters(patch: Partial<CatalogFilterCriteria>) {
    update({ filters: { ...effectiveFilters, ...patch } });
  }

  function toggleTag(tag: string) {
    changeFilters({ tags: toggleCatalogTag(effectiveFilters.tags, tag) });
  }

  function openTableSkill(id: string) {
    if (id !== targetId) return openSkill(id, skillScope, query);
    // A repeat click has the same history target and will not remount the page.
    update({ selected: id, selectedQuery: query });
    setShowTarget(true);
  }

  function tabButton({ id, label, count }: typeof tabs[number]) {
    return (
      <button
        key={id}
        type="button"
        className={'segmented-btn' + (currentScope === id ? ' is-active' : '')}
        aria-pressed={currentScope === id}
        onClick={() => {
          if (id === currentScope) return;
          update({ scope: id, selected: undefined, filters: {
            ...effectiveFilters, withoutScenarios: false,
            scenarioMode: id === 'mine' || id === 'scenario' ? effectiveFilters.scenarioMode : '',
          } });
        }}
      >
        {label} ({count})
      </button>
    );
  }

  function resetFilters() {
    changeFilters({ ...emptyFilters, sort: filters.sort });
  }

  function resetAll() {
    update({ scope: isSkills ? landing.scope : 'all', selected: undefined, filters: emptyFilters });
    if (query) onClearQuery();
  }

  const emptyTitle = skillScope === 'scenario' ? 'Сценарии не найдены'
    : skillScope === 'mine' ? 'В каталоге нет совпадений' : 'Скиллы не найдены';
  const actions = { libraryId, activeTags: effectiveFilters.tags, onToggleTag: toggleTag, onOpenFile };
  const skillActions = {
    ...actions,
    onCopiedCommand: (text: string) => onNotify(text.length > 70 ? 'Запрос скопирован. Вставь его в чат с агентом.' : `Скопировано «${text}»`),
  };
  const browseKey = JSON.stringify([section, currentScope, query]);
  const tableKey = JSON.stringify([section, currentScope, query, effectiveFilters]);

  return (
    <>
      {tabs.length > 1 && (
        <div className="catalog-tabs">
          <div className="segmented" role="group" aria-label={isSkills ? 'Что показать' : 'Плагины'}>
            {tabs.filter(entry => !entry.secondary).map(tabButton)}
          </div>
          {tabs.some(entry => entry.secondary) && (
            <div className="catalog-secondary" role="group" aria-label="Служебные">
              {tabs.filter(entry => entry.secondary).map(tabButton)}
            </div>
          )}
        </div>
      )}
      {isSkills && currentScope === 'radar' && <LibraryHelper setup={setup} compact />}
      <FilterBar
        count={count}
        total={total}
        active={active}
        viewMode={viewMode}
        onViewModeChange={mode => { setShowTarget(false); setViewMode(mode); }}
        onReset={resetFilters}
        collapseWhenNarrow={!isSkills}
        actions={<ActiveTagChips tags={effectiveFilters.tags} onRemove={toggleTag} />}
      >
        <CatalogFilters
          tab={tab}
          categories={categories}
          modes={modes}
          withoutScenarioCount={results?.withoutScenarios}
          {...pluginOptions.controls}
          options={options}
          hasQuery={Boolean(query.trim())}
          filters={effectiveFilters}
          onChange={changeFilters}
        />
      </FilterBar>
      {count === 0 ? (
        <div className="panel empty-state">
          <p className="empty-state-title">{isSkills ? emptyTitle : 'Плагины не найдены'}</p>
          {isSkills && !query && !active && (skillScope === 'scenario' ? (
            <p>Агент может пометить сценарий в <code>SKILL.md</code>. Для этого в разделе <code>metadata</code> укажи <code>radar-type: scenario</code>.</p>
          ) : landing.empty && (
            <p>Помести папку с <code>SKILL.md</code> в <code>~/.agents/skills/</code> и нажми «Обновить».</p>
          ))}
          {effectiveFilters.enabledOnly && pluginOptions.items.some(plugin => plugin.isEnabled === null) ? (
            <p>Плагины с неизвестным статусом скрыты.</p>
          ) : query && !alternative && <p>Попробуй другой запрос или сбрось фильтры.</p>}
          <div className="badge-row">
            {alternative && (
              <button type="button" className="btn btn-sm" onClick={() =>
                update({ scope: alternative.scope, filters: alternative.filters, selected: undefined })}>
                {alternative.label} ({alternative.count})
              </button>
            )}
            {!alternative && (active > 0 || query.trim() || currentScope !== defaultScope) && (
              <button type="button" className="btn btn-sm" onClick={resetAll}>
                {!isSkills ? 'Показать все плагины' : landing.scope === 'radar'
                  ? 'Показать помощников Radar' : 'Показать все скиллы и сценарии'}
              </button>
            )}
          </div>
        </div>
      ) : viewMode === 'browse' ? (
        <ToolBrowser
          key={browseKey}
          scan={scan}
          skills={skills}
          grouped={results?.grouped}
          selectedId={!query.trim() || visit.selected === targetId || visit.selectedQuery === query ? visit.selected : undefined}
          onPick={selected => update({ selected, selectedQuery: query })}
          plugins={plugins}
          onGo={onGo}
          {...skillActions}
          playbooks={playbooks}
          openCollection={openCollection}
          openSkill={openSkill}
          rememberSkill={id => rememberSkill(id, skillScope)}
        />
      ) : (
        <ResultList key={tableKey} count={count}>
          {({ start, end }, scrollRef) => (isSkills ? (
            <SkillTable openSkill={openTableSkill} scrollRef={scrollRef} grouped={results?.grouped}
              skills={skills.slice(start, end)} notes={notes} {...skillActions} />
          ) : (
            <PluginTable scan={scan} scrollRef={scrollRef} plugins={plugins.slice(start, end)} notes={notes} {...actions} />
          ))}
        </ResultList>
      )}
    </>
  );
}
