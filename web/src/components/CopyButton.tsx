import { Check, Copy } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState } from 'react';

export const CopyFeedbackContext = createContext<((message: string, kind?: 'info' | 'error') => void) | null>(null);

interface CopyButtonProps {
  text: string;
  label?: string;
  copiedLabel?: string;
  copiedNotice?: string;
  size?: 'sm' | 'md';
  variant?: 'default' | 'primary' | 'ghost';
  title?: string;
  onCopied?: () => void;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  const trigger = document.activeElement;
  const area = document.createElement('textarea');
  try {
    area.value = text;
    area.className = 'sr-only';
    area.readOnly = true;
    (trigger?.closest('dialog[open]') ?? document.body).appendChild(area);
    area.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
  }
}

export function CopyButton({
  text,
  label = 'Копировать',
  copiedLabel = 'Скопировано',
  copiedNotice,
  size = 'sm',
  variant = 'default',
  title,
  onCopied,
}: CopyButtonProps) {
  const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle');
  const notify = useContext(CopyFeedbackContext);
  const timerRef = useRef<number | null>(null);
  const attempt = useRef(0);

  useEffect(() => {
    setResult('idle');
    return () => {
      attempt.current++;
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, [text]);

  const handleClick = async () => {
    const current = ++attempt.current;
    const ok = await copyTextToClipboard(text);
    if (attempt.current !== current) return;
    setResult(ok ? 'copied' : 'failed');
    if (ok) {
      if (onCopied) onCopied();
      else notify?.(copiedNotice ?? 'Скопировано в буфер обмена');
    } else {
      notify?.('Не удалось скопировать в буфер обмена', 'error');
    }
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setResult('idle'), ok ? 1800 : 4000);
  };

  const classes = [
    'btn',
    size === 'sm' ? 'btn-sm' : '',
    result === 'failed' ? 'btn-danger' : variant === 'primary' ? 'btn-primary' : variant === 'ghost' ? 'btn-ghost' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const currentText = result === 'failed' ? 'Не скопировано' : result === 'copied' ? copiedLabel : label;

  return (
    <button type="button" className={classes} onClick={handleClick}
      title={result === 'failed' ? 'Нет доступа к буферу обмена. Нажмите, чтобы повторить.' : title ?? label}>
      {result === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      <span className="copy-btn-label">
        <span className="copy-btn-measure" aria-hidden="true">{label}</span>
        <span className="copy-btn-measure" aria-hidden="true">{copiedLabel}</span>
        <span className="copy-btn-text" aria-live="polite">{currentText}</span>
      </span>
    </button>
  );
}
