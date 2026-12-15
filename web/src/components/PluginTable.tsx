import type { Ref } from 'react';
import type { NoteEntry, PluginItem, ScanSnapshot } from '../../../shared/contracts/index.js';
import { CatalogActions, type CatalogHandlers } from './CatalogActions.js';
import { PluginInfo, PluginSource } from './CatalogCells.js';
import { PluginSkills } from './PluginInside.js';
import { CopyButton } from './CopyButton.js';

interface PluginTableProps extends CatalogHandlers {
  plugins: PluginItem[];
  scan: ScanSnapshot;
  notes: Record<string, NoteEntry>;
  scrollRef?: Ref<HTMLDivElement>;
}

function Contents({ plugin, scan, onOpenFile }: {
  plugin: PluginItem; scan: ScanSnapshot; onOpenFile: CatalogHandlers['onOpenFile'];
}) {
  const prompt = Array.isArray(plugin.defaultPrompt) ? plugin.defaultPrompt.join('\n') : plugin.defaultPrompt;
  return (
    <div className="field-group">
      <span className="panel-subtitle mono">{plugin.slug}</span>
      {plugin.skillNames.length ? (
        <details className="library-details">
          <summary>Скиллы · {plugin.skillNames.length}</summary>
          <PluginSkills plugin={plugin} scan={scan} onOpenFile={onOpenFile} />
        </details>
      ) : (
        <span className="panel-subtitle">{plugin.manifestPath ? 'Без встроенных скиллов' : 'Состав неизвестен'}</span>
      )}
      {prompt && <details className="library-details">
        <summary>Пример из плагина</summary>
        <pre className="plugin-example">{prompt}</pre>
        <CopyButton text={prompt} label="Копировать" />
      </details>}
    </div>
  );
}

export function PluginTable({ plugins, notes, scan, scrollRef, ...handlers }: PluginTableProps) {
  return (
    <div ref={scrollRef} className="panel table-wrap library-table">
      <table className="data-table" aria-label="Плагины">
        <thead>
          <tr>
            <th scope="col">Плагин</th>
            <th scope="col">Источник</th>
            <th scope="col">Состав</th>
            <th scope="col">Действия</th>
          </tr>
        </thead>
        <tbody>
          {plugins.map((plugin) => (
            <tr key={plugin.id}>
              <td><PluginInfo plugin={plugin} /></td>
              <td><PluginSource plugin={plugin} /></td>
              <td><Contents plugin={plugin} scan={scan} onOpenFile={handlers.onOpenFile} /></td>
              <td>
                <CatalogActions item={plugin} note={notes[plugin.noteKey]} {...handlers} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
