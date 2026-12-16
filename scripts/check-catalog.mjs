import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

// Exercise the exact TypeScript used by the web UI without a running server or a build directory.
const { outputFiles } = await build({
  stdin: {
    contents: `export * from './catalogFilter.ts'; export { findGlobalResults } from './globalSearch.ts';
      export { matchesName, resolveName, scenariosUsing } from './skillRelations.ts';`,
    resolveDir: fileURLToPath(new URL('../web/src/utils/', import.meta.url)),
  },
  bundle: true, write: false, platform: 'node', format: 'esm',
});
const {
  availableCatalogTags, buildPluginTabs, buildSkillTabs, catalogAlternative, defaultPluginScope, emptyFilters,
  filterPlugins, filterSkills, findGlobalResults, initialCatalogVisit, matchesSkillScope, pluginFilterOptions, skillCategories,
  scenarioBadge, scenarioModeOptions, scenariosUsing, skillGroup, skillResults, skillSection, skillSourceLabel, toggleCatalogTag,
  matchesName, resolveName, skillLanding,
} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));

const skill = (id, displayName, extra = {}) => ({
  id, name: id, displayName, filePath: id + '/SKILL.md', noteKey: id, description: '',
  origin: 'global', category: null, harnessIds: ['codex'], ...extra,
});
const plugin = (id, displayName, extra = {}) => ({
  id, displayName, slug: id, noteKey: id, group: 'authored', harnessId: 'codex',
  tags: ['Дизайн'], isEnabled: true, skillNames: [], ...extra,
});
const scan = {
  skills: [
    skill('project', 'Создать проект', { category: 'gamedev', isScenario: true, tags: ['Разработка', 'Старт'] }),
    skill('tool', 'Помощник', { isRadar: true }),
    skill('layout', 'Адаптивная вёрстка', { category: 'design', tags: ['разработка'], description: 'Создать проект' }),
    skill('system', 'Встроенное', { origin: 'harness-builtin', tags: ['Внутреннее'] }),
    skill('embedded', 'В плагине', { origin: 'harness-plugin' }),
  ],
  plugins: [
    plugin('graphics', 'Рисование', { tags: ['Дизайн', 'Палитра'] }),
    plugin('photo', 'Альбом', { group: 'curated', isEnabled: false, shortDescription: 'Рисование' }),
    plugin('labels', 'Надписи', { group: 'antigravity-plugin', harnessId: 'antigravity', isEnabled: null }),
    plugin('app', 'Сервис', { group: 'app-backed', isEnabled: null }),
  ],
  notes: { notes: {
    project: { tags: ['  старт  ', 'Личное'] },
    graphics: { tags: ['дизайн', 'Личное'] },
  } },
  mcpServers: [], rulesAndGuides: [],
};
const ids = items => items.map(item => item.id);
const skills = (scope, patch, query = '') => ids(filterSkills(scan, { ...emptyFilters, ...patch }, query, scope));
const plugins = (patch, query = '', scope) => ids(filterPlugins(scan, { ...emptyFilters, ...patch }, query, scope));

