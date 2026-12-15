// tsc leaves output for removed modules in place. Node's test runner would discover stale tests.
import { lstat, readdir, realpath, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const output = join(root, 'dist', 'server');

async function visit(relative) {
  const dir = join(output, relative);
  if (await realpath(dir) !== dir) throw new Error('Unexpected link in compiled output');
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const child = join(relative, entry.name);
    if (entry.isDirectory()) await visit(child);
    if (!entry.isFile() || !entry.name.endsWith('.js')) continue;
    const source = join(root, child.slice(0, -3) + '.ts');
    try {
      await lstat(source);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await unlink(join(output, child));
    }
  }
}

for (const part of ['server', 'shared']) await visit(part);
