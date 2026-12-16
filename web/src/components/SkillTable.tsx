import { favoriteKey } from '../../../shared/library.js';
import { FavoriteButton } from '../state/Favorites.js';
import { Fragment, type Ref } from 'react';
import { skillGroup } from '../utils/catalogFilter.js';
import type { NoteEntry, SkillItem } from '../../../shared/contracts/index.js';
import { CatalogActions } from './CatalogActions.js';
import { SkillInfo, SkillInvoke, SkillSource, type SkillHandlers } from './CatalogCells.js';

interface SkillTableProps extends SkillHandlers {
  skills: SkillItem[];
  grouped?: boolean;
  openSkill: (id: string) => void;
  notes: Record<string, NoteEntry>;
  scrollRef?: Ref<HTMLDivElement>;
}

export function SkillTable({ skills, grouped, notes, scrollRef, openSkill, onCopiedCommand, ...handlers }: SkillTableProps) {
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
          {skills.map((skill, i) => (
            <Fragment key={skill.filePath}>
              {grouped && (!i || skillGroup(skill) !== skillGroup(skills[i - 1])) && (
                <tr className="library-group"><td colSpan={4}>{skillGroup(skill)}</td></tr>
              )}
              <tr>
                <td><FavoriteButton id={favoriteKey(skill)} title={skill.name} /><SkillInfo skill={skill} openSkill={openSkill} /></td>
                <td><SkillSource skill={skill} /></td>
                <td><SkillInvoke skill={skill} onCopiedCommand={onCopiedCommand} /></td>
                <td>
                  <CatalogActions item={skill} note={notes[skill.noteKey]} {...handlers} />
                </td>
              </tr>
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
