import { Check, FolderPlus, Pencil, X } from 'lucide-react';
import { useState } from 'react';
import type { ProjectRoot } from '../../../shared/contracts/index.js';
import { OpenPathButtons } from './OpenPathButtons.js';

interface ProjectRootsCardProps {
  roots: ProjectRoot[];
  locked: boolean;
  picking?: boolean;
  onPickRoot: () => void;
  onRenameRoot: (id: string, label: string) => Promise<boolean> | void;
  onRemoveRoot: (id: string) => void;
}

export function ProjectRootsCard({
  roots, locked, picking, onPickRoot, onRenameRoot, onRemoveRoot,
}: ProjectRootsCardProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  function startEdit(root: ProjectRoot) {
    setEditingId(root.id);
    setDraft(root.label);
  }

  function cancelEdit() {
    setEditingId(null);
    setDraft('');
  }

  async function saveEdit(root: ProjectRoot) {
    const next = draft.trim();
    if (!next || locked) return;
    if (next === root.label) {
      cancelEdit();
      return;
    }
    if (await onRenameRoot(root.id, next) !== false) cancelEdit();
  }

  return (
    <div className="source-left-section source-projects-section">
      <div className="source-card-head">
        <h2 className="panel-title">Общие проекты</h2>
        <p className="item-desc">
          Radar ищет в этих папках проекты с правилами для агентов (<code>AGENTS.md</code>, <code>CLAUDE.md</code>, <code>.agents/</code>, <code>.cursor/</code>).
        </p>
      </div>
      <div className="source-card-body">
        {roots.length > 0 ? (
          <div className="source-root-list">
            {roots.map((root) => {
              const isEditing = editingId === root.id;
              return (
                <div className="source-root-row" key={root.id}>
                  {isEditing ? (
                    <form
                      className="source-rename-form"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void saveEdit(root);
                      }}
                    >
                      <div className="source-root-main">
                        <input
                          className="input source-rename-input"
                          value={draft}
                          maxLength={120}
                          disabled={locked}
                          autoFocus
                          aria-label={`Подпись в Radar для ${root.label}`}
                          onChange={(event) => setDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === 'Escape') {
                              event.preventDefault();
                              cancelEdit();
                            }
                          }}
                        />
                        <div className="badge-row source-root-actions">
                          <button
                            type="submit"
                            className="btn btn-sm btn-primary"
                            disabled={locked || !draft.trim()}
                          >
                            <Check size={13} aria-hidden="true" /> Сохранить
                          </button>
                          <button type="button" className="btn btn-sm btn-ghost" onClick={cancelEdit}>
                            Отмена
                          </button>
                        </div>
                      </div>
                      <span className="mono source-path">{root.path}</span>
                    </form>
                  ) : (
                    <div className="source-root-view">
                      <div className="source-root-main">
                        <strong className="source-root-label">{root.label}</strong>
                        <div className="badge-row source-root-actions">
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost btn-icon"
                            disabled={locked}
                            aria-label={'Изменить подпись для ' + root.label}
                            title="Изменить подпись в Radar"
                            onClick={() => startEdit(root)}
                          >
                            <Pencil size={14} aria-hidden="true" />
                          </button>
                          <OpenPathButtons dirPath={root.path} libraryId="default" compact revealLabel="В папке" />
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost btn-icon"
                            disabled={locked}
                            aria-label={'Убрать из списка ' + root.label}
                            title={'Убрать из списка · ' + root.path}
                            onClick={() => onRemoveRoot(root.id)}
                          >
                            <X size={15} aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                      <span className="mono source-path">{root.path}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="item-desc">Пока не добавлено ни одной корневой папки проектов.</p>
        )}
      </div>
      <div className="source-card-foot">
        <button type="button" className="btn btn-sm" disabled={locked} onClick={onPickRoot}>
          <FolderPlus size={14} aria-hidden="true" /> {picking ? 'Ожидание выбора…' : '+ Добавить папку…'}
        </button>
      </div>
    </div>
  );
}
