import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { categoryLabel, scenarioModeLabel } from '../shared/labels.js';
import { inspectCatalog, types, type Command, type Group, type Row } from './cli/catalog.js';
import { loadConfig } from './config/loadConfig.js';
import { demoConfig } from './config/demo.js';
import { pathKey } from './utils/fsSafe.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const { version } = JSON.parse(await readFile(new URL('../../../package.json', import.meta.url), 'utf8')) as { version: string };

const help = `Skills Radar ${version} · локальный справочник
radar [команда] [запрос] [--json] [--builtin] [--demo | --config-dir <папка>]

  summary                     Что найдено на этом компьютере
  skills [запрос]             Скиллы с командами для чата
  scenarios [запрос]          Сценарии и связанные скиллы
    --mode setup|task         Только настройка проекта или только разовые задачи
  search <запрос>             Поиск по всем разделам, включая теги
  show <имя или id>           Одна карточка с командой и составом
  plugins | mcp | hooks       Настроенные инструменты и события
  projects                    Проекты с агентскими файлами

  --builtin                   Включить встроенные скиллы
  --demo                      Только учебный пример без личной библиотеки
  --config-dir                Папка с radar.config.json и локальными настройками
  -h, --help                  Эта справка
  -v, --version               Версия

Примеры
  radar --demo show project-check
  radar scenarios
  radar scenarios --mode setup
  radar search 3D сайт
  radar show example --json
`;

function parse(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    demo: { type: 'boolean' },
    json: { type: 'boolean' }, builtin: { type: 'boolean' }, 'config-dir': { type: 'string' }, mode: { type: 'string' },
    version: { type: 'boolean', short: 'v' }, help: { type: 'boolean', short: 'h' },
  } });
  const [action = 'summary', ...words] = positionals;
  const command = (action === 'kits' ? 'scenarios' : action) as Command;
  const query = words.join(' ').trim();
  if (!values.help && !values.version && (
    !['summary', 'search', 'show'].includes(command) && !Object.hasOwn(types, command)
    || (command === 'show' || command === 'search') && !query
    || command === 'summary' && query || values['config-dir'] === ''
    || values.demo && values['config-dir'] !== undefined
    || values.mode !== undefined && (command !== 'scenarios' || !['setup', 'task'].includes(values.mode))
  )) throw new Error('Invalid command');
  return { command, query, values };
}

function textRow(r: Row, detail: boolean) {
  const headline = [r.name, r.name !== r.title && r.title].filter(Boolean).join(' · ');
  const topic = [r.category && categoryLabel(r.category), scenarioModeLabel(r.scenarioMode)].filter(Boolean).join(' · ');
  const lines = [
    '[' + (r.isRadar ? 'Radar' : types[r.group]) + '] ' + headline,
    topic && '  ' + topic,
    r.summary && '  ' + r.summary,
    detail && r.scenarioWhen && '  Когда использовать · ' + r.scenarioWhen,
    detail && r.scenarioSteps && '  Что будет сделано',
    ...(detail && r.scenarioSteps ? r.scenarioSteps.map((step, index) => '    ' + (index + 1) + '. ' + step) : []),
    r.command && '  ' + r.command,
    detail && r.tags && '  Теги · ' + r.tags.join(', '),
    detail && r.skills && '  Скиллы · ' + r.skills.join(', '),
    detail && r.mcps && '  MCP · ' + r.mcps.join(', '),
    detail && '  ID · ' + r.id,
  ];
  return lines.filter(Boolean).join('\n');
}

function failure(json: boolean, error: string, code: number) {
  if (json) console.log(JSON.stringify({ version, error }));
  else console.error(error);
  return code;
}

export async function runCli(args: string[]): Promise<number> {
  let options;
  try {
    options = parse(args);
  } catch {
    return failure(args.includes('--json'), 'Проверь команду и аргументы. Справка — radar --help', 2);
  }
  const { command, query, values } = options;
  if (values.help || values.version) {
    if (values.json) console.log(JSON.stringify(values.help ? { version, help } : { version }));
    else console.log(values.help ? help : version);
    return 0;
  }
  const json = !!values.json;
  try {
    const config = values.demo ? demoConfig(root) : await loadConfig(resolve(values['config-dir'] ?? root));
    const lookup = values.demo && command === 'show' ? query.replace(/^\$(?=.)/, '') : query;
    const { rows: matches, counts, warnings } = await inspectCatalog(config, command, lookup, !!values.builtin);
    const rows = values.mode ? matches.filter(row => row.scenarioMode === values.mode) : matches;
    const summary = command === 'summary';
    if (command === 'show' && rows.length > 1) {
      return failure(json, 'Несколько совпадений. Укажи id · ' + rows.map(row => row.id).join(', '), 1);
    }
    if (json) {
      console.log(JSON.stringify({ version, ...(values.demo && { demo: true }), ...(summary ? { counts } : { results: rows }), warnings }));
    } else {
      if (values.demo) console.log('Деморежим · учебный проект «Полевой дневник»');
      if (summary) {
        console.log('Skills Radar ' + version);
        for (const [group, count] of Object.entries(counts)) console.log(types[group as Group] + ' · ' + count);
        console.log(values.demo ? '\nОткрой пример командой radar --demo show project-check'
          : '\nСкиллы — radar skills. Сценарии — radar scenarios. Справка — radar --help');
      } else {
        console.log(rows.map(r => textRow(r, command === 'show')).join('\n\n') || 'Ничего не найдено.');
      }
      for (const warning of warnings) console.error('⚠ ' + warning);
    }
    return query && !rows.length ? 1 : 0;
  } catch {
    return failure(json, 'Не удалось прочитать конфигурацию или каталог. Проверь папку настроек.', 1);
  }
}

if (process.argv[1] && pathKey(process.argv[1]) === pathKey(fileURLToPath(import.meta.url))) {
  process.exitCode = await runCli(process.argv.slice(2));
}
