// After npm run build, run this script in an interactive terminal. Type stop to finish.
import { access, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

import { createRadarServer, listenRadar } from '../dist/server/server/index.js';

const port = 4397;
const webRoot = fileURLToPath(new URL('../dist/web/', import.meta.url));
const readJson = async name => JSON.parse(await readFile(new URL('../' + name, import.meta.url), 'utf8'));

function fixtureConfig(root, example) {
  const agents = join(root, '.agents');
  const workshop = join(root, 'plugins-workshop');
  return {
    version: example.version,
    server: { host: '127.0.0.1', port },
    paths: {
      globalAgentsDir: agents,
      catalogNotesFile: join(agents, 'catalog-notes.json'),
      playbooksFile: join(agents, 'playbooks.json'),
      kitsDir: join(root, 'kits'),
      pluginsWorkshopDir: workshop,
      accountReleasesFile: join(workshop, 'account-releases.json'),
    },
    harnesses: {
      antigravity: {
        enabled: true, configDir: join(root, 'gemini', 'config'), builtinSkillsDir: join(root, 'gemini', 'builtin'),
      },
      codex: { enabled: true, homeDir: join(root, 'codex') },
      claudeCode: { enabled: true, homeDir: join(root, 'claude') },
      cursor: { enabled: true, homeDir: join(root, 'cursor') },
    },
    projects: {
      roots: [
        { id: 'personal', label: 'Личные проекты', path: join(root, 'projects'), maxDepth: 2 },
        { id: 'work', label: 'Рабочие проекты', path: join(root, 'work'), maxDepth: 2 },
      ],
      excludeDirs: example.projects.excludeDirs,
      excludePaths: [join(root, 'projects', 'excluded')],
      manualPaths: [],
      agentMarkers: example.projects.agentMarkers,
    },
    security: example.security,
    cache: example.cache,
  };
}

async function write(path, content) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content, null, 2), { flag: 'wx' });
}

async function writeLibrary(root, title, skills) {
  await write(join(root, 'AGENTS.md'), '# ' + title + '\n\nПроверяй результат и сохраняй исходные файлы.\n');
  for (const [category, name, command, hint, refs, scenario] of skills) {
    const tags = { design: 'дизайн, интерфейсы', planning: 'проект, планирование', development: 'проект, разработка', gamedev: 'игры, прототип' };
    const metadata = ['metadata:', '  radar-tags: ' + JSON.stringify(tags[category] || category)];
    if (refs) metadata.push('  radar-type: scenario', '  radar-skills: ' + JSON.stringify(refs.join(', ')));
    if (scenario) metadata.push(
      '  radar-mode: ' + scenario.mode,
      '  radar-category: ' + JSON.stringify(scenario.category),
      '  radar-when: ' + JSON.stringify(scenario.when),
      '  radar-steps: ' + JSON.stringify(scenario.steps.join(' | ')),
    );
    const markdown = ['---', 'name: ' + name, 'description: ' + JSON.stringify(hint), ...metadata, '---', '# ' + command, '', hint];
    const skill = join(root, 'skills', category, name);
    await write(join(skill, 'SKILL.md'), markdown.join('\n'));
    await write(join(skill, 'agents', 'openai.yaml'), {
      interface: { display_name: command, short_description: hint },
    });
  }
}

