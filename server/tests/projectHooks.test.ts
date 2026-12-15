import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';

import type { HookItem } from '../../shared/contracts/index.js';
import { makeHookNoteKey } from '../scanners/hookParsers.js';
import { createRedactor } from '../security/redact.js';
import { createProjectRootsService } from '../services/projectRootsService.js';
import { createScanService } from '../services/scanService.js';
import { makeFixture } from './fixtures.js';

const command = 'echo status';
const hookFile = (dir: string) => join(dir, '.codex', 'hooks.json');
const hooks = { hooks: { Stop: [{ hooks: [{ command }] }] } };

test('manual project links honor collisions without changing legacy hook note keys', async t => {
  const { config, at, write } = await makeFixture(t);
  const a = at('A', 'App');
  const b = at('B', 'App');
  await write(hookFile(a), hooks);
  await write(hookFile(b), hooks);
  config.projects.manualPaths = [a, b];
  const scan = createScanService(config, createRedactor(config.security));

  async function check(first: string, visible: string[]) {
    scan.invalidateProjects();
    const [projects, snapshot] = await Promise.all([scan.getProjects(), scan.getScan()]);
    assert.equal(projects.data.length, visible.length);
    assert.equal(snapshot.hooks?.length, visible.length);
    for (const dir of visible) {
      const hook: HookItem | undefined = snapshot.hooks?.find(item => item.configPath === hookFile(dir));
      assert.ok(hook);
      assert.equal(hook.projectPath, dir);
      assert.equal(hook.projectId, dir === first ? 'manual:App' : 'manual:App-2');
      assert.equal(projects.data.find(item => item.id === hook.projectId)?.path, dir);
      assert.equal(hook.noteKey, makeHookNoteKey('codex', 'manual:App', 'Stop', [hookFile(dir), 'Stop', '', '0', command]));
    }
  }
  await check(a, [a, b]);
  config.projects.excludePaths = [a];
  await check(a, [b]);
  config.projects.excludePaths = [];
  config.projects.manualPaths = [b, a, b];
  await check(b, [a, b]);
  config.projects.excludePaths = [b];
  await check(b, [a]);
  config.projects.excludePaths = [];
  const missing = at('Z-missing', 'App');
  config.projects.manualPaths = [missing, a];
  await check(missing, [a]);
});

test('project-only hook directories never point to a missing catalog entry or duplicate overlapping roots', async t => {
  const { config, at, write } = await makeFixture(t);
  const group = at('projects', 'group');
  const marked = join(group, 'marked');
  const unmarked = join(group, 'unmarked');
  await write(join(marked, 'AGENTS.md'), 'Test');
  await write(hookFile(marked), hooks);
  await write(hookFile(unmarked), hooks);
  await write(hookFile(at('projects', 'excluded')), hooks);
  config.projects.roots.push({ id: 'group', label: 'Group', path: group, maxDepth: 1 });
  config.projects.manualPaths = [marked];
  const scan = createScanService(config, createRedactor(config.security));
  const before = (await scan.getScan()).hooks ?? [];
  assert.equal(before.length, 2);
  assert.equal((await scan.getProjects()).data.length, 1);
  assert.equal(before.find(item => item.projectName === 'marked')?.projectId, 'personal:group/marked');
  const unlinked = before.find(item => item.projectName === 'unmarked');
  assert.ok(unlinked);
  assert.equal(unlinked.projectId, undefined);
  config.projects.manualPaths.push(unmarked);
  scan.invalidateProjects();
  const linked = (await scan.getScan()).hooks?.find(item => item.projectName === 'unmarked');
  assert.equal(linked?.projectId, 'manual:unmarked');
  assert.equal(linked?.noteKey, unlinked.noteKey);
});

test('root changes invalidate both project and hook caches, including totals and pending scans', async t => {
  const { root, config, at, write } = await makeFixture(t);
  const project = at('outside', 'Alpha');
  await write(hookFile(project), hooks);
  const scan = createScanService(config, createRedactor(config.security));
  const service = createProjectRootsService(config, { configDir: root, onRootsChanged: scan.invalidateProjects });
  async function check(count: number) {
    const [snapshot, projects] = await Promise.all([scan.getScan(), scan.getProjects()]);
    assert.equal(projects.data.length, count);
    assert.equal(snapshot.hooks?.length, count);
    assert.equal(snapshot.stats.hookCount, count);
    assert.equal(snapshot.harnesses.find(item => item.id === 'codex')?.hookCount, count);
  }
  await check(0);
  await service.mutate({ action: 'add-project', path: project });
  await check(1);
  await service.mutate({ action: 'exclude', path: project });
  await check(0);
  await service.mutate({ action: 'unexclude', path: project });
  await check(1);
  const pending = Promise.all([scan.getScan({ refresh: true }), scan.getProjects(true)]);
  await service.mutate({ action: 'remove-project', path: project });
  await check(0);
  await pending;
  await check(0);
});

test('a project hook respects file exclusions and blocked filenames independently of its project', async t => {
  const { config, at, write } = await makeFixture(t);
  const project = at('projects', 'example');
  await write(join(project, 'AGENTS.md'), 'Test');
  await write(hookFile(project), hooks);
  await write(join(project, '.claude', 'settings.local.json'), hooks);
  config.projects.excludePaths.push(hookFile(project));
  config.security.blockedFileNames.push('settings.local.json');
  const scan = createScanService(config, createRedactor(config.security));
  assert.equal((await scan.getProjects()).data.length, 1);
  assert.deepEqual((await scan.getScan()).hooks, []);
});
