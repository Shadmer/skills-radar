import type { NoteEntry, PluginItem, SkillItem } from './contracts/index.js';

function tagLabel(value: string) {
  return value.normalize('NFC').trim().replace(/\s+/gu, ' ');
}

export function tagKey(value: string) {
  return tagLabel(value).toLowerCase();
}

// Keep the first authored spelling. Legacy note arrays may contain commas inside one tag.
export function catalogTags(item: Pick<SkillItem | PluginItem, 'tags'>, note?: Pick<NoteEntry, 'tags'>): string[] {
  const tags = new Map<string, string>();
  for (const raw of [...item.tags ?? [], ...note?.tags ?? []]) {
    const key = tagKey(raw);
    if (key && !tags.has(key)) tags.set(key, tagLabel(raw));
  }
  return [...tags.values()];
}
