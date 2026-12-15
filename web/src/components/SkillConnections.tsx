import { FileText } from 'lucide-react';
import type { PlaybooksResponse, ScanSnapshot, SkillItem } from '../../../shared/contracts/index.js';
import { collectionPreview, type Collection } from '../../../shared/collections/catalog.js';
import { favoriteKey, legacyCollections, skillTitle } from '../../../shared/library.js';
import { canPreviewSkill } from './CatalogActions.js';

export interface SkillLinks {
  playbooks: PlaybooksResponse | null;
  openCollection: (item: Collection) => void;
  openSkill: (id: string) => void;
}

interface Props extends SkillLinks {
  scan: ScanSnapshot;
  skill: SkillItem;
  rememberSkill: (id: string) => void;
  onOpenFile: (path: string, title: string) => void;
}

// Only names from metadata are matched. Actual paths always come from the scan.
function matchesName(item: SkillItem, name: string) {
  const owner = item.pluginName?.split('@')[0];
  return item.name.toLowerCase() === name
    || Boolean(owner && (owner + ':' + item.name).toLowerCase() === name);
}

function resolveName(skills: SkillItem[], name: string) {
  const key = name.toLowerCase();
  const matches = skills.filter(item => matchesName(item, key));
  const local = matches.filter(item => item.origin === 'global');
  return local.length ? local : matches;
}

function linkedSkills(skills: SkillItem[], skill: SkillItem) {
  // A plugin can be referenced both as "paint" and "demo:paint".
  const unique = new Map<string, SkillItem | string>();
  for (const ref of skill.skillRefs ?? []) {
    const matches = resolveName(skills, ref).filter(item => item.id !== skill.id &&
      (item.origin !== 'harness-plugin' || canPreviewSkill(item)));
    if (!matches.length) unique.set('missing:' + ref.toLowerCase(), ref);
    for (const item of matches) unique.set(item.filePath || item.id, item);
  }
  return [...unique.values()];
}

export function SkillConnections({ scan, skill, playbooks, openCollection, openSkill, rememberSkill, onOpenFile }: Props) {
  const files = skill.relatedFiles ?? [];
  const links = linkedSkills(scan.skills, skill);
  const usedBy = scan.skills.filter(item => item.isScenario && item.id !== skill.id &&
    item.skillRefs?.some(ref => matchesName(skill, ref.toLowerCase()) &&
      (skill.origin === 'global' || resolveName(scan.skills, ref).some(match => match.id === skill.id))));
  const legacy = legacyCollections(scan, playbooks).filter(item =>
    item.skills.some(ref => matchesName(skill, ref.name.toLowerCase())));

  function skillLink(item: SkillItem) {
    const title = skillTitle(item);
    const plugin = item.origin === 'harness-plugin';
    function open() {
      if (plugin) return onOpenFile(item.filePath, title);
      rememberSkill(skill.id);
      openSkill(item.id);
    }
    return (
      <button className="btn btn-sm" key={item.filePath || item.id} type="button" onClick={open} title={item.name}>
        {title}{plugin && item.pluginName ? ' · ' + item.pluginName : ''}
      </button>
    );
  }

  return (
    <>
      {links.length > 0 && (
        <details className="reader-details">
          <summary>Какие навыки использует агент · {links.length}</summary>
          <div className="reader-chips">
            {links.map(entry => typeof entry === 'string'
              ? <span className="reader-missing" key={'missing:' + entry}>{entry} · не найден</span>
              : skillLink(entry))}
          </div>
        </details>
      )}
      {files.length > 0 && (
        <details className="reader-details">
          <summary>Материалы · {files.length}</summary>
          <div className="reader-files">
            {files.map(file => (
              <button type="button" className="btn btn-sm" key={file.path}
                onClick={() => onOpenFile(file.path, skillTitle(skill) + ' · ' + file.name)}>
                <FileText size={14} aria-hidden="true" />{file.name}
              </button>
            ))}
          </div>
        </details>
      )}
      {usedBy.length > 0 && (
        <section className="reader-skills">
          <h3>Сценарии с этим скиллом</h3>
          <div className="reader-chips">{usedBy.map(skillLink)}</div>
        </section>
      )}
      {legacy.length > 0 && (
        <details className="reader-details">
          <summary>В старых форматах · {legacy.length}</summary>
          <div className="reader-chips">
            {legacy.map(item => (
              <button type="button" className="btn btn-sm" key={favoriteKey(item)}
                onClick={() => { rememberSkill(skill.id); openCollection(item); }}>
                {collectionPreview(item).title}
              </button>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
