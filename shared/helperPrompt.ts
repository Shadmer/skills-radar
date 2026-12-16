import type { InboxInfo, LibrariesResponse, SkillItem } from './contracts/index.js';

export const helperNames = ['kit-curator', 'library-care'] as const;

export function localPath(value?: string) {
  if (!value || /[\p{Cc}\p{Cf}`]/u.test(value)) return;
  if (value.includes('\\') && !/^[a-z]:[\\/]/i.test(value)) return;
  const path = value.replaceAll('\\', '/').replace(/\/+$/, '');
  if (!/^(?:[a-z]:)?\/(?!\/)/i.test(path) || path.split('/').some(part => part === '..' || part === '.')) return;
  return path;
}

function sourcePath(item: SkillItem) {
  const file = localPath(item.filePath);
  if (!item.bundledFor || !item.isRadar || !helperNames.some(name => name === item.name)) return;
  if (file?.endsWith('/resources/skills/' + item.name + '/SKILL.md')) return '`' + file + '`';
}

export function bundledCommand(item: SkillItem) {
  const source = sourcePath(item);
  const root = localPath(item.bundledFor?.root);
  if (!source || !root) return '';
  const start = 'Прочитай ' + source + '. ';
  if (item.name === 'library-care') {
    if (item.bundledFor?.inboxStatus === 'unavailable') return '';
    return start + 'Разбери входящие в `' + root + '/inbox/`. Если папки нет, подскажи, как начать. '
      + 'Сначала покажи предложения без изменений.';
  }
  return start + 'Помоги оформить материал для библиотеки `' + root + '/skills/`. '
    + 'Если я ещё не указал материал, спроси, что адаптировать. Сначала покажи предложение без изменений.';
}

// A matching personal Radar helper wins at any depth. An unrelated namesake stays separate.
export function missingHelpers(skills: SkillItem[], bundled: SkillItem[]) {
  const personal = skills.filter(item => item.origin === 'global' && !item.bundledFor && item.isRadar);
  return bundled.filter(helper => !personal.some(item => item.name.toLowerCase() === helper.name));
}

export interface HelperSetup {
  inbox: InboxInfo;
  missing: number;
  conflict: boolean;
  prompt?: string;
}

export function helperSetup(library: LibrariesResponse, skills: SkillItem[]): HelperSetup | undefined {
  const { bundledHelpers = [], inbox } = library;
  if (!inbox) return;
  const root = localPath(library.libraries.find(entry => entry.id === 'default')?.path);
  const installed = skills.filter(item => item.origin === 'global' && !item.bundledFor);
  const missing = helperNames.filter(name => !installed.some(item =>
    item.name.toLowerCase() === name && item.isRadar && !item.duplicatePath));
  const conflict = installed.some(item => (missing.some(name => name === item.name.toLowerCase())
    || (missing.length && item.name.toLowerCase() === 'radar-library')));
  const setup: HelperSetup = { inbox, missing: missing.length, conflict };
  if (!root || localPath(inbox.path) !== root + '/inbox' || inbox.status === 'unavailable') return setup;
  const prepare = 'Создай папку `' + root + '/inbox/` только если её ещё нет. Не переходи по ссылкам. '
    + 'Если путь занят файлом или ссылкой, ничего не меняй. Проверь результат.';
  if (!missing.length) {
    if (inbox.status === 'missing') setup.prompt = prepare;
    return setup;
  }
  const sources: string[] = [];
  for (const name of missing) {
    const helper = bundledHelpers.find(item => item.name === name);
    const file = helper && sourcePath(helper);
    if (!file || localPath(helper?.bundledFor?.root) !== root) return setup;
    sources.push(file);
  }
  const target = '`' + root + '/skills/';
  const start = 'Прочитай ' + sources.join(' и ') + '. ';
  setup.prompt = conflict
    ? start + 'Сравни с уже имеющимися помощниками в ' + target + '`, включая вложенные разделы. '
      + 'Покажи различия и предложи, как избежать дублей. Ничего не меняй.'
    : start + 'Подключи ' + missing.map(name => '$' + name).join(' и ') + ' в ' + target + 'radar/`. '
      + 'Сначала проверь все разделы в ' + target + '` на совпадения имён и функций. '
      + 'При конфликте остановись и покажи различия. Не дублируй и не заменяй имеющиеся файлы. '
      + 'Скопируй только файлы, перечисленные в разделе «Первый запуск» каждого помощника. Сохрани структуру папок. '
      + 'Не меняй настройки агентов и глобальные правила. ' + prepare;
  return setup;
}
