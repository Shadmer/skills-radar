import type { HarnessMcp, McpMatrixEntry, PluginGroup, PluginItem, SkillItem } from './contracts/index.js';

const categories = new Map(Object.entries({
  development: 'Разработка', quality: 'Качество', design: 'Дизайн', debugging: 'Отладка',
  research: 'Исследования', planning: 'Планирование', workshops: 'Мастерские',
  gamedev: 'Игры', video: 'Видео', marketing: 'Маркетинг', writing: 'Тексты',
  documents: 'Документы',
}));

export function categoryLabel(category: string) {
  return categories.get(category.toLowerCase()) ?? category;
}

export function scenarioModeLabel(mode: SkillItem['scenarioMode']) {
  return mode === 'setup' ? 'Настройка проекта' : mode === 'task' ? 'Разовая задача' : '';
}

const groupNames: Record<PluginGroup, string> = {
  authored: 'Авторский', 'app-backed': 'App-подключение', bundled: 'Встроенный',
  runtime: 'Runtime', curated: 'Облачный', 'antigravity-plugin': 'Antigravity',
};

export function pluginGroupLabel(group: PluginGroup) {
  return groupNames[group];
}

const categoryKeys = new Map([...categories].map(([key, label]) => [label.toLowerCase(), key]));
categoryKeys.set('игры и геймдев', 'gamedev');
export function categoryKey(category: string) {
  const key = category.trim().toLowerCase();
  return categories.has(key) ? key : categoryKeys.get(key) ?? category.trim();
}

const pluginTopics = new Map(Object.entries({
  figma: 'design', sites: 'design', 'dnd-workshop': 'gamedev', 'video-tool': 'video',
  'story-architect': 'writing', 'literary-workshop': 'writing', 'write-like-me': 'writing',
  'chrome-devtools-plugin': 'development', 'plugin-creator': 'development',
  'idea-workshop': 'planning', 'chat-workflows': 'planning',
  documents: 'documents', spreadsheets: 'documents', presentations: 'documents', pdf: 'documents',
  'openai-templates': 'documents', 'template-creator': 'documents', 'google-drive': 'documents', pages: 'documents',
}));

// A plugin may ship multiple tools. Prefer an explicit library category and specific tool over its bundle.
export function skillCategory(skill: Pick<SkillItem, 'category' | 'origin' | 'pluginName' | 'name'>) {
  if (skill.category || skill.origin !== 'harness-plugin') return skill.category;
  if (skill.name.startsWith('adobe-')) {
    if (['adobe-edit-quick-cut', 'adobe-cleanup-audio', 'adobe-summarize-media'].includes(skill.name)) return 'video';
    return 'design';
  }
  return pluginTopics.get(skill.pluginName?.split('@')[0] ?? '') ?? null;
}

