import { EyeOff, FileText, FolderGit2, FolderPlus, X } from 'lucide-react';
import { useState } from 'react';
import type { ProjectsResponse } from '../../../shared/contracts/index.js';
import { projectDocuments, projectLocation, selectProjects } from '../../../shared/projectCatalog.js';
import { FilterBar } from '../components/CatalogFilters.js';
import { HiddenProjectsPopover } from '../components/HiddenProjectsPopover.js';
import { OpenPathButtons } from '../components/OpenPathButtons.js';
import { ResultList } from '../components/PaginationBar.js';
import { PrismBrowser } from '../components/PrismBrowser.js';
import { ProjectTable } from '../components/ProjectTable.js';
import { SelectMenu } from '../components/SelectMenu.js';
import { useViewMode } from '../state/usePreference.js';

interface ProjectsPageProps {
  projects: ProjectsResponse | null;
  query: string;
  freshSearch: boolean;
  targetId?: string;
  targetPath?: string;
  busy?: boolean;
  picking?: boolean;
  clearTarget: () => void;
  onOpenFile: (path: string, title: string) => void;
  onPickManualProject?: () => void;
  onExcludeProject?: (path: string) => void;
  onUnexcludeProject?: (path: string) => void;
  onClearExcludedProjects?: () => void;
  onRemoveManualProject?: (path: string) => void;
}

const defaults = { root: '' };
let lastFilters = defaults;

