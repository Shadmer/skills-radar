import { FileText } from 'lucide-react';
import type { NoteEntry, NoteKey, PluginItem, SkillItem } from '../../../shared/contracts/index.js';
import { OpenPathButtons } from './OpenPathButtons.js';
import { catalogTags, tagKey } from '../../../shared/tags.js';
import '../styles/tags.css';

export interface CatalogHandlers {
  libraryId?: string;
  activeTags?: string[];
  onToggleTag?: (tag: string) => void;
  onOpenFile: (path: string, title: string, noteKey?: NoteKey) => void;
}

export function canPreviewSkill(item: SkillItem) {
  return !item.bundledFor && (item.origin !== 'harness-builtin' || !item.harnessIds.includes('claudeCode'));
}

interface CatalogActionsProps extends CatalogHandlers {
  item: PluginItem | SkillItem;
  note?: NoteEntry;
  hideOpenButtons?: boolean;
}

export function CatalogActions({
  item, note, libraryId, hideOpenButtons, activeTags, onToggleTag, onOpenFile,
}: CatalogActionsProps) {
  const skill = 'filePath' in item;
  const title = skill ? item.name : item.displayName;
  const path = skill ? (canPreviewSkill(item) ? item.filePath : null) : item.manifestPath;
  const dirPath = skill ? null : item.dirPath;
  const filename = skill ? 'SKILL.md' : 'plugin.json';
  const tags = catalogTags(item, note);
  const comment = note?.comment?.trim() ?? '';
  const hasVisibleNote = tags.length > 0 || Boolean(comment);

  if (!path && !dirPath && !hasVisibleNote) return <span className="panel-subtitle">—</span>;

  return (
    <div className="library-actions">
      <div className="library-action-row">
        {path && (
          <button
            type="button"
            className="btn btn-sm"
            aria-label={`Просмотр ${filename} для ${title}`}
            onClick={() => onOpenFile(path, `${title} — ${filename}`)}
          >
            <FileText size={13} aria-hidden="true" /> {filename}
          </button>
        )}
        {!hideOpenButtons && (
          <OpenPathButtons
            filePath={path}
            dirPath={dirPath}
            libraryId={libraryId}
            compact
          />
        )}
      </div>
      {hasVisibleNote && (
        <div className="library-note">
          {tags.length > 0 && (
            <div className="prism-row-tags">
              {tags.map((tag) => {
                const isActive = activeTags?.some(active => tagKey(active) === tagKey(tag));
                return onToggleTag ? (
                  <button
                    key={tag}
                    type="button"
                    className={'prism-tag-chip' + (isActive ? ' is-active' : '')}
                    aria-pressed={isActive}
                    onClick={() => onToggleTag(tag)}
                  >
                    #{tag}
                  </button>
                ) : (
                  <span key={tag} className={'prism-tag-chip' + (isActive ? ' is-active' : '')}>#{tag}</span>
                );
              })}
            </div>
          )}
          {comment && <p className="item-desc">{comment}</p>}
        </div>
      )}
    </div>
  );
}