assert.deepEqual(skills(), ['layout', 'project']);
assert.deepEqual(skills('skill'), ['layout']);
assert.deepEqual(skills('scenario'), ['project']);
assert.deepEqual(skills('radar'), ['tool']);
assert.deepEqual(skills('builtin'), ['system']);
assert.deepEqual(skills('all'), ['layout', 'system', 'tool', 'project']);
assert.deepEqual(scan.skills.map(skillSection), ['scenario', 'radar', 'skill', 'builtin', null]);
const saved = {
  section: 'lib', scope: 'scenario', selected: 'project',
  filters: { ...emptyFilters, category: 'gamedev', tags: ['Старт'] },
};
assert.deepEqual(initialCatalogVisit('lib', 'mine', saved), saved);
assert.deepEqual(initialCatalogVisit('lib', 'mine', saved, scan.skills[0], 'scenario'), saved);
assert.equal(initialCatalogVisit('lib', 'mine', undefined, scan.skills[0]).scope, 'scenario');
assert.equal(initialCatalogVisit('lib', 'mine', undefined, scan.skills[1]).scope, 'radar');
assert.deepEqual(initialCatalogVisit('lib', 'mine', saved, scan.skills[3], 'mine'), {
  section: 'lib', scope: 'builtin', filters: emptyFilters, selected: 'system',
});
const byNote = { ...saved, filters: { ...emptyFilters, tags: ['Личное'] } };
assert.deepEqual(initialCatalogVisit('lib', 'mine', byNote, scan.skills[0], 'scenario', scan.notes.notes), byNote);
for (const patch of [{ category: 'design' }, { tags: ['Другой'] }]) {
  const hidden = { ...saved, filters: { ...emptyFilters, ...patch } };
  assert.deepEqual(initialCatalogVisit('lib', 'mine', hidden, scan.skills[0], 'scenario'), {
    section: 'lib', scope: 'scenario', selected: 'project', filters: emptyFilters,
  });
}

const mine = scan.skills.filter(item => matchesSkillScope(item, 'mine'));
assert.deepEqual(availableCatalogTags(mine, scan.notes.notes), ['Разработка', 'Старт', 'Личное']);
assert.deepEqual(toggleCatalogTag(['Старт'], 'старт'), []);
assert.deepEqual(toggleCatalogTag([], 'Старт'), ['Старт']);
assert.deepEqual(skills('mine', { tags: ['РАЗРАБОТКА', 'личное'] }), ['project']);
assert.deepEqual(skills('mine', { tags: ['Старт', 'Внутреннее'] }), []);
assert.deepEqual(skills('mine', { sort: 'desc' }), ['project', 'layout']);
assert.deepEqual(skills('mine', {}, 'создать проект'), ['project', 'layout']);
assert.deepEqual(skills('mine', { sort: 'asc' }, 'создать проект'), ['layout', 'project']);

const folders = { ...scan, skills: [...scan.skills, skill('flat', 'Плоский'),
  skill('match', 'Игра', { category: 'gamedev' }), skill('new', 'Ещё', { category: 'Новая папка' })] };
const tabCounts = tabs => tabs.map(({ label, count }) => [label, count]);
assert.deepEqual(tabCounts(buildSkillTabs(folders.skills)), [
  ['Все', 5], ['Скиллы', 4], ['Сценарии', 1], ['Radar', 1], ['Системные', 1],
]);
assert.deepEqual(tabCounts(buildSkillTabs(folders.skills, 'gamedev')), [
  ['Все', 2], ['Скиллы', 1], ['Сценарии', 1], ['Radar', 1], ['Системные', 1],
]);
assert.deepEqual(skillCategories(folders.skills, 'mine').map(option => option.label), [
  'Все категории (5)', 'Без категории (1)', 'Дизайн (1)', 'Игры (2)', 'Новая папка (1)',
]);
assert.deepEqual(skillCategories(folders.skills, 'radar'), []);
assert.deepEqual(skillCategories([], 'mine'), []);
const folderOptions = skillCategories(folders.skills, 'scenario');
assert.equal(folderOptions.find(option => option.value === 'gamedev').label, 'Игры (1)');
assert.equal(folderOptions.length, 2);
const retained = skillCategories(folders.skills, 'scenario', 'design');
assert.equal(retained.find(option => option.value === 'design').label, 'Дизайн (0)');
const flat = skillCategories(folders.skills, 'skill').find(option => option.label === 'Без категории (1)').value;
assert.deepEqual(ids(filterSkills(folders, { ...emptyFilters, category: flat }, '')), ['flat']);
assert.deepEqual(ids(filterSkills(folders, saved.filters, 'игры', 'scenario')), ['project']);
assert.deepEqual(skills('scenario', { category: 'design' }), []);
const wider = catalogAlternative(folders, 'scenario', { ...saved.filters, category: 'design' }, 'создать');
assert.equal(wider.count, 1);
assert.equal(wider.scope, 'scenario');
assert.deepEqual(wider.filters, { ...saved.filters, category: '' });
assert.equal(catalogAlternative(scan, 'skill', emptyFilters, 'помощник').scope, 'radar');
assert.equal(catalogAlternative(scan, 'mine', emptyFilters, 'внутреннее').scope, 'builtin');

