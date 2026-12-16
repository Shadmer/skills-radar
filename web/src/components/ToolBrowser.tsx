import {
  Radar, Workflow, Braces, Bug, Clapperboard, ClipboardList, CodeXml, FileSearch, FileText,
  FolderSearch, Gamepad2, Hammer, Layers, LayoutPanelLeft, Megaphone, MonitorCheck, Package, Palette,
  PenTool, Search, ShieldCheck, Wand,
} from 'lucide-react';
import { useState } from 'react';
import { pluginStatusLabel } from '../../../shared/availability.js';
import { catalogTags } from '../../../shared/tags.js';
import { MarkdownView } from './MarkdownView.js';
import { favoriteKey, skillTitle, skillCommand } from '../../../shared/library.js';
import { FavoriteButton } from '../state/Favorites.js';
import type { PluginItem, ScanSnapshot, SkillItem } from '../../../shared/contracts/index.js';
import { SkillConnections, type SkillLinks } from './SkillConnections.js';
import { pluginSummary, skillSummary } from '../../../shared/labels.js';
import type { Go } from '../state/useNavigation.js';
import { scenarioBadge, skillGroup, skillSourceLabel } from '../utils/catalogFilter.js';
import { harnessLabel, pluginSourceLabel } from '../utils/format.js';
import { CatalogActions, type CatalogHandlers } from './CatalogActions.js';
import { PluginSource, type SkillHandlers } from './CatalogCells.js';
import { InvokeBox } from './InvokeBox.js';
import { PluginInside } from './PluginInside.js';
import { PrismBrowser } from './PrismBrowser.js';
import { Badge } from './StatusBadge.js';

const symbols = new Map(Object.entries({
  'ux-scenario-review': MonitorCheck, 'frontend-design': LayoutPanelLeft,
  'ai-code-hygiene': CodeXml, 'debugging-and-error-recovery': Bug, 'find-skills': FolderSearch,
  'design-reference-analysis': FileSearch, 'api-and-interface-design': Braces, hallmark: PenTool,
  'security-and-hardening': ShieldCheck, 'choose-design-system': Palette, 'apply-design-system': Wand,
  development: CodeXml, design: Palette, planning: ClipboardList, research: Search, quality: ShieldCheck,
  debugging: Bug, workshops: Hammer, gamedev: Gamepad2, video: Clapperboard,
  marketing: Megaphone, documents: FileText, writing: PenTool,
}));

interface Props extends CatalogHandlers, SkillLinks {
  rememberSkill: (id: string) => void;
  onCopiedCommand?: SkillHandlers['onCopiedCommand'];
  onGo?: Go;
  scan: ScanSnapshot;
  skills: SkillItem[];
  grouped?: boolean;
  selectedId?: string;
  plugins?: PluginItem[];
  onPick: (id: string) => void;
}

function SourceNote({ content }: { content: string }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="library-details" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>Локальная версия (SOURCE.md)</summary>
      {open && <MarkdownView content={content} />}
    </details>
  );
}

function ScenarioGuide({ skill }: { skill: SkillItem }) {
  const { scenarioWhen, scenarioSteps } = skill;
  if (!skill.isScenario || (!scenarioWhen && !scenarioSteps?.length)) return null;
  return (
    <div className="reader-scenario">
      {scenarioWhen && (
        <section>
          <h3>Когда использовать</h3>
          <p>{scenarioWhen}</p>
        </section>
      )}
      {!!scenarioSteps?.length && (
        <section>
          <h3>Что будет сделано</h3>
          <ol>{scenarioSteps.map((step, index) => <li key={index}>{step}</li>)}</ol>
        </section>
      )}
    </div>
  );
}

