import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { loadConfig } from '../config/loadConfig.js';
import { makeFixture } from './fixtures.js';

const repoRoot = new URL('../../../../', import.meta.url);

test('portable radar.config.json has no personal paths and merges cleanly with radar.local.json overrides', async t => {
  const { root, at, write } = await makeFixture(t);
  const rawConfig = await readFile(new URL('radar.config.json', repoRoot), 'utf8');
  const rawExample = await readFile(new URL('radar.config.example.json', repoRoot), 'utf8');
  assert.equal(rawConfig, rawExample);
  assert.doesNotMatch(rawConfig, /F:\\\\|F:\/|skills-audit/i);

  await write(at('radar.config.json'), JSON.parse(rawConfig));
  const standalone = await loadConfig(root);
  assert.deepEqual(standalone.projects.roots, []);
  assert.deepEqual(standalone.projects.excludePaths, []);
  assert.deepEqual(standalone.projects.manualPaths, []);
  assert.equal(standalone.paths.kitsDir, join(homedir(), '.agents', 'kits-archive'));
  assert.equal(standalone.paths.pluginsWorkshopDir, join(homedir(), '.agents', 'plugins-workshop'));
  assert.equal(standalone.paths.accountReleasesFile, join(homedir(), '.agents', 'plugins-workshop', 'account-releases.json'));

  const localKits = at('local-kits');
  const localWorkshop = at('local-workshop');
  const localReleases = join(localWorkshop, 'account-releases.json');
  const localProjects = at('local-projects');
  const localExcluded = join(localProjects, 'demos');
  const localManual = at('manual-app');
  await write(at('radar.local.json'), {
    paths: {
      kitsDir: localKits,
      pluginsWorkshopDir: localWorkshop,
      accountReleasesFile: localReleases,
    },
    projects: {
      roots: [{ id: 'personal', label: 'Personal', path: localProjects, maxDepth: 3 }],
      excludePaths: [localExcluded],
      manualPaths: [localManual],
    },
  });

  const merged = await loadConfig(root);
  assert.equal(merged.paths.globalAgentsDir, standalone.paths.globalAgentsDir);
  assert.equal(merged.paths.kitsDir, localKits);
  assert.equal(merged.paths.pluginsWorkshopDir, localWorkshop);
  assert.equal(merged.paths.accountReleasesFile, localReleases);
  assert.deepEqual(merged.projects.roots, [{ id: 'personal', label: 'Personal', path: localProjects, maxDepth: 3 }]);
  assert.deepEqual(merged.projects.excludePaths, [localExcluded]);
  assert.deepEqual(merged.projects.manualPaths, [localManual]);
  assert.deepEqual(merged.projects.excludeDirs, standalone.projects.excludeDirs);
  assert.deepEqual(merged.projects.agentMarkers, standalone.projects.agentMarkers);
  assert.deepEqual(merged.server, standalone.server);
});
