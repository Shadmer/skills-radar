// A document owns one mode. Reloading on entry and exit discards all outstanding UI state.
export const isDemo = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') === '1';

export function availableSection(name: string) {
  return !isDemo || name === 'home' || name === 'skills';
}