export function ToolBrowser({
  scan, skills, grouped, selectedId, plugins = [], onPick, onCopiedCommand, onGo,
  playbooks, openCollection, openSkill, rememberSkill, ...actions
}: Props) {
  const notes = scan.notes.notes;

  if (skills.length) {
    const skillRows = skills.map((skill) => {
      const note = notes[skill.noteKey];
      return {
        id: skill.id,
        title: skillTitle(skill),
        group: grouped ? skillGroup(skill) : undefined,
        badge: scenarioBadge(skill),
        subtitle: [skillSourceLabel(skill), ...skill.harnessIds.map(harnessLabel)].join(' · '),
        tags: catalogTags(skill, note),
        icon: skill.isRadar ? Radar : skill.isScenario ? Workflow : symbols.get(skill.name) ?? symbols.get(skill.category ?? '') ?? Layers,
        skill,
        note,
      };
    });
    const initialId = skillRows.find(row => row.id === selectedId)?.id;
    return (
      <PrismBrowser
        items={skillRows}
        initialId={initialId}
        onPick={onPick}
        startOpen={!!initialId}
        label="Скиллы и сценарии"
        activeTags={actions.activeTags}
        onToggleTag={actions.onToggleTag}
      >
        {({ skill, title, note, badge }, index) => {
          const summary = skillSummary(skill);
          const original = skill.description.trim();
          const connections = (
            <SkillConnections scan={scan} skill={skill} playbooks={playbooks} openSkill={openSkill}
              openCollection={openCollection} rememberSkill={rememberSkill} onOpenFile={actions.onOpenFile} />
          );
          return (
            <>
              <div className="reader-heading">
                <div className="prism-kicker-row">
                  <div className="prism-kicker">{index + 1} / {skills.length} &nbsp; · &nbsp; {skillSourceLabel(skill)}</div>
                  {badge && <Badge tone={badge.tone}>{badge.text}</Badge>}
                </div>
                <FavoriteButton id={favoriteKey(skill)} title={title} />
              </div>
              <div className="prism-lead">
                <h2 className="prism-title">{title}</h2>
              </div>
              <p>{summary}</p>
              {skill.bundledFor && <p className="item-desc">{skillCommand(skill)
                ? 'Скопируй запрос в чат с агентом на этом компьютере. Подключать помощника заранее не нужно.'
                : 'Папка входящих недоступна. Проверь путь в «Источниках».'}</p>}
              <InvokeBox text={skillCommand(skill)} onCopied={onCopiedCommand} />
              <ScenarioGuide skill={skill} />
              {skill.isScenario && connections}
              {skill.isLocalFork && (
                skill.sourceNote ? (
                  <SourceNote content={skill.sourceNote} />
                ) : (
                  <Badge tone="warn">Локальная версия</Badge>
                )
              )}
              {skill.harnessIds.length > 0 && (
                <div className="prism-presence" title="Radar проверяет расположение файлов. Запуск у агента проверяется отдельно.">
                  <span>По настройкам агентов</span>
                  {skill.harnessIds.map(id => <strong key={id}>{harnessLabel(id)}</strong>)}
                </div>
              )}
              {original && original !== summary && (
                <details className="library-details">
                  <summary>Полное описание</summary>
                  <p>{original}</p>
                </details>
              )}
              <CatalogActions item={skill} note={note} {...actions} />
              {!skill.isScenario && connections}
            </>
          );
        }}
      </PrismBrowser>
    );
  }

  const pluginRows = plugins.map((plugin) => {
    const note = notes[plugin.noteKey];
    return {
      id: plugin.id,
      title: plugin.displayName,
      icon: Package,
      plugin,
      note,
      tags: catalogTags(plugin, note),
      subtitle: [pluginSourceLabel(plugin.harnessId, plugin.group), pluginStatusLabel(plugin)].join(' · '),
    };
  });
  return (
    <PrismBrowser
      items={pluginRows}
      initialId={selectedId}
      startOpen={!!selectedId}
      onPick={onPick}
      label="Плагины"
      activeTags={actions.activeTags}
      onToggleTag={actions.onToggleTag}
    >
      {({ plugin, title, note }, index) => {
        const invoke = Array.isArray(plugin.defaultPrompt) ? plugin.defaultPrompt.join('\n') : plugin.defaultPrompt;
        return (
          <>
            <div className="prism-kicker">{index + 1} / {plugins.length} &nbsp; · &nbsp; Плагин</div>
            <div className="prism-lead">
              <h2 className="prism-title">{title}</h2>
              {plugin.version && <span className="prism-code">v{plugin.version}</span>}
            </div>
            <p>{pluginSummary(plugin)}</p>
            <PluginSource plugin={plugin} />
            {invoke && <InvokeBox text={invoke} label="Пример из плагина" />}
            <PluginInside
              plugin={plugin}
              scan={scan}
              libraryId={actions.libraryId}
              onOpenFile={actions.onOpenFile}
              onGo={onGo}
            />
            <CatalogActions item={plugin} note={note} hideOpenButtons {...actions} />
          </>
        );
      }}
    </PrismBrowser>
  );
}
