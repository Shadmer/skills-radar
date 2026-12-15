export function createRefreshCache<T>(ttlMs: number, load: () => Promise<T>) {
  let cached: { value: T; expiresAt: number } | undefined;
  let pending: Promise<T> | undefined;
  let version = 0;

  const get = (refresh = false): Promise<T> => {
    if (pending && !refresh) return pending;
    if (!refresh && cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.value);
    const current = ++version;
    const active = load().then(value => {
      if (version === current) cached = { value, expiresAt: Date.now() + ttlMs };
      return value;
    }).finally(() => {
      if (pending === active) pending = undefined;
    });
    pending = active;
    return active;
  };

  get.clear = () => {
    version++;
    cached = undefined;
    pending = undefined;
  };

  return get;
}