export function ProjectsPage({
  projects, query, freshSearch, targetId, targetPath, busy, picking, clearTarget, onOpenFile,
  onPickManualProject, onExcludeProject, onUnexcludeProject, onClearExcludedProjects, onRemoveManualProject,
}: ProjectsPageProps) {
  const [viewMode, setViewMode] = useViewMode('skills-radar-projects-view', 'browse');
  const [filters, setFilters] = useState(() => {
    if (freshSearch) {
      lastFilters = defaults;
      return defaults;
    }
    return targetId ? defaults : lastFilters;
  });

  function changeFilters(patch: Partial<typeof defaults>) {
    if (targetId) clearTarget();
    lastFilters = { ...filters, ...patch };
    setFilters(lastFilters);
  }

  if (!projects) {
    return <div className="panel empty-state">Список проектов пока недоступен.</div>;
  }

  const rootLabels = new Map(projects.roots.map((root) => [root.id, root.label]));
  rootLabels.set('manual', 'Добавлен вручную');
  const hasManual = projects.data.some((p) => p.rootId === 'manual');
  const excludePaths = projects.excludePaths ?? [];
  const filtered = selectProjects(projects.data, query, { root: filters.root, marker: '' }, targetId, targetPath);
  const active = targetId ? 1 : filters.root ? 1 : 0;

  function resetAll() {
    changeFilters(defaults);
    if (query || targetId) clearTarget();
  }

  const toolbarActions = (
    <>
      {onPickManualProject && (
        <button type="button" className="btn btn-sm" disabled={busy} onClick={onPickManualProject}>
          <FolderPlus size={14} aria-hidden="true" /> {picking ? 'Ожидание выбора…' : '+ Добавить проект…'}
        </button>
      )}
      {onUnexcludeProject && (
        <HiddenProjectsPopover
          paths={excludePaths}
          busy={busy}
          onRestore={onUnexcludeProject}
          onRestoreAll={onClearExcludedProjects}
        />
      )}
    </>
  );

  return (
    <>
      <FilterBar
        count={filtered.length}
        total={projects.pagination.total}
        active={active}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        onReset={() => changeFilters(defaults)}
        actions={toolbarActions}
      >
        <SelectMenu
          className="select-auto"
          value={targetId ? '' : filters.root}
          ariaLabel="Корень сканирования"
          options={[
            { value: '', label: 'Все папки' },
            ...projects.roots.map((root) => ({ value: root.id, label: root.label })),
            ...(hasManual ? [{ value: 'manual', label: 'Добавлен вручную' }] : []),
          ]}
          onChange={(root) => changeFilters({ root })}
        />
      </FilterBar>
      {filtered.length === 0 ? (
        <div className="panel empty-state">
          <p className="empty-state-title">Проекты не найдены</p>
          <p>{targetId ? 'Выбранного проекта больше нет в списке. Сбросьте фильтры.'
            : projects.data.length ? 'Проверьте запрос и фильтры.' : 'В выбранных папках нет проектов с маркерами.'}</p>
          {(active > 0 || query.trim() || targetId) && (
            <button type="button" className="btn btn-sm" onClick={resetAll}>
              {active > 0 && query.trim() ? 'Сбросить поиск и фильтры' : active > 0 ? 'Сбросить фильтры' : 'Сбросить поиск'}
            </button>
          )}
        </div>
      ) : viewMode === 'browse' ? (
        <PrismBrowser
          key={JSON.stringify([query, filters, targetId])}
          label="Проекты"
          initialId={targetId}
          startOpen={!!targetId}
          items={filtered.map((project) => {
            const rootName = rootLabels.get(project.rootId) ?? project.rootId;
            return {
              id: project.id,
              title: project.name,
              subtitle: projectLocation(project, rootName),
              icon: FolderGit2,
              project,
            };
          })}
        >
          {({ project }) => {
            const isManual = project.rootId === 'manual';
            return (
              <>
                <div className="prism-kicker">Общий проект · {rootLabels.get(project.rootId) ?? project.rootId}</div>
                <div className="prism-lead">
                  <h2 className="prism-title">{project.name}</h2>
                  <span className="prism-code">{project.path}</span>
                </div>
                <div className="prism-actions">
                  <OpenPathButtons dirPath={project.path} libraryId="default" revealLabel="В папке" />
                  {isManual ? (
                    onRemoveManualProject && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={busy}
                        onClick={() => onRemoveManualProject(project.path)}
                      >
                        <X size={14} aria-hidden="true" /> Убрать
                      </button>
                    )
                  ) : (
                    onExcludeProject && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={busy}
                        onClick={() => onExcludeProject(project.path)}
                      >
                        <EyeOff size={14} aria-hidden="true" /> Скрыть
                      </button>
                    )
                  )}
                </div>
                {projectDocuments(project.viewableFiles).map((group) => (
                  <section key={group.title} className="field-group">
                    <h3 className="panel-title">{group.title} · {group.files.length}</h3>
                    <div className="library-files">
                      {group.files.map((file) => (
                        <span className="project-file-pair" key={file.path}>
                          <button
                            type="button"
                            className="btn library-file"
                            onClick={() => onOpenFile(file.path, `${project.name} — ${file.name}`)}
                          >
                            <FileText size={16} aria-hidden="true" /> {file.name}
                          </button>
                          <OpenPathButtons filePath={file.path} showReveal={false} libraryId="default" compact />
                        </span>
                      ))}
                    </div>
                  </section>
                ))}
                {!project.viewableFiles.length && <span className="panel-subtitle">Нет документов для просмотра</span>}
                <details className="library-details">
                  <summary>Как найден проект</summary>
                  <p>{project.markers.join(' · ')}</p>
                  <p>{project.isCodexTrusted ? 'В списке доверенных проектов Codex' : 'Доверие в Codex не подтверждено'}</p>
                </details>
              </>
            );
          }}
        </PrismBrowser>
      ) : (
        <ResultList key={JSON.stringify([query, filters])} count={filtered.length}>
          {({ start, end }, scrollRef) => (
            <ProjectTable
              scrollRef={scrollRef}
              key={targetId}
              projects={filtered.slice(start, end)}
              rootLabels={rootLabels}
              expanded={!!targetId}
              busy={busy}
              onOpenFile={onOpenFile}
              onExcludeProject={onExcludeProject}
              onRemoveManualProject={onRemoveManualProject}
            />
          )}
        </ResultList>
      )}
    </>
  );
}
