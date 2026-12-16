import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

// Render the real page and scoped snapshot with the same React instance as the test.
const { outputFiles } = await build({
  stdin: {
    contents: `
      export { SourcesPage } from './web/src/pages/SourcesPage.tsx';
      export { selectedEnvironment } from './shared/scope.ts';
    `,
    resolveDir: fileURLToPath(new URL('../', import.meta.url)),
  },
  bundle: true, write: false, platform: 'node', format: 'esm', jsx: 'automatic', loader: { '.css': 'empty' },
  plugins: [{
    name: 'external-packages',
    setup(builder) {
      builder.onResolve({ filter: /^[a-z@]/ }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
    },
  }],
});
const { SourcesPage, selectedEnvironment } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);

const snapshot = {
  harnesses: [
    { id: 'codex', status: 'installed', configPaths: ['/codex/config.toml'] },
    { id: 'antigravity', status: 'partial', configPaths: [] },
    { id: 'cursor', status: 'not-found', configPaths: [] },
  ],
  rulesAndGuides: [
    { name: 'AGENTS.md', path: '/shared/AGENTS.md' },
    { name: 'AGENTS.md', path: '/codex/AGENTS.md', harnessId: 'codex' },
    { name: 'GEMINI.md', path: '/gemini/GEMINI.md', harnessId: 'antigravity' },
  ],
  plugins: [{ harnessId: 'codex' }], mcpServers: [], warnings: [],
  skills: [{ origin: 'harness-builtin', harnessIds: ['antigravity'] }],
  hooks: [{ source: 'shared' }, { source: 'codex' }],
};

function render(selection, source = snapshot) {
  const radar = { snapshot: source, scan: selectedEnvironment(source, selection), selection, errors: [] };
  return renderToStaticMarkup(createElement(SourcesPage, { radar }));
}

const auto = render(null);
assert.match(auto, /Автовыбор · 2/);
assert.equal(auto.match(/<input [^>]*checked=/g)?.length, 2);
assert.match(auto, /<input [^>]*disabled=[^>]*>\s*<strong>Cursor<\/strong>/);
assert.doesNotMatch(auto, /Вернуть автовыбор/);
assert.ok(auto.includes('/codex/AGENTS.md') && auto.includes('/gemini/GEMINI.md'));
assert.match(auto, /Правила 3 · Системные скиллы 1 · Плагины 1 · MCP 0 · Хуки 2/);

const manual = render(['antigravity']);
assert.match(manual, /Вручную · 1/);
assert.match(manual, /Вернуть автовыбор/);
assert.ok(manual.includes('/gemini/GEMINI.md') && !manual.includes('/codex/AGENTS.md'));
assert.ok(manual.includes('/codex/config.toml'), 'A hidden agent remains available in the source picker');
assert.match(manual, /Правила 2 · Системные скиллы 1 · Плагины 0 · MCP 0 · Хуки 1/);

const none = render([]);
assert.doesNotMatch(none, /<input [^>]*checked=/);
assert.ok(none.includes('/shared/AGENTS.md'));
assert.match(none, /Правила 1 · Системные скиллы 0 · Плагины 0 · MCP 0 · Хуки 1/);
assert.match(render([], { ...snapshot, rulesAndGuides: snapshot.rulesAndGuides.slice(1) }), /скрыты фильтром/);
assert.match(render([], { ...snapshot, rulesAndGuides: [] }), /пока не найдены/);
assert.equal(render(null), auto);
console.log('Sources page checks passed');
