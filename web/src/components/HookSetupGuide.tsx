import { BookOpen, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useDialogBackdrop } from './dialogBackdrop.js';
import '../styles/hooks.css';
import '../styles/setup.css';

const GUIDE_CARDS = [
  {
    title: 'Antigravity',
    paths: ['~/.gemini/config/hooks.json', '<проект>/.agents/hooks.json'],
    events: 'SessionStart, PreToolUse, PostToolUse, PreInvocation, PostInvocation, Stop',
    note: 'Верхний ключ — имя хука. Блокировка через JSON на stdout: {"decision":"deny","reason":"..."}.',
  },
  {
    title: 'Codex',
    paths: ['~/.codex/hooks.json (или [hooks] в config.toml)', '<проект>/.codex/hooks.json'],
    events: 'SessionStart, PreToolUse, PermissionRequest, PostToolUse, UserPromptSubmit, Stop',
    note: 'Объект {"hooks": {"PreToolUse": [...]}}. Блокировка команды — код возврата 2.',
  },
  {
    title: 'Claude Code',
    paths: ['~/.claude/settings.json', '<проект>/.claude/settings.json'],
    events: 'SessionStart, PreToolUse, PostToolUse, UserPromptSubmit, Stop',
    note: 'Секция "hooks" внутри settings.json (или settings.local.json). Блокировка — код возврата 2.',
  },
  {
    title: 'Cursor',
    paths: ['~/.cursor/hooks.json', '<проект>/.cursor/hooks.json'],
    events: 'beforeSubmitPrompt, beforeShellExecution, beforeMCPExecution, afterFileEdit, stop',
    note: 'Формат {"version": 1, "hooks": {...}} с именами событий в camelCase.',
  },
];

export function HookSetupGuide() {
  return (
    <div className="hook-guide-wrap">
      <p className="item-desc">
        Хук запускает действие по событию, например после изменения файла. У каждого агента свои настройки.
        Общие скрипты могут находиться в <code>~/.agents/hooks/</code>. Radar читает их без запуска.
      </p>
      <div className="hook-guide-grid">
        {GUIDE_CARDS.map((card) => (
          <article key={card.title} className="hook-guide-card">
            <h3>{card.title}</h3>
            <ul className="hook-guide-paths">
              {card.paths.map((path) => <li key={path}><code>{path}</code></li>)}
            </ul>
            <p className="panel-subtitle"><strong>События:</strong> {card.events}</p>
            <p className="item-desc">{card.note}</p>
          </article>
        ))}
      </div>
    </div>
  );
}

export function HookSetupGuideDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const backdrop = useDialogBackdrop(onClose);

  useEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="setup-dialog"
      aria-labelledby="hook-guide-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      {...backdrop}
    >
      <header className="setup-dialog-head">
        <h2 className="panel-title" id="hook-guide-title">
          <BookOpen size={16} aria-hidden="true" /> Где хранятся хуки
        </h2>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="Закрыть шпаргалку" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="setup-dialog-body">
        <HookSetupGuide />
      </div>
    </dialog>
  );
}
