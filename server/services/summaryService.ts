import { combineStates, connectionState } from '../../shared/availability.js';
import type { HarnessMcp, PluginItem, RadarConfig, SummaryResponse } from '../../shared/contracts/index.js';
import { collectionName, legacyCollections } from '../../shared/library.js';
import type { Redactor } from '../security/redact.js';
import { getPlaybooks } from './playbooksService.js';
import type { ScanService } from './scanService.js';

interface Sections {
  includeProjects: boolean;
  includePlaybooks: boolean;
  includeNotes: boolean;
}

const sectionsLimit = 30;

function inline(text: string, limit = 180): string {
  return text.replace(/[\s\u0000-\u001f]+/g, ' ').trim().slice(0, limit).replace(/[\\|`<>]/g, '\\$&');
}

function mcpSummary(links: HarnessMcp[], plugins: PluginItem[]) {
  const suffix = { found: '', disabled: ' (выкл.)', unknown: ' (статус неясен)', ambiguous: ' (несколько источников)', missing: '' };
  return [...new Set(links.map(link => link.harnessId))].map(id => {
    const states = links.filter(link => link.harnessId === id).map(link => connectionState(plugins, link));
    return id + suffix[combineStates(states)];
  }).join(', ');
}

export async function buildSummary(
  config: RadarConfig, scan: ScanService, redactor: Redactor, sections: Sections,
): Promise<SummaryResponse> {
  const snapshot = await scan.getScan({ includeNotes: sections.includeNotes });
  const [projects, playbooks] = await Promise.all([
    sections.includeProjects ? scan.getProjects() : undefined,
    sections.includePlaybooks ? getPlaybooks(config, snapshot) : undefined,
  ]);
  const global = snapshot.skills.filter(skill => skill.origin === 'global');
  const display = (name: string, title?: string) => '- ' + inline(name) + (title ? ' · ' + inline(title) : '');
  const scenarios = [
    ...global.filter(skill => skill.isScenario).map(skill => display(skill.name, skill.displayName)),
    ...legacyCollections(snapshot, playbooks ?? null).map(item => display(collectionName(item), item.title)),
  ];
  const radar = global.filter(skill => skill.isRadar).slice(0, sectionsLimit)
    .map(skill => display(skill.name, skill.displayName));
  const lines = [
    '# Skills Radar',
    '',
    'Снимок среды от ' + snapshot.scannedAt,
    '',
    '## Агенты',
    ...snapshot.harnesses.map(harness =>
      `- ${harness.displayName} · ${harness.status} · скиллов ${harness.skillCount}, плагинов ${harness.pluginCount}, MCP ${harness.mcpCount}`),
    '',
    '## Глобальные скиллы',
    ...global.filter(skill => !skill.isScenario && !skill.isRadar).slice(0, sectionsLimit)
      .map(skill => display(skill.name, skill.displayName)),
    ...(scenarios.length ? ['', '## Сценарии', ...scenarios.slice(0, sectionsLimit)] : []),
    ...(radar.length ? ['', '## Radar', ...radar] : []),
    '',
    '## Плагины',
    ...snapshot.plugins.slice(0, sectionsLimit).map(plugin => '- ' + inline(plugin.displayName) + ' · ' + plugin.harnessId),
    '',
    '## MCP',
    ...snapshot.mcpServers.slice(0, sectionsLimit).map(mcp => '- ' + inline(mcp.name) + ' · '
      + mcpSummary(mcp.connections, snapshot.plugins)),
  ];
  if (snapshot.hooks?.length) {
    lines.push('', '## Хуки (' + snapshot.hooks.length + ')', ...snapshot.hooks.slice(0, sectionsLimit)
      .map(hook => `- ${inline(hook.name)} · ${hook.source} · ${inline(hook.event)}${hook.projectName ? ' · ' + inline(hook.projectName) : ''}`));
  }
  if (projects) {
    lines.push('', '## Проекты (' + projects.data.length + ')', ...projects.data.slice(0, sectionsLimit)
      .map(project => '- ' + inline(project.rootId + '/' + project.relativePath) + ' · ' + inline(project.markers.join(', '))));
  }
  if (sections.includeNotes) {
    lines.push('', '## Заметки', ...Object.entries(snapshot.notes.notes).slice(0, sectionsLimit)
      .map(([key, note]) => {
        const comment = redactor.redactText(note.comment, '.md').content;
        return '- ' + inline(key) + ' · ' + inline(note.status) + (comment ? ' · ' + inline(comment) : '');
      }));
  }
  const { content } = redactor.redactText(lines.join('\n') + '\n', '.md');
  return { format: 'markdown', generatedAt: new Date().toISOString(), charCount: content.length, content };
}
