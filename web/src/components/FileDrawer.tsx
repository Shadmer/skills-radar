import { Code2, FileText, ShieldAlert, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FileViewResponse } from '../../../shared/contracts/index.js';
import { ApiClientError, fetchFile } from '../api/client.js';
import { childMarkdown, splitFrontmatter } from '../../../shared/markdown.js';
import { formatBytes, formatLines } from '../utils/format.js';
import { CopyButton } from './CopyButton.js';
import { useDialogBackdrop } from './dialogBackdrop.js';
import { MarkdownView } from './MarkdownView.js';
import { OpenPathButtons } from './OpenPathButtons.js';
import { Badge } from './StatusBadge.js';

export interface DrawerRequest {
  path: string;
  libraryId?: string;
  title?: string;
}

interface FileDrawerProps {
  request: DrawerRequest | null;
  onClose: () => void;
}

function FilePreview({ file, open }: { file: FileViewResponse; open: (path: string) => void }) {
  const onReference = (href: string) => {
    const path = childMarkdown(file.path, href);
    if (path) open(path);
  };
  const lowerName = file.name.toLowerCase();
  if (lowerName !== 'skill.md' && lowerName !== 'kit.md') {
    return <MarkdownView content={file.content} onReference={onReference} />;
  }
  const { yaml, body } = splitFrontmatter(file.content);
  const renderedBody = lowerName === 'kit.md'
    ? body.replace(/^[ \t]*<!--\s*skills-radar:auto\s*-->[ \t]*\r?\n?/gm, '')
    : body;
  return (
    <>
      {yaml && <details className="library-details" open={!renderedBody.trim()}>
        <summary>{lowerName === 'kit.md' ? 'Параметры набора' : 'Параметры скилла'}</summary>
        <pre className="code-block">{yaml}</pre>
      </details>}
      <MarkdownView content={renderedBody} onReference={onReference} />
    </>
  );
}

function readError(error: unknown) {
  if (error instanceof ApiClientError) {
    switch (error.code) {
      case 'FILE_TOO_LARGE': return 'Размер файла превышает лимит просмотра.';
      case 'FILE_BLOCKED':
      case 'PATH_NOT_ALLOWED': return 'Правила безопасности не разрешают просмотр этого файла.';
      case 'NOT_FOUND': return 'Файл не найден. Возможно, он был перемещён.';
      case 'NETWORK_ERROR': return 'Не удалось подключиться к локальному серверу.';
    }
  }
  return 'Не удалось прочитать файл.';
}

export function FileDrawer({ request, ...props }: FileDrawerProps) {
  if (!request) return null;
  const key = JSON.stringify([request.path, request.libraryId]);
  return <DrawerSession key={key} request={request} {...props} />;
}

function DrawerSession({
  request, onClose,
}: FileDrawerProps & { request: DrawerRequest }) {
  const { libraryId } = request;
  const [trail, setTrail] = useState<string[]>([]);
  const path = trail.at(-1) ?? request.path;
  const [file, setFile] = useState<FileViewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [raw, setRaw] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const current = trail.at(-1);
  const title = current ? current.split(/[\\/]/).slice(-2).join(' / ')
    : request.title ?? file?.name ?? 'Просмотр файла';
  const markdown = file?.extension.toLowerCase() === '.md';

  useEffect(() => {
    const dialog = dialogRef.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetchFile(path, libraryId).then(
      result => { if (active) setFile(result); },
      reason => { if (active) setError(readError(reason)); },
    );
    return () => { active = false; };
  }, [path, libraryId, attempt]);

  function navigate(next: string[]) {
    setRaw(false);
    setFile(null);
    setError(null);
    setTrail(next);
  }

  const backdrop = useDialogBackdrop(onClose);

  return (
    <dialog
      className="drawer"
      ref={dialogRef}
      aria-labelledby="drawer-title"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      {...backdrop}
    >
      <div className="drawer-head">
        <h2 className="drawer-title" id="drawer-title">{title}</h2>
        <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Закрыть панель">
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="drawer-meta">
        {trail.length > 0 && (
          <button type="button" className="btn btn-sm" onClick={() => navigate(trail.slice(0, -1))}>
            Назад
          </button>
        )}
        <Badge>Только чтение</Badge>
        {file && (
          <>
            <span className="tabular">{formatBytes(file.sizeBytes)} · {formatLines(file.lineCount)}</span>
            {file.isRedacted && (
              <Badge tone="warn">
                <ShieldAlert size={13} aria-hidden="true" />
                Скрыто полей · {file.redactedFieldsCount}
              </Badge>
            )}
            {markdown && (
              <div className="segmented" role="group" aria-label="Отображение Markdown">
                <button type="button" className={'segmented-btn' + (!raw ? ' is-active' : '')}
                  aria-pressed={!raw} onClick={() => setRaw(false)}>
                  <FileText size={12} aria-hidden="true" /> Просмотр
                </button>
                <button type="button" className={'segmented-btn' + (raw ? ' is-active' : '')}
                  aria-pressed={raw} onClick={() => setRaw(true)}>
                  <Code2 size={12} aria-hidden="true" /> Исходник
                </button>
              </div>
            )}
            <CopyButton text={file.content} label="Копировать текст" copiedNotice="Текст файла скопирован" />
          </>
        )}
        <OpenPathButtons path={file?.path ?? path} libraryId={libraryId} compact />
        <CopyButton text={path} label="Путь" copiedLabel="Готово" title="Копировать путь" variant="ghost" copiedNotice="Путь скопирован" />
        <details className="drawer-location">
          <summary>Расположение файла</summary>
          <p className="drawer-path">{file?.path ?? path}</p>
        </details>
      </div>
      <section className="drawer-file" aria-label="Содержимое файла">
        <div key={path} className="drawer-body" tabIndex={0}>
          {!file && !error && <div className="empty-state" role="status">Загрузка файла…</div>}
          {error && (
            <div className="alert alert-danger" role="alert">
              {error}
              <button type="button" className="btn btn-sm" onClick={() => {
                setError(null);
                setAttempt(current => current + 1);
              }}>
                Повторить
              </button>
            </div>
          )}
          {file && (markdown && !raw
            ? <FilePreview file={file} open={next => navigate([...trail, next])} />
            : <pre className="code-block">{file.content}</pre>)}
        </div>
      </section>
    </dialog>
  );
}
