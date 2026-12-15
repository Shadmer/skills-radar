import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, symlink } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import test from 'node:test';

import type { ApiErrorResponse, OpenPathResponse } from '../../shared/contracts/index.js';
import { createRadarServer, listenRadar } from '../index.js';
import { createSystemOpenService, type OpenCommand } from '../services/systemOpen.js';
import { makeFixture } from './fixtures.js';

test('systemOpen validates allowlist, blocks executables/secrets/traversal and passes paths safely via env on Windows', async t => {
  const { config, at, write } = await makeFixture(t);
  const calls: OpenCommand[] = [];
  const winOpen = createSystemOpenService(async cmd => { calls.push(cmd); }, 'win32');
  const linuxOpen = createSystemOpenService(async cmd => { calls.push(cmd); }, 'linux');

  const skill = at('agents', 'skills', 'dev', 'SKILL.md');
  const script = at('agents', 'skills', 'dev', 'run.ps1');
  const envFile = at('agents', 'skills', 'dev', '.env');
  const secretKey = at('agents', 'skills', 'dev', 'private.key');
  const kitAsset = at('agents', 'kits', 'scroll', 'references', 'preview.png');
  const kitMarker = at('agents', 'kits', 'scroll', 'KIT.md');
  const archivePdf = at('kits', 'sample', 'guide.pdf');
  const projectDir = at('projects', 'Atlas');
  const projectFile = join(projectDir, 'AGENTS.md');
  const pluginDir = at('codex', 'plugins', 'cache', 'created-by-me-remote', 'tools', '1.0.0');
  const pluginMcp = join(pluginDir, '.mcp.json');
  await write(skill, '# Skill');
  await write(script, 'Write-Host hi');
  await write(envFile, 'TOKEN=1');
  await write(secretKey, 'SECRET');
  await write(kitMarker, '# Scroll');
  await write(kitAsset, 'PNG');
  await write(archivePdf, 'PDF');
  await write(projectFile, '# Atlas');
  await write(pluginMcp, { mcpServers: { demo: { command: 'node' } } });

  // Windows mode: 'file' uses PowerShell with path strictly in env.RADAR_OPEN_TARGET (no interpolation).
  const openedSkill = await winOpen.open({ path: skill, mode: 'file' }, config);
  assert.deepEqual(openedSkill, { ok: true, path: skill, mode: 'file' });
  assert.equal(calls.length, 1);
  assert.match(calls[0].command, /powershell\.exe$/i);
  assert.deepEqual(calls[0].args, ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:RADAR_OPEN_TARGET']);
  assert.equal(calls[0].env?.RADAR_OPEN_TARGET, skill);
  assert.ok(!calls[0].args.some(arg => arg.includes(skill)));

  // Safe binary/document extensions in personal kit assets and archive kits are allowed.
  await winOpen.open({ path: kitAsset, mode: 'file' }, config);
  await winOpen.open({ path: archivePdf, mode: 'file' }, config);
  await winOpen.open({ path: pluginMcp, mode: 'file' }, config);
  assert.equal(calls.length, 4);

  // Windows mode: 'reveal' selects files via PowerShell STA + Win32 SHOpenFolderAndSelectItems (handles spaces & commas),
  // and opens directories directly with explorer.exe [path].
  await winOpen.open({ path: projectFile, mode: 'reveal' }, config);
  assert.match(calls[4].command, /powershell\.exe$/i);
  assert.deepEqual(calls[4].args.slice(0, 4), ['-NoProfile', '-NonInteractive', '-STA', '-Command']);
  assert.match(calls[4].args[4], /ILCreateFromPathW/);
  assert.match(calls[4].args[4], /SHOpenFolderAndSelectItems/);
  assert.match(calls[4].args[4], /ILFree/);
  assert.match(calls[4].args[4], /\$env:RADAR_OPEN_TARGET/);
  assert.equal(calls[4].env?.RADAR_OPEN_TARGET, projectFile);
  assert.ok(!calls[4].args.some(arg => arg.includes(projectFile)));

  const spacedCommaFile = at('agents', 'skills', 'dev', 'notes, draft 2.md');
  await write(spacedCommaFile, '# Notes');
  await winOpen.open({ path: spacedCommaFile, mode: 'reveal' }, config);
  assert.match(calls[5].command, /powershell\.exe$/i);
  assert.equal(calls[5].env?.RADAR_OPEN_TARGET, spacedCommaFile);
  assert.ok(!calls[5].args.some(arg => arg.includes(spacedCommaFile)));

  await winOpen.open({ path: projectDir, mode: 'reveal' }, config);
  assert.match(calls[6].command, /explorer\.exe$/i);
  assert.deepEqual(calls[6].args, [projectDir]);

  await winOpen.open({ path: pluginDir, mode: 'reveal' }, config);
  assert.match(calls[7].command, /explorer\.exe$/i);
  assert.deepEqual(calls[7].args, [pluginDir]);

  await winOpen.open({ path: dirname(kitMarker), mode: 'reveal' }, config);
  assert.match(calls[8].command, /explorer\.exe$/i);
  assert.deepEqual(calls[8].args, [dirname(kitMarker)]);

  // Non-Windows reveal opens parent directory for files and directory itself for dirs.
  await linuxOpen.open({ path: projectFile, mode: 'reveal' }, config);
  assert.deepEqual(calls[9], { command: 'xdg-open', args: [projectDir] });
  await linuxOpen.open({ path: projectDir, mode: 'reveal' }, config);
  assert.deepEqual(calls[10], { command: 'xdg-open', args: [projectDir] });

  const beforeBlocked = calls.length;
  // Executable & script extensions are strictly blocked for mode: 'file'.
  for (const ext of ['.ps1', '.sh', '.bat', '.cmd', '.exe', '.vbs', '.js', '.mjs', '.msi']) {
    const file = at('agents', 'skills', 'dev', 'danger' + ext);
    await write(file, 'echo test');
    await assert.rejects(winOpen.open({ path: file, mode: 'file' }, config), { code: 'FILE_BLOCKED' });
  }
  await assert.rejects(winOpen.open({ path: projectDir, mode: 'file' }, config), { code: 'PATH_NOT_ALLOWED' });
  await assert.rejects(winOpen.open({ path: dirname(skill), mode: 'file' }, config), { code: 'FILE_BLOCKED' });
  const fakeMdDir = at('agents', 'skills', 'dev', 'fake.md');
  await mkdir(fakeMdDir, { recursive: true });
  await assert.rejects(winOpen.open({ path: fakeMdDir, mode: 'file' }, config), { code: 'FILE_BLOCKED' });

  // Secret files are blocked for BOTH file and reveal modes.
  for (const secret of [envFile, secretKey, at('agents', 'skills', 'dev', 'credentials.json')]) {
    await write(secret, 'secret');
    await assert.rejects(winOpen.open({ path: secret, mode: 'file' }, config), { code: 'FILE_BLOCKED' });
    await assert.rejects(winOpen.open({ path: secret, mode: 'reveal' }, config), { code: 'FILE_BLOCKED' });
  }

  // Traversal, UNC, relative and outside paths are rejected.
  for (const bad of [
    at('agents', 'skills') + sep + '..' + sep + 'AGENTS.md',
    'AGENTS.md',
    '\\\\host\\share\\SKILL.md',
    at('outside', 'note.md'),
    at('projects', 'Atlas', '.planning', 'phase', 'task_plan.md'),
  ]) {
    await assert.rejects(winOpen.open({ path: bad, mode: 'file' }, config), { code: 'PATH_NOT_ALLOWED' });
    await assert.rejects(winOpen.open({ path: bad, mode: 'reveal' }, config), { code: 'PATH_NOT_ALLOWED' });
  }

  // Symlink escape to outside folder is rejected.
  const outside = at('outside');
  await write(join(outside, 'secret.md'), '# Outside');
  await mkdir(at('agents', 'skills', 'links'), { recursive: true });
  await symlink(outside, at('agents', 'skills', 'links', 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(winOpen.open({ path: at('agents', 'skills', 'links', 'escape', 'secret.md'), mode: 'file' }, config),
    { code: 'PATH_NOT_ALLOWED' });
  await assert.rejects(winOpen.open({ path: at('agents', 'skills', 'links', 'escape'), mode: 'reveal' }, config),
    { code: 'PATH_NOT_ALLOWED' });

  // Missing allowed file returns NOT_FOUND.
  await assert.rejects(winOpen.open({ path: at('agents', 'skills', 'missing.md'), mode: 'file' }, config), { code: 'NOT_FOUND' });
  assert.equal(calls.length, beforeBlocked);
});

test('POST /api/open validates payload, honors libraryId and blocks foreign requests without spawning OS tools', async t => {
  const { config, at, write } = await makeFixture(t);
  const team = at('team');
  const teamSkill = join(team, 'skills', 'demo', 'SKILL.md');
  const teamPrivate = join(team, 'skills', 'demo', 'private.md');
  config.libraries = [{ id: 'team', label: 'Team', path: team }];
  await write(teamSkill, '# Team skill');
  await write(teamPrivate, '# Private');
  await write(at('agents', 'skills', 'base', 'SKILL.md'), '# Base');

  const calls: OpenCommand[] = [];
  const server = createRadarServer(config, { openExecutor: async cmd => { calls.push(cmd); } });
  await listenRadar(server, 0);
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    await closed;
  });
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const base = 'http://127.0.0.1:' + addr.port;
  const post = (body: unknown, headers: Record<string, string> = {}) => fetch(base + '/api/open', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base, 'Sec-Fetch-Site': 'same-origin', ...headers },
    body: JSON.stringify(body),
  });

  assert.equal((await fetch(base + '/api/open')).status, 405);
  assert.equal((await post({ path: teamSkill, mode: 'file' }, { 'Sec-Fetch-Site': 'same-site' })).status, 403);
  assert.equal((await post({ path: teamSkill, mode: 'exec' })).status, 422);
  assert.equal((await post({ path: teamSkill, mode: 'file' })).status, 403);
  assert.equal((await post({ path: teamPrivate, mode: 'file', libraryId: 'team' })).status, 403);

  const ok = await post({ path: teamSkill, mode: 'file', libraryId: 'team' });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json() as OpenPathResponse, { ok: true, path: teamSkill, mode: 'file' });

  const dirReveal = await post({ path: join(team, 'skills', 'demo'), mode: 'reveal', libraryId: 'team' });
  assert.equal(dirReveal.status, 200);

  const blocked = await post({ path: at('agents', 'skills', 'base', '.env'), mode: 'reveal' });
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json() as ApiErrorResponse).error.code, 'FILE_BLOCKED');
  assert.equal(calls.length, 2);
});
