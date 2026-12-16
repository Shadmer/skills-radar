import { AlertTriangle, CheckCircle2, Info, Radar } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { version } from '../../package.json';
import { legacyCollections } from '../../shared/library.js';
import { matchesSkillScope } from './utils/catalogFilter.js';
import { AboutDialog } from './components/AboutDialog.js';
import { AppTopbar } from './components/AppTopbar.js';
import { CopyFeedbackContext } from './components/CopyButton.js';
import { FileDrawer, type DrawerRequest } from './components/FileDrawer.js';
import { McpMatrixTable } from './components/McpMatrixTable.js';
import { SummaryDialog } from './components/SummaryDialog.js';
import { CatalogPage } from './pages/CatalogPage.js';
import { HooksPage } from './pages/HooksPage.js';
import { OverviewPage } from './pages/OverviewPage.js';
import { PlaybooksPage } from './pages/PlaybooksPage.js';
import { ProjectsPage } from './pages/ProjectsPage.js';
import { SourcesPage, scanWarnings } from './pages/SourcesPage.js';
import { destinations, useNavigation, type Section } from './state/useNavigation.js';
import { useTheme } from './state/usePreference.js';
import { useRadarData } from './state/useRadarData.js';
import { useReleaseCheck } from './state/useReleaseCheck.js';
import { FavoritesProvider } from './state/Favorites.js';
import { formatTime } from './utils/format.js';
import { isDemo } from './state/demo.js';
import { DemoBanner } from './components/Demo.js';