const ui = skill('apply-shadmer-ui', 'Собрать экран на Shadmer UI', { category: 'design', tags: ['дизайн', 'UI'] });
const design = skill('design-reference-analysis', 'Разобрать дизайн по примерам', {
  category: 'design', description: 'Адаптировать приёмы из примеров', tags: ['дизайн'],
});
const helper = skill('kit-curator', 'Адаптировать скилл для Radar', { isRadar: true, tags: ['Radar'] });
assert.equal(skillSourceLabel({ ...helper, category: 'radar' }), 'В личной библиотеке');
assert.equal(skillSourceLabel({ ...helper, bundledFor: { root: '/profile', inboxStatus: 'missing' } }), 'В комплекте Radar');
const inbox = skill('library-care', 'Разобрать входящие материалы', { isRadar: true });
const bundled = { ...inbox, id: 'skill:bundled/library-care', bundledFor: { root: '/profile', inboxStatus: 'missing' } };
const starter = [bundled, helper, ...scan.skills.slice(3)];
assert.deepEqual(skillLanding(starter), { empty: true, scope: 'radar' });
assert.deepEqual(skillLanding([]), { empty: true, scope: 'mine' });
assert.equal(filterSkills({ ...scan, skills: starter }, emptyFilters, '', skillLanding(starter).scope).length, 2);
const usesInbox = skill('uses-inbox', 'Проверка', { isScenario: true, skillRefs: [inbox.name] });
const namesake = skill(inbox.name, 'Обычный скилл');
assert.deepEqual(skillLanding([...starter, usesInbox]), { empty: false, scope: 'mine' });
assert.equal(matchesName(bundled, inbox.name), false);
assert.deepEqual(resolveName([usesInbox, bundled], inbox.name), []);
assert.deepEqual(resolveName([usesInbox, bundled, namesake], inbox.name), [namesake]);
assert.deepEqual(scenariosUsing([usesInbox, bundled, namesake], bundled), []);
assert.deepEqual(scenariosUsing([usesInbox, bundled, namesake], namesake), [usesInbox]);
const library = { ...scan, skills: [design, ui, helper, inbox, ...scan.skills.slice(3)] };
const combined = skillResults(library, emptyFilters, 'Адаптиро');
assert.deepEqual(ids(combined.skills), [helper.id, design.id]);
assert.deepEqual(combined.skills.map(skillGroup), ['Помощники Radar', 'Скиллы и сценарии']);
assert.equal(combined.grouped, true);
const broad = skillResults(library, emptyFilters, 'а').skills.map(skillGroup);
assert.equal(broad.filter((group, i) => broad[i - 1] !== group).length, 2);
assert.deepEqual(ids(filterSkills(library, emptyFilters, 'Разобрать вхо')), [inbox.id]);
assert.deepEqual(ids(filterSkills(library, emptyFilters, '  ')), [design.id, ui.id]);
assert.deepEqual(ids(filterSkills(library, emptyFilters, 'Адаптиро', 'skill')), [design.id]);
assert.deepEqual(ids(filterSkills(library, emptyFilters, 'Адаптиро', 'radar')), [helper.id]);
assert.deepEqual(ids(filterSkills(library, { ...emptyFilters, tags: ['radar'] }, 'Адаптиро')), [helper.id]);
assert.deepEqual(ids(filterSkills(library, { ...emptyFilters, category: 'design' }, 'Адаптиро')), [design.id]);
assert.equal(buildSkillTabs(library.skills, '', 'Адаптиро')[0].count, 4);
assert.equal(skillCategories(library.skills, 'mine', '', 'Адаптиро')[0].label, 'Все категории (4)');
const queryVisit = { section: 'lib', scope: 'mine', filters: { ...emptyFilters, tags: ['Radar'] } };
const opened = initialCatalogVisit('lib', 'mine', queryVisit, helper, 'mine', {}, library.skills, 'Адаптиро');
assert.deepEqual(opened, { ...queryVisit, selected: helper.id });
assert.equal(initialCatalogVisit('lib', 'mine', queryVisit, helper, 'mine').scope, 'radar');

