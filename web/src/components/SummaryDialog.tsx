import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { SummaryResponse } from '../../../shared/contracts/index.js';
import { fetchSummary } from '../api/client.js';
import { isDemo } from '../state/demo.js';
import { CopyButton } from './CopyButton.js';
import { useDialogBackdrop } from './dialogBackdrop.js';

function formatSummaryContent(content: string): string {
  return content
    .replace(/^## Плейбуки$/m, '## Сценарии из JSON')
    .replace(/^## Киты$/m, '## Наборы из папок');
}

export function SummaryDialog({ libraryId, close }: { libraryId: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const backdrop = useDialogBackdrop(close);
  const [projects, setProjects] = useState(false);
  const [notes, setNotes] = useState(false);
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const current = dialog.current!;
    const trigger = document.activeElement;
    current.showModal();
    return () => {
      current.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    let active = true;
    fetchSummary(libraryId, projects, notes).then(result => {
      if (active) setSummary(result);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [libraryId, projects, notes]);

  function reset() { setSummary(null); setFailed(false); }
  const content = summary ? (isDemo ? 'Учебный пример · Полевой дневник\n\n' : '') + formatSummaryContent(summary.content) : '';

  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      {...backdrop}
      className="summary-dialog"
      aria-label="Сводка для агента"
    >
      <div className="panel-header">
        <h2 className="panel-title">Сводка для агента</h2>
        <button type="button" className="btn btn-ghost btn-icon" onClick={close} aria-label="Закрыть сводку">
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="panel-body source-settings">
        <p className="item-desc">{isDemo ? 'Только учебный скилл и сценарий. Личные данные не включены.'
          : 'Выбранная библиотека и все проверенные агенты. До 30 записей в каждом разделе.'}</p>
        {!isDemo && <div className="badge-row">
          <label className="toggle-label"><input type="checkbox" checked={projects}
            onChange={e => { reset(); setProjects(e.target.checked); }} /> Проекты</label>
          {libraryId === 'default' && <label className="toggle-label"><input type="checkbox" checked={notes}
            onChange={e => { reset(); setNotes(e.target.checked); }} /> Личные заметки</label>}
        </div>}
        {failed && <div role="alert">Не удалось подготовить сводку.</div>}
        {!summary && !failed && <p>Подготовка сводки…</p>}
        {summary && (
          <>
            <pre className="prompt-preview">{content}</pre>
            <div className="badge-row">
              <CopyButton text={content} label="Копировать сводку" copiedNotice="Сводка скопирована" variant="primary" />
              <span className="item-desc">{content.length} символов</span>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
