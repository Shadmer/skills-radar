import { BookOpen, FileCode2, Webhook } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { HookItem, HookScope, NoteKey, ScanSnapshot } from '../../../shared/contracts/index.js';
import { FilterBar } from '../components/CatalogFilters.js';
import { HookCard } from '../components/HookCard.js';
import { HookSetupGuide, HookSetupGuideDialog } from '../components/HookSetupGuide.js';
import { HookTable } from '../components/HookTable.js';
import { ResultList } from '../components/PaginationBar.js';
import { PrismBrowser, type PrismItem } from '../components/PrismBrowser.js';
import { SelectMenu } from '../components/SelectMenu.js';
import { ActiveTagChips, TagMultiSelect } from '../components/TagMultiSelect.js';
import { useViewMode } from '../state/usePreference.js';
import { collectNoteTags } from '../utils/catalogFilter.js';
import {
  buildHookTabs,
  emptyHookFilters,
  filterHooks,
  hookLocation,
  hookScopeLabel,
  hookSourceLabel,
  hooksInSource,
  type HookFilterCriteria,
  type HookSourceTab,
} from '../utils/hooksFilter.js';
import '../styles/hooks.css';

interface HooksPageProps {
  scan: ScanSnapshot;
  query: string;
  libraryId?: string;
  onOpenFile: (path: string, title: string, noteKey?: NoteKey) => void;
  targetId?: string;
  onOpenProject: (projectId: string, path?: string) => void;
  onClearQuery: () => void;
}

type HookRow = PrismItem & { hook: HookItem };

