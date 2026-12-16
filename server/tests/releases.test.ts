import assert from 'node:assert/strict';
import test from 'node:test';
import { availableUpdate } from '../../shared/releases.js';

const release = (tag_name: string) => ({ tag_name, draft: false, prerelease: false });

test('update checks compare all three components numerically, including unpublished local builds', () => {
  assert.equal(availableUpdate('0.5.3', release('v0.5.3')), null);
  assert.equal(availableUpdate('0.5.3', release('v0.5.2')), null);
  assert.equal(availableUpdate('0.10.0', release('v0.9.9')), null);
  assert.equal(availableUpdate('0.5.3', release('v0.5.10')), 'v0.5.10');
  assert.equal(availableUpdate('0.5.3', release('0.6.0')), '0.6.0');
  assert.equal(availableUpdate('0.99.99', release('v1.0.0')), 'v1.0.0');
});

test('reject incomplete, preview and unsafe release data instead of reporting that Radar is up to date', () => {
  for (const data of [null, {}, { ...release('v1.0.0'), draft: true }, { ...release('v1.0.0'), prerelease: true },
    ...['1', 'v0.5.4-beta', 'v1.2.3/../', '0.5.04', '1.0.99999999999999999999', 'https://example.org'].map(release)]) {
    assert.throws(() => availableUpdate('0.5.3', data));
  }
});
