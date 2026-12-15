import type { Dirent } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join, relative, sep } from 'node:path';

import type { DocumentRef, ScanWarning, SkillItem } from '../../shared/contracts/index.js';
import { canScanLibraryFile, type LibraryConfig } from '../security/libraryPaths.js';
import { fileInfo, listEntries, portablePath, readOptional, warn } from '../utils/fsSafe.js';
import { skillLabels, skillMetadata } from '../utils/frontmatter.js';
import { maskTokenText } from '../security/redact.js';
import { scenarioFiles } from './scenarioFiles.js';

type SkillLocation = Pick<SkillItem, 'origin' | 'harnessIds' | 'pluginName' | 'category'>;

const isSkillFile = (name: string) => (process.platform === 'win32' ? name.toLowerCase() === 'skill.md' : name === 'SKILL.md');
const isSourceFile = (name: string) => (process.platform === 'win32' ? name.toLowerCase() === 'source.md' : name === 'SOURCE.md');

export async function scanSkillTree(
  root: string, source: string, warnings: ScanWarning[], location: SkillLocation, maxDepth: number,
  allowed: (path: string) => boolean = () => true,
  prelisted?: Dirent[],
): Promise<SkillItem[]> {
  const skills: SkillItem[] = [];
  async function visit(dir: string, depth: number, initial?: Dirent[]) {
    const raw = initial ?? await listEntries(dir, warnings, source);
    const entries = raw.filter(entry => allowed(join(dir, entry.name)));
    const skillEntry = entries.find(entry => isSkillFile(entry.name) && entry.isFile());
    if (skillEntry) {
      const filePath = join(dir, skillEntry.name);
      const metadata = await readOptional(filePath, source, warnings, text => skillMetadata(text, basename(dir)));
      const labelPath = join(dir, 'agents', 'openai.yaml');
      const labels = entries.some(entry => entry.name === 'agents' && entry.isDirectory()) && allowed(labelPath)
        && (await fileInfo(labelPath).catch(() => undefined))?.nlink === 1
        ? await readOptional(labelPath, source, warnings, skillLabels) : undefined;
      const sourceFile = entries.find(entry => isSourceFile(entry.name) && entry.isFile());
      const sourceNote = sourceFile
        ? await readOptional(join(dir, sourceFile.name), source, warnings, text => maskTokenText(text.trim())) : undefined;
      if (metadata && location.origin !== 'global') delete metadata.replaces;
      const name = metadata?.name ?? basename(dir);
      const noteKey = location.origin === 'harness-plugin'
        ? `plugin-skill:${location.harnessIds[0]}:${location.pluginName}:${name}` as const
        : location.origin === 'harness-builtin'
          ? `skill:${location.harnessIds[0]}/${basename(dir)}` as const : `skill:${name}` as const;
      skills.push({
        ...location, ...labels, ...metadata, id: noteKey, noteKey, name, filePath, description: metadata?.description ?? '',
        isLocalFork: Boolean(sourceFile), sourceNote: sourceNote ?? null, russianCommand: null, commandHint: null,
      });
      return;
    }
    if (depth < maxDepth) {
      for (const entry of entries.filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))) {
        await visit(join(dir, entry.name), depth + 1);
      }
    }
  }
  await visit(root, 0, prelisted);
  return skills;
}

// Preserve the legacy note key. Two files declaring the same name must not share a favorite or a CLI id.
function distinguishDuplicates(root: string, skills: SkillItem[], warnings: ScanWarning[]) {
  const groups = new Map<string, SkillItem[]>();
  for (const skill of skills) {
    const name = skill.name.toLowerCase();
    const group = groups.get(name);
    if (group) group.push(skill);
    else groups.set(name, [skill]);
  }
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    warn(warnings, 'global-library', 'Одинаковое имя у нескольких скиллов. Уточни путь при вызове.', group[0].filePath);
    for (const skill of group) {
      const file = relative(root, skill.filePath).split(sep).join('/');
      const suffix = createHash('sha256').update(file).digest('hex').slice(0, 16);
      skill.id += '@' + suffix;
      skill.duplicatePath = portablePath(skill.filePath);
    }
  }
}