export function App() {
  useEffect(() => {
    if (isDemo) document.title = 'Skills Radar — Деморежим';
  }, []);
  const {
    section, go, query, setQuery, target, openCollection, openSkill, openProject: selectProject, openHook, freshSearch,
    returnSection, enterSearch, returnToPrevious, rememberResult, rememberSkill, historyIndex, canBack, canForward, back, forward,
    catalogVisit, rememberCatalog,
  } = useNavigation();
  const [drawer, setDrawer] = useState<DrawerRequest | null>(null);
  const [summary, setSummary] = useState(false);
  const [about, setAbout] = useState(false);
  const release = useReleaseCheck();
  const [toast, setToast] = useState<{ message: string; kind: string } | null>(null);
  const [theme, toggleTheme] = useTheme();
  const search = useRef<HTMLInputElement>(null);
  const notify = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    setToast({ message, kind });
  }, []);
  const radar = useRadarData(notify);
  const { scan, libraryId, loading } = radar;
  const warnings = scanWarnings(radar);
  const counts: Partial<Record<Section, number | undefined>> = {
    skills: scan?.skills.filter(skill => matchesSkillScope(skill, 'mine')).length,
    plugins: scan?.plugins.length, mcp: scan?.mcpServers.length, hooks: scan ? (scan.hooks ?? []).length : undefined,
    playbooks: scan && radar.playbooks ? legacyCollections(scan, radar.playbooks).length : undefined,
    projects: radar.projects?.pagination.total,
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.kind === 'error' ? 8500 : 2700);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const searchAll = useCallback(() => {
    enterSearch();
    requestAnimationFrame(() => { search.current?.focus(); search.current?.select(); });
  }, [enterSearch]);

  const blockedShortcut = Boolean(drawer || summary || about || radar.picking);
  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (blockedShortcut || event.isComposing || document.querySelector('dialog[open]')) return;
      if ((event.ctrlKey || event.metaKey) && event.code === 'KeyK') {
        event.preventDefault();
        searchAll();
      }
    }
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [blockedShortcut, searchAll]);

  function openFile(path: string, title: string) {
    setDrawer({ path, title, libraryId });
  }

  function openProject(id: string, path?: string) {
    const project = radar.projects?.data.find(item => item.id === id && (!path || item.path === path));
    if (project) selectProject(id, project.path);
    else notify('Проект недоступен. Обновите библиотеку.', 'error');
  }

  function link(id: Section) {
    const { title, icon: Icon } = destinations[id];
    const current = section === id;
    return (
      <button key={id} type="button" className={'nav-item' + (current ? ' is-active' : '')}
        aria-current={current ? 'page' : undefined} onClick={() => go(id, id === 'home' ? '' : undefined)}>
        <Icon size={16} className="nav-icon" aria-hidden="true" />
        <span className="nav-label">{title}</span>
        {counts[id] !== undefined && <span className="nav-count">{counts[id]}</span>}
        {id === 'sources' && warnings.length > 0 &&
          <span className="warning-count" aria-label={'Предупреждения · ' + warnings.length}>{warnings.length}</span>}
      </button>
    );
  }

  function page() {
    if (section === 'sources') return <SourcesPage radar={radar} onOpenFile={openFile} />;
    if (!scan && loading) return <div className="panel empty-state" role="status">Открываем библиотеку…</div>;
    // Project previews use the shared project allowlist, independent of the selected library.
    if (section === 'projects') return <ProjectsPage projects={radar.projects} query={query} freshSearch={freshSearch}
      busy={radar.mutatingRoots || radar.choosing || radar.legacyServer}
      picking={radar.picking}
      targetId={target?.section === 'projects' ? target.id : undefined}
      targetPath={target?.section === 'projects' ? target.path : undefined} clearTarget={() => setQuery('')}
      onPickManualProject={() => void radar.pickManualProject()}
      onExcludeProject={(path) => void radar.excludeProject(path)}
      onUnexcludeProject={(path) => void radar.unexcludeProject(path)}
      onClearExcludedProjects={() => void radar.clearExcludedProjects()}
      onRemoveManualProject={(path) => void radar.removeManualProject(path)}
      onOpenFile={(path, title) => setDrawer({ path, title, libraryId: 'default' })} />;
    if (!scan && isDemo) return <p role="status">Не удалось загрузить учебную библиотеку. Проверь распаковку архива.</p>;
    if (!scan) return <button type="button" className="btn" onClick={() => go('sources')}>Открыть «Источники»</button>;
    switch (section) {
      case 'home':
        return <OverviewPage radar={radar} scan={scan} go={go} query={query} returnSection={returnSection}
          onReturn={returnToPrevious} onOpenFile={openFile}
          resultId={target?.section === 'home' ? target.id : undefined} rememberResult={rememberResult}
          openCollection={openCollection} openSkill={openSkill} openProject={openProject} openHook={openHook} />;
      case 'skills':
      case 'plugins':
        return <CatalogPage key={historyIndex + ':' + libraryId} scan={scan} tab={section} query={query}
          libraryId={libraryId} setup={radar.setup} freshSearch={freshSearch} historyVisit={catalogVisit} rememberCatalog={rememberCatalog}
          targetId={target?.section === section ? target.id : undefined}
          initialScope={target?.section === 'skills' ? target.scope : undefined}
          openSkill={openSkill} rememberSkill={rememberSkill}
          playbooks={radar.playbooks} openCollection={openCollection} onGo={go}
          onClearQuery={() => setQuery('')}
          onOpenFile={openFile} onNotify={notify} />;
      case 'mcp':
        return <McpMatrixTable scan={scan} query={query} libraryId={libraryId} onOpenFile={openFile} onClearQuery={() => setQuery('')} />;
      case 'hooks':
        return <HooksPage scan={scan} query={query} libraryId={libraryId} onOpenFile={openFile}
          targetId={target?.section === 'hooks' ? target.id : undefined}
          onOpenProject={openProject} onClearQuery={() => setQuery('')} />;
      case 'playbooks':
        return <PlaybooksPage
          scan={scan} playbooks={radar.playbooks} libraryId={libraryId} query={query}
          target={target?.section === 'playbooks' ? target : null} showAll={() => go('playbooks', '')}
          openCatalog={() => go('skills', '')} onOpenFile={openFile} />;
    }
  }

  return (
    <CopyFeedbackContext.Provider value={notify}>
      <FavoritesProvider skills={scan?.skills}>
        <div className="app-shell" data-section={section} data-system="prism" data-skin="frost" data-mode={theme}>
          <div className="landscape" aria-hidden="true">
            <div className="radar-field" />
          </div>
          <aside className="sidebar" inert={radar.picking}>
            <div className="brand">
              <div className="brand-mark" aria-hidden="true"><Radar size={33} strokeWidth={1.45} /></div>
              <div className="brand-title">Skills Radar</div>
            </div>
            <nav className="nav-list" aria-label="Разделы библиотеки">
              {link('home')}
              <span className="nav-group">Библиотека</span>
              {link('skills')}
              {!isDemo && <>
                {!!counts.playbooks && link('playbooks')}
                <span className="nav-group">Окружение</span>
                {link('plugins')}{link('mcp')}{link('hooks')}{link('projects')}
              </>}
            </nav>
            <div className="sidebar-footer">
              {!isDemo && link('sources')}
              <div className="sidebar-meta">
                <span className="sidebar-scan-status">
                  {loading && <span className="scan-dot" aria-hidden="true" />}
                  <span>{loading ? 'Сканирую…' : 'Сканирование'}</span>
                </span>
                <span className="tabular">{formatTime(scan?.scannedAt)}</span>
              </div>
              <button type="button" className="sidebar-about-btn" onClick={() => setAbout(true)}>
                <Info size={13} aria-hidden="true" />
                <span>О программе · v{version}</span>
                {release.update && <span className="update-dot" role="img" aria-label="Доступно обновление" />}
              </button>
            </div>
          </aside>

          <div className="main-column">
            {isDemo && <DemoBanner />}
            <AppTopbar
              section={section}
              query={query}
              setQuery={setQuery}
              go={go}
              canBack={canBack}
              canForward={canForward}
              onBack={back}
              onForward={forward}
              searchRef={search}
              searchAll={searchAll}
              loading={loading}
              choosing={radar.choosing}
              picking={radar.picking}
              hasScan={Boolean(scan)}
              hasLegacy={Boolean(counts.playbooks)}
              warningCount={warnings.length}
              theme={theme}
              onToggleTheme={toggleTheme}
              onRescan={() => void radar.rescan()}
              onOpenSummary={() => setSummary(true)}
              onOpenAbout={() => setAbout(true)}
            />

            <main className="main-content" key={section}>
              {radar.legacyServer && (
                <div className="alert alert-warn" role="status">
                  <span>Сервер не подтвердил формат каталога. Сценарии и теги могут не отображаться. Перезапусти сервер Radar и обнови окно.</span>
                  <button type="button" className="btn btn-sm" onClick={() => window.location.reload()}>Обновить окно</button>
                </div>
              )}
              {radar.errors.length > 0 && (
                <div className="alert alert-danger" role="alert">
                  <span>Не удалось обновить — {radar.errors.join(', ')}. Данные могут быть неполными.</span>
                  <button type="button" className="btn btn-sm" disabled={radar.choosing} onClick={() => void radar.rescan()}>Повторить</button>
                </div>
              )}
              {page()}
            </main>
          </div>

          <FileDrawer request={drawer} onClose={() => setDrawer(null)} />
          {summary && <SummaryDialog libraryId={libraryId} close={() => setSummary(false)} />}
          {about && <AboutDialog release={release} onClose={() => setAbout(false)} />}
          {toast && (
            <div className="toast-stack" role="status">
              <div className={'toast' + (toast.kind === 'error' ? ' toast-error' : '')}>
                {toast.kind === 'error'
                  ? <AlertTriangle size={16} className="toast-icon" aria-hidden="true" />
                  : <CheckCircle2 size={16} className="toast-icon" aria-hidden="true" />}
                <span>{toast.message}</span>
              </div>
            </div>
          )}
        </div>
      </FavoritesProvider>
    </CopyFeedbackContext.Provider>
  );
}
