import { basename } from 'node:path';

import { connectionState, sharedMcp } from '../../shared/availability.js';
import type { HarnessId, HarnessReport, McpMatrixEntry, PluginItem } from '../../shared/contracts/index.js';
import type { RawHarnessMcp } from '../harnesses/types.js';
import { maskTokenText, REDACTED, type Redactor } from '../security/redact.js';
import { asRecord, booleanOrNull, nonEmptyString, strings } from '../utils/values.js';

function safeNames(names: string[]) {
  return [...new Set(names)].map(name => maskTokenText(name)).filter(name => /^[\w.-]+$/.test(name)).sort();
}

export function projectMcps(
  servers: unknown, redactor: Redactor, harnessId: HarnessId, pluginName?: string, configPath?: string | null,
): RawHarnessMcp[] {
  return Object.entries(asRecord(servers)).flatMap(([name, value]) => {
    if (!/^[\w.-]+$/.test(name) || maskTokenText(name) !== name) return [];
    const raw = asRecord(value);
    const item = asRecord(redactor.redactValue(raw).value);

    const commandValue = nonEmptyString(item.command);
    const executable = commandValue && basename(commandValue.replaceAll('\\', '/'));
    const command = executable && /^[\w.-]+$/.test(executable) ? executable : null;
    const rawUrl = nonEmptyString(raw.url) ?? nonEmptyString(raw.serverUrl) ?? nonEmptyString(raw.httpUrl);
    const url = rawUrl && URL.canParse(rawUrl) ? new URL(rawUrl) : undefined;
    const hostname = url && ['http:', 'https:'].includes(url.protocol) ? url.hostname : null;
    const urlHost = hostname && maskTokenText(hostname) === hostname ? hostname : null;
    const explicit = typeof item.type === 'string' ? item.type.toLowerCase() : item.transport;

    return [{
      name, harnessId, pluginName, command, urlHost, source: pluginName ? 'plugin' : 'config',
      transport: command ? 'stdio' : explicit === 'sse' || url?.pathname.endsWith('/sse') ? 'sse'
        : urlHost ? 'streamable-http' : 'unknown',
      argsPreview: strings(item.args).slice(0, 24).map(arg => /^--?[\w.-]+$/.test(arg) ? arg : REDACTED),
      isEnabled: typeof item.disabled === 'boolean' ? !item.disabled : booleanOrNull(item.enabled),
      envKeys: safeNames([...Object.keys(asRecord(raw.env)), ...strings(raw.env_vars)]),
      headerKeys: safeNames(['headers', 'http_headers', 'httpHeaders', 'env_http_headers']
        .flatMap(key => Object.keys(asRecord(raw[key])))),
      configPath: configPath ?? null,
    }];
  });
}

export function buildMcpMatrix(rows: RawHarnessMcp[], harnesses: HarnessReport[], plugins: PluginItem[]): McpMatrixEntry[] {
  const byName = new Map<string, McpMatrixEntry>();
  for (const { name, ...connection } of rows) {
    const id = name.toLowerCase();
    const entry = byName.get(id) ?? { name, connections: [], isSharedAcrossInstalled: false, noteKey: `mcp:${id}` };
    // Keep the API's tri-state flag. The UI can resolve ambiguous owners from the accompanying plugin list.
    const state = connectionState(plugins, connection);
    connection.isEnabled = state === 'found' ? true : state === 'disabled' ? false : null;
    entry.connections.push(connection);
    byName.set(id, entry);
  }
  for (const entry of byName.values()) {
    entry.isSharedAcrossInstalled = sharedMcp(entry.connections, harnesses, plugins);
  }
  return [...byName.values()].sort((left, right) => left.name.localeCompare(right.name));
}
