import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { createNotesService } from '../services/notesService.js';
import { makeFixture } from './fixtures.js';

test('catalog projects comments, tags and project reminders without promoting old aliases or commands', async t => {
  const { config, write } = await makeFixture(t);
  const row = { status: 'custom', comment: 'Комментарий', tags: ['один, два'], projectRule: 'Правило',
    updatedBy: 'agent', updatedAt: '2026-01-01' };
  const input = JSON.stringify({ version: 1, updatedAt: '', statuses: ['custom'], extension: 'opaque',
    notes: { 'kit:personal:sample': { ...row, displayName: 'Old name', invoke: 'Old instruction', extra: 'opaque' } } })
    .replace('"opaque"', '9007199254740993');
  await write(config.paths.catalogNotesFile, input);
  const result = await createNotesService(config).read();
  assert.deepEqual(result.notes['kit:personal:sample'], row);
  assert.deepEqual(result.statuses, ['custom']);
  assert.ok(!JSON.stringify(result).includes('opaque'));
  assert.equal(await readFile(config.paths.catalogNotesFile, 'utf8'), input);
});

test('a later agent edit is reflected on read, even when the scan is cached', async t => {
  const { config, write } = await makeFixture(t);
  const service = createNotesService(config);
  assert.deepEqual((await service.read()).notes, {});
  await write(config.paths.catalogNotesFile, {
    version: 1, updatedAt: '', notes: { 'skill:example': {
      status: 'active', comment: 'Видно', updatedBy: 'user', updatedAt: '',
    } },
  });
  assert.equal((await service.read()).notes['skill:example'].comment, 'Видно');
});

test('malformed catalogs stay untouched and a later valid catalog recovers', async t => {
  const { config, write } = await makeFixture(t);
  const notes = createNotesService(config);
  for (const text of ['{', '{}', '{"version":1,"updatedAt":"","notes":{"bad":{"comment":5}}}']) {
    await write(config.paths.catalogNotesFile, text);
    await assert.rejects(notes.read(), { code: 'VALIDATION_ERROR' });
    assert.equal(await readFile(config.paths.catalogNotesFile, 'utf8'), text);
  }
  await write(config.paths.catalogNotesFile, { version: 1, updatedAt: '', notes: {} });
  assert.deepEqual((await notes.read()).notes, {});
});
