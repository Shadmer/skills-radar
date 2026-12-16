import { ArrowUp, type LucideIcon } from 'lucide-react';
import { tagKey } from '../../../shared/tags.js';
import { Fragment, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import '../styles/prism.css';
import '../styles/tags.css';

export interface PrismItem {
  id: string;
  title: string;
  group?: string;
  subtitle?: string;
  tags?: string[];
  badge?: { text: string; tone?: 'warn' | 'danger' | 'info' | 'ok' };
  icon: LucideIcon;
}

interface Props<T extends PrismItem> {
  label: string;
  items: T[];
  initialId?: string;
  onPick?: (id: string) => void;
  startOpen?: boolean;
  activeTags?: string[];
  onToggleTag?: (tag: string) => void;
  children: (item: T, index: number) => ReactNode;
}

const compact = window.matchMedia('(max-width: 960px)');
function subscribe(listener: () => void) {
  compact.addEventListener('change', listener);
  return () => compact.removeEventListener('change', listener);
}

export function PrismBrowser<T extends PrismItem>({
  label, items, initialId, onPick, startOpen, activeTags, onToggleTag, children,
}: Props<T>) {
  const stacked = useSyncExternalStore(subscribe, () => compact.matches);
  const [picked, setPicked] = useState(initialId);
  const [expanded, setExpanded] = useState(Boolean(startOpen));
  const index = Math.max(0, items.findIndex(item => item.id === picked));
  const active = items[index];
  const visible = !stacked || (expanded && picked === active?.id);
  const detailId = useId();
  const detailPanel = useRef<HTMLElement>(null);
  const current = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);

  useLayoutEffect(() => {
    const row = current.current;
    if (!row) return;
    if (moveFocus.current) row.focus({ preventScroll: true });
    moveFocus.current = false;
    if (stacked && visible && detailPanel.current) {
      // Keep the command in reach without repeating the selected row above the entire card.
      detailPanel.current.scrollIntoView({ block: 'start', inline: 'nearest' });
    } else {
      row.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, [active?.id, index, stacked, visible]);

  function select(item: T) {
    setPicked(item.id);
    onPick?.(item.id);
    setExpanded(!(stacked && visible && item.id === picked));
  }

  function back() {
    setExpanded(false);
    current.current?.focus({ preventScroll: true });
    current.current?.scrollIntoView({ block: 'nearest' });
  }

  function move(event: KeyboardEvent<HTMLDivElement>, from: number) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const onRow = event.target === event.currentTarget;
    if (onRow && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      if (stacked) {
        select(items[from]);
      } else if (event.key === 'Enter') {
        detailPanel.current?.focus();
      } else {
        select(items[from]);
      }
      return;
    }
    if (!onRow && (event.key === 'Enter' || event.key === ' ')) return;
    if (!stacked && event.key === 'ArrowRight') {
      event.preventDefault();
      detailPanel.current?.focus();
      return;
    }
    const next = new Map([
      ['ArrowDown', Math.min(items.length - 1, from + 1)], ['ArrowUp', Math.max(0, from - 1)],
      ['Home', 0], ['End', items.length - 1],
    ]).get(event.key);
    if (next === undefined) return;
    event.preventDefault();
    if (next === from) return;
    moveFocus.current = true;
    setPicked(items[next].id);
    onPick?.(items[next].id);
    setExpanded(!stacked);
  }

  if (!active) return null;
  const detail = visible && (
    <section key={active.id} className="prism-detail" ref={detailPanel} id={detailId} aria-label={'Подробности · ' + active.title}
      tabIndex={stacked ? -1 : 0}>
      {stacked && <button type="button" className="btn btn-ghost btn-sm prism-back" onClick={back}>
        <ArrowUp size={15} aria-hidden="true" /> К списку
      </button>}
      {children(active, index)}
    </section>
  );
  return (
    <div className="prism-browser" onKeyDown={event => {
      if (event.key === 'Escape' && visible && !event.defaultPrevented) back();
    }}>
      <div className="prism-list" role="listbox" aria-label={label}>
        {items.map((item, i) => {
          const selected = index === i;
          const Icon = item.icon;
          const tags = item.tags?.filter(Boolean) ?? [];
          return (
            <Fragment key={item.id}>
              {item.group && item.group !== items[i - 1]?.group && (
                <div className="prism-group-title" aria-hidden="true">{item.group}</div>
              )}
              <div
                className="prism-row"
                role="option"
                aria-selected={selected}
                ref={selected ? current : undefined}
                tabIndex={selected ? 0 : -1}
                aria-current={selected && visible ? 'true' : undefined}
                aria-expanded={stacked ? selected && visible : undefined}
                aria-controls={selected && visible ? detailId : undefined}
                onClick={() => select(item)}
                onKeyDown={event => move(event, i)}
              >
                <span className="prism-label">
                  <span className="prism-row-head">
                    <strong>{item.title}</strong>
                    {item.badge && (
                      <span className={`badge badge-${item.badge.tone ?? 'warn'} prism-row-badge`}>
                        {item.badge.text}
                      </span>
                    )}
                  </span>
                  {item.subtitle && <span className="prism-row-sub">{item.subtitle}</span>}
                  {tags.length > 0 && (
                    <span className="prism-row-tags">
                      {tags.map((tag) => {
                        const isActive = activeTags?.some(active => tagKey(active) === tagKey(tag));
                        return onToggleTag ? (
                          <button
                            key={tag}
                            type="button"
                            tabIndex={selected ? 0 : -1}
                            className={'prism-tag-chip' + (isActive ? ' is-active' : '')}
                            aria-pressed={isActive}
                            onClick={(event) => {
                              event.stopPropagation();
                              onToggleTag(tag);
                            }}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
                            }}
                          >
                            #{tag}
                          </button>
                        ) : (
                          <span key={tag} className={'prism-tag-chip' + (isActive ? ' is-active' : '')}>
                            #{tag}
                          </span>
                        );
                      })}
                    </span>
                  )}
                </span>
                <span className="prism-symbol"><Icon size={22} strokeWidth={1.5} aria-hidden="true" /></span>
              </div>
              {stacked && selected && detail}
            </Fragment>
          );
        })}
      </div>
      {!stacked && detail}
    </div>
  );
}
