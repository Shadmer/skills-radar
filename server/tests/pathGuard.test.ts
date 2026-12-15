import assert from 'node:assert/strict';
import { mkdir, symlink } from 'node:fs/promises';
import { join, sep } from 'node:path';
import test from 'node:test';

import { guardFile, isAllowedDirectory } from '../security/pathGuard.js';
import { createSystemOpenService } from '../services/systemOpen.js';
import { makeFixture } from './fixtures.js';

test('pathGuard rejects traversal, relative paths, UNC, ADS and sibling roots', async t => {
  const { config, at } = await makeFixture(t);
  const skills = at('agents', 'skills');
  for (const candidate of [
    skills + sep + '..' + sep + 'AGENTS.md',
    'AGENTS.md',
    '\\\\host\\share\\SKILL.md',
    skills + sep + 'SKILL.md:secret',
    skills + sep + 'SKILL\0.md',
    at('agents-backup', 'skills', 'SKILL.md'),
    at('agents', 'tools', 'SKILL.md'),
    at('codex', 'history.json'),
    at('projects', 'sample', 'src', 'README.md'),
    at('projects', 'excluded', 'AGENTS.md'),
  ]) {
    await assert.rejects(guardFile(config, candidate), { code: 'PATH_NOT_ALLOWED' });
  }
});

test('pathGuard checks symlink/junction targets against the allowlist', async t => {
  const { config, at, write } = await makeFixture(t);
  const skills = at('agents', 'skills');
  const actual = at('outside', 'SKILL.md');
  await write(actual, '# Private');
  await mkdir(skills, { recursive: true });
  await symlink(at('outside'), join(skills, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(guardFile(config, join(skills, 'linked', 'SKILL.md')), { code: 'PATH_NOT_ALLOWED' });
});

test('pathGuard blocks dotenv and key material and accepts cookie-debugging/SKILL.md', async t => {
  const { config, at, write } = await makeFixture(t);
  const skill = at('gemini', 'config', 'plugins', 'chrome-devtools-plugin', 'skills', 'cookie-debugging', 'SKILL.md');
  await write(skill, '# Debug cookies');
  assert.equal((await guardFile(config, skill)).canonical, skill);
  for (const name of ['.env', '.env.local', 'auth.json', 'credentials.json', 'certificate.PEM']) {
    await assert.rejects(guardFile(config, at('agents', 'skills', name)), { code: 'FILE_BLOCKED' });
  }
  await assert.rejects(guardFile(config, at('agents', 'skills', 'missing.md')), { code: 'NOT_FOUND' });
});

test('pathGuard only shows project marker files and enforces the size limit', async t => {
  const { config, at, write } = await makeFixture(t);
  const doc = at('projects', 'project', '.agents', 'skills', 'demo', 'SKILL.md');
  const plan = at('projects', 'project', '.planning', 'phase', 'task_plan.md');
  const lessons = at('projects', 'project', 'docs', 'LESSONS.md');
  await write(doc, 'x'.repeat(20));
  await write(plan, '# Ignored plan');
  await write(lessons, '# Ignored lessons');
  assert.equal((await guardFile(config, doc)).sizeBytes, 20);
  await assert.rejects(guardFile(config, plan), { code: 'PATH_NOT_ALLOWED' });
  await assert.rejects(guardFile(config, lessons), { code: 'PATH_NOT_ALLOWED' });
  config.security.maxFileBytes = 19;
  await assert.rejects(guardFile(config, doc), { code: 'FILE_TOO_LARGE' });
});

test('pathGuard allows manualPaths project docs and dirs with full blocklist, depth=0 and symlink protection', async t => {
  const { config, at, write } = await makeFixture(t);
  const manual = at('custom-repo');
  const agentsMd = join(manual, 'AGENTS.md');
  const skillMd = join(manual, '.agents', 'skills', 'demo', 'SKILL.md');
  const nestedAgents = join(manual, 'nested', 'AGENTS.md');
  const srcFile = join(manual, 'src', 'README.md');
  const secretFile = join(manual, '.agents', '.env');
  const excludedTool = join(manual, '.agents', 'tools', 'note.md');
  const outside = at('outside-manual');
  await write(agentsMd, '# Manual');
  await write(skillMd, '# Skill');
  await write(nestedAgents, '# Too deep');
  await write(srcFile, '# Source');
  await write(secretFile, 'TOKEN=1');
  await write(excludedTool, '# Excluded');
  await write(join(outside, 'secret.md'), '# Outside');
  await symlink(outside, join(manual, '.agents', 'escape'), process.platform === 'win32' ? 'junction' : 'dir');

  config.projects.manualPaths = [manual];
  assert.equal((await guardFile(config, agentsMd)).canonical, agentsMd);
  assert.equal((await guardFile(config, skillMd)).canonical, skillMd);
  assert.equal(isAllowedDirectory(config, manual), true);
  assert.equal(isAllowedDirectory(config, join(manual, '.agents')), true);
  assert.equal(isAllowedDirectory(config, join(manual, 'src')), false);

  const open = createSystemOpenService(async () => undefined, 'linux');
  assert.equal((await open.open({ path: manual, mode: 'reveal' }, config)).ok, true);
  assert.equal((await open.open({ path: agentsMd, mode: 'file' }, config)).ok, true);

  for (const denied of [nestedAgents, srcFile, excludedTool, join(manual, '.agents', 'escape', 'secret.md')]) {
    await assert.rejects(guardFile(config, denied), { code: 'PATH_NOT_ALLOWED' });
  }
  await assert.rejects(guardFile(config, secretFile), { code: 'FILE_BLOCKED' });
  await assert.rejects(open.open({ path: secretFile, mode: 'reveal' }, config), { code: 'FILE_BLOCKED' });
});
