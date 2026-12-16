import { isActivePlugin, pluginStatusDetail, pluginStatusLabel } from '../../../shared/availability.js';
import { skillTitle, skillCommand } from '../../../shared/library.js';
import type { PluginItem, SkillItem } from '../../../shared/contracts/index.js';
import { pluginSummary, skillSummary } from '../../../shared/labels.js';
import { scenarioBadge, skillSourceLabel } from '../utils/catalogFilter.js';
import { harnessLabel, pluginSourceLabel } from '../utils/format.js';
import type { CatalogHandlers } from './CatalogActions.js';
import { CopyButton } from './CopyButton.js';
import { Badge } from './StatusBadge.js';

export interface SkillHandlers extends CatalogHandlers {
  onCopiedCommand: (text: string) => void;
}

export function SkillInfo({ skill, openSkill }: { skill: SkillItem; openSkill: (id: string) => void }) {
  const summary = skillSummary(skill);
  const original = skill.description.trim();
  const title = skillTitle(skill);
  return (
    <div className="field-group">
      <button type="button" className="library-title" onClick={() => openSkill(skill.id)}>{title}</button>
      {title !== skill.name && !skill.duplicatePath && !skill.bundledFor && <span className="panel-subtitle mono">${skill.name}</span>}
      <span className="library-summary">{summary}</span>
      {original && original !== summary && (
        <details className="library-details">
          <summary>Полное описание</summary>
          <p>{original}</p>
        </details>
      )}
    </div>
  );
}

export function SkillSource({ skill }: { skill: SkillItem }) {
  const badge = scenarioBadge(skill);
  return (
    <div className="library-source">
      <span title={skill.pluginName ?? undefined}>
        {skillSourceLabel(skill)}
      </span>
      {badge && <Badge tone={badge.tone}>{badge.text}</Badge>}
      {skill.harnessIds.length > 0 && <span>{skill.harnessIds.map(harnessLabel).join(' · ')}</span>}
      {skill.isLocalFork && <Badge tone="warn">Локальная версия</Badge>}
    </div>
  );
}

export function SkillInvoke({
  skill, onCopiedCommand,
}: {
  skill: SkillItem;
  onCopiedCommand: SkillHandlers['onCopiedCommand'];
}) {
  const text = skillCommand(skill);
  if (!text) return skill.bundledFor ? <span>Проверь папку входящих в «Источниках»</span> : null;
  return (
    <div className="library-command">
      <span className="command-text" title={skill.commandHint ?? undefined}>{text}</span>
      <CopyButton
        text={text}
        label="Копировать"
        title={`Скопировать «${text}»`}
        onCopied={() => onCopiedCommand(text)}
      />
    </div>
  );
}

export function PluginInfo({ plugin }: { plugin: PluginItem }) {
  const title = plugin.displayName;
  return (
    <div className="field-group">
      <strong className="library-title">
        {title}
        {plugin.version && <span className="panel-subtitle mono"> v{plugin.version}</span>}
      </strong>
      <span className="library-summary">{pluginSummary(plugin)}</span>
    </div>
  );
}

export function PluginSource({ plugin }: { plugin: PluginItem }) {
  return (
    <div className="library-source">
      <span>{pluginSourceLabel(plugin.harnessId, plugin.group)}</span>
      <Badge tone={isActivePlugin(plugin) ? 'ok' : 'neutral'} title={pluginStatusDetail(plugin)}>
        {pluginStatusLabel(plugin)}
      </Badge>
      {plugin.workshopRelease && <Badge title={plugin.workshopRelease.source}>Мастерская</Badge>}
    </div>
  );
}