async function writeFixtures(config, picked) {
  const { paths, harnesses } = config;
  const { globalAgentsDir: agents } = paths;
  await write(join(agents, 'inbox', 'sample', 'README.md'), '# Пример');
  await write(join(agents, 'inbox', 'reference.md'), '# Референс');
  const project = join(config.projects.roots[0].path, 'Atlas');
  const codex = harnesses.codex.homeDir;
  const gemini = harnesses.antigravity.configDir;
  await writeLibrary(agents, 'Общие правила', [
    ['development', 'ai-code-hygiene', 'Упрости код', 'Убрать повторения и проверить границы модулей.'],
    ['design', 'ux-scenario-review', 'Проверь UI', 'Проверить навигацию, клавиатуру и читаемость.'],
    ['development', 'api-and-interface-design', 'Спроектируй API', 'Описать контракт между сервером и интерфейсом.'],
    ['design', 'frontend-design', 'Создай интерфейс', 'Собрать адаптивный интерфейс приложения.'],
    ['design', 'apply-shadmer-ui', 'Собрать экран на Shadmer UI', 'Подключить компоненты к экрану.'],
    ['design', 'design-reference-analysis', 'Разобрать дизайн по примерам', 'Адаптировать приёмы из примеров.'],
    ['planning', 'planning-with-files', 'Веди план в файлах', 'Веди проект в файлах и продолжай работу с последнего шага.'],
    ['planning', 'workspace-setup', 'Настроить рабочую папку', 'Определить границы репозитория и сохранить план работы.', ['planning-with-files']],
    ['gamedev', 'scene-check', 'Проверить сцену', 'Проверить первый кадр и управление.'],
    ['gamedev', 'demo-loop', 'Собрать прототип игры', 'Сыграть одну партию и начать вторую.', ['scene-check']],
    ['development', 'frontend-setup', 'Создать фронтенд', 'Подготовить каркас приложения и правила работы для агента.',
      ['ai-code-hygiene', 'ux-scenario-review'], {
        mode: 'setup', category: 'Фронтенд',
        when: 'Рабочая папка готова и пора начать клиентское приложение. Дизайн и первый экран можно выбрать позже.',
        steps: ['Создать каркас приложения.', 'Проверить локальный запуск.', 'Записать команды и правила в AGENTS.md.'],
      }],
    ['design', 'interactive-scroll-site', 'Парагон · Интерактивный 3D-сайт', 'Связать прокрутку с движением камеры и объектов.',
      ['frontend-design', 'ux-scenario-review'], {
        mode: 'task', category: 'Фронтенд',
        when: 'Для сайта с историей, которую посетитель раскрывает при прокрутке.',
        steps: ['Подобрать сюжет.', 'Поставить камеру и настроить свет.', 'Проверить прокрутку в обе стороны.'],
      }],
  ]);
  const refs = join(agents, 'skills', 'design', 'interactive-scroll-site', 'references');
  for (const [name, title] of [['kit-curator', 'Адаптировать скилл для Radar'], ['library-care', 'Разобрать входящие']]) {
    const helper = join(agents, 'skills', name);
    await write(join(helper, 'SKILL.md'),
      `---\nname: ${name}\ndescription: Помощник тестовой библиотеки\nmetadata:\n  radar-type: radar\n---`);
    await write(join(helper, 'agents', 'openai.yaml'), { interface: { display_name: title } });
  }
  await write(join(refs, 'scene.md'), '# Выбери сцену\n\nСвоя идея, картина или механизм.');
  await write(join(agents, 'skills', 'self-reference', 'SKILL.md'), '# Ссылки\n\n[На этот же файл](./SKILL.md) · [Пример](example.md)');
  await write(join(agents, 'skills', 'self-reference', 'example.md'), '# Подробный пример');
  await write(paths.catalogNotesFile, {
    version: 1, updatedAt: '2026-12-10', fixture: true,
    notes: {
      'skill:stale': {
        status: 'watch', comment: 'Скилл удалён из временной библиотеки.', updatedBy: 'user', updatedAt: '2026-12-10',
      },
      'hook:codex/manual-App/previous': {
        status: 'watch', comment: 'Проект временно недоступен.', updatedBy: 'user', updatedAt: '2026-12-10',
      },
      'mcp:context7': {
        status: 'legacy', comment: 'Сверять версию документации.', tags: ['3D, WebGL', 'docs'], updatedBy: 'agent', updatedAt: '2026-12-10',
      },
    },
  });
  await write(paths.playbooksFile, {
    radarBindings: [{ id: 'moved-project', projectId: 'work:OldAtlas', kind: 'skill',
      targetId: 'frontend-design', condition: 'При создании прототипа', instructions: '' }],
    version: 1, playbooks: [{
      id: 'review', title: 'Проверка интерфейса', category: 'Дизайн', summary: 'Разобрать один пользовательский сценарий.',
      skills: ['ux-scenario-review'], mcps: ['context7', 'terrain', 'absent-tool'], steps: ['Открыть экран', 'Проверить навигацию с клавиатуры'],
      promptTemplate: 'Проверь UI экрана «{{ЭКРАН}}». Перечисли три главных затруднения пользователя.',
      projectRule: 'Перед изменением экрана сверься с описанием интерфейса.',
      radarPrompts: [{ title: 'Клавиатура', text: 'Проверь управление с клавиатуры на экране «{{ЭКРАН}}».' }],
      updatedBy: 'agent', updatedAt: '2026-12-10',
    }],
  });

  await write(join(agents, 'hooks', 'guard-shell.mjs'), '// Общий скрипт проверки команд\nconsole.log(JSON.stringify({ decision: "allow" }));\n');
  await write(join(gemini, 'hooks.json'), {
    'safety-gate': {
      enabled: true,
      PreToolUse: [
        { matcher: 'run_command', hooks: [{ type: 'command', command: `node "${join(agents, 'hooks', 'guard-shell.mjs')}"`, timeout: 15 }] },
      ],
    },
    'disabled-reminder': {
      enabled: false,
      Stop: [{ command: 'echo done' }],
    },
  });
  await write(join(codex, 'hooks.json'), {
    hooks: {
      PostToolUse: [{ matcher: 'Edit|Write', hooks: [{ type: 'command', command: 'npm run typecheck', timeout: 30 }] }],
    },
  });
  await write(join(project, '.agents', 'hooks.json'), {
    'atlas-lint': { PostToolUse: [{ matcher: 'edit_file', hooks: [{ command: 'npm run lint' }] }] },
  });
  for (const group of ['Alpha', 'Beta']) {
    const dir = join(dirname(agents), 'manual', group, 'App');
    config.projects.manualPaths.push(dir);
    await write(join(dir, 'AGENTS.md'), '# App · ' + group);
    await write(join(dir, '.agents', 'hooks.json'), {
      'app-check': { Stop: [{ command: 'echo ' + group }] },
    });
  }

  const sharedRules = 'Общие инструкции: ' + join(agents, 'AGENTS.md').replaceAll('\\', '/');
  await write(join(codex, 'AGENTS.md'), sharedRules);
  await write(join(codex, 'config.toml'), [
    '[projects.' + JSON.stringify(project) + ']', 'trust_level = "trusted"',
    '[plugins."review-tools@created-by-me-remote"]', 'enabled = true',
    '[mcp_servers.context7]', 'enabled = true', 'url = "https://docs.example.invalid/mcp"',
    '[mcp_servers.context7.http_headers]', 'X-Api-Key = "opaque-preview-secret"',
    '[mcp_servers.design]', 'enabled = false', 'command = "node"', 'args = ["--version"]',
  ].join('\n'));
  const plugin = join(codex, 'plugins', 'cache', 'created-by-me-remote', 'review-tools', '1.2.0');
  await write(join(codex, 'plugins', 'cache', 'created-by-me-remote', 'dev-gallery', '1.0.0', '.codex-plugin', 'plugin.json'), {
    name: 'dev-gallery', version: '1.0.0', interface: { displayName: 'Галерея', shortDescription: 'Найти материалы проекта.' },
  });
  await write(join(plugin, '.codex-plugin', 'plugin.json'), {
    name: 'review-tools', version: '1.2.0', keywords: ['ревью', 'разработка'],
    interface: {
      displayName: 'Review Tools', shortDescription: 'Проверка контрактов и зависимостей.',
      defaultPrompt: 'Проверь совместимость новых полей ответа с текущим интерфейсом.',
    },
  });
  await write(join(plugin, 'skills', 'review-contracts', 'SKILL.md'), '# Проверка контрактов\n');
  await write(join(plugin, '.mcp.json'), {
    mcpServers: { context7: { command: 'npx', enabled: true }, contracts: { command: 'node' } },
  });
  await write(paths.accountReleasesFile, { plugins: [{ slug: 'review-tools', release_id: 'release-fixture' }] });
  await write(join(gemini, 'AGENTS.md'), sharedRules);
  await write(join(gemini, 'skills.json'), { entries: [{ path: join(agents, 'skills') }] });
  await write(join(gemini, 'mcp_config.json'), {
    mcpServers: {
      context7: { command: 'npx', enabled: true, env: { API_KEY: 'opaque-preview-secret' } },
      figcraft: { command: 'node', enabled: true },
    },
  });
  await write(join(harnesses.antigravity.builtinSkillsDir, 'browser-review', 'SKILL.md'), '# Обзор браузера\n');
  await write(join(gemini, 'plugins', 'maps', 'plugin.json'), { enabled: false });
  await write(join(gemini, 'plugins', 'maps', 'mcp_config.json'), {
    mcpServers: { terrain: { command: 'maps', enabled: true } },
  });
  await write(join(gemini, 'plugins', 'devtools', 'plugin.json'), { enabled: true });

  await write(join(config.projects.roots[1].path, 'Atlas', 'AGENTS.md'), '# Рабочий Atlas\n');
  await write(join(project, 'AGENTS.md'), '# Atlas\n\nПроектирование каталога для команды.\n');
  await write(join(project, '.cursor', 'rules', 'project.md'), '# Правила Atlas в Cursor\n');
  await writeLibrary(join(project, '.agents'), 'Правила Atlas', [
    ['design', 'atlas-ui', 'Проверь Atlas', 'Сверить экран с правилами проекта Atlas.'],
  ]);
  await writeLibrary(picked, 'DesignLab', [
    ['design', 'contrast-review', 'Проверь контраст', 'Проверить контраст в двух темах.'],
  ]);
  const first = join(agents, 'kits', 'interface-check');
  await write(join(first, 'KIT.md'), '# Проверить интерфейс\n\nПроверяет прохождение одного сценария с клавиатуры.');
  await write(join(first, 'SKILLS.md'), 'В общей библиотеке доступны `ux-scenario-review`, `frontend-design`.');
  await write(join(first, 'references', 'checklist.md'), '# Перед проверкой\n\nВыбери один сценарий и повтори его дважды.');
  const kit = join(paths.kitsDir, 'interface-review');
  const personal = join(agents, 'kits', 'interactive-scroll-site');
  await write(join(personal, 'KIT.md'), '# Парагон · Интерактивный 3D-сайт\n\nТестовая сцена со скроллом.');
  await write(join(personal, 'SKILLS.md'), [
    '# Навыки',
    '',
    'В общей библиотеке доступен `frontend-design`.',
    '',
    '| Навык | Ссылка | Описание |',
    '| --- | --- | --- |',
    '| `threejs-shaders` | [Репозиторий](https://example.invalid/threejs-shaders) | Шейдеры и материалы Three.js |',
  ].join('\n'));
  await write(join(personal, 'prompts', 'PROMPT-TEMPLATE.md'), 'Собери сцену «{{Идея}}» с прокруткой.');
  await write(join(personal, 'prompts', 'PROMPT-ORBIT.txt'), 'Собери механизм «{{Деталь}}».');
  await write(join(paths.kitsDir, 'development', 'first-api', 'SKILLS.md'),
    '# Первая операция API\n\nВ общей библиотеке доступны `api-and-interface-design`, `database-schema-designer` и `security-and-hardening`.');
  await write(join(paths.kitsDir, 'interactive-scroll-site', 'SKILLS.md'),
    '# Интерактивная 3D-сцена\n\n| Навык | Ссылка | Описание |\n| --- | --- | --- |\n| `frontend-design` | [Источник](https://example.invalid) | Дизайн сайта |');
  await write(join(kit, 'README.md'), '# Ревью интерфейса\n\nПроверка ключевых сценариев.\n');
  await write(join(kit, 'PROMPT-REVIEW.md'), 'Проверь доступность элементов формы.');
  await write(join(kit, 'skills', 'ai-session-discipline', 'SKILL.md'),
    process.argv.includes('--clean') ? '# Тестовый скилл' : '---\nname: [broken\n---\n');
}

