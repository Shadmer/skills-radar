import type { ScanWarning } from '../../../shared/contracts/index.js';

export interface WarningInfo {
  severity: 'warn' | 'danger';
  originLabel: string;
  title: string;
  hint: string;
}

const origins: Record<string, string> = {
  kits: 'Наборы',
  'global-library': 'Библиотека',
  notes: 'Заметки',
  projects: 'Проекты',
  playbooks: 'Сценарии из JSON',
  'account-releases': 'Плагины',
  antigravity: 'Antigravity',
  codex: 'Codex',
  claudeCode: 'Claude Code',
  cursor: 'Cursor',
};

const details: Record<string, Omit<WarningInfo, 'originLabel'>> = {
  'Invalid skill metadata. Using directory name.': {
    severity: 'warn',
    title: 'Не удалось разобрать шапку SKILL.md — использовано имя папки.',
    hint: 'Проверьте YAML-frontmatter в начале SKILL.md (строки между --- и поля name, description).',
  },
  'File could not be read or parsed.': {
    severity: 'danger',
    title: 'Не удалось прочитать файл или разобрать его формат.',
    hint: 'Откройте файл в редакторе и проверьте синтаксис JSON / TOML / YAML и права чтения.',
  },
  'An invalid playbook entry was skipped.': {
    severity: 'warn',
    title: 'Пропущен сценарий с ошибкой в данных.',
    hint: 'Проверьте id, title и типы полей в playbooks.json.',
  },
  'Required regular file is missing.': {
    severity: 'warn',
    title: 'Обязательный файл не найден.',
    hint: 'Убедитесь, что файл существует и не является битой символической ссылкой.',
  },
  'Notes catalog could not be read.': {
    severity: 'danger',
    title: 'Не удалось прочитать файл заметок.',
    hint: 'Проверьте синтаксис JSON в ~/.agents/catalog-notes.json и нажмите «Обновить».',
  },
  'Directory could not be listed.': {
    severity: 'warn',
    title: 'Нет доступа к папке при сканировании.',
    hint: 'Проверьте доступ к папке или исключите системную папку.',
  },
  'Project root is unavailable.': {
    severity: 'danger',
    title: 'Корневая папка проектов недоступна.',
    hint: 'Уберите путь кнопкой × в «Общих проектах» или подключите нужный диск.',
  },
  'Project root could not be scanned.': {
    severity: 'danger',
    title: 'Не удалось просканировать корень проектов.',
    hint: 'Проверьте права доступа к папке и убедитесь, что путь указывает на существующую директорию.',
  },
  'Project documents could not be inspected.': {
    severity: 'warn',
    title: 'Не удалось проверить часть файлов проекта.',
    hint: 'Проверьте права чтения на AGENTS.md, CLAUDE.md, .agents/ или .cursor/ в этом проекте.',
  },
  'Project marker could not be inspected.': {
    severity: 'warn',
    title: 'Не удалось проверить маркер проекта.',
    hint: 'Проверьте доступность файла или папки маркера (нет ли битой ссылки).',
  },
  'Kits directory is unavailable.': {
    severity: 'warn',
    title: 'Папка с наборами недоступна.',
    hint: 'Проверьте путь kitsDir в radar.local.json. Для новых сценариев достаточно папки skills/.',
  },
  'Kits could not be scanned.': {
    severity: 'danger',
    title: 'Не удалось прочитать папку с наборами.',
    hint: 'Проверьте права доступа и структуру файлов в папке kits.',
  },
  'Linked kit file was skipped.': {
    severity: 'warn',
    title: 'Пропущен файл набора с жёсткой ссылкой.',
    hint: 'Скопируйте файл в папку набора как обычный файл — ссылки в kits/ игнорируются ради безопасности.',
  },
  'Kit file metadata could not be read.': {
    severity: 'warn',
    title: 'Не удалось прочитать свойства файла набора.',
    hint: 'Проверьте, что файл в папке kits/ доступен для чтения.',
  },
  'File resolves through a linked directory.': {
    severity: 'warn',
    title: 'Пропущен файл внутри символической ссылки.',
    hint: 'Разместите файл напрямую в папке библиотеки без симлинков наружу.',
  },
  'Global library could not be scanned.': {
    severity: 'danger',
    title: 'Не удалось просканировать основную библиотеку.',
    hint: 'Проверьте путь globalAgentsDir в radar.local.json и наличие папки ~/.agents/.',
  },
  'Harness could not be scanned.': {
    severity: 'danger',
    title: 'Не удалось просканировать настройки агента.',
    hint: 'Проверьте путь и конфиги агента в radar.local.json, затем нажмите «Обновить».',
  },
};

export function describeWarning(warning: ScanWarning): WarningInfo {
  const originLabel = origins[warning.source] ?? warning.source;
  const known = details[warning.message];
  if (known) return { ...known, originLabel };

  const isPlaybookRo = warning.source === 'playbooks';
  const hasCyrillic = /[а-яё]/i.test(warning.message);
  return {
    severity: isPlaybookRo ? 'danger' : 'warn',
    originLabel,
    title: hasCyrillic ? warning.message : 'Не все данные источника удалось прочитать.',
    hint: isPlaybookRo
      ? 'Проверьте синтаксис и структуру ~/.agents/playbooks.json, затем нажмите «Обновить».'
      : 'Проверьте доступность пути, формат конфига и повторите сканирование.',
  };
}
