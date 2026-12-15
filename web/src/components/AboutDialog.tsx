import { Radar, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { version } from '../../../package.json';
import { useDialogBackdrop } from './dialogBackdrop.js';
import '../styles/about.css';

interface AboutDialogProps {
  onClose: () => void;
}

export function AboutDialog({ onClose }: AboutDialogProps) {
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
