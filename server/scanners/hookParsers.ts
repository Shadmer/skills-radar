import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, isAbsolute, resolve } from 'node:path';

import type { HarnessId, HookItem, HookScope, NoteKey } from '../../shared/contracts/index.js';
import { maskTokenText, type Redactor } from '../security/redact.js';
import { isRecord, nonEmptyString } from '../utils/values.js';

export interface HookParseMeta {
  source: HarnessId;
  scope: Extract<HookScope, 'global' | 'project'>;
  configPath: string;
  projectId?: string;
  noteScope?: string;
  projectName?: string;
  redactor: Redactor;
}

const KNOWN_EVENTS = new Set([
  'SessionStart', 'SessionEnd', 'PreToolUse', 'PostToolUse', 'PreInvocation', 'PostInvocation',
  'UserPromptSubmit', 'PermissionRequest', 'Notification', 'SubagentStop', 'Stop', 'PreCompact',
]);

function shortHash(parts: readonly string[]): string {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 10);
}

function safeAtom(value: string, fallback = 'hook'): string {
  const clean = value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
  return clean || fallback;
}

export function makeHookNoteKey(source: string, scope: string, name: string, salt: readonly string[]): NoteKey {
  const hash = shortHash([source, scope, name, ...salt]);
  return `hook:${safeAtom(source)}/${safeAtom(scope)}/${safeAtom(name)}-${hash}` as NoteKey;
}

function redactCommand(command: string, redactor: Redactor): string {
  const singleLine = command.replace(/[\r\n]+/g, ' ').trim();
  return redactor.redactText(singleLine, '.sh').content;
}

function parseTimeout(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

export function extractCommandScriptCandidate(rawCommand: string, configPath: string): string | null {
  const tokens = rawCommand.match(/"([^"]+)"|'([^']+)'|(\S+)/g) ?? [];
  const baseDir = dirname(configPath);
  for (const raw of tokens) {
    const token = raw.replace(/^['"]|['"]$/g, '');
    if (!/\.(?:mjs|cjs|js|ts|ps1|sh|py|cmd|bat)$/i.test(token)) continue;
    if (token.startsWith('~/') || token.startsWith('~\\')) {
      return resolve(homedir(), token.slice(2));
    }
    if (isAbsolute(token)) return resolve(token);
    if (token.startsWith('./') || token.startsWith('.\\') || token.includes('/') || token.includes('\\')) {
      return resolve(baseDir, token);
    }
  }
  return null;
}

function pushHandler(
  out: HookItem[],
  meta: HookParseMeta,
  name: string,
  event: string,
  matcher: string | null,
  handler: Record<string, unknown>,
  enabled: boolean | null,
  index: number,
) {
  const rawCommand = nonEmptyString(handler.command);
  if (!rawCommand) return;
  const command = redactCommand(rawCommand, meta.redactor);
  const timeoutSec = parseTimeout(handler.timeout);
  const handlerEnabled = typeof handler.enabled === 'boolean' ? handler.enabled : enabled;
  const scopeTag = meta.noteScope ?? meta.projectId ?? meta.scope;
  const salt = [meta.configPath, event, matcher ?? '', String(index), rawCommand];
  const noteKey = makeHookNoteKey(meta.source, scopeTag, name, salt);
  out.push({
    id: noteKey,
    noteKey,
    name: maskTokenText(name).slice(0, 120),
    source: meta.source,
    scope: meta.scope,
    event: maskTokenText(event).slice(0, 80),
    matcher: matcher ? maskTokenText(matcher).slice(0, 160) : null,
    command: command.slice(0, 400),
    timeoutSec,
    isEnabled: handlerEnabled,
    configPath: meta.configPath,
    scriptPath: extractCommandScriptCandidate(command, meta.configPath),
    ...(meta.projectId ? { projectId: meta.projectId } : {}),
    ...(meta.projectName ? { projectName: meta.projectName } : {}),
  });
}

function parseEventEntries(
  out: HookItem[],
  meta: HookParseMeta,
  name: string,
  event: string,
  entries: unknown,
  enabled: boolean | null,
) {
  if (!Array.isArray(entries)) return;
  let counter = 0;
  for (const entry of entries) {
    if (!isRecord(entry)) continue;
    const matcher = nonEmptyString(entry.matcher) ?? null;
    if (Array.isArray(entry.hooks)) {
      for (const nested of entry.hooks) {
        if (!isRecord(nested)) continue;
        pushHandler(out, meta, name, event, matcher, nested, enabled, counter++);
      }
      continue;
    }
    pushHandler(out, meta, name, event, matcher, entry, enabled, counter++);
  }
}

export function parseAntigravityHooks(data: unknown, meta: HookParseMeta): HookItem[] {
  if (!isRecord(data)) return [];
  const out: HookItem[] = [];
  for (const [hookName, spec] of Object.entries(data)) {
    if (!isRecord(spec)) continue;
    const enabled = typeof spec.enabled === 'boolean' ? spec.enabled : true;
    for (const [key, value] of Object.entries(spec)) {
      if (key === 'enabled' || !Array.isArray(value)) continue;
      parseEventEntries(out, meta, hookName, key, value, enabled);
    }
  }
  return out;
}

export function parseClaudeCodexHooks(data: unknown, meta: HookParseMeta): HookItem[] {
  if (!isRecord(data)) return [];
  const root = isRecord(data.hooks) ? data.hooks : data;
  const out: HookItem[] = [];
  for (const [event, entries] of Object.entries(root)) {
    if (!Array.isArray(entries)) continue;
    if (!isRecord(data.hooks) && !KNOWN_EVENTS.has(event)) continue;
    const label = `${event}`;
    parseEventEntries(out, meta, label, event, entries, true);
  }
  return out;
}

export function parseCursorHooks(data: unknown, meta: HookParseMeta): HookItem[] {
  if (!isRecord(data) || !isRecord(data.hooks)) return [];
  const out: HookItem[] = [];
  for (const [event, entries] of Object.entries(data.hooks)) {
    if (!Array.isArray(entries)) continue;
    parseEventEntries(out, meta, event, event, entries, true);
  }
  return out;
}
