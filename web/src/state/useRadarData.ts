import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { version } from '../../../package.json';
import { compatibleCatalog } from '../../../shared/catalogSchema.js';
import type {
  HarnessId, LibrariesResponse, PlaybooksResponse, ProjectsResponse, ScanSnapshot,
} from '../../../shared/contracts/index.js';
import { harnessIds, selectedEnvironment } from '../../../shared/scope.js';
import {
  ApiClientError, fetchHealth, fetchLibraries, fetchPlaybooks,
  fetchProjects, fetchScan, triggerRescan,
} from '../api/client.js';
import { useProjectRoots } from './useProjectRoots.js';
import { isDemo } from './demo.js';
import { helperSetup, missingHelpers } from '../../../shared/helperPrompt.js';

const DEFAULT_LIBRARY_ID = 'default';
const harnessKey = 'skills-radar-harnesses';
const AUTO_REFRESH_MS = 60_000;

function stored(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function persist(key: string, value: string) {
  try { localStorage.setItem(key, value); } catch { /* Window-only preferences. */ }
}

function initialSelection(): HarnessId[] | null {
  if (isDemo) return null;
  const value = stored(harnessKey);
  if (value === 'none') return [];
  if (!value || value === 'auto') return null;
  const ids = harnessIds.filter(id => value.split(',').includes(id));
  return ids.length ? ids : null;
}

type Notify = (message: string, kind?: 'info' | 'error') => void;

export function useRadarData(notify: Notify) {
  const [snapshot, setScan] = useState<ScanSnapshot | null>(null);
  const [projects, setProjects] = useState<ProjectsResponse | null>(null);
  const [playbooks, setPlaybooks] = useState<PlaybooksResponse | null>(null);
  const [catalog, setCatalog] = useState<LibrariesResponse>({ libraries: [] });
  const libraryId = DEFAULT_LIBRARY_ID;
  const [legacyServer, setLegacyServer] = useState(false);
  const [selection, setSelection] = useState(initialSelection);
  const [loading, setLoading] = useState(true);
  const [picking, setPicking] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const generation = useRef(0);
  const lastLoadedAt = useRef(0);
  const silentBusy = useRef(false);
  const load = useCallback(async (reason: 'initial' | 'rescan' | 'focus' | 'roots' = 'initial') => {
    const silent = reason === 'focus';
    const current = ++generation.current;
    const valid = () => current === generation.current;
    if (silent) silentBusy.current = true;
    else {
      setLoading(true);
      setErrors([]);
    }
    const failures: string[] = [];
    try {
      if (reason === 'rescan') await triggerRescan(DEFAULT_LIBRARY_ID).catch(() => failures.push('Пересканирование'));
      if (!valid()) return false;
      const health = await fetchHealth().catch(() => null);
      if (!valid()) return false;
      const available = await fetchLibraries().catch(error => {
        if (error instanceof ApiClientError && error.status === 404 && error.code === 'NOT_FOUND') return 'legacy' as const;
        failures.push('Список библиотек');
        return null;
      });
      if (!valid()) return false;
      const incompatible = available === 'legacy' || !compatibleCatalog(health, version);
      setLegacyServer(incompatible);
      const parts = await Promise.allSettled([
        fetchScan(DEFAULT_LIBRARY_ID),
        fetchProjects(),
        fetchPlaybooks(DEFAULT_LIBRARY_ID),
      ]);
      if (!valid()) return false;
      const [environment, folders, collections] = parts;
      // Root changes affect project IDs and hook targets together. Keep the last consistent pair on error.
      if (reason === 'roots' && (environment.status === 'rejected' || folders.status === 'rejected')) {
        failures.push('Проекты и хуки');
        return false;
      }
      if (environment.status === 'fulfilled') {
        setCatalog(!available || available === 'legacy' ? { libraries: [] }
          : incompatible || isDemo ? { libraries: available.libraries } : available);
        setScan(environment.value);
      } else failures.push('Каталог');
      if (folders.status === 'fulfilled') setProjects(folders.value);
      else failures.push('Проекты');
      if (collections.status === 'fulfilled') {
        setPlaybooks(collections.value);
      } else failures.push('Старые форматы');
      lastLoadedAt.current = Date.now();
      if (reason === 'rescan' && !incompatible && !failures.length) notify('Библиотека обновлена');
      return !failures.length;
    } finally {
      if (silent) silentBusy.current = false;
      if (valid()) {
        if (!silent) {
          setLoading(false);
          setErrors(failures);
        } else if (!failures.length) {
          setErrors([]);
        }
      }
    }
  }, [notify]);

  const rootsApi = useProjectRoots({ notify, setPicking, reload: () => load('roots') });
  const choosing = loading || picking || rootsApi.mutatingRoots;
  const stateRef = useRef({ choosing, scannedAt: snapshot?.scannedAt });
  stateRef.current = { choosing, scannedAt: snapshot?.scannedAt };

  useEffect(() => {
    void load();
    return () => {
      generation.current++;
    };
  }, [load]);

  useEffect(() => {
    function maybeSoftRefresh() {
      if (document.visibilityState !== 'visible') return;
      const { choosing: isBusy, scannedAt } = stateRef.current;
      if (isBusy || silentBusy.current) return;
      const parsed = scannedAt ? Date.parse(scannedAt) : NaN;
      const last = Math.max(Number.isFinite(parsed) ? parsed : 0, lastLoadedAt.current);
      if (last > 0 && Date.now() - last > AUTO_REFRESH_MS) {
        void load('focus');
      }
    }
    window.addEventListener('focus', maybeSoftRefresh);
    document.addEventListener('visibilitychange', maybeSoftRefresh);
    return () => {
      window.removeEventListener('focus', maybeSoftRefresh);
      document.removeEventListener('visibilitychange', maybeSoftRefresh);
    };
  }, [load]);

  function selectHarnesses(ids: HarnessId[] | null) {
    setSelection(ids);
    if (!isDemo) persist(harnessKey, ids ? ids.join(',') || 'none' : 'auto');
  }

  const { libraries } = catalog;
  const setup = useMemo(() => snapshot ? helperSetup(catalog, snapshot.skills) : undefined, [catalog, snapshot]);
  const scan = useMemo(() => {
    if (!snapshot) return null;
    const scoped = selectedEnvironment(snapshot, selection);
    const helpers = missingHelpers(snapshot.skills, catalog.bundledHelpers ?? []);
    // Keep the scanner's personal counts, CLI, project summaries and installed status unchanged.
    return helpers.length ? { ...scoped, skills: [...scoped.skills, ...helpers] } : scoped;
  }, [snapshot, selection, catalog]);

  return {
    snapshot, scan, projects, playbooks, loading, errors, libraries, libraryId,
    library: libraries.find(item => item.id === libraryId) ?? libraries[0],
    choosing, picking, setup,
    ...rootsApi,
    selection, selectHarnesses,
    rescan: () => load('rescan'), legacyServer,
  };
}

export type RadarData = ReturnType<typeof useRadarData>;
