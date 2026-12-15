import { FileText } from 'lucide-react';
import type { HarnessMcp, HarnessReport, McpMatrixEntry, NoteKey, ScanSnapshot } from '../../../shared/contracts/index.js';
import { connectionLabel } from '../../../shared/labels.js';
import { CopyButton } from './CopyButton.js';
import { OpenPathButtons } from './OpenPathButtons.js';
import '../styles/tags.css';

type Props = {
  entry: McpMatrixEntry;
  title: string;
  summary: string;
  harness: HarnessReport;
  links: { item: HarnessMcp; status: string }[];
  scan: ScanSnapshot;
  libraryId?: string;
  onOpenFile?: (path: string, title: string, noteKey?: NoteKey) => void;
};

function shortConfigName(configPath: string): string {
  const parts = configPath.split(/[\\/]/).filter(Boolean);
  return parts.slice(-2).join(' / ') || configPath;
}

function Connection({
  item, label, status, harnessName, libraryId, onOpenFile,
}: {
  item: HarnessMcp;
  label?: string;
  status: string;
  harnessName: string;
  libraryId?: string;
  onOpenFile?: Props['onOpenFile'];
}) {
  const source = item.source === 'plugin' ? 'Плагин ' + (label ?? '') : 'Конфигурация';
  const launch = item.urlHost || [item.command, ...item.argsPreview].filter(Boolean).join(' ');
  const canOpenConfig = Boolean(item.configPath);
  const configShort = item.configPath ? shortConfigName(item.configPath) : '';

  return (
    <div className="mcp-link">
      <strong>{source}</strong>
      <p>{status}{item.transport !== 'unknown' && ' · ' + item.transport}</p>
      {launch && <code className="mcp-launch">{launch}</code>}
      {item.configPath && (
        <div className="mcp-config-row">
          <span className="panel-subtitle mono" title={item.configPath}>{configShort}</span>
          {canOpenConfig && (
            <div className="badge-row">
              {onOpenFile && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => onOpenFile(item.configPath!, `${harnessName} · ${item.configPath!.split(/[\\/]/).pop() ?? 'config'}`)}
                >
                  <FileText size={13} aria-hidden="true" /> Просмотр
                </button>
              )}
              <OpenPathButtons
                path={item.configPath}
                libraryId={libraryId}
                fileLabel="Открыть конфиг"
                revealLabel="В папке"
                compact
              />
            </div>
          )}
        </div>
      )}
      {(item.envKeys.length > 0 || item.headerKeys.length > 0) && (
        <details>
          <summary>Переменные и заголовки</summary>
          {item.envKeys.length > 0 && <p>Переменные · {item.envKeys.join(', ')}</p>}
          {item.headerKeys.length > 0 && <p>Заголовки · {item.headerKeys.join(', ')}</p>}
        </details>
      )}
    </div>
  );
}

export function McpDetails({ entry, title, summary, harness, links, scan, libraryId, onOpenFile }: Props) {
  const note = scan.notes.notes[entry.noteKey];
  return (
    <>
      <div>
        <span className="mcp-caption">{harness.displayName}</span>
        <h3>{title}</h3>
        <p>{summary}</p>
        {entry.name !== title && <p>Имя в конфигурации · <code>{entry.name}</code></p>}
        <div className="mcp-actions">
          <CopyButton text={entry.name} label="Копировать имя" />
          <p>Попроси агента выполнить задачу. Если важен конкретный сервер, назови его в запросе.</p>
        </div>
      </div>
      {harness.status !== 'installed' && (
        <p>{harness.status === 'partial' ? 'Данные об агенте неполные.' : 'Агент не найден.'}</p>
      )}
      {!links.length && <div className="mcp-link">В настройках {harness.displayName} запись не найдена.</div>}
      {links.map(({ item, status }, index) => (
        <Connection
          key={index}
          item={item}
          status={status}
          label={connectionLabel(item, scan.plugins)}
          harnessName={harness.displayName}
          libraryId={libraryId}
          onOpenFile={onOpenFile}
        />
      ))}
      {(note?.comment?.trim() || note?.tags?.length) && (
        <div className="mcp-link">
          {Boolean(note?.tags?.length) && (
            <div className="prism-row-tags">
              {note!.tags!.map((tag) => <span key={tag} className="prism-tag-chip">#{tag}</span>)}
            </div>
          )}
          {note?.comment?.trim() && <p className="mcp-comment">{note.comment}</p>}
        </div>
      )}
    </>
  );
}