async function run(config, picked, configDir) {
  const server = createRadarServer(config, { webRoot, configDir, pickFolder: async () => {
    // Let browser tests exercise the pending native folder selection without opening a real system dialog.
    await new Promise(resolve => setTimeout(resolve, 600));
    return picked;
  } });
  await listenRadar(server, port);
  const input = createInterface({ input: process.stdin, terminal: false, crlfDelay: Infinity });
  let stop;
  const stopped = new Promise(resolve => { stop = resolve; });
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  input.on('line', line => {
    if (line.trim().toLowerCase() === 'stop' || line.includes('\u0003')) stop();
  });
  console.log('Skills Radar · временные данные · http://127.0.0.1:' + port + ' · stop / Ctrl+C');
  try {
    await stopped;
  } finally {
    input.close();
    const closed = new Promise(resolve => server.close(resolve));
    server.closeAllConnections();
    await closed;
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

await access(join(webRoot, 'index.html'));
const example = await readJson('radar.config.example.json');
const temp = await realpath(tmpdir());
const prefix = 'skills-radar-preview-';
const root = await mkdtemp(join(temp, prefix));
const initial = await lstat(root);
try {
  const config = fixtureConfig(root, example);
  const picked = join(root, 'DesignLab');
  if (process.argv.includes('--empty')) {
    // A first run has no custom project roots or manually configured archive.
    config.projects.roots = [];
    config.paths.kitsDir = join(config.paths.globalAgentsDir, 'kits-archive');
  } else {
    await writeFixtures(config, picked);
  }
  await run(config, picked, root);
} finally {
  const current = await lstat(root);
  if (dirname(root) !== temp || !basename(root).startsWith(prefix) || await realpath(root) !== root
    || !current.isDirectory() || current.dev !== initial.dev || current.ino !== initial.ino) {
    throw new Error('Временный каталог изменился. Автоматическая очистка отменена.');
  }
  await rm(root, { recursive: true, force: false, maxRetries: 3 });
  console.log('Временные данные Skills Radar удалены.');
}
