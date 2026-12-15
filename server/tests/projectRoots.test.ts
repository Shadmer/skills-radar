import assert from 'node:assert/strict';
import { once } from 'node:events';
import { link, mkdir, readFile, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

import type {
  ApiErrorResponse, ProjectRootsResponse, ProjectsResponse, SanitizedConfigResponse,
} from '../../shared/contracts/index.js';
import { loadConfig } from '../config/loadConfig.js';
import { createRadarServer, listenRadar } from '../index.js';
import { createProjectRootsService } from '../services/projectRootsService.js';
import { makeFixture } from './fixtures.js';

test('POST /api/projects/roots adds, picks, removes roots, persists radar.local.json and refreshes caches and pathGuard', async t => {
  const { root, config, at, write } = await makeFixture(t);
  const rawBase = JSON.parse(await readFile(new URL('../../../../radar.config.json', import.meta.url), 'utf8'));
  await write(at('radar.config.json'), rawBase);
  await write(at('radar.local.json'), {
    server: { port: 4399 },
    paths: { kitsDir: at('custom-kits') },
    libraries: [{ id: 'team-lib', label: 'Team', path: at('team-lib') }],
    projects: {
      roots: config.projects.roots,
      excludePaths: config.projects.excludePaths,
    },
    customMeta: { owner: 'fixture' },
  });
  await write(at('projects', 'Alpha', 'AGENTS.md'), '# Alpha');
  const workDir = at('extra', 'work');
  const workProjectFile = join(workDir, 'Beta', 'AGENTS.md');
  await write(workProjectFile, '# Beta');
  const secondWorkDir = at('more', 'work');
  await mkdir(secondWorkDir, { recursive: true });

  let pickedPath: string | null = null;
  const pickerPrompts: (string | undefined)[] = [];
  const server = createRadarServer(config, {
    configDir: root,
    pickFolder: async description => {
      pickerPrompts.push(description);
      return pickedPath;
    },
  });
  await listenRadar(server, 0);
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    await closed;
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const base = 'http://127.0.0.1:' + addr.port;
  const post = (body: unknown, headers: Record<string, string> = {}) => fetch(base + '/api/projects/roots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base, 'Sec-Fetch-Site': 'same-origin', ...headers },
    body: JSON.stringify(body),
  });

  // Prime projects cache and confirm Beta is not yet visible or readable via pathGuard.
  const initial = await (await fetch(base + '/api/projects')).json() as ProjectsResponse;
  assert.deepEqual(initial.data.map(p => p.name), ['Alpha']);
  assert.equal((await fetch(base + '/api/file?' + new URLSearchParams({ path: workProjectFile }))).status, 403);

  // Cancelled picker returns cancelled: true without writing.
  const cancelledRes = await post({ action: 'pick' });
  assert.equal(cancelledRes.status, 200);
  const cancelled = await cancelledRes.json() as ProjectRootsResponse;
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.roots.length, 1);
  assert.match(pickerPrompts[0] ?? '', /проектами/);

  // Successful picker adds root with auto-generated slug id and label.
  pickedPath = workDir;
  const pickedRes = await post({ action: 'pick', maxDepth: 3 });
  assert.equal(pickedRes.status, 200);
  const picked = await pickedRes.json() as ProjectRootsResponse;
  assert.equal(picked.added?.id, 'work');
  assert.equal(picked.added?.label, `work (${workDir})`);
  assert.equal(picked.added?.maxDepth, 3);
  assert.equal(picked.roots.length, 2);

  // Immediately visible in /api/projects (cache invalidated!), /api/config, and /api/file (pathGuard updated!).
  const afterAdd = await (await fetch(base + '/api/projects')).json() as ProjectsResponse;
  assert.deepEqual(afterAdd.data.map(p => p.name).sort(), ['Alpha', 'Beta']);
  const cfg = await (await fetch(base + '/api/config')).json() as SanitizedConfigResponse;
  assert.equal(cfg.projects.roots.length, 2);
  assert.equal((await fetch(base + '/api/file?' + new URLSearchParams({ path: workProjectFile }))).status, 200);

  // Duplicate path rejected with 409 CONFLICT.
  const dup = await post({ action: 'add', path: workDir });
  assert.equal(dup.status, 409);
  assert.equal((await dup.json() as ApiErrorResponse).error.code, 'CONFLICT');

  // Slug collision produces work-2.
  const secondRes = await post({ action: 'add', path: secondWorkDir, label: 'Second Work' });
  assert.equal(secondRes.status, 200);
  const second = await secondRes.json() as ProjectRootsResponse;
  assert.equal(second.added?.id, 'work-2');
  assert.equal(second.added?.label, 'Second Work');
  assert.equal(second.added?.maxDepth, 2);

  // radar.local.json preserves all unrelated fields and survives loadConfig round-trip.
  const onDisk = JSON.parse(await readFile(at('radar.local.json'), 'utf8'));
  assert.deepEqual(onDisk.server, { port: 4399 });
  assert.deepEqual(onDisk.paths, { kitsDir: at('custom-kits') });
  assert.deepEqual(onDisk.libraries, [{ id: 'team-lib', label: 'Team', path: at('team-lib') }]);
  assert.deepEqual(onDisk.projects.excludePaths, config.projects.excludePaths);
  assert.deepEqual(onDisk.customMeta, { owner: 'fixture' });
  const reloaded = await loadConfig(root);
  assert.deepEqual(reloaded.projects.roots.map(r => r.id), ['personal', 'work', 'work-2']);

  // Remove unknown root -> 404 NOT_FOUND.
  const missing = await post({ action: 'remove', id: 'nonexistent' });
  assert.equal(missing.status, 404);
  assert.equal((await missing.json() as ApiErrorResponse).error.code, 'NOT_FOUND');

  // Remove work root -> immediately disappears from /api/projects and blocked again by pathGuard.
  const removedRes = await post({ action: 'remove', id: 'work' });
  assert.equal(removedRes.status, 200);
  const removed = await removedRes.json() as ProjectRootsResponse;
  assert.deepEqual(removed.roots.map(r => r.id), ['personal', 'work-2']);
  const afterRemove = await (await fetch(base + '/api/projects')).json() as ProjectsResponse;
  assert.deepEqual(afterRemove.data.map(p => p.name), ['Alpha']);
  assert.equal((await fetch(base + '/api/file?' + new URLSearchParams({ path: workProjectFile }))).status, 403);

  // Input validation & same-origin protection.
  assert.equal((await fetch(base + '/api/projects/roots')).status, 405);
  assert.equal((await post({ action: 'add', path: at('does-not-exist') })).status, 422);
  assert.equal((await post({ action: 'add', path: workProjectFile })).status, 422);
  assert.equal((await post({ action: 'add', path: secondWorkDir, maxDepth: 5 })).status, 422);
  assert.equal((await post({ action: 'add', path: secondWorkDir }, { 'Sec-Fetch-Site': 'same-site' })).status, 403);
});

