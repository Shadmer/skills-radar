import { EyeOff, RotateCcw } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import '../styles/projects.css';

interface HiddenProjectsPopoverProps {
  paths: string[];
  busy?: boolean;
  onRestore: (path: string) => void;
  onRestoreAll?: () => void;
}

function pathLabel(fullPath: string): string {
  const parts = fullPath.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) || fullPath;
}

export function HiddenProjectsPopover({ paths, busy, onRestore, onRestoreAll }: HiddenProjectsPopoverProps) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();

  useEffect(() => {
    if (!paths.length && open) setOpen(false);
  }, [paths.length, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!anchorRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!paths.length) return null;

  return (
    <div className="hidden-projects-anchor" ref={anchorRef}>
      <button
        ref={triggerRef}
        type="button"
        className={'btn btn-sm' + (open ? ' is-filtered' : '')}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? popoverId : undefined}
        onClick={() => setOpen((prev) => !prev)}
      >
        <EyeOff size={13} aria-hidden="true" /> Скрытые ({paths.length})
      </button>
      {open && (
        <div id={popoverId} role="dialog" aria-label="Скрытые проекты" className="hidden-projects-popover">
          <div className="hidden-projects-head">Скрытые проекты ({paths.length})</div>
          <div className="hidden-projects-list">
            {paths.map((path) => (
              <div className="hidden-project-row" key={path}>
                <div className="hidden-project-info">
                  <strong>{pathLabel(path)}</strong>
                  <span className="mono source-path">{path}</span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={busy}
                  onClick={() => onRestore(path)}
                >
                  <RotateCcw size={13} aria-hidden="true" /> Вернуть
                </button>
              </div>
            ))}
          </div>
          {onRestoreAll && (
            <div className="hidden-projects-foot">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={busy}
                onClick={onRestoreAll}
              >
                <RotateCcw size={13} aria-hidden="true" /> Сбросить все скрытые
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
