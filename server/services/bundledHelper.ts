import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { isSafeAbsolute } from '../security/pathGuard.js';
import { maskTokenText } from '../security/redact.js';
import { pathKey } from '../utils/fsSafe.js';

// Offer a path to the agent. This grants no API read or open access to the application directory.
export async function bundledHelper(appDir?: string): Promise<string | undefined> {
  if (!appDir) return;
  const path = join(appDir, 'resources', 'skills', 'radar-library', 'SKILL.md');
  if (!isSafeAbsolute(path) || maskTokenText(path) !== path || /[\p{Cf}`]/u.test(path)) return;
  try {
    const info = await lstat(path);
    if (info.isFile() && info.nlink === 1 && pathKey(path) === pathKey(await realpath(path))) return path;
  } catch {
    // Older and reduced packages can still browse the user's library.
  }
}
