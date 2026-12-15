import { useRef, useState, type KeyboardEvent } from 'react';
import { ArrowLeft, Check, CircleHelp, Layers, Minus, Pause, StickyNote } from 'lucide-react';
import { combineStates, connectionState } from '../../../shared/availability.js';
import type { HarnessId, HarnessMcp, NoteKey, ScanSnapshot } from '../../../shared/contracts/index.js';
import { mcpPreview } from '../../../shared/labels.js';
import { matches, matchesMcp } from '../../../shared/search.js';
import { harnessLabel } from '../utils/format.js';
import { McpDetails } from './McpDetails.js';
import '../styles/spectrum.css';

type Props = {
  scan: ScanSnapshot;
  query: string;
  libraryId?: string;
  onOpenFile?: (path: string, title: string, noteKey?: NoteKey) => void;
  onClearQuery?: () => void;
};

const indicators = {
  found: { icon: Check, text: 'Настроен', tone: 'enabled' },
  disabled: { icon: Pause, text: 'Отключён', tone: 'disabled' },
  missing: { icon: Minus, text: 'Нет записи', tone: 'absent' },
  unknown: { icon: CircleHelp, text: 'Статус неясен', tone: 'unspecified' },
  ambiguous: { icon: Layers, text: 'Несколько источников', tone: 'mixed' },
};

function matrix(scan: ScanSnapshot, query: string) {
  return scan.mcpServers.flatMap((entry) => {
    const note = scan.notes.notes[entry.noteKey];
    const { title, summary, sources } = mcpPreview(entry, scan.plugins);
    const fields = (c: HarnessMcp) => [harnessLabel(c.harnessId), c.pluginName, c.transport, c.urlHost, c.command];
    if (!matchesMcp(query, entry.name, title, summary, ...sources,
      note?.comment, ...note?.tags ?? [],
      ...entry.connections.flatMap(fields))) return [];

    const cells = scan.harnesses.map((harness) => {
      const links = entry.connections.filter((c) => c.harnessId === harness.id)
        .map((item) => ({ item, state: connectionState(scan.plugins, item) }));
      return { harness, links, state: combineStates(links.map((link) => link.state)) };
    });
    const first = entry.connections.find((c) => matches(query, ...fields(c))) ?? entry.connections[0];
    return [{ entry, title, summary, note, cells, preferred: first.harnessId }];
  });
}

function Aurora() {
  return (
    <svg className="mcp-wave" aria-hidden="true" viewBox="0 0 320 100" fill="none">
      {Array.from({ length: 14 }, (_, i) => (
        <path key={i} d={`M0 ${94 - i * 2}C67 ${80 + i} ${54 + i * 2} ${-38 + i * 7} 168 ${19 + i * 4}S290 ${61 + i * 2} 320 ${21 + i * 4}`} />
      ))}
    </svg>
  );
}

type Selection = { key: NoteKey; id: HarnessId };

export function McpMatrixTable(props: Props) {
  return <McpBoard key={props.query} {...props} />;
}

