import { lstat, opendir, realpath } from 'node:fs/promises';
import { join } from 'node:path';

import type { InboxInfo, RadarConfig } from '../../shared/contracts/index.js';
import { isBlockedPath, isSafeAbsolute } from '../security/pathGuard.js';
import { fileInfo, hasCode, pathKey } from '../utils/fsSafe.js';

const maxEntries = 1000;
const ignored = new Set(['desktop.ini', 'thumbs.db', 'ehthumbs.db', '__macosx']);

// Count loose files and packages once each, without indexing their names or opening their contents.
export async function inspectInbox(config: RadarConfig): Promise<InboxInfo> {
  const root = config.paths.globalAgentsDir;
  const path = join(root, 'inbox');
  const unavailable: InboxInfo = { path, status: 'unavailable', count: 0 };
  if (!isSafeAbsolute(root) || isBlockedPath(config, path)) return unavailable;
  try {
    for (const dir of [root, path]) {
      if (!(await lstat(dir)).isDirectory() || pathKey(await realpath(dir)) !== pathKey(dir)) return unavailable;
    }
    let visited = 0;
    let count = 0;
    for await (const entry of await opendir(path)) {
      if (++visited > maxEntries) return { path, status: 'ready', count, truncated: true };
      if (entry.name.startsWith('.') || ignored.has(entry.name.toLowerCase())) continue;
      if (!entry.isFile() && !entry.isDirectory()) continue;
      // On Windows, Node 20 opendir can report a junction as an ordinary directory.
      if (process.platform === 'win32') {
        const info = await fileInfo(join(path, entry.name));
        if (!info || (!info.isDirectory() && !info.isFile())) continue;
      }
      count++;
    }
    return { path, status: 'ready', count };
  } catch (error) {
    return hasCode(error, 'ENOENT') ? { path, status: 'missing', count: 0 } : unavailable;
  }
}
