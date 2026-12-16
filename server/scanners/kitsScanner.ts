import { homedir } from 'node:os';
import { basename, join } from 'node:path';

import { resolveCollectionMcps } from '../../shared/availability.js';
import type {
  ExternalKit, KitFileRef, KitSkillRef, McpMatrixEntry, PluginItem, ScanWarning, SkillItem,
} from '../../shared/contracts/index.js';
import type { LibraryConfig } from '../security/libraryPaths.js';
import { projectPathExcluded } from '../security/pathGuard.js';
import { isKitDocument, isKitPrompt, isKitReference, isKitSlug } from '../security/personalKit.js';
import { maskTokenText } from '../security/redact.js';
import { parseManagedKitMd, readManagedKitExtras } from '../services/kitFormat.js';
import { fileInfo, isWithin, listEntries, pathKey, portablePath, readOptional, warn } from '../utils/fsSafe.js';
import { markdownIntro, parseFrontmatter, skillMetadata } from '../utils/frontmatter.js';
import { parseKitSkills } from '../utils/kitSkills.js';

const isPrompt = (name: string) => /^PROMPT-.*\.(?:md|txt)$|PROMPT.*\.md$/i.test(name);
const isDoc = isKitDocument;
const isAsset = (name: string) => /\.(?:png|jpe?g|gif|webp|svg|pdf)$/i.test(name);

interface ScanOptions {
  personal?: LibraryConfig;
  optional?: boolean;
  mcpServers?: readonly McpMatrixEntry[];
  plugins?: PluginItem[];
  inboxes: string[];
}

