import { dirname, join, relative, sep } from 'node:path';

import type { ScanWarning } from '../../shared/contracts/index.js';
import { canScanLibraryFile, type LibraryConfig } from '../security/libraryPaths.js';
import { allowedReference, isSafeAbsolute } from '../security/pathGuard.js';
import { fileInfo, listEntries, warn } from '../utils/fsSafe.js';

const limits = { directories: 32, files: 64 };

// Enumerate references on disk. Neither frontmatter nor links in the document decide what is listed.
export async function scenarioFiles(config: LibraryConfig, entry: string, warnings: ScanWarning[]) {
  const files: { name: string; path: string }[] = [];
  const root = join(dirname(entry), 'references');
  if (!config.security.allowedTextExtensions.includes('.md') || !canScanLibraryFile(config, root)) return files;
  const source = 'global-library';
  let directories = 0;
  let truncated = false;
  async function visit(folder: string) {
    if (++directories > limits.directories) {
      truncated = true;
      return;
    }
    for (const file of await listEntries(folder, warnings, source)) {
      if (files.length >= limits.files) {
        truncated = true;
        return;
      }
      const path = join(folder, file.name);
      if (!isSafeAbsolute(path) || !canScanLibraryFile(config, path)
        || !allowedReference(config, root, path, file.isDirectory())) continue;
      if (file.isDirectory()) {
        await visit(path);
      } else if (file.isFile()) {
        const info = await fileInfo(path).catch(() => undefined);
        if (info?.isFile() && info.nlink === 1 && info.size <= config.security.maxFileBytes) {
          files.push({ name: relative(root, path).split(sep).join('/'), path });
        }
      }
    }
  }
  await visit(root);
  if (truncated) warn(warnings, source, 'Показана только часть материалов сценария.', root);
  return files;
}
