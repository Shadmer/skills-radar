import type { SkillItem } from '../../shared/contracts/index.js';
import { categoryKey } from '../../shared/labels.js';
import { splitFrontmatter } from '../../shared/markdown.js';
import { isPublicLabel, parseStructured, maskTokenText } from '../security/redact.js';
import { skillTags } from './catalogTags.js';
import { isRecord, nonEmptyString } from './values.js';

export function parseFrontmatter(text: string) {
  const { yaml, body } = splitFrontmatter(text);
  if (yaml === null) return { attributes: {}, body };
  const attributes = parseStructured(yaml, '.yaml');
  if (attributes !== null && !isRecord(attributes)) throw new Error('Frontmatter must be a mapping.');
  return { attributes: attributes ?? {}, body };
}

export function skillMetadata(text: string, fallbackName: string) {
  const { attributes } = parseFrontmatter(text);
  const declared = nonEmptyString(attributes.name);
  const name = declared && /^[\w.-]+$/.test(declared) ? declared : fallbackName;
  const tags = skillTags(attributes);
  const previous = isRecord(attributes.metadata) && nonEmptyString(attributes.metadata['radar-replaces']);
  return {
    name,
    ...(previous && /^[a-z0-9][a-z0-9-]{0,63}$/.test(previous) && maskTokenText(previous) === previous
      && { replaces: previous }),
    description: maskTokenText(nonEmptyString(attributes.description) ?? ''),
    ...(tags.length && { tags }),
    ...radarMetadata(attributes.metadata, name),
  };
}

const limits = { category: 64, when: 360, steps: 10, step: 240, refs: 128 };

function publicLine(value: unknown, maxLength: number) {
  if (typeof value !== 'string' || value.length > maxLength || !isPublicLabel(value)) return;
  return value.trim().replace(/\s+/g, ' ') || undefined;
}

function scenarioSteps(value: unknown) {
  if (typeof value !== 'string' || value.length > (limits.step + 3) * limits.steps || !isPublicLabel(value)) return;
  const steps = value.split('|').map(step => publicLine(step.trim(), limits.step));
  // A partial sequence could misstate what the agent will do.
  return steps.length <= limits.steps && steps.every((step): step is string => !!step) ? steps : undefined;
}

type RadarMetadata = Partial<Pick<SkillItem,
  'isRadar' | 'isScenario' | 'category' | 'scenarioMode' | 'scenarioWhen' | 'scenarioSteps' | 'skillRefs'>>;

function radarMetadata(metadata: unknown, name: string): RadarMetadata {
  if (!isRecord(metadata)) return {};
  if (metadata['radar-type'] === 'radar') return { isRadar: true };
  if (metadata['radar-type'] !== 'scenario') return {};
  const mode = metadata['radar-mode'];
  const category = publicLine(metadata['radar-category'], limits.category);
  const when = publicLine(metadata['radar-when'], limits.when);
  const steps = scenarioSteps(metadata['radar-steps']);
  // References are identifiers, never paths or commands.
  const refs = nonEmptyString(metadata['radar-skills']) ?? '';
  const skillRefs = new Map<string, string>();
  for (const raw of refs.split(',')) {
    const ref = raw.trim();
    if (!/^[\w][\w.-]{0,127}(?::[\w][\w.-]{0,127})?$/.test(ref) || maskTokenText(ref) !== ref) continue;
    const key = ref.toLowerCase();
    if (key !== name.toLowerCase() && !skillRefs.has(key)) skillRefs.set(key, ref);
    if (skillRefs.size === limits.refs) break;
  }
  return {
    isScenario: true, skillRefs: [...skillRefs.values()],
    ...(mode === 'setup' || mode === 'task' ? { scenarioMode: mode } : {}),
    ...(category && /^[\p{L}\d][\p{L}\p{M}\d .#+&()_-]*$/u.test(category)
      && !category.includes('..') && { category: categoryKey(category) }),
    ...(when && { scenarioWhen: when }),
    ...(steps && { scenarioSteps: steps }),
  };
}

// Only human-readable interface labels are public. Never expose a default prompt or tool settings.
export function skillLabels(text: string) {
  const value = parseStructured(text, '.yaml');
  if (!isRecord(value) || !isRecord(value.interface)) return {};
  const label = (field: unknown, limit: number) => maskTokenText(nonEmptyString(field) ?? '')
    .replace(/\s+/g, ' ').trim().slice(0, limit);
  const displayName = label(value.interface.display_name, 120);
  const shortDescription = label(value.interface.short_description, 240);
  return { ...(displayName && { displayName }), ...(shortDescription && { shortDescription }) };
}

export function markdownIntro(text: string) {
  const { body } = splitFrontmatter(text);
  let title: string | undefined;
  let summary: string | undefined;
  let fence: { char: string; len: number } | null = null;
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (fence) {
      if (line.length >= fence.len && [...line].every(ch => ch === fence!.char)) fence = null;
      continue;
    }
    const open = /^(`{3,}|~{3,})/.exec(line);
    if (open) {
      fence = { char: open[1][0], len: open[1].length };
      continue;
    }
    if (!title) {
      const heading = /^#[ \t]+(.+?)\s*$/.exec(line);
      if (heading) {
        title = heading[1];
        continue;
      }
    }
    if (!summary && line && !/^(?:#|[-*] |<!--|[|])/.test(line) && !/^(?:[-*_]\s*){3,}$/.test(line)) {
      summary = line;
    }
    if (title && summary) break;
  }
  return { title: title && maskTokenText(title), summary: summary ? maskTokenText(summary).slice(0, 500) : '' };
}
