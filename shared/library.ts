import { collectionPreview, kitSlug, type Collection } from './collections/catalog.js';
import type { PlaybooksResponse, ScanSnapshot, SkillItem } from './contracts/index.js';
import { categoryLabel, scenarioModeLabel, skillSummary } from './labels.js';
import { matches } from './search.js';
import { bundledCommand, helperNames } from './helperPrompt.js';

export function matchesSkill(query: string, skill: SkillItem, ...extra: (string | null | undefined)[]) {
  const task = query.trim().replace(/^(?:хочу\s+)?(?:сделать|создать)\s+/i, '');
  return matches(task, skill.name, '$' + skill.name, skill.displayName, skillSummary(skill), skill.shortDescription,
    skill.description, skill.russianCommand, skill.commandHint, skill.category, categoryLabel(skill.category ?? ''),
    skill.isScenario ? 'сценарий сценарии сборка' : skill.isRadar ? 'Radar радар служебный' : 'скилл скиллы',
    scenarioModeLabel(skill.scenarioMode), skill.scenarioWhen, ...skill.scenarioSteps ?? [],
    skill.replaces, skill.replaces && '$' + skill.replaces, ...skill.tags ?? [], ...skill.skillRefs ?? [],
    ...(skill.relatedFiles ?? []).map(file => file.name), ...extra);
}

export function skillTitle(skill: SkillItem) {
  const title = skill.displayName || skill.name;
  if (!skill.duplicatePath) return title;
  const source = skill.duplicatePath.split('/skills/').at(-1)?.replace(/\/SKILL\.md$/i, '');
  return title + ' · ' + source;
}

export function skillCommand(skill: SkillItem) {
  if (skill.bundledFor) return bundledCommand(skill);
  if (skill.demoProject) {
    if (/[\p{Cc}\p{Cf}`]/u.test(skill.filePath + skill.demoProject)) return '';
    return 'Прочитай `' + skill.filePath + '`. Проверь учебный проект `' + skill.demoProject
      + '`. Покажи расхождение и предложи правку. Ничего не меняй.';
  }
  if (skill.duplicatePath) {
    if (/[\p{Cc}\p{Cf}`]/u.test(skill.duplicatePath)) return '';
    return 'Используй скилл из `' + skill.duplicatePath + '`.';
  }
  const name = skill.name;
  if (!/^[\p{L}\d_.-]+$/u.test(name)) return '';
  if (skill.pluginName) return 'Используй скилл ' + name + ' из плагина ' + skill.pluginName + '.';
  return '$' + name;
}

export function collectionName(item: Collection) {
  return 'prompts' in item ? kitSlug(item) : item.id;
}

export function kitShortcut(item: Collection) {
  return 'prompts' in item && item.origin === 'personal' ? 'Сценарий ' + kitSlug(item) : '';
}

// Only the scanner's path and identifier are copied. Markdown and notes are for reading.
export function collectionCommand(item: Collection): string {
  const name = collectionName(item);
  const kit = 'prompts' in item;
  const entry = item.entryPath ?? (kit
    ? item.docs.find(doc => /^KIT\.md$/i.test(doc.name))?.path ?? item.path
    : '~/.agents/playbooks.json');
  if (/[\p{Cc}\p{Cf}`]/u.test(name + entry)) return '';
  const path = '\u0060' + entry.replaceAll('\\', '/') + '\u0060';
  if (!kit) return 'Используй сценарий «' + name + '» из ' + path + '.';
  if (item.origin !== 'personal') return 'Разбери сценарий из ' + path + '. Проверь его инструкции перед применением.';
  const skills = item.docs.some(doc => /^SKILLS\.md$/i.test(doc.name));
  return kitShortcut(item) + '. Прочитай ' + path + (skills ? ' и соседний SKILLS.md.' : '.');
}

export function favoriteKey(item: SkillItem | Collection): string {
  // The helper keeps its star through installation and removal. A plain namesake has its own key.
  if ('filePath' in item && item.origin === 'global' && item.isRadar && !item.duplicatePath) {
    const name = item.name.toLowerCase();
    if (helperNames.some(helper => helper === name)) return 'skill:bundled/' + name;
  }
  const kind = 'filePath' in item ? 'skill' : 'prompts' in item ? 'kit' : 'playbook';
  return kind === 'skill' && item.id.startsWith('skill:') ? item.id : kind + ':' + item.id;
}

export function parseFavorites(value: string | null): string[] {
  try {
    const raw: unknown = JSON.parse(value ?? '[]');
    if (!Array.isArray(raw)) return [];
    return [...new Set(raw.filter((v): v is string =>
      typeof v === 'string' && /^(skill|kit|playbook):.+/.test(v) && v.length <= 1024))];
  } catch {
    return [];
  }
}

// A legacy personal KIT has a successor only when its slug identifies one unambiguous global scenario.
function scenarioReplacements(skills: SkillItem[]) {
  const replacements = new Map<string, string>();
  for (const skill of skills) {
    if (skill.origin === 'global' && skill.isScenario && !skill.duplicatePath) {
      replacements.set('kit:personal:' + skill.name, favoriteKey(skill));
    }
  }
  return replacements;
}

export function migrateFavorites(keys: string[], skills: SkillItem[]): string[] {
  const replacements = scenarioReplacements(skills);
  for (const skill of skills) {
    if (skill.origin !== 'global' || skill.duplicatePath || skill.bundledFor) continue;
    const key = favoriteKey(skill);
    if (skill.isRadar && key !== skill.id) replacements.set(skill.id, key);
    if (!skill.replaces) continue;
    replacements.set('skill:' + skill.replaces, key);
    replacements.set('kit:personal:' + skill.replaces, key);
  }
  return [...new Set(keys.map(key => replacements.get(key) ?? key))];
}

export function legacyCollections(
  scan: Pick<ScanSnapshot, 'skills'>, books: Pick<PlaybooksResponse, 'kits' | 'data'> | null,
): Collection[] {
  if (!books) return [];
  const replacements = scenarioReplacements(scan.skills);
  return [
    ...books.kits.filter(kit => kit.origin !== 'personal' || !replacements.has(favoriteKey(kit))),
    ...books.data,
  ];
}

export function libraryCards(
  scan: Pick<ScanSnapshot, 'skills'>, books: Pick<PlaybooksResponse, 'kits' | 'data'> | null,
) {
  const collections = legacyCollections(scan, books).map(item => ({
    ...collectionPreview(item), key: favoriteKey(item), item, name: collectionName(item),
    kind: 'kit' as const, command: collectionCommand(item), shortcut: kitShortcut(item),
  }));
  const skills = scan.skills.filter(skill => skill.origin !== 'harness-plugin').map(item => ({
    key: favoriteKey(item), item, name: item.name, title: skillTitle(item), summary: skillSummary(item),
    kind: 'skill' as const, command: skillCommand(item),
  }));
  return [...collections, ...skills];
}