test('projectRootsService creates radar.local.json from scratch, serializes concurrent adds and rejects links', async t => {
  const { root, config, at, write } = await makeFixture(t);
  config.projects.roots = [];
  const dirA = at('roots', 'Alpha');
  const dirB = at('roots', 'Beta');
  await mkdir(dirA, { recursive: true });
  await mkdir(dirB, { recursive: true });

  const service = createProjectRootsService(config, { configDir: root });
  await Promise.all([
    service.mutate({ action: 'add', path: dirA }),
    service.mutate({ action: 'add', path: dirB }),
  ]);
  assert.deepEqual(config.projects.roots.map(r => r.id).sort(), ['alpha', 'beta']);

  // Hardlinked radar.local.json must be refused.
  const hardlinkTarget = at('alias-local.json');
  await link(at('radar.local.json'), hardlinkTarget);
  const dirC = at('roots', 'Gamma');
  await mkdir(dirC, { recursive: true });
  await assert.rejects(service.mutate({ action: 'add', path: dirC }), { code: 'PATH_NOT_ALLOWED' });

  // Symlinked configDir must be refused.
  const realDir = at('real-cfg');
  const linkedDir = at('linked-cfg');
  await write(join(realDir, 'radar.local.json'), {});
  await symlink(realDir, linkedDir, process.platform === 'win32' ? 'junction' : 'dir');
  const linkedService = createProjectRootsService(config, { configDir: linkedDir });
  await assert.rejects(linkedService.mutate({ action: 'add', path: dirC }), { code: 'PATH_NOT_ALLOWED' });
});

