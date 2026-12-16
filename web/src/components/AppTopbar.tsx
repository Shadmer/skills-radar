import { ChevronLeft, ChevronRight, ClipboardCopy, Moon, Radar, RefreshCw, Search, Sun, X } from 'lucide-react';
import type { RefObject } from 'react';
import { destinations, type Go, type Section } from '../state/useNavigation.js';
import { SectionHelp } from './SectionHelp.js';
import { SelectMenu } from './SelectMenu.js';
import { availableSection } from '../state/demo.js';

interface AppTopbarProps {
  section: Section;
  query: string;
  setQuery: (value: string) => void;
  go: Go;
  canBack: boolean;
  canForward: boolean;
  onBack: () => void;
  onForward: () => void;
  searchRef: RefObject<HTMLInputElement | null>;
  searchAll: () => void;
  loading: boolean;
  choosing: boolean;
  picking: boolean;
  hasScan: boolean;
  hasLegacy: boolean;
  warningCount: number;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onRescan: () => void;
  onOpenSummary: () => void;
  onOpenAbout: () => void;
}

export function AppTopbar({
  section, query, setQuery, go, canBack, canForward, onBack, onForward,
  searchRef, searchAll, loading, choosing, picking, hasScan, hasLegacy, warningCount,
  theme, onToggleTheme, onRescan, onOpenSummary, onOpenAbout,
}: AppTopbarProps) {
  const meta = destinations[section];
  const sections = Object.entries(destinations).filter(([id]) => availableSection(id)
    && (id !== 'playbooks' || hasLegacy || section === id)).map(([id, entry]) => ({
    value: id,
    label: (id === 'mcp' ? 'MCP' : entry.title) + (id === 'sources' && warningCount ? ' · ' + warningCount : ''),
  }));

  return (
    <header className="topbar" inert={picking}>
      <div className="topbar-lead">
        <div className="nav-history" role="group" aria-label="История переходов">
          <button
            type="button"
            className="btn btn-sm btn-ghost btn-icon"
            disabled={!canBack}
            onClick={onBack}
            aria-label="Назад"
            title="Назад"
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost btn-icon"
            disabled={!canForward}
            onClick={onForward}
            aria-label="Вперёд"
            title="Вперёд"
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="compact-nav">
          <Radar size={23} strokeWidth={1.5} aria-hidden="true" />
          <SelectMenu
            ariaLabel="Раздел библиотеки"
            value={section}
            options={[...sections, { value: 'about', label: 'О программе' }]}
            onChange={(value) => value === 'about' ? onOpenAbout() : go(value as Section, value === 'home' ? '' : undefined)}
          />
        </div>
        {section === 'home'
          ? <span className="topbar-title">{meta.title}</span>
          : <h1 className="topbar-title">{meta.title}</h1>}
      </div>

      {meta.placeholder && (
        <div className="search-box">
          <Search size={16} className="search-icon" aria-hidden="true" />
          <input
            ref={searchRef}
            type="search"
            className="input search-input"
            placeholder={meta.placeholder}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                const row = document.querySelector<HTMLElement>('.prism-row[tabindex="0"]');
                if (row) {
                  event.preventDefault();
                  row.focus();
                }
              }
            }}
            aria-label={section === 'home' ? 'Поиск по всей библиотеке' : 'Поиск · ' + meta.title}
          />
          {query ? (
            <button
              type="button"
              className="search-clear"
              aria-label="Очистить поиск"
              onClick={() => {
                setQuery('');
                searchRef.current?.focus();
              }}
            >
              <X size={14} aria-hidden="true" />
            </button>
          ) : section === 'home' && <kbd aria-hidden="true">Ctrl K</kbd>}
        </div>
      )}

      <div className="topbar-actions">
        {section !== 'home' && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={searchAll}
            title="Поиск по всей библиотеке (Ctrl+K)"
            aria-label="Искать везде"
          >
            <Search size={14} aria-hidden="true" /><span>Искать везде</span>
          </button>
        )}
        <button
          type="button"
          className="btn btn-sm"
          disabled={choosing}
          onClick={onRescan}
          title="Обновить все источники"
          aria-label="Обновить все источники"
        >
          <RefreshCw size={14} className={loading ? 'icon-spin' : undefined} aria-hidden="true" />
          <span>{loading ? 'Обновление…' : 'Обновить'}</span>
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={loading || !hasScan}
          onClick={onOpenSummary}
          title="Сводка для агента"
          aria-label="Сводка для агента"
        >
          <ClipboardCopy size={14} aria-hidden="true" /><span>Сводка</span>
        </button>
        <SectionHelp section={section} />
        <button
          type="button"
          className="btn btn-sm btn-icon"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
        >
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>
      </div>
    </header>
  );
}
