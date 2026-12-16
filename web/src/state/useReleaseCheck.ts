import { useState } from 'react';
import { version } from '../../../package.json';
import { availableUpdate, latestReleaseApi } from '../../../shared/releases.js';

type Status = 'idle' | 'checking' | 'done' | 'failed';

// Keep the last known update while the window is open. No timers or startup requests.
export function useReleaseCheck() {
  const [status, setStatus] = useState<Status>('idle');
  const [update, setUpdate] = useState<string | null>(null);

  async function check() {
    if (status === 'checking') return;
    setStatus('checking');
    try {
      const response = await fetch(latestReleaseApi, {
        credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
        cache: 'no-store', signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error('GitHub unavailable');
      setUpdate(availableUpdate(version, await response.json()));
      setStatus('done');
    } catch {
      setStatus('failed');
    }
  }

  return { status, update, check };
}