// Display hints only. The original name, description and invocation stay intact.
const purposes = new Map(Object.entries({
  'agy-customizations': 'Разобраться с персональными настройками Antigravity',
  'antigravity-guide': 'Найти команду или раздел Antigravity',
  automation: 'Настроить фоновую задачу по расписанию',
  conversations: 'Управлять локальными чатами Antigravity через API',
  'generative-ui': 'Собрать интерактивный виджет для чата',
  'mcp-app-development': 'Создать и отладить MCP-приложение с интерфейсом',
  'migrate-agent-settings': 'Перенести настройки и инструменты из другого агента',
  'migrate-workflows': 'Перенести прежние сценарии в скиллы',
  'permissioned-github': 'Разобраться с разрешениями для работы с GitHub',
  plugin: 'Создать или настроить плагин Antigravity',
  'run-workflow': 'Координировать агентов через сценарий на Python',
  swarm: 'Распределить задачу между несколькими агентами',
  'swarm-monitor': 'Служебный скилл для проверки прогресса группы агентов',
  'swarm-narrator': 'Служебный скилл для сводки о работе группы агентов',
  'swarm-pane': 'Служебный скилл для панели координатора агентов',
  'ui-plugin-navigation': 'Найти и открыть панель плагина в чате',
  '21st': 'Подобрать примеры интерфейсов и компонентов',
  adobe: 'Оформить, объединить или отредактировать материалы',
  'chrome-devtools-plugin': 'Отладить страницу и проверить производительность в Chrome',
  dropbox: 'Найти, создать и упорядочить файлы в Dropbox',
  'dropbox-mcp-local': 'Обратиться к Dropbox через локальный MCP',
  'local-files-mcp': 'Работать с файлами в разрешённых локальных папках',
  'open-food-facts': 'Найти продукт и посмотреть состав и пищевую ценность',
  'video-tool': 'Разобрать изображение и звук в видео',
  'cua-repl': 'Управлять браузером и приложениями на компьютере',
  'a11y-debugging': 'Проверить доступность страницы',
  'chrome-devtools': 'Исследовать страницу и отладить её в браузере',
  'cookie-debugging': 'Разобраться с cookies и входом на сайт',
  'debug-optimize-lcp': 'Ускорить появление главного содержимого страницы',
  'memory-leak-debugging': 'Найти утечки памяти в браузере',
  troubleshooting: 'Разобраться с неполадками браузерных инструментов',
  'analysis-audit': 'Проверить аргументы и выводы анализа',
  'approach-comparison': 'Сравнить варианты решения задачи',
  'critical-analyst': 'Найти слабые места в идее или рассуждении',
  'dev-partner': 'Обсудить техническое решение с напарником',
  formulator: 'Сформулировать задачу и требования',
  'skill-workshop': 'Разработать или улучшить скилл',
  'indus-style': 'Настроить стиль общения',
  'dnd-adventure-design': 'Придумать приключение для настольной игры',
  'dnd-session-prep': 'Подготовить игровую сессию',
  'dnd-state-review': 'Сверить события и состояние кампании',
  'fiction-drafting': 'Написать черновик художественного текста',
  'fiction-editing': 'Отредактировать художественный текст',
  'scene-design': 'Спланировать сцену и её конфликт',
  'story-blueprint': 'Продумать сюжет и структуру истории',
  'story-sequence': 'Выстроить последовательность сцен',
  'google-docs': 'Создавать и редактировать документы Google',
  'google-drive': 'Находить и организовывать файлы на Google Диске',
  'google-drive-comments': 'Собирать и разбирать комментарии к файлам',
  'google-sheets': 'Работать с таблицами Google',
  'google-slides': 'Подготовить презентацию Google',
  'google-calendar': 'Найти встречи и свободное время в календаре',
  'find-dropbox-content': 'Найти документы в Dropbox',
  'collect-files-with-request': 'Собрать файлы через запрос Dropbox',
  'clean-up-dropbox-content': 'Проверить и упорядочить файлы Dropbox',
  'inspect-dropbox-file': 'Посмотреть содержимое файла в Dropbox',
  'organize-dropbox-folder': 'Организовать папку Dropbox',
  'share-dropbox-content': 'Поделиться файлом или папкой Dropbox',
  'upload-to-dropbox': 'Загрузить файлы в Dropbox',
  documents: 'Создать, прочитать или оформить документ Word',
  pdf: 'Прочитать, создать или проверить PDF',
  presentations: 'Подготовить и отредактировать презентацию',
  spreadsheets: 'Собрать и проанализировать электронную таблицу',
  'excel-live-control': 'Работать с открытой книгой Excel',
  'template-creator': 'Создать повторно используемый шаблон',
  'computer-use': 'Работать с приложениями на компьютере',
  'unified-computer-use': 'Работать с браузером и приложениями',
  browser: 'Открывать и проверять страницы в браузере',
  visualize: 'Показать данные или объяснение на интерактивной схеме',
  'create-plugin': 'Создать плагин для своего рабочего пространства',
  'update-plugin': 'Обновить существующий плагин',
  'prepare-plugin-submission': 'Подготовить плагин к публикации',
  'plugin-management': 'Найти и подключить плагины',
  'write-page': 'Создать или доработать страницу',
  'page-comments': 'Разобрать комментарии к странице',
  'organize-space': 'Упорядочить страницы рабочего пространства',
  'maintain-space': 'Обновить материалы рабочего пространства',
  'manage-schedules': 'Настроить расписание обновлений',
  sites: 'Собрать и опубликовать сайт',
  'sites-remix': 'Сделать свою версию существующего сайта',
  'video-understanding': 'Разобрать содержание видео',
  'write-like-me': 'Написать текст в своём стиле',
  'create-pet': 'Создать анимированного питомца',
  'update-pet': 'Изменить внешний вид питомца',
  pets: 'Управлять анимированными питомцами',
  'figma-design-to-code': 'Перенести макет Figma в код',
  'figma-create-new-file': 'Создать файл Figma',
  'figma-generate-design': 'Подготовить макет в Figma',
  'figma-generate-diagram': 'Собрать схему в Figma',
  'figma-generate-library': 'Создать библиотеку компонентов Figma',
  'figma-add-prototyping': 'Связать экраны в интерактивный прототип',
  'figma-use-figjam': 'Работать с доской FigJam',
  'figma-use-slides': 'Собрать презентацию в Figma',
  'figma-use': 'Редактировать макеты Figma',
  'figma-implement-motion': 'Реализовать анимацию из макета',
  'figma-use-motion': 'Создать анимацию в Figma',
  'figma-spec': 'Подготовить спецификацию макета',
  'figma-code-connect': 'Связать компоненты дизайна с кодом',
  'figma-code-workflows': 'Работать с кодом и макетами Figma',
  'figma-3d-transforms': 'Настроить объёмные трансформации',
  'figma-generative-plugins': 'Создать генеративный плагин Figma',
  'figma-shaders': 'Настроить графические эффекты в Figma',
  'figma-swiftui': 'Перенести макет в SwiftUI',
  'figma-weave-workflows': 'Собрать процесс обработки материалов в Weave',
  'adobe-batch-edit-photos': 'Обработать несколько фотографий сразу',
  'adobe-before-and-after-image-edit': 'Сравнить изображение до и после обработки',
  'adobe-cleanup-audio': 'Очистить звук от шума',
  'adobe-create-mockups': 'Подготовить мокапы',
  'adobe-create-social-variations': 'Адаптировать материалы для соцсетей',
  'adobe-design-from-template': 'Собрать дизайн по шаблону',
  'adobe-design-to-pdf': 'Экспортировать дизайн в PDF',
  'adobe-edit-quick-cut': 'Сделать короткий монтаж видео',
  'adobe-expand-image': 'Расширить границы изображения',
  'adobe-firefly-boards': 'Собрать доску идей в Firefly',
  'adobe-fonts': 'Подобрать шрифты',
  'adobe-match-style': 'Согласовать стиль изображений',
  'adobe-product-photo-cutout': 'Вырезать товар из фотографии',
  'adobe-remove-replace-objects': 'Удалить или заменить объект на фото',
  'adobe-retouch-portraits': 'Отретушировать портрет',
  'adobe-standardize-headshots': 'Привести портреты к единому виду',
  'adobe-stock-search-and-license': 'Подобрать материалы из Adobe Stock',
  'adobe-summarize-media': 'Кратко описать медиаматериалы',
  'chat-workflows': 'Разбор задач, критика идей и помощь в разработке',
  'idea-workshop': 'Сравнение решений и создание скиллов',
  'story-architect': 'Проектирование сюжетов и сцен',
  'dnd-workshop': 'Подготовка приключений и игровых сессий',
  'literary-workshop': 'Написание и редактирование прозы',
  'indus-chat-mode': 'Стиль общения в чате',
  'plugin-creator': 'Создание и обновление плагинов',
  'work-pets': 'Анимированные питомцы',
  'openai-templates': 'Шаблоны отчётов, планов и презентаций',
  pages: 'Страницы, комментарии и расписания',
  figma: 'Макеты, прототипы и компоненты',
  github: 'Репозитории, задачи и ревью кода',
  'codex-app-tools': 'Инструменты приложения Codex',
  'chatgpt-app-mcp': 'Подключение приложения ChatGPT',
  'open-pencil': 'Работать с интерфейсами в OpenPencil',
  figcraft: 'Работать с макетами в FigCraft',
  photocraft: 'Редактировать фотографии',
  'second-brain': 'Работать с личной базой знаний',
  'node-repl': 'Выполнять JavaScript в интерактивной среде',
  'codex-app': 'Инструменты приложения Codex',
  magic: 'Подбирать примеры интерфейсов в 21st',
  context7: 'Сверяться с документацией библиотек',
}));

