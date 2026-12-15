import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';

import { parseClaudeCodexHooks } from '../scanners/hookParsers.js';
import { createRedactor, parseStructured, REDACTED } from '../security/redact.js';
import { makeFixture } from './fixtures.js';

test('hook commands mask unprefixed credentials in previews and never use a private value as scriptPath', async t => {
  const { config, at } = await makeFixture(t);
  const redactor = createRedactor(config.security);
  const dir = at('codex');
  const meta = { source: 'codex', scope: 'global', configPath: join(dir, 'hooks.json'), redactor } as const;
  for (const command of [
    'run --api-key=opaque-a',
    'run --password opaque-b',
    'run --token "two words opaque-c"',
    'run --env FOO=opaque-d',
    'env FOO=opaque-e run',
    'run -AccessKey:opaque-f',
    'run --client-secret "./opaque-g.ps1"',
    'run && SERVICE_TOKEN=opaque-h check',
    'run --token\nopaque-i',
    'run; $script:apiKey = "opaque-m"',
    'run; $env:FOO = "opaque-n"',
    'run --url=https://example.com/api?token=opaque-o',
    'run "https://example.com/path#opaque-p.js"',
    'run --url https://opaque-q@example.com/path',
    'run https://demo:opaque-r@example.com/path',
    'run --url="https://example.com/path?q=opaque-s&token=opaque-t"',
  ]) {
    const data = { hooks: { Stop: [{ command }] } };
    const [item] = parseClaudeCodexHooks(data, meta);
    assert.ok(item.command.includes(REDACTED));
    assert.equal(item.scriptPath, null);
    assert.doesNotMatch(JSON.stringify(item), /opaque/);
    const preview = redactor.redactText(JSON.stringify(data), '.json');
    assert.equal(preview.count, 1);
    assert.doesNotMatch(preview.content, /opaque/);
  }
  const safe = 'node "./scripts/run.js" --quiet --author demo --port=80 --url=https://example.com:8080/users/@alice';
  const [clean, protectedItem] = parseClaudeCodexHooks({ Stop: [
    { command: safe }, { command: safe + ' --api-key=opaque-j' },
  ] }, meta);
  assert.equal(clean.command, safe);
  assert.equal(protectedItem.scriptPath, join(dir, 'scripts', 'run.js'));
  assert.doesNotMatch(protectedItem.command, /opaque/);
  assert.equal(redactor.redactText(JSON.stringify({ command: safe }), '.json').count, 0);
  assert.doesNotMatch(redactor.redactText('command = "run --password opaque-k"', '.toml').content, /opaque/);
  assert.doesNotMatch(redactor.redactText('run --token opaque-l', '.ps1').content, /opaque/);
});

test('redact masks nested blocks, secrets and token prefixes in JSON', async t => {
  const { config } = await makeFixture(t);
  const { redactText } = createRedactor(config.security);
  const secrets = [
    'sk-fixtureOnly', 'ghp_fixtureOnly', 'gho_fixtureOnly', 'ctx7sk-fixtureOnly',
    'Bearer fixtureOnly', 'AIzaFixtureOnly', 'xoxb-fixtureOnly',
  ];
  const payload = {
    mcpServers: {
      fixture: {
        env: { PUBLIC_NAME: 'opaque-env' }, headers: { 'X-API-Key': 'opaque-header' },
        http_headers: { 'X-Custom': 'opaque-http-header' }, httpHeaders: { Any: 'opaque-camel' },
        key: 'opaque-key', password: 'opaque-password', deeply: { api_key: 'opaque-api' },
        credentials: { address: 'opaque-credentials' }, url: 'https://user:opaque-url@example.com/path',
        args: ['--quiet', '--api-key', 'opaque-arg', '--set=opaque-inline'], list: secrets, command: 'npx',
      },
    },
  };
  const { content, count } = redactText(JSON.stringify(payload), '.json');
  const item = JSON.parse(content).mcpServers.fixture;
  assert.equal(item.command, 'npx');
  assert.equal(item.env, REDACTED);
  assert.equal(item.headers, REDACTED);
  assert.equal(item.http_headers, REDACTED);
  assert.equal(item.httpHeaders, REDACTED);
  assert.deepEqual(item.args, ['--quiet', REDACTED, REDACTED, REDACTED]);
  assert.equal(count, 19);
  assert.doesNotMatch(content, /opaque-|fixtureOnly/i);
});

test('redact handles TOML tables and YAML, and fails closed on malformed config', async t => {
  const { config } = await makeFixture(t);
  const { redactText } = createRedactor(config.security);
  const toml = [
    'flag = true',
    '# a comment containing opaque-value',
    '[mcp_servers.fixture]',
    'command = "node"',
    '[mcp_servers.fixture.http_headers]',
    '"X-Custom" = "opaque-value"',
    '[mcp_servers.fixture.env]',
    'NAME = "opaque-value"',
  ].join('\n');
  const result = redactText(toml, '.toml');
  assert.equal(result.count, 2);
  assert.doesNotMatch(result.content, /opaque-value/);
  assert.deepEqual(JSON.parse(JSON.stringify(parseStructured(result.content, '.toml'))), {
    flag: true, mcp_servers: { fixture: { command: 'node', http_headers: REDACTED, env: REDACTED } },
  });

  const yaml = redactText('services:\n  env:\n    ANY: opaque-yaml\n  value: safe\n', '.yml');
  assert.equal(yaml.count, 1);
  assert.match(yaml.content, /value: safe/);
  assert.doesNotMatch(yaml.content, /opaque-yaml/);
  assert.deepEqual(redactText('{"password": "unclosed', '.json'), { content: REDACTED, count: 1 });
  assert.deepEqual(redactText('named: &a [hello]\naliased: *a', '.yaml'), { content: REDACTED, count: 1 });
});

test('redact preserves plugin author metadata and still masks auth fields', async t => {
  const { config } = await makeFixture(t);
  const { redactText } = createRedactor(config.security);
  const manifest = { name: 'chrome-devtools-plugin', author: { name: 'Fixture Author' } };
  const metadata = redactText(JSON.stringify(manifest), '.json');
  assert.equal(metadata.count, 0);
  assert.deepEqual(JSON.parse(metadata.content), manifest);

  const auth = {
    auth: { value: 'sample-credential' },
    authorization: 'sample-credential',
    'x-auth-token': 'sample-credential',
    basicAuth: 'sample-credential',
    proxyAuthorization: 'sample-credential',
    oauth: { value: 'sample-credential' },
  };
  const result = redactText(JSON.stringify({ ...manifest, ...auth }), '.json');
  assert.equal(result.count, Object.keys(auth).length);
  assert.deepEqual(JSON.parse(result.content), {
    ...manifest,
    ...Object.fromEntries(Object.keys(auth).map(key => [key, REDACTED])),
  });
});
