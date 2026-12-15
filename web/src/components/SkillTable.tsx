import { favoriteKey } from '../../../shared/library.js';
import { FavoriteButton } from '../state/Favorites.js';
import type { Ref } from 'react';
import type { NoteEntry, SkillItem } from '../../../shared/contracts/index.js';
import { CatalogActions } from './CatalogActions.js';
import { SkillInfo, SkillInvoke, SkillSource, type SkillHandlers } from './CatalogCells.js';

interface SkillTableProps extends SkillHandlers {
  skills: SkillItem[];
  openSkill: (id: string) => void;
  notes: Record<string, NoteEntry>;
  scrollRef?: Ref<HTMLDivElement>;
}

export function SkillTable({ skills, notes, scrollRef, openSkill, onCopiedCommand, ...handlers }: SkillTableProps) {
  return (
    <div ref={scrollRef} className="panel table-wrap library-table">
      <table className="data-table" aria-label="Скиллы и сценарии">
        <thead>
          <tr>
            <th scope="col">Название</th>
            <th scope="col">Источник</th>
            <th scope="col">Команда / вызов</th>
            <th scope="col">Действия</th>
          </tr>
        </thead>
        <tbody>
          {skills.map((skill) => (
            <tr key={skill.filePath}>
              <td><FavoriteButton id={favoriteKey(skill)} title={skill.name} /><SkillInfo skill={skill} openSkill={openSkill} /></td>
              <td><SkillSource skill={skill} /></td>
              <td><SkillInvoke skill={skill} onCopiedCommand={onCopiedCommand} /></td>
              <td>
                <CatalogActions item={skill} note={notes[skill.noteKey]} {...handlers} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
