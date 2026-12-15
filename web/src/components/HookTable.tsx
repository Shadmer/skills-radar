import { FileText } from 'lucide-react';
import type { RefObject } from 'react';
import type { HookItem, NoteEntry, NoteKey } from '../../../shared/contracts/index.js';
import { hookLocation, hookSourceLabel } from '../utils/hooksFilter.js';
import { Badge } from './StatusBadge.js';

interface HookTableProps {
  hooks: HookItem[];
  notes: Record<string, NoteEntry>;
  scrollRef?: RefObject<HTMLDivElement | null>;
  onOpenFile: (path: string, title: string, noteKey?: NoteKey) => void;
}

export function HookTable({ hooks, notes, scrollRef, onOpenFile }: HookTableProps) {
  return (
    <div className="table-wrap library-table-scroll" ref={scrollRef}>
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Хук</th>
            <th scope="col">Источник</th>
            <th scope="col">Область</th>
            <th scope="col">Событие</th>
            <th scope="col">Команда</th>
            <th scope="col">Статус</th>
            <th scope="col">Действия</th>
          </tr>
        </thead>
        <tbody>
          {hooks.map((hook) => {
            const note = notes[hook.noteKey];
            const title = hook.name;
            return (
              <tr key={hook.id}>
                <td>
                  <strong>{title}</strong>
                  {note?.comment && <div className="panel-subtitle">{note.comment}</div>}
                  {hook.matcher && <div className="panel-subtitle mono">matcher: {hook.matcher}</div>}
                </td>
                <td>{hookSourceLabel(hook.source)}</td>
                <td>
                  {hookLocation(hook)}
                </td>
                <td className="mono">{hook.event}</td>
                <td><code className="hook-table-cmd" title={hook.command}>{hook.command}</code></td>
                <td>
                  {hook.scope === 'shared-script' ? (
                    <Badge tone="info">Скрипт</Badge>
                  ) : hook.isEnabled === false ? (
                    <Badge tone="warn">Выключен</Badge>
                  ) : (
                    <Badge tone="ok">Включён</Badge>
                  )}
                </td>
                <td>
                  <div className="badge-row">
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => onOpenFile(hook.configPath, `${title} · конфиг`, hook.noteKey)}
                    >
                      <FileText size={13} aria-hidden="true" /> Файл
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
