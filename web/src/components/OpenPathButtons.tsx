import { ExternalLink, FolderOpen } from 'lucide-react';
import { useContext, useState } from 'react';
import { isDemo } from '../state/demo.js';
import { openSystemPath } from '../api/client.js';
import { CopyFeedbackContext } from './CopyButton.js';

const SAFE_OPEN_EXTENSIONS = new Set([
  '.md', '.txt', '.json', '.toml', '.yaml', '.yml',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.pdf',
]);

export function canOpenSystemFile(target?: string | null): boolean {
  if (!target) return false;
  const name = target.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  const dot = name.lastIndexOf('.');
  return dot > 0 && SAFE_OPEN_EXTENSIONS.has(name.slice(dot));
}

export interface OpenPathButtonsProps {
  path?: string | null;
  filePath?: string | null;
  dirPath?: string | null;
  libraryId?: string;
  compact?: boolean;
  showReveal?: boolean;
  fileLabel?: string;
  revealLabel?: string;
  onNotify?: (msg: string, kind?: 'info' | 'error') => void;
}

export function OpenPathButtons({
  path, filePath, dirPath, libraryId, compact = false, showReveal = true,
  fileLabel, revealLabel, onNotify,
}: OpenPathButtonsProps) {
  const [busy, setBusy] = useState<'file' | 'reveal' | null>(null);
  const contextNotify = useContext(CopyFeedbackContext);
  const notify = onNotify ?? contextNotify;

  const candidateFile = filePath ?? (canOpenSystemFile(path) ? path : null);
  const openTarget = candidateFile && canOpenSystemFile(candidateFile) ? candidateFile : null;
  const revealTarget = showReveal ? (dirPath ?? filePath ?? path ?? null) : null;

  if (isDemo || (!openTarget && !revealTarget)) return null;

  async function trigger(target: string, mode: 'file' | 'reveal') {
    if (busy) return;
    setBusy(mode);
    try {
      await openSystemPath({ path: target, mode, libraryId });
    } catch (error) {
      notify?.(error instanceof Error ? error.message : 'Не удалось открыть путь в системе.', 'error');
    } finally {
      setBusy(null);
    }
  }

  const buttonClass = compact ? 'btn btn-sm btn-ghost' : 'btn btn-sm';

  return (
    <>
      {openTarget && (
        <button
          type="button"
          className={buttonClass}
          disabled={busy !== null}
          title={`Открыть файл в системе · ${openTarget}`}
          onClick={() => void trigger(openTarget, 'file')}
        >
          <ExternalLink size={13} aria-hidden="true" />
          <span>{fileLabel ?? (compact ? 'Открыть' : 'Открыть файл')}</span>
        </button>
      )}
      {revealTarget && (
        <button
          type="button"
          className={buttonClass}
          disabled={busy !== null}
          title={`Показать в папке · ${revealTarget}`}
          onClick={() => void trigger(revealTarget, 'reveal')}
        >
          <FolderOpen size={13} aria-hidden="true" />
          <span>{revealLabel ?? 'В папке'}</span>
        </button>
      )}
    </>
  );
}