function McpBoard({ scan, query, libraryId, onOpenFile, onClearQuery }: Props) {
  const [picked, setPicked] = useState<Selection | null>(null);
  const [expanded, setExpanded] = useState(false);
  const current = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const inspector = useRef<HTMLDivElement>(null);
  const rows = matrix(scan, query);
  if (!rows.length) {
    return (
      <div className="panel empty-state" role="status">
        <p className="empty-state-title">
          {query ? 'Нет MCP-серверов по этому запросу.' : 'У выбранных агентов не найдено настроек MCP.'}
        </p>
        {query && onClearQuery && (
          <button type="button" className="btn btn-sm" onClick={onClearQuery}>Сбросить поиск</button>
        )}
      </div>
    );
  }

  const row = rows.find((r) => r.entry.noteKey === picked?.key) ?? rows[0];
  const cell = row.cells.find((c) => c.harness.id === picked?.id)
    ?? row.cells.find((c) => c.harness.id === row.preferred) ?? row.cells[0];
  const hasMixed = rows.some((r) => r.cells.some((c) => c.state === 'ambiguous'));

  function choose(key: NoteKey, id: HarnessId, open: boolean, focusInspector = false) {
    setPicked({ key, id });
    setExpanded(open);
    requestAnimationFrame(() => {
      if (open && back.current?.offsetWidth) {
        back.current.focus();
      } else if (open && focusInspector) {
        inspector.current?.focus();
      } else {
        current.current?.focus();
      }
    });
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, y: number, x: number) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (rows[y] && scan.harnesses[x]) choose(rows[y].entry.noteKey, scan.harnesses[x].id, true, true);
      return;
    }
    switch (event.key) {
      case 'ArrowDown': y++; break;
      case 'ArrowUp': y--; break;
      case 'ArrowLeft': x--; break;
      case 'ArrowRight': x++; break;
      case 'Home': x = 0; break;
      case 'End': x = scan.harnesses.length - 1; break;
      default: return;
    }
    event.preventDefault();
    if (rows[y] && scan.harnesses[x]) choose(rows[y].entry.noteKey, scan.harnesses[x].id, false);
  }

  const close = () => choose(row.entry.noteKey, cell.harness.id, false);
  return (
    <section className="mcp-shell" data-system="prism" data-skin="frost" data-expanded={expanded}
      aria-label="Подключения MCP">
      <header className="mcp-heading">
        <Aurora />
        <h2>Подключения · {rows.length}</h2>
        <p>По настройкам агентов. Связь с серверами не проверялась.</p>
        <div className="mcp-legend-bar">
          <div className="mcp-legend">
            {Object.values(indicators).map(({ icon: Icon, text, tone }) =>
              (tone !== 'mixed' || hasMixed) && (
                <span key={tone} data-state={tone}>
                  <Icon size={16} aria-hidden="true" />{text}
                </span>
              ))}
          </div>
        </div>
      </header>
      <div className="mcp-board">
        <div className="mcp-scroll">
          <table className="mcp-map" aria-label="Настройки серверов у агентов">
            <caption className="sr-only">Стрелки перемещают выбор. Enter открывает сведения, Escape возвращает к матрице.</caption>
            <thead>
              <tr>
                <th scope="col">Сервер</th>
                {scan.harnesses.map((h) => (
                  <th scope="col" key={h.id} data-axis={h.id === cell.harness.id}>{h.displayName}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, y) => (
                <tr key={r.entry.noteKey} data-picked={r === row}>
                  <th scope="row">
                    <button className="mcp-name" type="button" tabIndex={-1}
                      aria-label={r.title + (r.note ? ' · Есть заметка' : '')}
                      onClick={() => choose(r.entry.noteKey, r.preferred, true)}>
                      {r.title}
                      {r.note && <StickyNote size={14} aria-hidden="true" />}
                    </button>
                  </th>
                  {r.cells.map((c, x) => {
                    const { text, icon: Icon, tone } = indicators[c.state];
                    const label = [r.title, c.harness.displayName, text].join(' · ')
                      + (c.links.length > 1 ? ' · Записей ' + c.links.length : '');
                    return (
                      <td key={c.harness.id} data-axis={c.harness === cell.harness}>
                        <button className="mcp-cell" data-state={tone} type="button" title={label}
                          aria-label={label} aria-current={c === cell} tabIndex={c === cell ? 0 : -1}
                          ref={c === cell ? current : undefined} onKeyDown={(event) => navigate(event, y, x)}
                          onClick={() => choose(r.entry.noteKey, c.harness.id, true)}>
                          <Icon size={18} aria-hidden="true" />
                          {c.links.length > 1 && <span>×{c.links.length}</span>}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mcp-inspector" ref={inspector} tabIndex={-1}
          key={row.entry.noteKey + ':' + cell.harness.id}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              close();
            }
          }}>
          <button type="button" ref={back} className="mcp-back" onClick={close}>
            <ArrowLeft size={16} aria-hidden="true" /> К матрице
          </button>
          <McpDetails
            entry={row.entry}
            title={row.title}
            summary={row.summary}
            harness={cell.harness}
            links={cell.links.map(({ item, state }) => ({ item, status: indicators[state].text }))}
            scan={scan}
            libraryId={libraryId}
            onOpenFile={onOpenFile}
          />
        </div>
      </div>
    </section>
  );
}