test('POST /api/projects/roots supports exclude/unexclude and manual projects (pick, add, remove, collisions)', async t => {
  const { root, config, at, write } = await makeFixture(t);
  const rawBase = JSON.parse(await readFile(new URL('../../../../radar.config.json', import.meta.url), 'utf8'));
  await write(at('radar.config.json'), rawBase);
  await write(at('radar.local.json'), {
    projects: { roots: config.projects.roots, excludePaths: config.projects.excludePaths },
  });
  const alphaDir = at('projects', 'Alpha');
  await write(join(alphaDir, 'AGENTS.md'), '# Alpha');
  const manualOne = at('standalone-a', 'App');
  const manualTwo = at('standalone-b', 'App');
  const manualDoc = join(manualOne, 'AGENTS.md');
  await write(manualDoc, '# Manual App');
  await mkdir(manualTwo, { recursive: true }); // Zero markers — still shown when added manually!

  let picked: string | null = null;
  const prompts: (string | undefined)[] = [];
  const server = createRadarServer(config, {
    configDir: root,
    pickFolder: async description => { prompts.push(description); return picked; },
  });
  await listenRadar(server, 0);
  t.after(async () => { const closed = once(server, 'close'); server.close(); await closed; });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const base = 'http://127.0.0.1:' + addr.port;
  const post = (body: unknown) => fetch(base + '/api/projects/roots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base, 'Sec-Fetch-Site': 'same-origin' },
    body: JSON.stringify(body),
  });
  const listProjects = async (qs = '') => (await fetch(base + '/api/projects' + qs)).json() as Promise<ProjectsResponse>;

  // GET /api/projects always returns excludePaths and manualPaths.
  const initial = await listProjects();
  assert.deepEqual(initial.data.map(p => p.id), ['personal:Alpha']);
  assert.deepEqual(initial.excludePaths, config.projects.excludePaths);
  assert.deepEqual(initial.manualPaths, []);

  // Exclude Alpha (deduplicated) -> disappears from /api/projects; unexclude -> returns.
  const ex1 = await (await post({ action: 'exclude', path: alphaDir })).json() as ProjectRootsResponse;
  const ex2 = await (await post({ action: 'exclude', path: alphaDir })).json() as ProjectRootsResponse;
  assert.equal(ex1.excludePaths.filter(p => p.toLowerCase() === alphaDir.toLowerCase()).length, 1);
  assert.equal(ex2.excludePaths.length, ex1.excludePaths.length);
  assert.deepEqual((await listProjects()).data, []);

  const unex = await (await post({ action: 'unexclude', path: alphaDir })).json() as ProjectRootsResponse;
  assert.equal(unex.excludePaths.some(p => p.toLowerCase() === alphaDir.toLowerCase()), false);
  assert.deepEqual((await listProjects()).data.map(p => p.id), ['personal:Alpha']);

  // pick-project cancelled -> returns cancelled: true and exact Russian prompt.
  const cancelled = await (await post({ action: 'pick-project' })).json() as ProjectRootsResponse;
  assert.equal(cancelled.cancelled, true);
  assert.equal(prompts[0], 'Skills Radar — выберите папку отдельного проекта.');

  // pick-project selected -> adds manualOne, visible in /api/projects and readable via /api/file.
  picked = manualOne;
  const pickedRes = await (await post({ action: 'pick-project' })).json() as ProjectRootsResponse;
  assert.equal(pickedRes.addedPath, manualOne);
  assert.deepEqual(pickedRes.manualPaths, [manualOne]);
  assert.equal((await fetch(base + '/api/file?' + new URLSearchParams({ path: manualDoc }))).status, 200);

  // Exclude manualTwo, then add-project -> removes manualTwo from excludePaths AND adds with collision suffix manual:App-2!
  await post({ action: 'exclude', path: manualTwo });
  const addedTwo = await (await post({ action: 'add-project', path: manualTwo })).json() as ProjectRootsResponse;
  assert.equal(addedTwo.addedPath, manualTwo);
  assert.equal(addedTwo.excludePaths.some(p => p.toLowerCase() === manualTwo.toLowerCase()), false);
  const manualOnly = await listProjects('?root=manual');
  assert.deepEqual(manualOnly.data.map(p => ({ id: p.id, rootId: p.rootId, depth: p.depth, markers: p.markers })), [
    { id: 'manual:App', rootId: 'manual', depth: 0, markers: ['AGENTS.md'] },
    { id: 'manual:App-2', rootId: 'manual', depth: 0, markers: [] },
  ]);

  // Adding an already root-scanned project to manualPaths does not duplicate it in scanProjects.
  await post({ action: 'add-project', path: alphaDir });
  assert.equal((await listProjects()).data.filter(p => p.path.toLowerCase() === alphaDir.toLowerCase()).length, 1);

  // Survives loadConfig round-trip, then remove-project removes manualOne and blocks /api/file again.
  const reloaded = await loadConfig(root);
  assert.equal(reloaded.projects.manualPaths?.length, 3);
  await post({ action: 'remove-project', path: manualOne });
  assert.equal((await fetch(base + '/api/file?' + new URLSearchParams({ path: manualDoc }))).status, 403);
  assert.equal((await listProjects('?root=manual')).data.some(p => p.path.toLowerCase() === manualOne.toLowerCase()), false);

  // Validation: non-existent path and file path rejected for add-project.
  assert.equal((await post({ action: 'add-project', path: at('missing-dir') })).status, 422);
  assert.equal((await post({ action: 'add-project', path: manualDoc })).status, 422);
  assert.equal((await post({ action: 'exclude', path: 'relative/path' })).status, 422);

  // clear-excluded clears all excluded paths, persists to radar.local.json, restores hidden projects, and rejects extra fields.
  await post({ action: 'exclude', path: alphaDir });
  await post({ action: 'exclude', path: manualTwo });
  assert.ok((await listProjects()).excludePaths!.length >= 2);
  assert.equal((await post({ action: 'clear-excluded', path: alphaDir })).status, 422);
  const cleared = await (await post({ action: 'clear-excluded' })).json() as ProjectRootsResponse;
  assert.deepEqual(cleared.excludePaths, []);
  const afterClear = await listProjects();
  assert.deepEqual(afterClear.excludePaths, []);
  assert.ok(afterClear.data.some(p => p.id === 'personal:Alpha'));
  assert.deepEqual((await loadConfig(root)).projects.excludePaths, []);
  // Second clear-excluded on already-empty list succeeds without error.
  const again = await (await post({ action: 'clear-excluded' })).json() as ProjectRootsResponse;
  assert.deepEqual(again.excludePaths, []);
});
