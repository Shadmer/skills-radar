import { realpath } from 'node:fs/promises';
import { join } from 'node:path';

import {
  kitLimits, type KitPromptEntry, type PlaybookMode,
} from '../../shared/contracts/index.js';
import { isKitPrompt } from '../security/personalKit.js';
import { maskTokenText } from '../security/redact.js';
import { parseFrontmatter } from '../utils/frontmatter.js';
import { fileInfo, pathKey, readText } from '../utils/fsSafe.js';
import { isRecord, nonEmptyString } from '../utils/values.js';

export const KIT_MANAGED_BY = 'skills-radar';
export const KIT_SCHEMA_VERSION = 1;
export const KIT_AUTO_MARKER = '<!-- skills-radar:auto -->';

const SAFE_MANAGED_PROMPT_REL = /^prompts\/(PROMPT-[a-zA-Z0-9][a-zA-Z0-9._-]{0,70}\.(?:md|txt))$/;

export interface ManagedPromptManifest {
  file: string;
  title: string;
}

export interface LegacyKitMetadata {
  updatedBy: 'user' | 'agent';
  updatedAt: string;
  migratedFrom?: string;
  migratedCategory?: string;
}

export interface ParsedManagedKit extends LegacyKitMetadata {
  title: string;
  summary: string;
  mode: PlaybookMode;
  mcps: string[];
  projectRule?: string;
  steps: string[];
  baseKitId?: string;
  prompts: ManagedPromptManifest[];
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())).map(item => item.trim());
}

function parsePromptManifest(value: unknown): ManagedPromptManifest[] {
  if (!Array.isArray(value)) return [];
  const list: ManagedPromptManifest[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!isRecord(item)) continue;
    const file = nonEmptyString(item.file);
    const title = nonEmptyString(item.title);
    if (!file || !title) continue;
    const match = SAFE_MANAGED_PROMPT_REL.exec(file);
    if (!match || !isKitPrompt(match[1])) continue;
    const key = file.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ file, title: maskTokenText(title).slice(0, kitLimits.title) });
  }
  return list.slice(0, kitLimits.prompts);
}

function extractTitleAndSummary(body: string): { title: string; summary: string } {
  const markerIndex = body.indexOf(KIT_AUTO_MARKER);
  const editable = (markerIndex >= 0 ? body.slice(0, markerIndex) : body).trim();
  const lines = editable.split(/\r?\n/);
  let title = '';
  let startIndex = 0;
  for (let i = 0; i < lines.length; i++) {
    const match = /^#[ \t]+(.+?)\s*$/.exec(lines[i].trim());
    if (match) {
      title = match[1].trim();
      startIndex = i + 1;
      break;
    }
  }
  const restLines: string[] = [];
  for (let i = startIndex; i < lines.length; i++) {
    if (markerIndex < 0 && /^##[ \t]+/.test(lines[i].trim())) break;
    restLines.push(lines[i]);
  }
  return {
    title: maskTokenText(title),
    summary: maskTokenText(restLines.join('\n').trim()).slice(0, kitLimits.summary),
  };
}

export function parseManagedKitMd(text: string): ParsedManagedKit | undefined {
  let attributes: Record<string, unknown>;
  let body: string;
  try {
    ({ attributes, body } = parseFrontmatter(text));
  } catch {
    return undefined;
  }
  if (attributes['managed-by'] !== KIT_MANAGED_BY || attributes.schema !== KIT_SCHEMA_VERSION) {
    return undefined;
  }
  const mode: PlaybookMode = attributes.mode === 'project' ? 'project' : 'chat';
  const rawRule = typeof attributes['project-rule'] === 'string' ? attributes['project-rule'].trim() : '';
  const baseKitId = nonEmptyString(attributes['base-kit']);
  const migratedFrom = nonEmptyString(attributes['migrated-from']);
  const migratedCategory = nonEmptyString(attributes['migrated-category']);
  const prompts = parsePromptManifest(attributes.prompts);
  if (attributes.prompts !== undefined
    && (!Array.isArray(attributes.prompts) || prompts.length !== attributes.prompts.length)) return undefined;
  const updatedBy = attributes['updated-by'] === 'agent' ? 'agent' : 'user';
  const updatedAt = nonEmptyString(attributes['updated-at']) ?? '';
  const { title, summary } = extractTitleAndSummary(body);
  return {
    title,
    summary,
    mode,
    mcps: stringList(attributes.mcps),
    ...(rawRule ? { projectRule: maskTokenText(rawRule).slice(0, kitLimits.projectRule) } : {}),
    steps: stringList(attributes.steps).map(step => maskTokenText(step)),
    ...(baseKitId ? { baseKitId } : {}),
    ...(migratedFrom ? { migratedFrom } : {}),
    ...(migratedCategory ? { migratedCategory } : {}),
    prompts,
    updatedBy,
    updatedAt,
  };
}

export async function readManagedKitExtras(kitDir: string, parsed: ParsedManagedKit) {
  const promptEntries: KitPromptEntry[] = [];
  for (const item of parsed.prompts) {
    const absPath = join(kitDir, item.file);
    try {
      const info = await fileInfo(absPath);
      if (!info?.isFile() || info.nlink !== 1 || pathKey(await realpath(absPath)) !== pathKey(absPath)) continue;
      const { content, sizeBytes } = await readText(absPath, kitLimits.prompt * 4);
      const placeholders = [...new Set([...content.matchAll(/\{\{\s*([^{}]+?)\s*\}\}/g)]
        .map(match => match[1].trim()).filter(Boolean))];
      promptEntries.push({
        title: item.title, file: item.file, path: absPath, sizeBytes, text: maskTokenText(content), placeholders,
      });
    } catch {
      // A missing example does not invalidate the kit.
    }
  }
  return { promptEntries };
}
