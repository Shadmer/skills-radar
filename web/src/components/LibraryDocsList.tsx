import { FileText, ScrollText } from 'lucide-react';
import type { DocumentRef } from '../../../shared/contracts/index.js';
import { harnessIds } from '../../../shared/scope.js';
import { ruleOwnerLabel } from '../utils/format.js';
import { OpenPathButtons } from './OpenPathButtons.js';
import '../styles/sources-docs.css';

interface LibraryDocsListProps {
  documents: DocumentRef[];
  hasHiddenRules: boolean;
  libraryId: string;
  onOpenFile: (path: string, title: string) => void;
}

function fileOrder(name: string): number {
  const upper = name.toUpperCase();
  if (upper === 'AGENTS.MD') return 0;
  if (upper === 'CLAUDE.MD') return 1;
  return 2;
}

function ownerOrder(doc: DocumentRef): number {
  if (!doc.harnessId) return -1;
  const index = harnessIds.indexOf(doc.harnessId);
  return index >= 0 ? index : harnessIds.length;
}

function sortRules(a: DocumentRef, b: DocumentRef): number {
  const ownerCmp = ownerOrder(a) - ownerOrder(b);
  if (ownerCmp !== 0) return ownerCmp;
  const fileCmp = fileOrder(a.name) - fileOrder(b.name);
  if (fileCmp !== 0) return fileCmp;
  return a.name.localeCompare(b.name, 'en');
}

export function LibraryDocsList({ documents, hasHiddenRules, libraryId, onOpenFile }: LibraryDocsListProps) {
  const rules = [...documents].sort(sortRules);

  return (
    <section className="library-docs-section" aria-label="Глобальные правила">
      <h3 className="library-docs-heading">Глобальные правила</h3>
      {!rules.length ? (
        <p className="item-desc">
          {hasHiddenRules
            ? 'Все найденные правила скрыты фильтром. Измени выбор в разделе «Агенты».'
            : <>Глобальные файлы правил (<code>AGENTS.md</code>, <code>CLAUDE.md</code>) пока не найдены.</>}
        </p>
      ) : (
        <div className="library-docs-list">
          {rules.map((doc) => {
            const isGlobal = !doc.harnessId;
            const owner = ruleOwnerLabel(doc);
            const previewTitle = `${owner} · ${doc.name}`;
            return (
              <div key={doc.path} className={'library-doc-row' + (isGlobal ? ' is-global' : '')}>
                <button
                  type="button"
                  className="btn btn-sm library-file library-doc-btn"
                  title={doc.path}
                  onClick={() => onOpenFile(doc.path, previewTitle)}
                >
                  {isGlobal
                    ? <ScrollText size={14} className="library-rule-icon" aria-hidden="true" />
                    : <FileText size={14} className="library-rule-icon" aria-hidden="true" />}
                  <span className={'library-rule-owner' + (isGlobal ? ' is-global' : '')}>{owner}</span>
                  <span className="library-rule-file mono">{doc.name}</span>
                </button>
                <div className="library-doc-actions">
                  <OpenPathButtons
                    path={doc.path}
                    libraryId={libraryId}
                    fileLabel="Открыть"
                    revealLabel="В папке"
                    compact
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
