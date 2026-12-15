import { Check, ChevronDown } from 'lucide-react';
import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import '../styles/select.css';

export interface SelectMenuOption {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
}

export interface SelectMenuProps {
  value: string;
  options: SelectMenuOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  id?: string;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
}

function findEnabled(options: SelectMenuOption[], start: number, step: 1 | -1): number {
  for (let i = start; i >= 0 && i < options.length; i += step) {
    if (!options[i]?.disabled) return i;
  }
  return -1;
}

export function SelectMenu({
  value,
  options,
  onChange,
  ariaLabel,
  id,
  disabled = false,
  className,
  placeholder,
}: SelectMenuProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [placement, setPlacement] = useState<{ side: 'bottom' | 'top'; align: 'start' | 'end' }>({
    side: 'bottom',
    align: 'start',
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const selectedIndex = options.findIndex(option => option.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;
  const displayLabel = selected?.label ?? placeholder ?? '';

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  useEffect(() => {
    if (disabled && open) setOpen(false);
  }, [disabled, open]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIndex]);

  function openMenu(initialIndex?: number) {
    if (disabled || !options.length) return;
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
      const estimatedWidth = Math.max(rect.width, 240);
      const align = rect.left + estimatedWidth > rightEdge - 12 && rect.right - estimatedWidth >= 12 ? 'end' : 'start';
      setPlacement({ side, align });
    }
    const candidate = initialIndex !== undefined && !options[initialIndex]?.disabled
      ? initialIndex
      : selectedIndex >= 0 && !options[selectedIndex]?.disabled
        ? selectedIndex
        : findEnabled(options, 0, 1);
    setActiveIndex(candidate);
    setOpen(true);
  }

  function selectIndex(index: number) {
    const option = options[index];
    if (!option || option.disabled) return;
    if (option.value !== value) onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    if (!open) {
      if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openMenu();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        openMenu(selectedIndex >= 0 ? selectedIndex : findEnabled(options, options.length - 1, -1));
      }
      return;
    }

    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        return;
      case 'ArrowDown': {
        event.preventDefault();
        const next = findEnabled(options, activeIndex + 1, 1);
        if (next >= 0) setActiveIndex(next);
        return;
      }
      case 'ArrowUp': {
        event.preventDefault();
        const prev = findEnabled(options, activeIndex - 1, -1);
        if (prev >= 0) setActiveIndex(prev);
        return;
      }
      case 'Home': {
        event.preventDefault();
        const first = findEnabled(options, 0, 1);
        if (first >= 0) setActiveIndex(first);
        return;
      }
      case 'End': {
        event.preventDefault();
        const last = findEnabled(options, options.length - 1, -1);
        if (last >= 0) setActiveIndex(last);
        return;
      }
      case 'Enter':
      case ' ':
        event.preventDefault();
        if (activeIndex >= 0) selectIndex(activeIndex);
        return;
      case 'Tab':
        setOpen(false);
        return;
    }
  }

  const activeOptionId = open && activeIndex >= 0 ? `${listId}-opt-${activeIndex}` : undefined;
  const wrapperClass = ['select-menu', open ? 'is-open' : '', className ?? ''].filter(Boolean).join(' ');

  return (
    <div
      ref={rootRef}
      className={wrapperClass}
      onBlur={event => {
        if (open && !rootRef.current?.contains(event.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        className="select-trigger"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={activeOptionId}
        onClick={event => {
          event.stopPropagation();
          if (open) setOpen(false);
          else openMenu();
        }}
        onKeyDown={handleKeyDown}
      >
        <span className={'select-value' + (!selected && placeholder ? ' is-placeholder' : '')}>{displayLabel}</span>
        <ChevronDown size={15} className="select-chevron" aria-hidden="true" />
      </button>

      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          className="select-menu-list"
          data-side={placement.side}
          data-align={placement.align}
          onMouseDown={event => event.preventDefault()}
        >
          {options.map((option, index) => {
            const prevGroup = index > 0 ? options[index - 1]?.group : undefined;
            const showGroup = Boolean(option.group) && option.group !== prevGroup;
            const isSelected = option.value === value;
            const isActive = index === activeIndex;
            const itemClass = [
              'select-option',
              isActive ? 'is-active' : '',
              option.disabled ? 'is-disabled' : '',
            ].filter(Boolean).join(' ');
            return (
              <Fragment key={`${option.group ?? ''}:${option.value}:${index}`}>
                {showGroup && (
                  <li role="presentation" className="select-group-label">{option.group}</li>
                )}
                <li
                  id={`${listId}-opt-${index}`}
                  role="option"
                  data-index={index}
                  aria-selected={isSelected}
                  aria-disabled={option.disabled || undefined}
                  className={itemClass}
                  onMouseEnter={() => { if (!option.disabled) setActiveIndex(index); }}
                  onClick={event => {
                    event.preventDefault();
                    event.stopPropagation();
                    selectIndex(index);
                  }}
                >
                  <span className="select-option-label">{option.label}</span>
                  {isSelected && <Check size={14} className="select-check" aria-hidden="true" />}
                </li>
              </Fragment>
            );
          })}
        </ul>
      )}
    </div>
  );
}
