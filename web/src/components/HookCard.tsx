import { FileCode2, FileText, FolderOpen } from 'lucide-react';
import type { HookItem, NoteEntry, NoteKey } from '../../../shared/contracts/index.js';
import { hookLocation, hookSourceLabel } from '../utils/hooksFilter.js';
import { CopyButton } from './CopyButton.js';
import { OpenPathButtons } from './OpenPathButtons.js';
import { Badge } from './StatusBadge.js';

interface HookCardProps {
  hook: HookItem;
  note?: NoteEntry;
  libraryId?: string;
  activeTags: string[];
  onToggleTag: (tag: string) => void;
  onOpenFile: (path: string, title: string, noteKey?: NoteKey) => void;
  onOpenProject: (projectId: string, path?: string) => void;
}

export function HookCard({
  hook, note, libraryId, activeTags, onToggleTag, onOpenFile, onOpenProject,
}: HookCardProps) {
  const title = hook.name;
  const isScript = hook.scope === 'shared-script';
  return (
    <article className="collection-card">
      <header className="collection-head">
        <div className="badge-row">
          <span className="prism-kicker">{hookSourceLabel(hook.source)}</span>
          {isScript ? (
            <Badge tone="info">Общий скрипт</Badge>
          ) : hook.isEnabled === false ? (
            <Badge tone="warn">Выключен</Badge>
          ) : (
            <Badge tone="ok">Включён</Badge>
          )}
          <Badge>{hookLocation(hook)}</Badge>
        </div>
        <h2 className="prism-title">{title}</h2>
        <div className="collection-head-actions">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onOpenFile(hook.configPath, `${title} · ${isScript ? 'скрипт' : 'конфиг'}`, hook.noteKey)}
          >
            <FileText size={14} aria-hidden="true" /> {isScript ? 'Просмотр скрипта' : 'Просмотр конфига'}
          </button>
          <OpenPathButtons path={hook.configPath} revealLabel="В папке" libraryId={libraryId} compact />
          {!isScript && hook.scriptPath && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onOpenFile(hook.scriptPath!, `${title} · скрипт`)}
            >
              <FileCode2 size={14} aria-hidden="true" /> Скрипт
            </button>
          )}
          {hook.projectId && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => onOpenProject(hook.projectId!, hook.projectPath)}
            >
              <FolderOpen size={14} aria-hidden="true" /> Проект
            </button>
          )}
        </div>
      </header>

      <div className="hook-meta-grid">
        <div><span className="field-label">Событие</span><span className="mono">{hook.event}</span></div>
        {hook.matcher && <div><span className="field-label">Matcher</span><span className="mono">{hook.matcher}</span></div>}
        {hook.timeoutSec !== null && <div><span className="field-label">Таймаут</span><span>{hook.timeoutSec} с</span></div>}
      </div>

      <section className="field-group">
        <div className="badge-row">
          <span className="field-label">{isScript ? 'Путь скрипта' : 'Команда запуска (секреты скрыты)'}</span>
          <CopyButton text={hook.command} label="Копировать" size="sm" />
        </div>
        <pre className="code-block hook-command">{hook.command}</pre>
        <span className="panel-subtitle mono" title={hook.configPath}>{hook.configPath}</span>
      </section>

      {(note?.tags?.length || note?.comment?.trim()) && (
        <div className="collection-note">
          {note.tags && note.tags.length > 0 && (
            <div className="prism-row-tags">
              {note.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={'prism-tag-chip' + (activeTags.includes(tag) ? ' is-active' : '')}
                  onClick={() => onToggleTag(tag)}
                >
                  #{tag}
                </button>
              ))}
            </div>
          )}
          {note.comment?.trim() && <p className="item-desc">{note.comment}</p>}
        </div>
      )}
    </article>
  );
}