export function HooksPage({
  scan, query, libraryId, targetId, onOpenFile, onOpenProject, onClearQuery,
}: HooksPageProps) {
  const [viewMode, setViewMode] = useViewMode('skills-radar-hooks-view', 'browse');
  const [sourceTab, setSourceTab] = useState<HookSourceTab>('all');
  const [filters, setFilters] = useState<HookFilterCriteria>(emptyHookFilters);
  const [guideOpen, setGuideOpen] = useState(false);

  const allHooks = scan.hooks ?? [];
  const tabs = useMemo(() => buildHookTabs(scan), [scan]);
  const validTab = tabs.some((tab) => tab.id === sourceTab)
    ? sourceTab
    : (tabs.find((tab) => tab.id === 'all')?.id ?? tabs[0]?.id ?? 'all');

  const scopedHooks = useMemo(() => hooksInSource(allHooks, validTab), [allHooks, validTab]);
  const availableEvents = useMemo(
    () => [...new Set(scopedHooks.map((item) => item.event))].sort((a, b) => a.localeCompare(b)),
    [scopedHooks],
  );
  const availableScopes = useMemo(
    () => [...new Set(scopedHooks.map((item) => item.scope))],
    [scopedHooks],
  );
  const availableTags = useMemo(
    () => collectNoteTags(scan.notes.notes, allHooks.map((item) => item.noteKey)),
    [scan.notes.notes, allHooks],
  );

  const effectiveFilters: HookFilterCriteria = {
    ...filters,
    event: filters.event && availableEvents.includes(filters.event) ? filters.event : '',
    scope: filters.scope && availableScopes.includes(filters.scope) ? filters.scope : '',
  };

  const visible = targetId ? allHooks.filter(hook => hook.id === targetId)
    : filterHooks(scan, effectiveFilters, query, validTab);
  const activeCount = (targetId ? 1 : 0) + (effectiveFilters.scope ? 1 : 0) + (effectiveFilters.event ? 1 : 0)
    + (effectiveFilters.enabledOnly ? 1 : 0) + effectiveFilters.tags.length;

  function changeFilters(patch: Partial<HookFilterCriteria>) {
    if (targetId) onClearQuery();
    setFilters((prev) => ({ ...prev, ...patch }));
  }

  function toggleTag(tag: string) {
    const next = effectiveFilters.tags.includes(tag)
      ? effectiveFilters.tags.filter((item) => item !== tag)
      : [...effectiveFilters.tags, tag];
    changeFilters({ tags: next });
  }

  if (allHooks.length === 0) {
    return (
      <section className="panel hook-empty-panel">
        <div className="hook-empty-head">
          <Webhook size={22} aria-hidden="true" />
          <div>
            <h2 className="panel-title">Хуки не найдены</h2>
            <p className="panel-subtitle">
              Radar проверяет настройки агентов, проекты и скрипты в <code>~/.agents/hooks/</code>.
            </p>
          </div>
        </div>
        <details className="library-details">
          <summary>Где хранятся хуки</summary>
          <HookSetupGuide />
        </details>
      </section>
    );
  }

  const rows: HookRow[] = visible.map((hook) => {
    const note = scan.notes.notes[hook.noteKey];
    const title = hook.name;
    const subParts = [hookSourceLabel(hook.source), hook.event, hookLocation(hook)];
    return {
      id: hook.id,
      title,
      subtitle: subParts.join(' · '),
      tags: note?.tags,
      badge: hook.isEnabled === false
        ? { text: 'Выкл.', tone: 'warn' }
        : hook.scope === 'shared-script'
          ? { text: 'Скрипт', tone: 'info' }
          : undefined,
      icon: hook.scope === 'shared-script' ? FileCode2 : Webhook,
      hook,
    };
  });

  return (
    <>
      {tabs.length > 1 && (
        <div className="catalog-tabs">
          <div className="segmented" role="group" aria-label="Агент для хуков">
            {tabs.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={'segmented-btn' + (validTab === entry.id ? ' is-active' : '')}
                aria-pressed={validTab === entry.id}
                onClick={() => { if (targetId) onClearQuery(); setSourceTab(entry.id); }}
              >
                {entry.label} ({entry.count})
              </button>
            ))}
          </div>
        </div>
      )}

      <FilterBar
        count={visible.length}
        total={scopedHooks.length}
        active={activeCount}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        onReset={() => changeFilters(emptyHookFilters)}
        actions={
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setGuideOpen(true)}>
            <BookOpen size={14} aria-hidden="true" /> Шпаргалка
          </button>
        }
      >
        <button
          type="button"
          className={'btn btn-sm filter-toggle-btn' + (effectiveFilters.enabledOnly ? ' is-active' : '')}
          aria-pressed={effectiveFilters.enabledOnly}
          onClick={() => changeFilters({ enabledOnly: !effectiveFilters.enabledOnly })}
        >
          Только включённые
        </button>
        {availableScopes.length > 1 && (
          <SelectMenu
            className="select-auto"
            ariaLabel="Область хуков"
            value={effectiveFilters.scope}
            options={[
              { value: '', label: 'Все области' },
              ...availableScopes.map((scope) => ({ value: scope, label: hookScopeLabel(scope) })),
            ]}
            onChange={(value) => changeFilters({ scope: value as '' | HookScope })}
          />
        )}
        {availableEvents.length > 1 && (
          <SelectMenu
            className="select-auto"
            ariaLabel="Событие хуков"
            value={effectiveFilters.event}
            options={[
              { value: '', label: 'Все события' },
              ...availableEvents.map((ev) => ({ value: ev, label: ev })),
            ]}
            onChange={(event) => changeFilters({ event })}
          />
        )}
        <TagMultiSelect
          className="select-auto"
          options={availableTags}
          selected={effectiveFilters.tags}
          ariaLabel="Теги хуков"
          onChange={(tags) => changeFilters({ tags })}
        />
        <ActiveTagChips tags={effectiveFilters.tags} onRemove={toggleTag} />
      </FilterBar>

      {visible.length === 0 ? (
        <div className="panel empty-state">
          <p className="empty-state-title">Хуки не найдены</p>
          {(activeCount > 0 || query.trim()) && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => { changeFilters(emptyHookFilters); if (query) onClearQuery(); }}
            >
              Сбросить фильтры
            </button>
          )}
        </div>
      ) : viewMode === 'browse' ? (
        <PrismBrowser
          key={JSON.stringify([validTab, query, effectiveFilters])}
          items={rows}
          label="Хуки"
          startOpen={!!targetId}
          initialId={targetId}
          activeTags={effectiveFilters.tags}
          onToggleTag={toggleTag}
        >
          {({ hook }) => (
            <HookCard
              hook={hook}
              note={scan.notes.notes[hook.noteKey]}
              libraryId={libraryId}
              activeTags={effectiveFilters.tags}
              onToggleTag={toggleTag}
              onOpenFile={onOpenFile}
              onOpenProject={onOpenProject}
            />
          )}
        </PrismBrowser>
      ) : (
        <ResultList key={JSON.stringify([validTab, query, effectiveFilters])} count={visible.length}>
          {({ start, end }, scrollRef) => (
            <HookTable
              scrollRef={scrollRef}
              hooks={visible.slice(start, end)}
              notes={scan.notes.notes}
              onOpenFile={onOpenFile}
            />
          )}
        </ResultList>
      )}

      {guideOpen && <HookSetupGuideDialog onClose={() => setGuideOpen(false)} />}
    </>
  );
}
