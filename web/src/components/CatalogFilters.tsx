import { PanelsLeftRight, SlidersHorizontal, Table2 } from 'lucide-react';
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { HarnessId, PluginGroup } from '../../../shared/contracts/index.js';
import type { ViewMode } from '../state/usePreference.js';
import type { CatalogFilterCriteria } from '../utils/catalogFilter.js';
import { harnessLabel, pluginGroupLabel } from '../utils/format.js';
import { SelectMenu, type SelectMenuOption } from './SelectMenu.js';
import { TagMultiSelect } from './TagMultiSelect.js';
import '../styles/library.css';
import '../styles/hooks.css';

const compactToolbar = window.matchMedia('(max-width: 900px)');
function subscribeToolbar(listener: () => void) {
  compactToolbar.addEventListener('change', listener);
  return () => compactToolbar.removeEventListener('change', listener);
}

interface FilterBarProps {
  count: number;
  total: number;
  active: number;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  onReset: () => void;
  actions?: ReactNode;
  collapseWhenNarrow?: boolean;
  children?: ReactNode;
}

export function FilterBar({
  count, total, active, viewMode, onViewModeChange, onReset, actions, collapseWhenNarrow = true, children,
}: FilterBarProps) {
  const narrow = useSyncExternalStore(subscribeToolbar, () => compactToolbar.matches) && collapseWhenNarrow;
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();

  useEffect(() => {
    if (!narrow) setOpen(false);
  }, [narrow]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className="filter-bar library-filters library-toolbar">
      <div className="library-toolbar-left">
        {children && (narrow ? (
          <div className="filter-popover-anchor" ref={anchorRef}>
            <button
              ref={triggerRef}
              type="button"
              className={'btn btn-sm' + (active > 0 ? ' is-filtered' : '')}
              aria-expanded={open}
              aria-haspopup="dialog"
              aria-controls={open ? popoverId : undefined}
              onClick={() => setOpen((prev) => !prev)}
            >
              <SlidersHorizontal size={13} aria-hidden="true" />
              Фильтры{active > 0 && ` (${active})`}
            </button>
            {open && (
              <div id={popoverId} role="dialog" aria-label="Фильтры списка" className="library-filter-fields">
                {children}
              </div>
            )}
          </div>
        ) : (
          <div className="library-inline-filters">{children}</div>
        ))}
        {actions}
        {active > 0 && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={onReset}>Сбросить</button>
        )}
      </div>

      <div className="library-toolbar-right">
        <span className="library-count tabular" role="status" aria-label={`Найдено ${count} из ${total}`}>
          {count} / {total}
        </span>
        <div className="segmented" role="group" aria-label="Вид списка">
          <button
            type="button"
            className={'segmented-btn' + (viewMode === 'browse' ? ' is-active' : '')}
            aria-pressed={viewMode === 'browse'}
            onClick={() => onViewModeChange('browse')}
          >
            <PanelsLeftRight size={14} aria-hidden="true" /> Обзор
          </button>
          <button
            type="button"
            className={'segmented-btn' + (viewMode === 'table' ? ' is-active' : '')}
            aria-pressed={viewMode === 'table'}
            onClick={() => onViewModeChange('table')}
          >
            <Table2 size={14} aria-hidden="true" /> Таблица
          </button>
        </div>
      </div>
    </div>
  );
}

interface CatalogFiltersProps {
  tab: 'skills' | 'plugins';
  categories: SelectMenuOption[];
  modes: SelectMenuOption[];
  withoutScenarioCount?: number;
  programs: HarnessId[];
  groups: PluginGroup[];
  showEnabledOnly: boolean;
  options: string[];
  hasQuery: boolean;
  filters: CatalogFilterCriteria;
  onChange: (patch: Partial<CatalogFilterCriteria>) => void;
}

export function CatalogFilters({
  tab, categories, modes, withoutScenarioCount, programs, groups, showEnabledOnly, options, filters, hasQuery, onChange,
}: CatalogFiltersProps) {
  const isSkills = tab === 'skills';
  const byName = hasQuery ? 'asc' : 'auto';
  return (
    <>
      {categories.length > 0 && (
        <SelectMenu
          className="select-auto catalog-category"
          value={filters.category}
          ariaLabel="Категория"
          options={categories}
          onChange={category => onChange({ category })}
        />
      )}
      {modes.length > 0 && (
        <SelectMenu
          className="select-auto"
          value={filters.scenarioMode}
          ariaLabel="Назначение сценария"
          options={modes}
          onChange={value => onChange({ scenarioMode: value === 'setup' || value === 'task' ? value : '' })}
        />
      )}
      {withoutScenarioCount !== undefined && (
        <button
          type="button"
          className={'btn btn-sm filter-toggle-btn' + (filters.withoutScenarios ? ' is-active' : '')}
          aria-pressed={filters.withoutScenarios}
          onClick={() => onChange({ withoutScenarios: !filters.withoutScenarios })}
        >
          Без сценариев ({withoutScenarioCount})
        </button>
      )}
      {showEnabledOnly && (
        <button
          type="button"
          className={'btn btn-sm filter-toggle-btn' + (filters.enabledOnly ? ' is-active' : '')}
          aria-pressed={filters.enabledOnly}
          onClick={() => onChange({ enabledOnly: !filters.enabledOnly })}
        >
          Только включённые
        </button>
      )}
      {programs.length > 1 && (
        <SelectMenu
          className="select-auto"
          value={filters.pluginHarness}
          ariaLabel="Программа"
          options={[
            { value: '', label: 'Все программы' },
            ...programs.map(id => ({ value: id, label: harnessLabel(id) ?? id })),
          ]}
          onChange={pluginHarness => onChange({ pluginHarness })}
        />
      )}
      {groups.length > 1 && (
        <SelectMenu
          className="select-auto"
          value={filters.pluginGroup}
          ariaLabel="Группа плагинов"
          options={[
            { value: '', label: 'Все группы' },
            ...groups.map(group => ({ value: group, label: pluginGroupLabel(group) ?? group })),
          ]}
          onChange={(pluginGroup) => onChange({ pluginGroup })}
        />
      )}
      {options.length > 0 && (
        <TagMultiSelect
          className="select-auto"
          options={options}
          selected={filters.tags}
          ariaLabel={isSkills ? 'Теги скиллов' : 'Теги плагинов'}
          onChange={tags => onChange({ tags })}
        />
      )}
      <SelectMenu
        className="select-auto"
        ariaLabel="Сортировка"
        value={filters.sort === 'asc' ? byName : filters.sort}
        options={[
          ...(hasQuery ? [{ value: 'auto', label: 'По совпадению' }] : []),
          { value: byName, label: 'Название А–Я' },
          { value: 'desc', label: 'Название Я–А' },
        ]}
        onChange={sort => onChange({ sort: sort as CatalogFilterCriteria['sort'] })}
      />
    </>
  );
}
