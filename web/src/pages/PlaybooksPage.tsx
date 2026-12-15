import { Archive, Boxes, FileText } from 'lucide-react';
import type { PlaybooksResponse, ScanSnapshot } from '../../../shared/contracts/index.js';
import { collectionNoteKey, collectionPreview, matchesCollection } from '../../../shared/collections/catalog.js';
import { collectionName, favoriteKey, legacyCollections } from '../../../shared/library.js';
import { searchRank } from '../../../shared/search.js';
import { KitReader } from '../components/KitReader.js';
import { PrismBrowser } from '../components/PrismBrowser.js';
import type { CollectionTarget } from '../state/useNavigation.js';

interface Props {
  scan: ScanSnapshot;
  playbooks: PlaybooksResponse | null;
  query: string;
  target: CollectionTarget | null;
  showAll: () => void;
  openCatalog: () => void;
  libraryId: string;
  onOpenFile: (path: string, title: string) => void;
}

export function PlaybooksPage({ scan, playbooks, query, target, showAll, openCatalog, libraryId, onOpenFile }: Props) {
  if (!playbooks) return <p className="panel empty-state">Старые форматы недоступны. Проверь «Источники».</p>;
  const items = legacyCollections(scan, playbooks)
    .filter(item => matchesCollection(query, item, '', scan.notes.notes[collectionNoteKey(item)]))
    .map(item => {
      const { title, summary } = collectionPreview(item);
      const kit = 'prompts' in item;
      const name = collectionName(item);
      return {
        item, id: favoriteKey(item), title, subtitle: summary,
        icon: kit ? item.origin === 'archive' ? Archive : Boxes : FileText,
        rank: query ? searchRank(query, name, title) : 0,
        selected: target?.id === item.id && target.kit === kit,
      };
    })
    .sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title, 'ru'));
  const selected = items.find(row => row.selected);
  if (!items.length) {
    return (
      <div className="panel empty-state">
        {query ? <>
          <p>Совпадений нет</p>
          <button type="button" className="btn btn-sm" onClick={showAll}>Сбросить поиск</button>
        </> : <>
          <p className="empty-state-title">Теперь скиллы и сценарии в одном каталоге</p>
          <button type="button" className="btn btn-sm" onClick={openCatalog}>Открыть каталог</button>
        </>}
      </div>
    );
  }
  return (
    <>
      {target && !selected && <div className="alert alert-warn" role="status">
        Запись больше недоступна.
        <button type="button" className="btn btn-sm" onClick={showAll}>К списку</button>
      </div>}
      <PrismBrowser key={JSON.stringify([query, selected?.id])} items={items} label="Старые форматы"
        initialId={selected?.id} startOpen={!!selected}>
        {({ item }) => <KitReader item={item} scan={scan} libraryId={libraryId} onOpenFile={onOpenFile} />}
      </PrismBrowser>
    </>
  );
}
