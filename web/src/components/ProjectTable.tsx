import { EyeOff, FileText, FolderGit2, X } from 'lucide-react';
import { useState, type Ref } from 'react';
import type { ProjectItem } from '../../../shared/contracts/index.js';
import { OpenPathButtons } from './OpenPathButtons.js';
import { Badge } from './StatusBadge.js';

interface ProjectRowProps {
  project: ProjectItem;
  rootLabel?: string;
  expanded?: boolean;
  busy?: boolean;
  onOpenFile: (path: string, title: string) => void;
  onExcludeProject?: (path: string) => void;
  onRemoveManualProject?: (path: string) => void;
}

function ProjectTitle({
  project, rootLabel, busy, onExcludeProject, onRemoveManualProject,
}: Pick<ProjectRowProps, 'project' | 'rootLabel' | 'busy' | 'onExcludeProject' | 'onRemoveManualProject'>) {
  const isManual = project.rootId === 'manual';
  return (
    <div className="field-group">
      <div className="library-title-row">
        <strong className="library-title"><FolderGit2 size={15} aria-hidden="true" /> {project.name}</strong>
        <Badge tone="info">{rootLabel || project.rootId}</Badge>
      </div>
      <span className="project-path">{project.path}</span>
      <div className="badge-row">
        <OpenPathButtons dirPath={project.path} libraryId="default" compact />
        {isManual ? (
          onRemoveManualProject && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={busy}
              onClick={() => onRemoveManualProject(project.path)}
            >
              <X size={13} aria-hidden="true" /> Убрать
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
              <EyeOff size={13} aria-hidden="true" /> Скрыть
            </button>
          )
        )}
      </div>
    </div>
  );
}

function ProjectDocuments({ project, expanded: initial = false, onOpenFile }: Pick<ProjectRowProps, 'project' | 'expanded' | 'onOpenFile'>) {
  const [expanded, setExpanded] = useState(initial);
  const [primary, ...other] = project.viewableFiles;
  const openButton = (file: ProjectItem['viewableFiles'][number]) => (
    <span className="project-file-pair" key={file.path}>
      <button
        type="button"
        className="btn btn-sm library-file"
        onClick={() => onOpenFile(file.path, `${project.name} — ${file.name}`)}
      >
        <FileText size={13} aria-hidden="true" />
        <span>{file.name}</span>
      </button>
      <OpenPathButtons filePath={file.path} showReveal={false} libraryId="default" compact />
    </span>
  );

  return (
    <div className="library-files">
      {primary ? openButton(primary) : <span className="panel-subtitle">Нет документов</span>}
      <details className="library-details" open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary>{other.length ? `Все файлы (${project.viewableFiles.length}) и сведения` : 'Сведения'}</summary>
        <div className="field-group">
          {expanded && other.map(openButton)}
          <span className="panel-subtitle">
            {project.isCodexTrusted ? 'В списке доверенных проектов Codex' : 'Доверие в Codex не подтверждено'}
          </span>
        </div>
      </details>
    </div>
  );
}

interface ProjectTableProps {
  projects: ProjectItem[];
  rootLabels?: ReadonlyMap<string, string>;
  expanded?: boolean;
  busy?: boolean;
  scrollRef?: Ref<HTMLDivElement>;
  onOpenFile: ProjectRowProps['onOpenFile'];
  onExcludeProject?: ProjectRowProps['onExcludeProject'];
  onRemoveManualProject?: ProjectRowProps['onRemoveManualProject'];
}

export function ProjectTable({
  projects, rootLabels, scrollRef, onOpenFile, expanded, busy, onExcludeProject, onRemoveManualProject,
}: ProjectTableProps) {
  return (
    <div ref={scrollRef} className="panel table-wrap library-table">
      <table className="data-table" aria-label="Проекты">
        <thead>
          <tr>
            <th scope="col">Проект</th>
            <th scope="col">Маркеры</th>
            <th scope="col">Документы</th>
          </tr>
        </thead>
        <tbody>
          {projects.map((project) => (
            <tr key={project.id}>
              <td>
                <ProjectTitle
                  project={project}
                  rootLabel={rootLabels?.get(project.rootId)}
                  busy={busy}
                  onExcludeProject={onExcludeProject}
                  onRemoveManualProject={onRemoveManualProject}
                />
              </td>
              <td className="library-markers">{project.markers.join(' · ')}</td>
              <td><ProjectDocuments project={project} expanded={expanded} onOpenFile={onOpenFile} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
