import assert from 'node:assert/strict';
import test from 'node:test';
import { helperNames, missingHelpers } from '../../shared/helperPrompt.js';
import { favoriteKey, libraryCards, migrateFavorites } from '../../shared/library.js';
import { scanGlobalLibrary } from '../scanners/globalLibraryScanner.js';
import { makeFixture } from './fixtures.js';

test('a bundled helper keeps its favorite across installation without sharing it with a namesake', async t => {
  const { config, at, write } = await makeFixture(t);
  for (const name of helperNames) {
    const file = at('agents', 'skills', 'radar', name, 'SKILL.md');
    const source = '---\nname: ' + name + '\nmetadata:\n  radar-type: radar\n---';
    await write(file, source);
    const installed = (await scanGlobalLibrary(config)).skills.find(item => item.name === name)!;
    const id = `skill:bundled/${name}` as const;
    const bundled = {
      ...installed, id, noteKey: id, bundledFor: { root: at('agents'), inboxStatus: 'missing' as const },
    };
    const star = favoriteKey(bundled);
    assert.equal(star, id);
    assert.equal(favoriteKey(installed), star);
    assert.deepEqual(missingHelpers([installed], [bundled]), []);
    assert.deepEqual(migrateFavorites([installed.id, star], [installed]), [star]);

    await write(file, '---\nname: ' + name + '\n---');
    const plain = (await scanGlobalLibrary(config)).skills.find(item => item.name === name)!;
    const skills = [plain, ...missingHelpers([plain], [bundled])];
    assert.deepEqual(libraryCards({ skills }, null).map(card => card.key), [plain.id, star]);
    assert.deepEqual(migrateFavorites([star, plain.id], skills), [star, plain.id]);

    await write(at('agents', 'skills', 'other', name, 'SKILL.md'), source);
    const duplicates = (await scanGlobalLibrary(config)).skills.filter(item => item.name === name);
    assert.equal(duplicates.length, 2);
    assert.ok(duplicates.every(item => favoriteKey(item) !== star));
    assert.deepEqual(migrateFavorites([plain.id, star], duplicates), [plain.id, star]);
  }
});