const standalone = { ...emptyFilters, withoutScenarios: true };
const linked = { ...library, skills: [...library.skills,
  skill('review-design', 'Проверить экран', { isScenario: true, category: 'development', skillRefs: [design.name.toUpperCase()] }),
  skill('other', 'Другой', { origin: 'harness-builtin', isScenario: true, skillRefs: [ui.name] }),
  skill('plugin', 'Плагин', { origin: 'harness-plugin', isScenario: true, skillRefs: [ui.name] }),
] };
assert.deepEqual(ids(filterSkills(library, standalone, '', 'skill')), [design.id, ui.id]);
assert.deepEqual(ids(filterSkills(linked, standalone, '', 'skill')), [ui.id]);
assert.deepEqual(ids(scenariosUsing(linked.skills, design)), ['review-design']);
assert.deepEqual(scenariosUsing(linked.skills, ui), []);
assert.equal(skillResults(linked, emptyFilters, '', 'skill').withoutScenarios, 1);
assert.equal(skillResults(linked, emptyFilters, 'Адаптиро', 'skill').withoutScenarios, 0);
assert.deepEqual(ids(filterSkills(linked, { ...standalone, category: 'design', tags: ['Дизайн', 'ui'] }, 'shadmer ui', 'skill')), [ui.id]);
const standaloneVisit = { ...queryVisit, scope: 'skill', filters: standalone };
assert.equal(initialCatalogVisit('lib', 'mine', standaloneVisit, ui, 'skill', {}, linked.skills).filters, standalone);
assert.equal(initialCatalogVisit('lib', 'mine', standaloneVisit, design, 'skill', {}, linked.skills).filters, emptyFilters);
assert.deepEqual(catalogAlternative(linked, 'skill', standalone, 'Адаптиро').filters, emptyFilters);
const rescanned = { ...linked, skills: [...linked.skills,
  skill('second', 'Повторный', { isScenario: true, skillRefs: [ui.name, design.name, design.name] }),
] };
assert.deepEqual(ids(scenariosUsing(rescanned.skills, design)), ['review-design', 'second']);
assert.deepEqual(ids(filterSkills(rescanned, standalone, '', 'skill')), []);
for (const scope of ['mine', 'scenario', 'builtin', 'radar', 'all']) {
  assert.equal(skillResults(linked, standalone, '', scope).withoutScenarios, undefined);
}

const setup = skill('client', 'Создать фронтенд', {
  category: 'Фронтенд', isScenario: true, scenarioMode: 'setup', scenarioWhen: 'Рабочая папка готова',
  scenarioSteps: ['Проверить запуск', 'Закрепить правила проекта'],
});
const task = skill('review', 'Улучшить готовый экран', {
  category: 'Фронтенд', isScenario: true, scenarioMode: 'task',
});
const scenarios = { ...scan, skills: [
  task, setup,
  skill('plan', 'План', { category: 'Продукт и планирование', isScenario: true }),
  skill('release', 'Выпуск', { category: 'Проверка качества', isScenario: true }),
] };
assert.deepEqual(skillCategories(scenarios.skills, 'scenario').map(option => option.label), [
  'Все категории (4)', 'Проверка качества (1)', 'Продукт и планирование (1)', 'Фронтенд (2)',
]);
assert.equal(scenarioBadge(setup).text, 'Настройка проекта');
assert.equal(scenarioBadge(task).text, 'Разовая задача');
assert.equal(scenarioBadge(scenarios.skills[2]), undefined);
assert.equal(scenarioBadge({ ...task, isScenario: false }), undefined);
const frontend = { ...emptyFilters, category: 'Фронтенд' };
const setupOnly = { ...frontend, scenarioMode: 'setup' };
const mixed = { ...scenarios, skills: [
  ...scenarios.skills, skill('plain', 'Навык', { category: 'Фронтенд', scenarioMode: 'setup' }),
  skill('engine', 'Игра', { category: 'Игры', isScenario: true, scenarioMode: 'setup', tags: ['дизайн'] }),
] };
assert.deepEqual(scenarioModeOptions(mixed.skills, 'mine', frontend.category).map(o => o.label),
  ['Все назначения', 'Настройка проекта (1)', 'Разовая задача (1)']);
