import { Radar, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { version } from '../../../package.json';
import { releasesUrl } from '../../../shared/releases.js';
import type { useReleaseCheck } from '../state/useReleaseCheck.js';
import { useDialogBackdrop } from './dialogBackdrop.js';
import '../styles/about.css';

interface AboutDialogProps {
  onClose: () => void;
  release: ReturnType<typeof useReleaseCheck>;
}

export function AboutDialog({ onClose, release: { status, update, check } }: AboutDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backdrop = useDialogBackdrop(onClose);

  useEffect(() => {
    const dialog = dialogRef.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="about-dialog"
      aria-labelledby="about-dialog-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      {...backdrop}
    >
      <header className="about-head">
        <div className="about-brand">
          <span className="about-icon" aria-hidden="true">
            <Radar size={24} strokeWidth={1.6} />
          </span>
          <div>
            <h2 className="panel-title" id="about-dialog-title">Skills Radar</h2>
            <span className="about-version">v{version}</span>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label="Закрыть окно «О программе»"
          onClick={onClose}
        >
          <X size={17} aria-hidden="true" />
        </button>
      </header>
      <div className="about-body">
        <div className="about-updates">
          <div className="about-actions">
            <button type="button" className="btn btn-sm" onClick={check} disabled={status === 'checking'}>
              {status === 'checking' ? 'Проверяю…' : 'Проверить обновления'}
            </button>
            <a href={update ? releasesUrl + '/tag/' + update : releasesUrl} target="_blank" rel="noopener noreferrer">
              {update ? 'Скачать ' + update : 'Релизы на GitHub'}
            </a>
          </div>
          <span role="status">
            {status === 'idle' && 'Только по нажатию. Запрос к GitHub не содержит данных библиотеки.'}
            {status === 'checking' && 'Запрашиваю последний стабильный релиз на GitHub…'}
            {status === 'done' && (update ? 'Доступна новая версия ' + update + '.' : 'Более свежих стабильных версий нет.')}
            {status === 'failed' && 'Не удалось проверить обновления. Попробуй позже или открой релизы на GitHub.'}
          </span>
        </div>
        <div className="about-meta">
          <span><strong>Автор:</strong> Shadmer · © 2026</span>
          <span><strong>Лицензия:</strong> MIT License</span>
        </div>
        <p className="about-legal">
          Программа распространяется по лицензии MIT и предоставляется «как есть» (AS IS), без каких-либо гарантий.
          Skills Radar работает локально (<code>127.0.0.1</code>). Файлы проектов и настройки агентов доступны
          только для чтения. Скиллы и сценарии читаются из файлов. Избранное хранится в браузере.
        </p>
      </div>
    </dialog>
  );
}
