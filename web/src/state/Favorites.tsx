import { isDemo } from './demo.js';
import { Star } from 'lucide-react';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { SkillItem } from '../../../shared/contracts/index.js';
import { migrateFavorites, parseFavorites } from '../../../shared/library.js';
import { CopyFeedbackContext } from '../components/CopyButton.js';

const storageKey = 'skills-radar-favorites-v1';

function read() {
  if (isDemo) return [];
  try { return parseFavorites(localStorage.getItem(storageKey)); } catch { return []; }
}

const FavoritesContext = createContext<{ keys: string[]; toggle: (key: string) => void } | null>(null);

export function FavoritesProvider({ children, skills }: { children: ReactNode; skills?: SkillItem[] }) {
  const [saved, setKeys] = useState(read);
  // Resolve old stars on each scan. Persist them only when the user changes a star.
  const keys = useMemo(() => skills ? migrateFavorites(saved, skills) : saved, [saved, skills]);
  const latest = useRef(keys);
  latest.current = keys;
  const notify = useContext(CopyFeedbackContext);
  useEffect(() => {
    if (isDemo) return;
    function refresh(event: StorageEvent) {
      if (event.key !== storageKey && event.key !== null) return;
      latest.current = read();
      setKeys(latest.current);
    }
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  function toggle(key: string) {
    const wasSaved = latest.current.includes(key);
    const next = wasSaved ? latest.current.filter(id => id !== key) : [key, ...latest.current];
    setKeys(next);
    latest.current = next;
    try {
      if (!isDemo) localStorage.setItem(storageKey, JSON.stringify(next));
      notify?.(wasSaved ? 'Убрано из избранного' : 'Добавлено на главную');
    } catch {
      notify?.('Избранное доступно до перезагрузки. Браузер не сохранил выбор.', 'error');
    }
  }

  return <FavoritesContext.Provider value={{ keys, toggle }}>{children}</FavoritesContext.Provider>;
}

export function useFavorites() {
  const value = useContext(FavoritesContext);
  if (!value) throw new Error('FavoritesProvider is missing');
  return value;
}

export function FavoriteButton({ id, title }: { id: string; title: string }) {
  const { keys, toggle } = useFavorites();
  const active = keys.includes(id);
  const action = active ? 'Убрать из избранного' : 'В избранное';
  return (
    <button type="button" className="btn btn-icon favorite-star" aria-pressed={active}
      aria-label={action + ' · ' + title} title={action} onClick={() => toggle(id)}>
      <Star size={18} fill={active ? 'currentColor' : 'none'} aria-hidden="true" />
    </button>
  );
}
