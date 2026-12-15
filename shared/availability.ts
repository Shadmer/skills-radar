import type { HarnessId, HarnessMcp, HarnessReport, McpMatrixEntry, PluginItem, ResolvedPlaybookMcp } from './contracts/index.js';

export type CoverageState = 'found' | 'missing' | 'disabled' | 'unknown' | 'ambiguous';

// The catalog reports the explicit setting. Collection coverage also needs a readable manifest.
export function isActivePlugin(plugin: PluginItem): boolean {
  return plugin.isEnabled === true;
}

export function pluginStatusLabel(plugin: PluginItem): string {
  if (isActivePlugin(plugin)) return 'Включён в настройках';
  return plugin.isEnabled === false ? 'Выключен' : 'Статус неизвестен';
}

export function pluginStatusDetail(plugin: PluginItem): string {
  if (plugin.harnessId === 'codex') {
    if (!plugin.manifestPath) return 'Есть запись в config.toml. Манифест плагина в кэше Codex недоступен.';
    if (plugin.isEnabled === null) return 'Файлы найдены в кэше Codex. По config.toml неясно, включён ли плагин.';
    return 'Статус взят из config.toml. Radar не проверяет запуск плагина.';
  }
  if (plugin.harnessId === 'antigravity') {
    if (plugin.isEnabled === null) return 'В plugin.json не указано, включён ли плагин в Antigravity.';
    return 'Статус взят из plugin.json. Radar не проверяет запуск плагина.';
  }
  return 'Radar не проверяет запуск плагина.';
}

export function combineStates(states: CoverageState[]): CoverageState {
  if (!states.length) return 'missing';
  if (states.length === 1) return states[0];
  return states.every(state => state === 'disabled') ? 'disabled' : 'ambiguous';
}

function matchingPlugins(plugins: PluginItem[], id: HarnessId, reference: string): PluginItem[] {
  const name = reference.trim().toLowerCase();
  const matches = (value: string) => value.trim().toLowerCase() === name;
  return plugins.filter(plugin => plugin.harnessId === id && (
    matches(plugin.slug) || matches(plugin.id) ||
    (plugin.marketplace && matches(plugin.slug + '@' + plugin.marketplace))));
}

export function pluginState(plugins: PluginItem[], id: HarnessId, reference: string): CoverageState {
  const candidates = matchingPlugins(plugins, id, reference);
  return combineStates(candidates.map(plugin => {
    if (plugin.isEnabled === false) return 'disabled';
    return isActivePlugin(plugin) && plugin.manifestPath ? 'found' : 'unknown';
  }));
}

export function ownerState(plugins: PluginItem[], id: HarnessId, owner?: string | null): CoverageState {
  const state = owner ? pluginState(plugins, id, owner) : 'missing';
  return state === 'missing' ? 'unknown' : state;
}

function mcpOwnerState(plugins: PluginItem[], id: HarnessId, owner?: string | null): CoverageState {
  if (!owner) return 'unknown';
  const candidates = matchingPlugins(plugins, id, owner);
  if (!candidates.length) return 'unknown';
  return combineStates(candidates.map(plugin => {
    if (plugin.isEnabled === false) return 'disabled';
    if (plugin.manifestPath) return 'found';
    return 'unknown';
  }));
}

export function connectionState(plugins: PluginItem[], connection: HarnessMcp): CoverageState {
  if (connection.isEnabled === false) return 'disabled';
  if (connection.source === 'plugin') {
    return mcpOwnerState(plugins, connection.harnessId, connection.pluginName);
  }
  return 'found';
}

export function resolveCollectionMcps(
  names: readonly string[], servers: readonly McpMatrixEntry[], plugins: PluginItem[],
): ResolvedPlaybookMcp[] {
  return names.map(name => {
    const links = servers.find(server => server.name.toLowerCase() === name.toLowerCase())?.connections ?? [];
    const harnesses = [...new Set(links.filter(link => connectionState(plugins, link) === 'found')
      .map(link => link.harnessId))];
    return { name, harnesses, isAvailable: harnesses.length > 0 };
  });
}

export function mcpWarning(plugins: PluginItem[], connections: HarnessMcp[]): string {
  const states = connections.map(link => connectionState(plugins, link));
  if (!states.length) return 'Нет подключений';
  if (states.every(state => state === 'disabled')) return 'Отключён';
  if (!states.includes('found')) return 'Статус неясен';
  return states.includes('disabled') ? 'Часть подключений отключена' : '';
}

// Shared means configured in multiple installed harnesses, even if an enable flag was omitted.
export function sharedMcp(connections: HarnessMcp[], harnesses: HarnessReport[], plugins: PluginItem[]) {
  const installed = new Set(harnesses.filter(h => h.status === 'installed').map(h => h.id));
  const registered = connections.filter(c => installed.has(c.harnessId) && connectionState(plugins, c) !== 'disabled');
  return new Set(registered.map(c => c.harnessId)).size > 1;
}
