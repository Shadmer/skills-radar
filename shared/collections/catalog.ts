import type { ExternalKit, NoteEntry, NoteKey, PlaybooksResponse, ResolvedPlaybook } from '../contracts/index.js';
import { categoryKey, categoryLabel } from '../labels.js';
import { matches } from '../search.js';

export type Collection = ResolvedPlaybook | ExternalKit;
type Preview = { title: string; summary: string };

const purposes = new Map([
  ['new-web-app', 'Спланировать проект, API и первые экраны.'],
  ['cleanup-and-review', 'Найти дефекты, упростить код и проверить изменения.'],
  ['new-screen-or-redesign', 'Выбрать визуальное направление и проверить удобство экрана.'],
  ['hard-bug-investigation', 'Воспроизвести ошибку, найти причину и проверить исправление.'],
  ['product-discovery', 'Понять задачу пользователя и сравнить варианты решения.'],
]);

const kits = new Map<string, Preview>([
  ['interactive-scroll-site', {
    title: 'Интерактивный сайт',
    summary: 'Связать прокрутку страницы со сменой сцен и 3D-анимацией.',
  }],
  ['hallmark-prompts', {
    title: 'Дизайн с Hallmark',
    summary: 'Подобрать промпт для оформления сайта и проработки интерфейса.',
  }],
  ['gamedev/kickoff-kit-v2', {
    title: 'Старт разработки игры',
    summary: 'Собрать идею, игровые механики и план первого прототипа.',
  }],
  ['gamedev/addon-3d-steam', {
    title: '3D-игра для Steam',
    summary: 'Продумать работу с 3D-графикой, релиз в Steam и баланс игры.',
  }],
]);

// Search terms describe the task or a familiar reference, never a skill dependency.
const kitKeywords = new Map([
  ['interactive-scroll-site', 'Paragon Парагон анимация анимацию скролл'],
  ['hallmark-prompts', 'Paragon Парагон'],
]);

export function kitSlug(kit: ExternalKit) {
  return kit.origin === 'personal' ? kit.id.replace(/^personal:/, '') : kit.id;
}

export function collectionSource(item: Collection) {
  if ('prompts' in item) {
    return item.origin === 'personal' ? 'KIT.md' : 'Архив';
  }
  return 'JSON';
}

function fnv1aHex(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function collectionNoteKey(item: Collection): NoteKey {
  const prefix = 'prompts' in item ? 'kit' : 'playbook';
  const trimmed = item.id.trim();
  const raw = trimmed.replace(/\.\.+/g, '.').replace(/[^a-zA-Z0-9._/@:-]+/g, '-').replace(/^-+|-+$/g, '');
  const limit = 160 - prefix.length - 1;
  if (/[^\x00-\x7F]/.test(trimmed)) {
    const suffix = '-' + fnv1aHex(trimmed);
    const base = (raw || 'item').slice(0, limit - suffix.length);
    return `${prefix}:${base}${suffix}`;
  }
  const slug = (raw || 'item').slice(0, limit);
  return `${prefix}:${slug}`;
}

export function collectionPreview(item: Collection): Preview {
  const title = item.title.trim() || item.id;
  const summary = item.summary.replace(/``([^`]+)``|`([^`]+)`/g, '$1$2').replace(/\s+/g, ' ').trim();
  if ('prompts' in item) {
    return { title, summary: summary || kits.get(item.id)?.summary || 'Подборка скиллов и материалов для задачи.' };
  }
  return { title, summary: summary || purposes.get(item.id) || 'Сценарий с промптом для агента.' };
}

export function collectionsForSkill(library: Pick<PlaybooksResponse, 'data' | 'kits'> | null, skillName: string) {
  const name = skillName.trim().toLowerCase();
  if (!library || !name) return [];
  return [...library.data, ...library.kits].filter(item =>
    item.skills.some(skill => skill.name.trim().toLowerCase() === name));
}

export function collectionCategory(item: Collection): string {
  if (!('prompts' in item)) return categoryKey(item.category);
  if (item.group) return categoryKey(item.group);
  if (['interactive-scroll-site', 'hallmark-prompts'].includes(kitSlug(item))) return 'design';
  return '';
}

export function matchesCollection(query: string, item: Collection, category = '', note?: NoteEntry): boolean {
  const group = collectionCategory(item);
  if (category && group !== categoryKey(category)) return false;
  const preview = collectionPreview(item);
  const fields = [
    group, categoryLabel(group), item.id, item.title, item.summary, preview.title, preview.summary,
    collectionSource(item), note?.comment, note?.projectRule, ...(note?.tags ?? []),
  ];
  if ('prompts' in item) {
    const task = query.trim().replace(/^(?:хочу\s+)?(?:сделать|создать)\s+/i, '');
    const slug = kitSlug(item);
    return matches(task, ...fields, 'сценарий сценарии кит набор сборка', kitKeywords.get(slug), kits.get(slug)?.title, kits.get(slug)?.summary,
      item.projectRule, ...(item.steps ?? []), ...(item.mcps ?? []).map(mcp => mcp.name),
      ...(item.promptEntries ?? []).flatMap(entry => [entry.title, entry.text]),
      ...item.prompts.map(file => file.name), ...item.docs.map(file => file.name),
      ...item.skills.flatMap(skill => [skill.name, skill.summary]));
  }
  return matches(query, ...fields, 'сценарий сборка', purposes.get(item.id),
    item.promptTemplate, ...(item.radarPrompts ?? []).flatMap(p => [p.title, p.text]),
    ...item.steps, ...(item.tags ?? []), ...(item.harnesses ?? []), ...(item.plugins ?? []),
    ...item.skills.flatMap(skill => [skill.name, skill.russianCommand]), ...item.mcps.map(mcp => mcp.name));
}