async function scanDirectory(root: string, catalog: SkillItem[], options: ScanOptions) {
  const { personal, optional, mcpServers = [], plugins = [], inboxes } = options;
  const inInbox = (dir: string) => inboxes.some(inbox => isWithin(inbox, dir));
  const source = 'kits';
  const warnings: ScanWarning[] = [];
  const kits: ExternalKit[] = [];
  if (!root.trim() || inInbox(root)) return { kits, warnings };
  let info;
  try {
    info = await fileInfo(root);
  } catch {
    warn(warnings, source, 'Kits directory is unavailable.', root);
    return { kits, warnings };
  }
  if (!info) {
    if (!personal && !optional) warn(warnings, source, 'Kits directory is unavailable.', root);
    return { kits, warnings };
  }
  if (!info.isDirectory()) {
    if (!personal) warn(warnings, source, 'Kits directory is unavailable.', root);
    return { kits, warnings };
  }

  function availability(name: string) {
    const matching = catalog.filter(skill => skill.name.toLowerCase() === name.toLowerCase());
    return {
      isInstalledGlobally: matching.some(skill => skill.origin === 'global'),
      installedInHarnesses: [...new Set(matching.flatMap(skill => skill.harnessIds))],
    };
  }

  async function bundledSkills(dir: string, depth: number): Promise<KitSkillRef[]> {
    if (inInbox(dir)) return [];
    const entries = await listEntries(dir, warnings, source);
    const skillEntry = entries.find(entry => entry.isFile()
      && (process.platform === 'win32' ? entry.name.toLowerCase() === 'skill.md' : entry.name === 'SKILL.md'));
    if (skillEntry) {
      const path = join(dir, skillEntry.name);
      const metadata = await readOptional(path, source, warnings, text => {
        try {
          return skillMetadata(text, basename(dir));
        } catch {
          warn(warnings, source, 'Invalid skill metadata. Using directory name.', path);
          return undefined;
        }
      });
      const name = metadata?.name ?? basename(dir);
      return [{
        name, source: 'bundled', summary: metadata?.description ?? '', bundledFilePath: path, ...availability(name),
      }];
    }
    const result: KitSkillRef[] = [];
    if (depth < 5) {
      for (const entry of entries.filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))) {
        result.push(...await bundledSkills(join(dir, entry.name), depth + 1));
      }
    }
    return result;
  }

  async function visit(dir: string, group: string | null) {
    if (inInbox(dir)) return;
    const entries = await listEntries(dir, warnings, source);
    if (personal && !entries.some(entry => entry.isFile() && entry.name.toLowerCase() === 'kit.md')) return;
    const docs: KitFileRef[] = [];
    const prompts: KitFileRef[] = [];
    const assets: KitFileRef[] = [];
    async function add(folder: string, name: string, list: KitFileRef[]) {
      const path = join(folder, name);
      if (personal && projectPathExcluded(personal.projects, root, path)) return;
      try {
        const stat = await fileInfo(path);
        if (personal && stat?.isFile() && stat.nlink !== 1) {
          warn(warnings, source, 'Linked kit file was skipped.', path);
          return;
        }
        if (stat?.isFile()) list.push({ name, path, sizeBytes: stat.size });
      } catch {
        warn(warnings, source, 'Kit file metadata could not be read.', path);
      }
    }
    const prompt = personal ? isKitPrompt : isPrompt;
    const document = personal ? isKitDocument : isDoc;
    for (const entry of entries.filter(entry => entry.isFile())) {
      if (prompt(entry.name)) await add(dir, entry.name, prompts);
      else if (document(entry.name)) await add(dir, entry.name, docs);
      else if (isAsset(entry.name)) await add(dir, entry.name, assets);
    }
    if (personal) {
      if (!docs.some(doc => doc.name.toLowerCase() === 'kit.md')) return;
      for (const entry of entries.filter(entry => entry.isDirectory())) {
        const folder = join(dir, entry.name);
        const nested = entry.name.toLowerCase();
        if (!['prompts', 'references'].includes(nested) || projectPathExcluded(personal.projects, root, folder)) continue;
        for (const file of await listEntries(folder, warnings, source)) {
          if (!file.isFile()) continue;
          if (nested === 'prompts' && isKitPrompt(file.name)) await add(folder, file.name, prompts);
          if (nested === 'references' && isKitReference(file.name)) await add(folder, file.name, docs);
          if (nested === 'references' && isAsset(file.name)) await add(folder, file.name, assets);
        }
      }
    }

    const hasSkills = !personal && entries.some(entry => entry.name === 'skills' && entry.isDirectory());
    if (!docs.length && !prompts.length && !hasSkills) {
      if (!group) {
        for (const entry of entries.filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))) {
          await visit(join(dir, entry.name), basename(dir));
        }
      }
      return;
    }

    const mainDocs = docs.filter(doc => pathKey(join(dir, doc.name)) === pathKey(doc.path));
    const primary = mainDocs.find(doc => doc.name === 'KIT.md') ?? mainDocs.find(doc => /^KIT\.md$/i.test(doc.name))
      ?? mainDocs.find(doc => /^README\.md$/i.test(doc.name)) ?? docs[0] ?? prompts[0];
    const primaryRaw = primary && await readOptional(primary.path, source, warnings, text => text);
    let managedMeta: ReturnType<typeof parseManagedKitMd>;
    if (personal && primary && primary.name.toLowerCase() === 'kit.md' && primaryRaw !== undefined) {
      if (primaryRaw.replace(/^\uFEFF/, '').startsWith('---')) {
        try {
          parseFrontmatter(primaryRaw);
        } catch {
          warn(warnings, source, 'Invalid KIT.md metadata. Opened read-only.', primary.path);
        }
      }
      managedMeta = parseManagedKitMd(primaryRaw);
    }
    const intro = primaryRaw !== undefined ? markdownIntro(primaryRaw) : undefined;
    const skillsDoc = mainDocs.find(doc => /^SKILLS\.md$/i.test(doc.name));
    const refs = skillsDoc && await readOptional(skillsDoc.path, source, warnings, parseKitSkills);
    const bundled: KitSkillRef[] = [];
    const bundledKeys = new Set<string>();
    if (hasSkills) {
      for (const item of await bundledSkills(join(dir, 'skills'), 0)) {
        const key = item.name.toLowerCase();
        if (bundledKeys.has(key)) continue;
        bundledKeys.add(key);
        bundled.push(item);
      }
    }
    const skills: KitSkillRef[] = [];
    const known = new Set<string>(bundledKeys);
    for (const { name, url, summary } of refs?.links ?? []) {
      const key = name.toLowerCase();
      if (known.has(key)) continue;
      known.add(key);
      skills.push({
        name, url: maskTokenText(url), summary: maskTokenText(summary), source: 'table-ref', ...availability(name),
      });
    }
    skills.push(...bundled);
    for (const name of refs?.declared ?? []) {
      const key = name.toLowerCase();
      if (known.has(key)) continue;
      known.add(key);
      skills.push({ name, source: 'library-ref', summary: '', ...availability(name) });
    }
    const name = basename(dir);
    const managedExtras = managedMeta && primaryRaw !== undefined
      ? await readManagedKitExtras(dir, managedMeta)
      : undefined;
    kits.push({
      id: personal ? 'personal:' + name : group ? group + '/' + name : name,
      group: managedMeta?.migratedCategory ? maskTokenText(managedMeta.migratedCategory) : group,
      title: managedMeta?.title || intro?.title || name,
      summary: managedMeta ? managedMeta.summary : (intro?.summary ?? ''),
      path: dir, entryPath: portablePath(primary?.path ?? dir), docs, prompts, assets, skills,
      ...(managedMeta && managedExtras ? {
        managedBy: 'skills-radar' as const,
        mode: managedMeta.mode,
        ...(managedMeta.projectRule ? { projectRule: managedMeta.projectRule } : {}),
        ...(managedMeta.mcps.length ? { mcps: resolveCollectionMcps(managedMeta.mcps, mcpServers, plugins) } : {}),
        ...(managedMeta.steps.length ? { steps: managedMeta.steps } : {}),
        ...(managedMeta.baseKitId ? { baseKitId: managedMeta.baseKitId } : {}),
        ...(managedMeta.migratedFrom ? { migratedFrom: managedMeta.migratedFrom } : {}),
        promptEntries: managedExtras.promptEntries,
        updatedBy: managedMeta.updatedBy,
        updatedAt: managedMeta.updatedAt,
      } : {}),
    });
  }

  for (const entry of await listEntries(root, warnings, source)) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const dir = join(root, entry.name);
    if (personal && (!isKitSlug(entry.name) || projectPathExcluded(personal.projects, root, dir))) continue;
    await visit(dir, null);
  }
  return { kits, warnings };
}

