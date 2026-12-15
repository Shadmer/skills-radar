const suffix = '/resources/skills/radar-library/SKILL.md';

function localPath(value?: string) {
  if (!value || /[\p{Cc}\p{Cf}`]/u.test(value)) return;
  const path = value.replaceAll('\\', '/').replace(/\/+$/, '');
  if (!/^(?:[a-z]:)?\/(?!\/)/i.test(path) || path.split('/').includes('..')) return;
  return path;
}

export function helperPrompt(helperPath?: string, libraryPath?: string, hasHelpers = false) {
  const file = localPath(helperPath);
  const library = localPath(libraryPath);
  if (!file?.endsWith(suffix) || !library) return;
  const demo = library === file.slice(0, -suffix.length) + '/example/library';
  const start = 'Прочитай `' + file + '`. ';
  const target = '`' + library + '/skills/`';
  if (demo) return {
    mode: 'demo' as const,
    text: start + 'Это учебная библиотека ' + target + '. Объясни на её примере, как устроены теги и сценарии. Ничего не меняй.',
  };
  if (hasHelpers) return {
    mode: 'compare' as const,
    text: start + 'Сравни его с помощниками, отмеченными `radar-type: radar` в ' + target + '. '
      + 'Подскажи, кого попросить перевести карточки или разобрать скачанный набор. Покажи короткий пример запроса. Ничего не меняй.',
  };
  return {
    mode: 'install' as const,
    text: start + 'Подключи только помощника $radar-library в ' + target + ' по разделу «Первый запуск». '
      + 'Проверь, есть ли он или похожий помощник. При конфликте или совпадении функций покажи различия и остановись. '
      + 'Сохрани существующие файлы и настройки. Проверь результат и покажи пример команды.',
  };
}