const purpose = (name: string) => purposes.get(name.toLowerCase().replace(/[_ ]/g, '-'));
export function mcpSummary(name: string) {
  return purpose(name) ?? 'Подключение к инструментам через MCP';
}

export function connectionLabel(item: HarnessMcp, plugins: PluginItem[]) {
  const found = plugins.filter(p => p.harnessId === item.harnessId && (p.slug === item.pluginName
    || p.slug + '@' + p.marketplace === item.pluginName));
  return found.length === 1 ? found[0].displayName : item.pluginName;
}

export function mcpPreview(entry: McpMatrixEntry, plugins: PluginItem[]) {
  const sources = [...new Set(entry.connections.map(item => connectionLabel(item, plugins)).filter(Boolean))];
  const named = entry.connections.every(item => item.source === 'plugin'
    && connectionLabel(item, plugins) !== item.pluginName);
  const app = entry.name === 'chatgpt_app_mcp' && named && sources.length === 1 ? sources[0] : undefined;
  return {
    title: app ?? entry.name, summary: mcpSummary(app ?? entry.name), sources,
  };
}

function brief(text: string) {
  const oneLine = text.trim().replace(/\s+/g, ' ');
  return oneLine.length > 130 ? oneLine.slice(0, 127).replace(/\s+\S*$/, '') + '…' : oneLine;
}

export function skillSummary(skill: SkillItem): string {
  const hint = skill.shortDescription || skill.description || skill.commandHint || purpose(skill.name);
  if (hint) return brief(hint);
  if (skill.name.startsWith('artifact-template-')) return 'Подготовить документ по шаблону · ' + skill.name.slice(18).replaceAll('-', ' ');
  return 'Открыть инструкцию скилла';
}

export function pluginSummary(plugin: PluginItem): string {
  return purpose(plugin.slug) ?? purpose(plugin.displayName) ?? brief(plugin.shortDescription || 'Открыть сведения о плагине');
}