assert.equal(scenarioModeOptions(mixed.skills, 'scenario', 'Игры').find(o => o.value === 'task').disabled, true);
for (const scope of ['skill', 'radar', 'builtin']) assert.deepEqual(scenarioModeOptions(mixed.skills, scope, ''), []);
assert.deepEqual(scenarioModeOptions([scenarios.skills[2]], 'scenario', ''), []);
assert.deepEqual(ids(filterSkills(mixed, setupOnly, '')), ['client']);
assert.deepEqual(ids(filterSkills(mixed, { ...frontend, scenarioMode: 'task' }, '', 'scenario')), ['review']);
assert.deepEqual(ids(filterSkills(mixed, { ...setupOnly, category: '', tags: ['дизайн'] }, 'игра', 'scenario')), ['engine']);
assert.deepEqual(ids(filterSkills(mixed, setupOnly, 'улучшить', 'scenario')), []);
const byMode = { ...saved, scope: 'scenario', filters: setupOnly };
assert.deepEqual(initialCatalogVisit('lib', 'mine', byMode, setup).filters, setupOnly);
assert.deepEqual(initialCatalogVisit('lib', 'mine', byMode, task).filters, emptyFilters);
const noMode = catalogAlternative(mixed, 'scenario', setupOnly, 'улучшить');
assert.equal(noMode.count, 1);
assert.deepEqual(noMode.filters, frontend);
assert.equal(catalogAlternative(mixed, 'scenario', setupOnly, 'Игра').filters.scenarioMode, 'setup');
assert.equal(filterSkills(scenarios, emptyFilters, 'Создать фронтенд', 'scenario')[0].name, 'client');
assert.deepEqual(ids(filterSkills(scenarios, frontend, '', 'scenario')), ['client', 'review']);
assert.deepEqual(ids(filterSkills(scenarios, { ...frontend, sort: 'desc' }, '', 'scenario')), ['review', 'client']);
for (const query of ['Настройка проекта', 'рабочая папка', 'проверить запуск']) {
  assert.deepEqual(ids(filterSkills(scenarios, frontend, query, 'scenario')), ['client']);
}
const matchesTask = findGlobalResults(scenarios, null, null, 'разовая задача');
assert.deepEqual(matchesTask.map(row => [row.location, row.invokeText]), [['Разовая задача', '$review']]);