function isDefaultKitsDir(root: string, globalAgentsDir?: string): boolean {
  const trimmed = root.trim();
  if (!trimmed) return true;
  const key = pathKey(trimmed);
  return key === pathKey(join(homedir(), '.agents', 'kits-archive'))
    || (Boolean(globalAgentsDir) && key === pathKey(join(globalAgentsDir!, 'kits-archive')));
}

export function scanKits(root: string, catalog: SkillItem[], optional = isDefaultKitsDir(root)) {
  return scanDirectory(root, catalog, { optional, inboxes: [join(homedir(), '.agents', 'inbox')] });
}

export async function scanKitSources(
  config: LibraryConfig, catalog: SkillItem[], mcpServers: readonly McpMatrixEntry[] = [], plugins: PluginItem[] = [],
) {
  const inboxes = [join(config.paths.globalAgentsDir, 'inbox')];
  const primary = config.libraries?.find(library => library.id === 'default');
  if (primary) inboxes.push(join(primary.path, 'inbox'));
  async function source(root: string, origin: 'personal' | 'archive', optional = false) {
    try {
      const result = await scanDirectory(root, catalog, {
        personal: origin === 'personal' ? config : undefined, optional, mcpServers, plugins, inboxes,
      });
      return { kits: result.kits.map(kit => ({ ...kit, origin })), warnings: result.warnings };
    } catch {
      return { kits: [], warnings: [{ source: 'kits', message: 'Kits could not be scanned.', path: root }] };
    }
  }
  const kitsDir = config.paths.kitsDir.trim();
  const archiveOptional = isDefaultKitsDir(kitsDir, config.paths.globalAgentsDir);
  if (config.activeLibraryId) return source(kitsDir, 'archive', archiveOptional);
  const personalRoot = join(config.paths.globalAgentsDir, 'kits');
  if (kitsDir && pathKey(kitsDir) === pathKey(personalRoot)) return source(personalRoot, 'personal');
  const [personal, other] = await Promise.all([
    source(personalRoot, 'personal'),
    source(kitsDir, 'archive', archiveOptional),
  ]);
  return { kits: [...personal.kits, ...other.kits], warnings: [...personal.warnings, ...other.warnings] };
}