// Match the reader's preference for a personal skill over a namesake from a client.
// Unknown names stay visible so missing dependencies can still be diagnosed.
export function rejectNestedScenarios(skills: SkillItem[], warnings: ScanWarning[]) {
  const personal = new Set(skills.filter(item => item.origin === 'global').map(item => item.name.toLowerCase()));
  const ineligible = new Set<string>();
  for (const skill of skills) {
    if (!skill.isScenario && !skill.isRadar) continue;
    const name = skill.name.toLowerCase();
    if (skill.origin === 'global' || !personal.has(name)) ineligible.add(name);
    const plugin = skill.pluginName?.split('@')[0];
    if (plugin) ineligible.add(plugin.toLowerCase() + ':' + name);
  }
  for (const skill of skills) {
    if (!skill.isScenario || !skill.skillRefs?.length) continue;
    const invalid = skill.skillRefs.filter(ref => ineligible.has(ref.toLowerCase()));
    if (!invalid.length) continue;
    skill.skillRefs = skill.skillRefs.filter(ref => !ineligible.has(ref.toLowerCase()));
    const list = invalid.slice(0, 3).join(', ') + (invalid.length > 3 ? '…' : '');
    warn(warnings, 'scenario', 'В radar-skills допустимы только обычные скиллы. Пропущены ссылки на сценарии или помощников Radar — ' + list, skill.filePath);
  }
}

export async function scanGlobalLibrary(config: LibraryConfig) {
  const source = 'global-library';
  const warnings: ScanWarning[] = [];
  const root = config.paths.globalAgentsDir;
  const skillsRoot = join(root, 'skills');
  const allowed = (path: string) => canScanLibraryFile(config, path);
  const skills: SkillItem[] = [];
  for (const entry of allowed(skillsRoot) ? await listEntries(skillsRoot, warnings, source) : []) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const directory = join(skillsRoot, entry.name);
    if (!allowed(directory)) continue;
    const children = await listEntries(directory, warnings, source);
    if (!children.length) continue;
    const isSingleSkill = children.some(child =>
      child.isFile() && isSkillFile(child.name) && allowed(join(directory, child.name)));
    const found = await scanSkillTree(directory, source, warnings, {
      origin: 'global', category: isSingleSkill ? null : entry.name, harnessIds: [], pluginName: null,
    }, 3, allowed, children);
    for (const skill of found) {
      if (skill.isScenario || skill.isRadar) skill.relatedFiles = await scenarioFiles(config, skill.filePath, warnings);
    }
    skills.push(...found);
  }

  distinguishDuplicates(skillsRoot, skills, warnings);
  rejectNestedScenarios(skills, warnings);
  // An existing name wins. A former name can point only to a single, unambiguous successor.
  const current = new Set(skills.map(skill => skill.name.toLowerCase()));
  const claims = new Map<string, number>();
  for (const { replaces } of skills) {
    if (replaces) claims.set(replaces, (claims.get(replaces) ?? 0) + 1);
  }
  for (const skill of skills) {
    if (skill.replaces && (skill.duplicatePath || current.has(skill.replaces) || claims.get(skill.replaces) !== 1)) {
      delete skill.replaces;
    }
  }
  const documents: DocumentRef[] = [];
  for (const fileName of ['AGENTS.md', 'CLAUDE.md']) {
    const rulePath = join(root, fileName);
    if (!allowed(rulePath)) continue;
    try {
      if ((await fileInfo(rulePath))?.isFile()) {
        documents.push({ name: basename(rulePath), path: rulePath, folder: null });
      }
    } catch {
      warn(warnings, source, 'Rule file metadata could not be read.', rulePath);
    }
  }
  return { skills, documents, warnings };
}
