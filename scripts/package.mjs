// Build only the code reachable from each entry point. The CLI never needs the HTTP server.
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const runtime = join(root, 'dist', 'runtime');
await mkdir(runtime, { recursive: true });
if (await realpath(runtime) !== runtime) throw new Error('Unexpected output link');

const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
await build({
  absWorkingDir: root,
  entryPoints: ['dist/server/server/index.js', 'dist/server/server/cli.js'],
  outdir: runtime,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node20.12',
  charset: 'utf8',
  legalComments: 'inline',
  banner: { js: `import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);` },
  define: { 'process.env.NODE_ENV': '"production"' },
});

const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const node = process.platform === 'win32' && process.arch === 'x64' ? [process.execPath] : [];
execFileSync(python, ['-I', '-B', 'scripts/package.py', pkg.version, ...node, ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' });
