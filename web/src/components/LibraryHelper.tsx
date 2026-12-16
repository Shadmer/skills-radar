import { Inbox } from 'lucide-react';
import type { HelperSetup } from '../../../shared/helperPrompt.js';
import { CopyButton } from './CopyButton.js';
import { OpenPathButtons } from './OpenPathButtons.js';
import '../styles/setup.css';

export function LibraryHelper({ setup, compact = false }: { setup?: HelperSetup; compact?: boolean }) {
  if (!setup) return null;
  const { inbox, missing, conflict, prompt } = setup;
  const ready = inbox.status === 'ready';
  const unavailable = inbox.status === 'unavailable';
  const label = conflict ? 'Сравнить помощников' : !missing ? 'Подготовить входящие'
    : missing === 1 ? 'Подключить помощника' : 'Подключить помощников';
  const title = conflict ? 'У тебя уже есть похожий помощник' : missing ? 'Хочешь вызывать помощников по имени?' : 'Помощники в библиотеке';
  const message = unavailable ? 'Проверь путь и доступ к папке входящих. Ссылки не поддерживаются.'
    : !prompt && (missing || !ready) ? 'Проверь путь к библиотеке и распаковку папки resources.'
    : conflict ? 'Агент сравнит версии без изменений в библиотеке.'
    : missing ? 'Кнопка скопирует запрос. Вставь его в чат с агентом, чтобы добавить помощников и папку входящих. Затем нажми «Обновить».'
    : !ready ? 'Вставь запрос в чат с агентом, чтобы создать папку входящих. Затем нажми «Обновить».'
    : 'Клади сюда архивы и папки со скиллами. Для разбора скопируй команду «Разобрать входящие материалы».';
  return (
    <section className={'library-helper' + (compact ? ' helper-compact' : '')} aria-label="Помощники и входящие">
      {!compact && <strong>{title}</strong>}
      {(!compact || unavailable || (!prompt && (missing > 0 || !ready))) && <p>{message}</p>}
      <div className="helper-actions">
        {prompt && <CopyButton text={prompt} variant={compact ? 'default' : 'primary'} label={label}
          title="Скопировать запрос для локального агента"
          copiedNotice="Запрос скопирован. Вставь его в чат с агентом." />}
        {ready && <OpenPathButtons dirPath={inbox.path} revealLabel={'Открыть входящие · ' + inbox.count + (inbox.truncated ? '+' : '')} />}
        {compact && ready && !missing && <span>Оба помощника в библиотеке</span>}
        {compact && prompt && <span>Скопируй запрос в чат с агентом</span>}
      </div>
      {(!compact || !ready) && <div className="helper-inbox">
        <Inbox size={15} aria-hidden="true" />
        <span>{ready ? 'Входящие' : unavailable ? 'Нет доступа' : 'Папка для входящих ещё не создана'} · <code>{inbox.path}</code></span>
      </div>}
      {!compact && prompt && <details className="library-details">
        <summary>Текст запроса</summary>
        <pre className="code-block setup-snippet">{prompt}</pre>
      </details>}
    </section>
  );
}
