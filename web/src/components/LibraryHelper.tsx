import { helperPrompt } from '../../../shared/helperPrompt.js';
import { CopyButton } from './CopyButton.js';
import '../styles/setup.css';

export interface HelperProps {
  libraryPath?: string;
  helperPath?: string;
  hasHelpers?: boolean;
  installed?: boolean;
}

const guidance = {
  demo: 'Отправь запрос локальному агенту. Он объяснит устройство учебной библиотеки без изменений.',
  compare: 'Во вкладке «Radar» уже есть помощники. Попроси агента сравнить их с помощником из комплекта и подсказать, кого вызвать. Файлы останутся на месте.',
  install: 'Помощник переводит карточки, подбирает теги и разбирает скачанные наборы. Отправь запрос агенту с доступом к файлам на этом компьютере. После подключения нажми «Обновить».',
};

export function LibraryHelper({ libraryPath, helperPath, hasHelpers, installed }: HelperProps) {
  const request = helperPrompt(helperPath, libraryPath, hasHelpers);
  if (!installed && !request) return null;
  return (
    <section className="setup-item library-helper" aria-label="Помощник Radar">
      <strong>Помощник Radar</strong>
      {installed ? (
        <p>Помощник уже в библиотеке. Попробуй <code>$radar-library Предложи теги для моих скиллов без правок</code>.</p>
      ) : request && (
        <>
          <p>{guidance[request.mode]}</p>
          <div className="helper-actions">
            <CopyButton text={request.text} variant="primary" size="md" label="Скопировать запрос" copiedNotice="Запрос скопирован. Вставь его в чат с агентом." />
            {request.mode === 'install' && <span>Агент проверит папку и добавит только помощника.</span>}
          </div>
          <details className="library-details">
            <summary>Текст запроса</summary>
            <pre className="code-block setup-snippet">{request.text}</pre>
          </details>
        </>
      )}
    </section>
  );
}
