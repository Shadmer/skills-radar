import { HelpCircle } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { Section } from '../state/useNavigation.js';

interface HelpContent {
  title: string;
  items: string[];
}

const sectionHelp: Record<Section, HelpContent> = {
  home: {
    title: 'Главная',
    items: [
      'Нажми звезду на скилле или сценарии. Избранное сохраняется в этом браузере для текущего адреса Radar.',
      'Поиск по всей библиотеке открывается по Ctrl+K или ⌘K. Запрос из раздела переносится сюда.',
      'Стрелки ← → в шапке возвращают по истории переходов между разделами и карточками.',
    ],
  },
  skills: {
    title: 'Каталог',
    items: [
      '«Все» объединяет личные скиллы и сценарии. При поиске здесь же появятся подходящие помощники Radar.',
      'На вкладке «Скиллы» включи «Без сценариев», чтобы найти скиллы, которых нет в списках radar-skills. Счётчик учитывает поиск, категорию и теги.',
      'Выбери «Сценарии» и нужную категорию. Категорию задаёт первая папка внутри skills/ или сам сценарий.',
      'В меню «Все назначения» выбери «Настройка проекта» или «Разовая задача». Для сценариев без отметки оставь «Все назначения».',
      'Выбери теги в меню или нажми на них в карточках. Останутся скиллы со всеми выбранными тегами.',
      '«Настройка проекта» помогает агенту закрепить правила для дальнейшей работы. «Разовая задача» действует только для текущего запроса.',
      'Скопируй команду из карточки и добавь свою задачу в чате. Агент сам выберет нужные навыки. Их можно посмотреть под командой.',
      'В «Системных» собраны встроенные скиллы агентов. Скиллы плагинов открываются в разделе «Плагины».',
    ],
  },
  plugins: {
    title: 'Плагины',
    items: [
      '«Авторские» показывает собственные плагины, «Подключения» — интеграции приложений. Во вкладке «Все» можно выбрать программу и группу.',
      '«Только включённые» оставляет плагины с явной отметкой в настройках. Если есть только файлы в кэше, статус может быть неизвестен. Доступность в конкретном чате проверяй у агента.',
      'В деталях видны скиллы плагина (клик открывает SKILL.md), MCP и ссылки на файлы на диске.',
    ],
  },
  mcp: {
    title: 'MCP-серверы',
    items: [
      'Матрица показывает, у каких агентов настроен каждый MCP-сервер. Данные берутся из файлов без проверки соединения.',
      'Стрелки ↑↓←→ — навигация по таблице, Enter — переход в панель инспектора, Esc — возврат в таблицу.',
      'MCP даёт агенту инструменты. Обычно достаточно описать задачу. Отдельный скилл полезен для повторяемой процедуры. Если нужен конкретный сервер, скопируй его имя.',
    ],
  },
  hooks: {
    title: 'Хуки',
    items: [
      'Вкладки показывают хуки каждого агента и общие скрипты из ~/.agents/hooks/.',
      'Доступны фильтры по области (Глобальные / В проектах), событию, статусу включения и #тегам.',
      'Radar не запускает хуки. Известные форматы секретов в командах скрыты. Перед отправкой текста проверьте его.',
    ],
  },
  playbooks: {
    title: 'Старые форматы',
    items: [
      'Здесь доступны прежние материалы из KIT.md и playbooks.json. Их можно открыть и передать агенту с путём к источнику.',
      'Для переноса попроси агента оформить сценарий как скилл с меткой radar-type: scenario в metadata.',
    ],
  },
  projects: {
    title: 'Проекты',
    items: [
      'Показывает репозитории с агентскими файлами (AGENTS.md, CLAUDE.md, .agents/, .cursor/) с фильтром по папке.',
      'Используй «Добавить проект», чтобы указать одну папку. Скрытые проекты можно вернуть через «Скрытые».',
      'Radar показывает содержимое файла. Отдельная кнопка открывает его в программе по умолчанию.',
    ],
  },
  sources: {
    title: 'Источники',
    items: [
      'Обзор общей среды (~/.agents/), глобальных правил AGENTS.md и CLAUDE.md, выбранных агентов и корневых папок проектов.',
      'Галочки отбирают данные агентов для показа. Сканирование продолжается. «Вернуть автовыбор» снова показывает всех найденных агентов.',
      'Результаты сканирования показывают предупреждения и пути исходных файлов.',
      'Состав библиотеки меняет владелец или его агент. В Radar можно выбрать, какие папки проектов показывать.',
    ],
  },
};

export function SectionHelp({ section }: { section: Section }) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();

  useEffect(() => {
    setOpen(false);
  }, [section]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const info = sectionHelp[section];

  return (
    <div className="section-help-anchor" ref={anchorRef}>
      <button
        ref={triggerRef}
        type="button"
        className={'btn btn-sm btn-icon' + (open ? ' is-active' : '')}
        aria-label={'Справка по разделу · ' + info.title}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        title={'Справка · ' + info.title}
        onClick={() => setOpen(prev => !prev)}
      >
        <HelpCircle size={15} aria-hidden="true" />
      </button>
      {open && (
        <div id={popoverId} role="region" aria-label={'Справка · ' + info.title} className="section-help-popover">
          <div className="section-help-title">{info.title}</div>
          <ul className="section-help-list">
            {info.items.map((line, index) => <li key={index}>{line}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