assert.deepEqual(tabCounts(buildPluginTabs(scan.plugins)), [['Авторские', 1], ['Подключения', 1], ['Все', 4]]);
assert.equal(defaultPluginScope(scan.plugins), 'authored');
assert.equal(defaultPluginScope(scan.plugins.slice(1)), 'all');
assert.equal(defaultPluginScope([]), 'all');
assert.deepEqual(tabCounts(buildPluginTabs(scan.plugins.slice(1, 3))), [['Все', 2]]);
assert.deepEqual(plugins({}, '', 'authored'), ['graphics']);
assert.deepEqual(plugins({}, '', 'app-backed'), ['app']);
const constrained = { ...emptyFilters, enabledOnly: true, pluginHarness: 'codex', pluginGroup: 'curated' };
const hidden = pluginFilterOptions(scan.plugins, 'app-backed', constrained);
assert.deepEqual(hidden.controls, { groups: [], programs: [], showEnabledOnly: false });
assert.deepEqual(hidden.criteria, { pluginGroup: '', pluginHarness: '', enabledOnly: false });
assert.deepEqual(plugins(hidden.criteria, '', 'app-backed'), ['app']);
const visible = pluginFilterOptions(scan.plugins, 'all', constrained);
assert.equal(visible.controls.showEnabledOnly, true);
assert.deepEqual(visible.controls.programs, ['codex', 'antigravity']);
assert.deepEqual(visible.criteria, { pluginGroup: 'curated', pluginHarness: 'codex', enabledOnly: true });
assert.deepEqual(plugins({ tags: ['Дизайн', 'личное'] }), ['graphics']);
assert.deepEqual(plugins({ enabledOnly: true }), ['graphics']);
assert.deepEqual(plugins({ pluginGroup: 'curated' }), ['photo']);
assert.deepEqual(plugins({ pluginHarness: 'antigravity' }), ['labels']);
assert.deepEqual(plugins({ pluginHarness: 'antigravity', pluginGroup: 'curated' }), []);
assert.deepEqual(plugins({ tags: ['дизайн'], enabledOnly: true, pluginHarness: 'codex' }), ['graphics']);
assert.deepEqual(plugins({ sort: 'desc' }), ['app', 'graphics', 'labels', 'photo']);
const extra = { ...scan, plugins: [plugin('extra', 'Другой', { group: 'runtime', harnessId: 'cursor' }),
  { ...scan.plugins[2], isEnabled: true }] };
assert.deepEqual(ids(filterPlugins(extra, { ...emptyFilters, enabledOnly: true }, '')), ['extra', 'labels']);
assert.equal(catalogAlternative(scan, 'authored', emptyFilters, 'Сервис').scope, 'all');
assert.equal(catalogAlternative(scan, 'authored', { ...emptyFilters, enabledOnly: true }, 'Сервис'), undefined);
assert.deepEqual(plugins({}, 'рисование'), ['graphics', 'photo']);
assert.deepEqual(plugins({ sort: 'asc' }, 'рисование'), ['photo', 'graphics']);
assert.deepEqual(ids(findGlobalResults(scan, null, null, '#личное')), ['skill:project', 'plugin:graphics']);
assert.deepEqual(ids(findGlobalResults(scan, null, null, 'палитра')), ['plugin:graphics']);
const twins = { ...scan, plugins: [scan.plugins[0], { ...scan.plugins[2], displayName: 'Рисование' }] };
const actions = findGlobalResults(twins, null, null, 'рисование').map(row => row.action);
assert.deepEqual(actions.map(action => action.pluginId), ['graphics', 'labels']);
const target = twins.plugins.find(item => item.id === actions[1].pluginId);
const authored = { section: 'plugins', scope: 'authored', filters: { ...emptyFilters, enabledOnly: true } };
assert.deepEqual(initialCatalogVisit('plugins', 'authored', authored, target), {
  section: 'plugins', scope: 'all', selected: 'labels', filters: emptyFilters,
});
assert.equal(initialCatalogVisit('plugins', 'authored', authored, scan.plugins[3]).scope, 'app-backed');
assert.equal(initialCatalogVisit('plugins', 'all', undefined, scan.plugins[0]).scope, 'authored');
assert.deepEqual(findGlobalResults(scan, null, null, 'внутреннее')[0].action, { kind: 'skill', id: 'system' });
assert.deepEqual(findGlobalResults(scan, null, null, 'embedded'), []);
assert.deepEqual(ids(scan.plugins), ['graphics', 'photo', 'labels', 'app']);
console.log('Catalog categories, scenario links, helper search, modes, scopes, plugin filters, tags and ordering passed.');
