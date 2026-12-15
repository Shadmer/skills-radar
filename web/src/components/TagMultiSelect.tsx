import { Check, ChevronDown, Tag, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { tagKey } from '../../../shared/tags.js';
import '../styles/select.css';
import '../styles/tags.css';

export interface TagMultiSelectProps {
  options: string[];
  selected: string[];
  onChange: (next: string[]) => void;
  ariaLabel?: string;
  emptyHint?: string;
  disabled?: boolean;
  className?: string;
}

export function TagMultiSelect({
  options,
  selected,
  onChange,
  ariaLabel = 'Фильтр по тегам',
  emptyHint = 'В библиотеке пока нет тегов.',
  disabled = false,
  className,
}: TagMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [placement, setPlacement] = useState<{ side: 'bottom' | 'top'; align: 'start' | 'end' }>({
    side: 'bottom',
    align: 'start',
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const allTags = [...new Set([...selected, ...options])].sort((a, b) => a.localeCompare(b, 'ru'));
  const searchable = allTags.length > 10;
  const term = searchable ? tagKey(query).replace(/^#/, '') : '';
  const visible = term ? allTags.filter(tag => tagKey(tag).includes(term)) : allTags;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [open]);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  function openMenu() {
    if (disabled) return;
    const trigger = triggerRef.current;
    if (trigger) {
      const rect = trigger.getBoundingClientRect();
      const bounds = trigger.closest('dialog, .main-content')?.getBoundingClientRect();
      const topEdge = bounds ? Math.max(0, bounds.top) : 0;
      const bottomEdge = bounds ? Math.min(window.innerHeight, bounds.bottom) : window.innerHeight;
      const rightEdge = bounds ? Math.min(window.innerWidth, bounds.right) : window.innerWidth;
      const spaceBelow = bottomEdge - rect.bottom;
      const spaceAbove = rect.top - topEdge;
      const side = spaceBelow < 220 && spaceAbove > spaceBelow ? 'top' : 'bottom';
      const estimatedWidth = Math.max(rect.width, Math.min(290, window.innerWidth - 48));
      const align = rect.left + estimatedWidth > rightEdge - 12 && rect.right - estimatedWidth >= 12 ? 'end' : 'start';
      setPlacement({ side, align });
    }
    setQuery('');
    setOpen(true);
  }

  function toggleTag(tag: string) {
    if (selected.includes(tag)) onChange(selected.filter((item) => item !== tag));
    else onChange([...selected, tag]);
  }

  const label = selected.length > 0 ? `Теги (${selected.length})` : 'Теги';
  const wrapperClass = ['select-menu', open ? 'is-open' : '', className ?? ''].filter(Boolean).join(' ');
  const triggerClass = ['select-trigger', 'tag-select-trigger', selected.length > 0 ? 'is-filtered' : ''].filter(Boolean).join(' ');

  return (
    <div
      ref={rootRef}
      className={wrapperClass}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          triggerRef.current?.focus({ preventScroll: true });
        }
      }}
      onBlur={(event) => {
        if (open && !rootRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={triggerClass}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={(event) => {
          event.stopPropagation();
          if (open) setOpen(false);
          else openMenu();
        }}
      >
        <Tag size={14} aria-hidden="true" />
        <span className="select-value">{label}</span>
        <ChevronDown size={15} className="select-chevron" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={ariaLabel}
          className="tag-select-popover"
          data-side={placement.side}
          data-align={placement.align}
        >
          {searchable && (
            <input
              type="search"
              className="tag-select-search"
              aria-label="Найти тег"
              placeholder="Найти тег"
              value={query}
              onChange={event => setQuery(event.target.value)}
            />
          )}
          {allTags.length > 1 && <p className="tag-select-empty">Фильтр по всем выбранным тегам</p>}
          {visible.length > 0 ? (
            <div className="tag-select-list">
              {visible.map((tag) => {
                const checked = selected.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    className={'tag-select-option' + (checked ? ' is-selected' : '')}
                    onClick={() => toggleTag(tag)}
                  >
                    <span className="tag-select-box" aria-hidden="true">
                      {checked && <Check size={12} strokeWidth={2.5} />}
                    </span>
                    <span className="tag-select-label">#{tag}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="tag-select-empty">{term ? 'Тег не найден' : emptyHint}</p>
          )}
          {selected.length > 0 && (
            <div className="tag-select-footer">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => onChange([])}
              >
                Сбросить теги
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ActiveTagChips({ tags, onRemove }: { tags: string[]; onRemove: (tag: string) => void }) {
  if (!tags.length) return null;
  return (
    <div className="active-tag-chips" role="group" aria-label="Выбранные теги">
      {tags.map((tag) => (
        <button
          key={tag}
          type="button"
          className="active-tag-chip"
          aria-label={`Убрать тег #${tag}`}
          onClick={() => onRemove(tag)}
        >
          <span>#{tag}</span>
          <X size={12} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}
