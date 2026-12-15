import assert from 'node:assert/strict';
import { link, readFile, readdir, symlink } from 'node:fs/promises';
import test from 'node:test';

import { createRedactor } from '../security/redact.js';
import { createNotesService } from '../services/notesService.js';
import { getPlaybooks } from '../services/playbooksService.js';
import { createScanService } from '../services/scanService.js';
import { makeFixture } from './fixtures.js';

test('catalog reads leave a fresh library empty and expose no write methods', async t => {
  const { config } = await makeFixture(t);
  const service = createNotesService(config);
  const scan = createScanService(config, createRedactor(config.security), service);
  assert.deepEqual(Object.keys(service), ['read']);
  const books = await getPlaybooks(config, await scan.getScan());
  assert.deepEqual(books.data, []);
  assert.equal('revision' in books, false);
  assert.deepEqual(await readdir(config.paths.globalAgentsDir), []);
});

test('hardlinked notes and playbooks are skipped and never copied or replaced', async t => {
  const { config, at, write } = await makeFixture(t);
  const original = at('external.json');
  const input = JSON.stringify({ playbooks: [], version: 1, updatedAt: '', notes: {} });
  await write(original, input);
  await link(original, config.paths.catalogNotesFile);
  await link(original, config.paths.playbooksFile);
  const notes = createNotesService(config);
  await assert.rejects(notes.read(), { code: 'PATH_NOT_ALLOWED' });
  const scan = await createScanService(config, createRedactor(config.security), notes).getScan();
  assert.ok(scan.warnings.some(w => w.source === 'notes'));
  const books = await getPlaybooks(config, scan);
  assert.ok(books.warnings.some(w => w.source === 'playbooks'));
  assert.equal(await readFile(original, 'utf8'), input);
});

test('catalogs nested in a directory link stay unavailable', async t => {
  const { config, at, write } = await makeFixture(t);
  await write(at('outside', 'notes.json'), { version: 1, updatedAt: '', notes: {} });
  await symlink(at('outside'), at('agents', 'pointer'), process.platform === 'win32' ? 'junction' : 'dir');
  config.paths.catalogNotesFile = at('agents', 'pointer', 'notes.json');
  await assert.rejects(createNotesService(config).read(), { code: 'PATH_NOT_ALLOWED' });
});
