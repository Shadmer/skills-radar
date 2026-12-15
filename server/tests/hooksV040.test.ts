import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';

import type { ScanSnapshot } from '../../shared/contracts/index.js';
import { selectedEnvironment } from '../../shared/scope.js';
import { createRadarServer, listenRadar } from '../index.js';
import { guardFile } from '../security/pathGuard.js';
import { createSystemOpenService } from '../services/systemOpen.js';
import { makeFixture } from './fixtures.js';

async function startFixtureServer(t: test.TestContext) {
  const fixture = await makeFixture(t);
  const server = createRadarServer(fixture.config);
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  await listenRadar(server, 0);
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { ...fixture, base: `http://127.0.0.1:${address.port}` };
}

test('hooksScanner discovers Antigravity, Codex, Claude Code, Cursor, project hooks and shared scripts with secret redaction', async t => {
  const { base, config, at, write } = await startFixtureServer(t);
  const sharedScript = at('agents', 'hooks', 'guard-shell.mjs');
  await write(sharedScript, '// shared guard\nconst token = "ghp_1234567890abcdef1234567890abcdef1234";\n');

  await write(at('gemini', 'config', 'hooks.json'), {
    'safety-gate': {
      enabled: false,
      PreToolUse: [
        { matcher: 'run_command', hooks: [{ type: 'command', command: `node "${sharedScript}" --api-key=sk-proj-secret1234567890`, timeout: 15 }] },
      ],
    },
    'session-banner': {
      SessionStart: [{ command: 'echo hello' }],
    },
  });

  await write(at('codex', 'hooks.json'), {
    hooks: {
      PostToolUse: [{ matcher: 'Edit|Write', hooks: [{ type: 'command', command: 'npm run lint', timeout: 30 }] }],
    },
  });

  await write(at('claude', 'settings.json'), {
    hooks: {
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node check.mjs' }] }],
    },
  });

  await write(at('cursor', 'hooks.json'), {
    version: 1,
    hooks: {
      beforeShellExecution: [{ command: './audit.sh' }],
    },
  });

  const projectDir = join(config.projects.roots[0].path, 'Atlas');
  await write(join(projectDir, 'AGENTS.md'), '# Atlas\n');
  await write(join(projectDir, '.agents', 'hooks.json'), {
    'atlas-lint': { PostToolUse: [{ matcher: 'edit_file', hooks: [{ command: 'npm run typecheck' }] }] },
  });
  await write(join(projectDir, '.codex', 'hooks.json'), {
    hooks: { Stop: [{ hooks: [{ command: 'npm test' }] }] },
  });

  const scan = await (await fetch(base + '/api/scan?includeBuiltin=true')).json() as ScanSnapshot;
  const hooks = scan.hooks ?? [];
  assert.equal(hooks.length, 8);
  assert.equal(scan.stats.hookCount, 8);

  const agGate = hooks.find(h => h.name === 'safety-gate');
  assert.ok(agGate);
  assert.equal(agGate.source, 'antigravity');
  assert.equal(agGate.scope, 'global');
  assert.equal(agGate.isEnabled, false);
  assert.equal(agGate.matcher, 'run_command');
  assert.equal(agGate.timeoutSec, 15);
  assert.equal(agGate.scriptPath, sharedScript);
  assert.ok(!agGate.command.includes('sk-proj-secret'), 'Secret in hook command must be redacted');

  const projectAg = hooks.find(h => h.name === 'atlas-lint');
  assert.ok(projectAg);
  assert.equal(projectAg.scope, 'project');
  assert.equal(projectAg.projectName, 'Atlas');

  const shared = hooks.find(h => h.source === 'shared');
  assert.ok(shared);
  assert.equal(shared.scope, 'shared-script');
  assert.equal(shared.name, 'guard-shell.mjs');

  // Scope filtering keeps shared scripts and selected harnesses only.
  const codexOnly = selectedEnvironment(scan, ['codex']);
  assert.ok((codexOnly.hooks ?? []).every(h => h.source === 'codex' || h.source === 'shared'));
  assert.equal((codexOnly.hooks ?? []).filter(h => h.source === 'codex').length, 2);

  // Notes created externally must still be readable after the catalog becomes read-only.
  await write(config.paths.catalogNotesFile, {
    version: 1, updatedAt: '2026-12-15', notes: {
      [agGate.noteKey]: { status: 'active', comment: 'Проверка команд', tags: ['safety'], updatedBy: 'agent', updatedAt: '2026-12-15' },
    },
  });
  const refreshed = await (await fetch(base + '/api/scan?includeBuiltin=true')).json() as ScanSnapshot;
  assert.equal(refreshed.notes.notes[agGate.noteKey].comment, 'Проверка команд');

  // Read-only file preview allows hook configs & shared scripts (with redaction), while blocking other cursor files & script execution.
  const scriptView = await fetch(base + '/api/file?path=' + encodeURIComponent(sharedScript));
  assert.equal(scriptView.status, 200);
  const scriptPayload = await scriptView.json() as { content: string; isRedacted: boolean };
  assert.equal(scriptPayload.isRedacted, true);
  assert.ok(!scriptPayload.content.includes('ghp_1234567890'));

  assert.equal((await fetch(base + '/api/file?path=' + encodeURIComponent(at('cursor', 'hooks.json')))).status, 200);
  await write(at('cursor', 'other.json'), '{"secret":1}');
  await assert.rejects(guardFile(config, at('cursor', 'other.json')), { code: 'PATH_NOT_ALLOWED' });

  const openSvc = createSystemOpenService(async () => undefined);
  await assert.rejects(openSvc.open({ path: sharedScript, mode: 'file' }, config), { code: 'FILE_BLOCKED' });
});
