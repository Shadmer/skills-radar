import { isDemo } from './demo.js';
import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';
export type ViewMode = 'browse' | 'table';

const THEME_STORAGE_KEY = 'skills-radar-theme';

function readStored(key: string): string | null {
  if (isDemo && key !== THEME_STORAGE_KEY) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  if (isDemo) return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function resolveInitialTheme(): ThemeMode {
  const saved = readStored(THEME_STORAGE_KEY);
  if (saved === 'light' || saved === 'dark') return saved;
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark';
  }
  return 'light';
}

export function useTheme(): [ThemeMode, () => void] {
  const [theme, setTheme] = useState<ThemeMode>(resolveInitialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute(
      'content',
      theme === 'dark' ? '#0f2435' : '#e7f2f8',
    );
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      writeStored(THEME_STORAGE_KEY, next);
      return next;
    });
  }, []);

  return [theme, toggleTheme];
}

export function useViewMode(storageKey: string, fallback: ViewMode = 'browse'): [ViewMode, (next: ViewMode) => void] {
  const [mode, setModeState] = useState<ViewMode>(() => {
    const saved = readStored(storageKey);
    return saved === 'table' || saved === 'browse' ? saved : fallback;
  });

  const setMode = useCallback(
    (next: ViewMode) => {
      setModeState(next);
      writeStored(storageKey, next);
    },
    [storageKey],
  );

  return [mode, setMode];
}
