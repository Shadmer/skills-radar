import { FileText, Plug } from 'lucide-react';
import { pluginStatusDetail } from '../../../shared/availability.js';
import type { NoteKey, PluginItem, ScanSnapshot, SkillItem } from '../../../shared/contracts/index.js';
import { mcpPreview, pluginSummary } from '../../../shared/labels.js';
import type { Go } from '../state/useNavigation.js';
import { OpenPathButtons } from './OpenPathButtons.js';
import { Badge } from './StatusBadge.js';
import '../styles/plugin.css';

interface PluginInsideProps {
  plugin: PluginItem;
  scan: ScanSnapshot;
  libraryId?: string;
  onOpenFile: (path: string, title: string, noteKey?: NoteKey) => void;
  onGo?: Go;
}

function matchesPluginOwner(plugin: PluginItem, owner?: string | null): boolean {
  if (!owner) return false;
  return owner === plugin.slug || Boolean(plugin.marketplace && owner === `${plugin.slug}@${plugin.marketplace}`);
}

function findPluginSkill(skills: SkillItem[], plugin: PluginItem, skillName: string): SkillItem | undefined {
  return skills.find(
    (s) => s.origin === 'harness-plugin'
      && s.harnessIds.includes(plugin.harnessId)
      && s.name === skillName
      && matchesPluginOwner(plugin, s.pluginName),
  );
}

export function PluginSkills({ plugin, scan, onOpenFile }: Pick<PluginInsideProps, 'plugin' | 'scan' | 'onOpenFile'>) {
  return (
    <div className="plugin-chip-row">
      {plugin.skillNames.map(name => {
        const skill = findPluginSkill(scan.skills, plugin, name);
        if (!skill?.filePath) return <span key={name} className="badge mono">{name}</span>;
        return (
          <button key={name} type="button" className="btn btn-sm"
            title={'Открыть SKILL.md · ' + skill.name}
            onClick={() => onOpenFile(skill.filePath, plugin.displayName + ' · ' + skill.name)}>
            <FileText size={13} aria-hidden="true" /> {name}
          </button>
        );
      })}
    </div>
  );
}

export function PluginInside({ plugin, scan, libraryId, onOpenFile, onGo }: PluginInsideProps) {
  const pluginMcps = scan.mcpServers.filter((entry) =>
    entry.connections.some(
      (link) => link.source === 'plugin' && link.harnessId === plugin.harnessId && matchesPluginOwner(plugin, link.pluginName),
    ),
  );
  const diskPath = plugin.dirPath || plugin.manifestPath;
  const metaParts = [plugin.slug, plugin.marketplace]
    .filter((value): value is string => Boolean(value))
    .filter((value, index, list) => list.findIndex((item) => item.toLowerCase() === value.toLowerCase()) === index);

  return (
    <section className="plugin-inside" aria-label="Что внутри плагина">
      <div className="prism-kicker">Что внутри плагина</div>
      {metaParts.length > 0 && <span className="prism-code">{metaParts.join(' · ')}</span>}
      <span className="panel-subtitle">{pluginStatusDetail(plugin)}</span>
      {plugin.shortDescription && plugin.shortDescription !== pluginSummary(plugin) && (
        <p className="item-desc">{plugin.shortDescription}</p>
      )}

      <div className="plugin-inside-section">
        <span className="field-label">{plugin.manifestPath ? `Скиллы (${plugin.skillNames.length})` : 'Скиллы'}</span>
        {plugin.skillNames.length > 0 ? (
          <PluginSkills plugin={plugin} scan={scan} onOpenFile={onOpenFile} />
        ) : (
          <span className="panel-subtitle">
            {plugin.manifestPath ? 'В плагине нет отдельных скиллов.' : 'Состав плагина неизвестен.'}
          </span>
        )}
      </div>

      {pluginMcps.length > 0 && (
        <div className="plugin-inside-section">
          <span className="field-label">MCP-серверы ({pluginMcps.length})</span>
          <div className="plugin-chip-row">
            {pluginMcps.map((entry) => {
              const preview = mcpPreview(entry, scan.plugins);
              return onGo ? (
                <button
                  key={entry.name}
                  type="button"
                  className="btn btn-sm"
                  title={`Перейти к MCP-серверу ${preview.title}`}
                  onClick={() => onGo('mcp', preview.title)}
                >
                  <Plug size={13} aria-hidden="true" /> {preview.title}
                </button>
              ) : (
                <Badge key={entry.name} tone="info">{preview.title}</Badge>
              );
            })}
          </div>
        </div>
      )}

      {diskPath && (
        <div className="plugin-inside-section">
          <span className="field-label">На диске</span>
          <span className="prism-code plugin-disk-path">{diskPath}</span>
          <div className="prism-actions">
            <OpenPathButtons
              filePath={plugin.manifestPath}
              dirPath={plugin.dirPath}
              libraryId={libraryId}
              fileLabel="Открыть plugin.json"
              revealLabel="В папке"
            />
          </div>
        </div>
      )}
    </section>
  );
}
