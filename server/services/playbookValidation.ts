import { playbookLimits as limits } from '../../shared/contracts/index.js';
import type { PlaybookItem, ProjectBinding } from '../../shared/contracts/index.js';
import { ApiError } from '../http/errors.js';
import { isRecord, type JsonRecord } from '../utils/values.js';

function invalid(message = 'Проверьте поля сценария или привязки.'): never {
  throw new ApiError('VALIDATION_ERROR', message);
}

function object(value: unknown): JsonRecord {
  if (!isRecord(value)) invalid();
  return value;
}

function field(value: unknown, max: number, optional = false, multiline = false): string {
  if (typeof value !== 'string' || value.length > max || (!optional && !value.trim())
    || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)
    || (!multiline && /[\r\n\t]/.test(value))) invalid();
  return multiline ? value : value.trim();
}

function id(value: unknown) {
  const result = field(value, 4096);
  if (result !== value) invalid();
  return result;
}

export function parsePrompts(value: unknown) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > limits.prompts) invalid();
  return value.map(entry => {
    const item = object(entry);
    return { title: field(item.title, limits.title), text: field(item.text, limits.prompt, false, true) };
  });
}

export function isPlaybook(value: unknown): value is PlaybookItem {
  if (!isRecord(value)) return false;
  const hasString = (key: string) => typeof value[key] === 'string';
  const hasStrings = (key: string) => Array.isArray(value[key]) && value[key].every(item => typeof item === 'string');
  if (value.radarPrompts !== undefined) {
    try { parsePrompts(value.radarPrompts); } catch { return false; }
  }
  return ['id', 'title', 'category', 'summary', 'promptTemplate', 'updatedAt'].every(hasString)
    && ['skills', 'mcps', 'steps'].every(hasStrings)
    && ['plugins', 'harnesses', 'tags'].every(key => value[key] === undefined || hasStrings(key))
    && (value.mode === undefined || value.mode === 'chat' || value.mode === 'project')
    && (value.projectRule === undefined || hasString('projectRule'))
    && (value.radarKitId === undefined || hasString('radarKitId'))
    && (value.updatedBy === 'user' || value.updatedBy === 'agent');
}

function parseBinding(value: unknown): ProjectBinding {
  const item = object(value);
  const { kind } = item;
  if (kind !== 'kit' && kind !== 'skill' && kind !== 'playbook') invalid();
  return {
    id: id(item.id),
    projectId: id(item.projectId), kind, targetId: id(item.targetId),
    condition: field(item.condition, limits.condition), instructions: field(item.instructions, limits.instructions, true, true),
  };
}

export function parseBindings(value: unknown): ProjectBinding[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) invalid();
  const ids = new Set<string>();
  const targets = new Set<string>();
  return value.map(entry => {
    const binding = parseBinding(entry);
    const target = JSON.stringify([binding.projectId, binding.kind, binding.targetId]);
    if (!binding.id || ids.has(binding.id) || targets.has(target)) invalid('Повторяющиеся привязки в playbooks.json.');
    ids.add(binding.id);
    targets.add(target);
    return binding;
  });
}
