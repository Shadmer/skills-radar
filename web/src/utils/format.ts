import type { DocumentRef, HarnessId, HarnessStatus, PluginGroup } from '../../../shared/contracts/index.js';
import { pluginGroupLabel } from '../../../shared/labels.js';

export { pluginGroupLabel };

export function harnessLabel(id: HarnessId): string {
  switch (id) {
    case 'antigravity':
      return 'Antigravity';
    case 'codex':
      return 'Codex';
    case 'claudeCode':
      return 'Claude Code';
    case 'cursor':
      return 'Cursor';
  }
}

export function harnessStatusLabel(status: HarnessStatus): string {
  switch (status) {
    case 'installed':
      return 'Установлен';
    case 'partial':
      return 'Частично';
    case 'not-found':
      return 'Не найден';
  }
}

export function pluginSourceLabel(harnessId: HarnessId, group: PluginGroup): string {
  const harness = harnessLabel(harnessId);
  const groupText = pluginGroupLabel(group);
  return harness.toLowerCase() === groupText.toLowerCase() ? harness : `${harness} · ${groupText}`;
}

export function formatLines(count: number) {
  const form = new Intl.PluralRules('ru').select(count);
  return count + (form === 'one' ? ' строка' : form === 'few' ? ' строки' : ' строк');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} МБ`;
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function ruleOwnerLabel(doc: DocumentRef, globalLabel = 'Общие правила'): string {
  return doc.harnessId ? harnessLabel(doc.harnessId) : globalLabel;
}
