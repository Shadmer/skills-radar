import type { PluginGroup, SkillItem } from '../../shared/contracts/index.js';
import { categoryLabel, pluginGroupLabel, skillCategory } from '../../shared/labels.js';
import { catalogTags } from '../../shared/tags.js';
import { maskTokenText } from '../security/redact.js';
import { asRecord, type JsonRecord } from './values.js';

const limits = { perField: 64, perItem: 24, length: 48 };

// Only inspect known fields and flat labels. Do not copy metadata objects or commands to a card.
function values(field: unknown): string[] {
  const entries = typeof field === 'string' ? field.split(',', limits.perField)
    : Array.isArray(field) ? field.slice(0, limits.perField) : [];
  const result: string[] = [];
  for (const raw of entries) {
    if (typeof raw !== 'string' || raw.length > limits.length || /[\p{Cc}\p{Cf}]/u.test(raw)) continue;
    const tag = raw.trim();
    if (!/^[\p{L}\d.#][\p{L}\p{M}\d .#+&/()_-]*$/u.test(tag) || !/[\p{L}\d]/u.test(tag)
      || tag.includes('..') || tag.includes('//') || maskTokenText(tag) !== tag) continue;
    result.push(tag);
  }
  return result;
}

function declaredTags(data: JsonRecord) {
  const meta = asRecord(data.metadata);
  return [meta['radar-tags'], meta.tags, meta.keywords, data.tags, data.keywords].flatMap(values);
}

export function skillTags(data: JsonRecord) {
  return catalogTags({ tags: declaredTags(data) }).slice(0, limits.perItem);
}

export function pluginTags(group: PluginGroup, manifest: JsonRecord, skills: SkillItem[]) {
  const ui = asRecord(manifest.interface);
  const declared = [
    ...declaredTags(manifest), ...declaredTags(ui),
    ...[manifest.category, ui.category, asRecord(manifest.metadata).category].flatMap(values).map(categoryLabel),
  ];
  let tags = catalogTags({ tags: declared });
  for (const skill of skills) {
    if (tags.length >= limits.perItem) break;
    const topic = skillCategory(skill);
    if (!topic && !skill.tags?.length) continue;
    const related = topic ? [categoryLabel(topic), ...skill.tags ?? []] : skill.tags;
    tags = catalogTags({ tags }, { tags: related ?? [] });
  }
  return tags.length ? tags.slice(0, limits.perItem) : [pluginGroupLabel(group)];
}
