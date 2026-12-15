import { FileText } from 'lucide-react';
import { collectionIssues } from '../../../shared/collections/coverage.js';
import type { ExternalKit, ScanSnapshot } from '../../../shared/contracts/index.js';
import { collectionNoteKey, collectionPreview, collectionSource, type Collection } from '../../../shared/collections/catalog.js';
import { collectionCommand, favoriteKey, kitShortcut, skillTitle } from '../../../shared/library.js';
import { FavoriteButton } from '../state/Favorites.js';
import { canPreviewSkill } from './CatalogActions.js';
import { InvokeBox } from './InvokeBox.js';
import { OpenPathButtons } from './OpenPathButtons.js';

interface Props {
  item: Collection;
  scan: ScanSnapshot;
  libraryId: string;
  onOpenFile: (path: string, title: string) => void;
}

function KitFiles({ kit, libraryId, onOpenFile }: Pick<Props, 'libraryId' | 'onOpenFile'> & { kit: ExternalKit }) {
  const files = [...kit.docs, ...kit.prompts];
  return (
    <details className="reader-details">
      <summary>Файлы набора</summary>
      <div className="reader-files">
        {files.map(file => (
          <button type="button" className="btn btn-ghost btn-sm" key={file.path}
            onClick={() => onOpenFile(file.path, kit.title + ' · ' + file.name)}>
            <FileText size={15} aria-hidden="true" />{file.path.slice(kit.path.length + 1).replaceAll('\\', '/')}
          </button>
        ))}
        <OpenPathButtons libraryId={libraryId} dirPath={kit.path} revealLabel="Открыть папку" compact />
      </div>
      {kit.assets.map(file => <div key={file.path} className="reader-file">
        <span>{file.name}</span>
        <OpenPathButtons libraryId={libraryId} filePath={file.path} compact />
      </div>)}
      <p className="prism-code">{kit.path}</p>
    </details>
  );
}

function Skills({ item, scan, onOpenFile }: Omit<Props, 'libraryId'>) {
  const plugins = 'promptTemplate' in item ? item.plugins ?? [] : [];
  if (!item.skills.length && !item.mcps?.length && !plugins.length) return null;
  const issues = collectionIssues(item, scan);
  function status(name: string, missing: string[], disabled: string[]) {
    if (disabled.includes(name)) return ' · отключён';
    if (missing.includes(name)) return ' · не найден';
    return '';
  }
  const list = 'prompts' in item && item.docs.find(doc =>
    /^SKILLS\.md$/i.test(doc.path.slice(item.path.length + 1)));
  const entries = item.skills.map(ref => {
    const candidates = scan.skills.filter(s => s.name.toLowerCase() === ref.name.toLowerCase() && canPreviewSkill(s));
    const bundled = 'bundledFilePath' in ref && ref.bundledFilePath;
    const external = !!(list && 'url' in ref && ref.url && !bundled && !candidates.length);
    return { ref, bundled, candidates, external };
  });
  const externalCount = entries.filter(row => row.external).length;
  return (
    <section className="reader-skills">
      <h3>Что входит</h3>
      <div className="reader-chips">
        {entries.map(({ ref, candidates, bundled, external }, i) => {
          if (external) return null;
          const copies = candidates.filter(s => s.duplicatePath);
          if (!bundled && copies.length > 1) return copies.map(skill => (
            <button type="button" className="btn btn-sm" key={skill.id}
              onClick={() => onOpenFile(skill.filePath, skillTitle(skill))}>{skillTitle(skill)}</button>
          ));
          const local = candidates.find(s => s.origin === 'global') ?? candidates[0];
          const file = bundled || local?.filePath;
          const source = 'url' in ref && ref.url ? 'по ссылке' : 'не найден';
          return file
            ? <button className="btn btn-sm" type="button" key={i} onClick={() => onOpenFile(file, ref.name)}>
                {ref.name}
              </button>
            : <span className="reader-missing" key={i}>{ref.name} · {source}</span>;
        })}
        {list && externalCount > 0 && (
          <button type="button" className="btn btn-sm" onClick={() => onOpenFile(list.path, item.title + ' · ' + list.name)}>
            <FileText size={14} aria-hidden="true" />Ссылки на внешние скиллы · {externalCount}
          </button>
        )}
        {item.mcps?.map((server, i) => <span className="reader-missing" key={'mcp-' + i}>
          MCP · {server.name}{status(server.name, issues.missingMcps, issues.disabledMcps)}
        </span>)}
        {plugins.map((name, i) => <span className="reader-missing" key={'plugin-' + i}>
          Плагин · {name}{status(name, issues.missingPlugins, issues.disabledPlugins)}
        </span>)}
      </div>
      {!!issues.disabledSkills.length && <p className="reader-tip">Отключённые скиллы · {issues.disabledSkills.join(', ')}</p>}
      {!!issues.unavailableHarnesses.length && <p className="reader-tip">Недоступные агенты · {issues.unavailableHarnesses.join(', ')}</p>}
    </section>
  );
}

export function KitReader({ item, scan, libraryId, onOpenFile }: Props) {
  const { title, summary } = collectionPreview(item);
  const note = scan.notes.notes[collectionNoteKey(item)];
  const kit = 'prompts' in item;
  return (
    <>
      <div className="reader-heading">
        <div className="prism-kicker">{collectionSource(item)}</div>
        <FavoriteButton id={favoriteKey(item)} title={title} />
      </div>
      <h2 className="prism-title">{title}</h2>
      <p>{summary}</p>
      <InvokeBox text={collectionCommand(item)} shortcut={kitShortcut(item)} />
      <Skills item={item} scan={scan} onOpenFile={onOpenFile} />
      {kit ? <KitFiles kit={item} libraryId={libraryId} onOpenFile={onOpenFile} /> : (
        <details className="reader-details">
          <summary>Исходный сценарий</summary>
          <ol>{item.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
          <pre className="code-block">{item.promptTemplate}</pre>
          {item.radarPrompts?.map((p, i) => <div key={i}>
            <strong>{p.title}</strong><pre className="code-block">{p.text}</pre>
          </div>)}
        </details>
      )}
      {(item.projectRule || note?.projectRule || note?.comment || note?.tags?.length) && (
        <details className="reader-details">
          <summary>Сохранённые заметки и правила</summary>
          {note?.comment && <p>{note.comment}</p>}
          {note?.tags && <p>{note.tags.join(' · ')}</p>}
          {(item.projectRule || note?.projectRule) && <p>{item.projectRule || note?.projectRule}</p>}
        </details>
      )}
    </>
  );
}
