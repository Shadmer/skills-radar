import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { CopyButton } from './CopyButton.js';
import { LibraryHelper } from './LibraryHelper.js';
import { localPath, type HelperSetup } from '../../../shared/helperPrompt.js';
import { useDialogBackdrop } from './dialogBackdrop.js';
import '../styles/setup.css';

interface HarnessSetupDialogProps {
  setup?: HelperSetup;
  libraryPath?: string;
  onClose: () => void;
}

export function HarnessSetupDialog({ libraryPath, onClose, ...helper }: HarnessSetupDialogProps) {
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

  const forwardRoot = localPath(libraryPath) ?? libraryPath ?? '~/.agents';
  const example = [
    '---',
    'name: interface-check',
    'description: Проверь удобство формы и отчитайся о найденных проблемах.',
    'metadata:',
    '  radar-type: scenario',
    '  radar-tags: "интерфейсы, ревью"',
    '  radar-skills: "ux-scenario-review, code-review-and-quality"',
    '---',
    'Пройди путь пользователя. Проверь спорные места в коде.',
    'Опиши проблему, способ повторить её и вариант исправления.',
  ].join('\n');

  return (
    <dialog
      ref={dialogRef}
      className="setup-dialog"
      aria-labelledby="setup-guide-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      {...backdrop}
    >
      <header className="setup-dialog-head">
        <h2 className="panel-title" id="setup-guide-title">Скиллы и сценарии</h2>
        <button type="button" className="btn btn-ghost btn-icon" aria-label="Закрыть окно" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="setup-dialog-body">
        <LibraryHelper {...helper} />
        <p>Скопируй команду из карточки и добавь задачу. Например, <code>$interface-check Проверь форму поиска с клавиатуры</code>.</p>
        <p>Команда работает, если агент видит скилл и поддерживает такой вызов. Иначе покажи ему путь к <code>SKILL.md</code>.</p>
        <div className="setup-item">
          <strong>Как добавить скилл</strong>
          <p>Положи проверенную папку с <code>SKILL.md</code> в <code>{forwardRoot}/skills/</code> и нажми «Обновить».
            Radar читает файлы по месту. Настройки агента и содержимое библиотеки остаются без изменений.</p>
        </div>
        <div className="setup-item">
          <strong>Как найти скилл снова</strong>
          <p>Перечисли теги через запятую в <code>metadata.radar-tags</code>. При выборе нескольких тегов остаются карточки со всеми выбранными тегами.</p>
          <p>Звёздочка добавляет карточку на главную. Избранное хранится в этом профиле браузера для текущего адреса Radar. Очистка данных сайта удалит его.</p>
        </div>
        <div className="setup-item">
          <strong>Как оформить сценарий</strong>
          <p>Сценарий — скилл для задачи из нескольких шагов. Попроси агента добавить в <code>metadata</code> метку <code>radar-type: scenario</code>.
            В <code>radar-skills</code> можно перечислить имена связанных скиллов через запятую.</p>
          <p>Метки помогают Radar показать связи. Порядок действий для агента задаёт сам <code>SKILL.md</code>.
            Примеры и длинные инструкции можно оставить рядом в <code>references/</code>.</p>
        </div>
        <details className="library-details">
          <summary>Пример SKILL.md для сценария</summary>
          <pre className="code-block setup-snippet">{example}</pre>
          <CopyButton text={example} label="Копировать пример" />
        </details>
      </div>
    </dialog>
  );
}
