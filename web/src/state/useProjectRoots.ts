import { useState } from 'react';
import {
  clearExcludedProjects as clearExcludedProjectsApi,
  excludeProject as excludeProjectApi,
  ApiClientError,
  removeManualProject as removeManualProjectApi,
  unexcludeProject as unexcludeProjectApi,
  updateProjectRoots,
} from '../api/client.js';

type Notify = (message: string, kind?: 'info' | 'error') => void;

interface Options {
  notify: Notify;
  setPicking: (next: boolean) => void;
  reload: () => Promise<boolean>;
}

async function chooseFolder(action: 'pick' | 'pick-project') {
  try {
    return await updateProjectRoots({ action });
  } catch (error) {
    if (!(error instanceof ApiClientError) || error.code !== 'PICKER_UNAVAILABLE') throw error;
    const label = action === 'pick' ? 'Папка с проектами' : 'Отдельный проект';
    const path = window.prompt(label + '. Введи полный путь на компьютере, где запущен Radar.')?.trim();
    if (!path) return { cancelled: true };
    return updateProjectRoots(action === 'pick' ? { action: 'add', path } : { action: 'add-project', path });
  }
}

export function useProjectRoots({ notify, setPicking, reload }: Options) {
  const [mutatingRoots, setMutatingRoots] = useState(false);

  async function mutateRoots(
    run: () => Promise<{ cancelled?: boolean; added?: { label: string } }>,
    onSuccess: (result: { added?: { label: string } }) => string,
    fallbackError: string,
    usePicker = false,
  ): Promise<boolean> {
    if (usePicker) setPicking(true);
    setMutatingRoots(true);
    try {
      const result = await run();
      if (result.cancelled) return false;
      if (!await reload()) {
        notify('Изменения сохранены. Обновите библиотеку, чтобы увидеть актуальные данные.', 'error');
        return false;
      }
      notify(onSuccess(result));
      return true;
    } catch (error) {
      notify(error instanceof Error ? error.message : fallbackError, 'error');
      return false;
    } finally {
      if (usePicker) setPicking(false);
      setMutatingRoots(false);
    }
  }

  const pickProjectRoot = () => mutateRoots(
    () => chooseFolder('pick'),
    (r) => (r.added ? `Папка «${r.added.label}» добавлена` : 'Папка проектов добавлена'),
    'Не удалось добавить папку проектов.',
    true,
  );
  const removeProjectRoot = (id: string) => mutateRoots(
    () => updateProjectRoots({ action: 'remove', id }),
    () => 'Папка убрана из списка. Файлы остались на диске',
    'Не удалось убрать папку из списка.',
  );
  const renameProjectRoot = (id: string, label: string) => mutateRoots(
    () => updateProjectRoots({ action: 'rename', id, label }),
    () => `Подпись в Radar изменена на «${label}»`,
    'Не удалось изменить подпись в Radar.',
  );
  const excludeProject = (path: string) => mutateRoots(
    () => excludeProjectApi(path),
    () => 'Проект скрыт. Вернуть можно через «Скрытые»',
    'Не удалось скрыть проект.',
  );
  const unexcludeProject = (path: string) => mutateRoots(
    () => unexcludeProjectApi(path),
    () => 'Проект возвращён в список',
    'Не удалось вернуть проект.',
  );
  const clearExcludedProjects = () => mutateRoots(
    () => clearExcludedProjectsApi(),
    () => 'Все скрытые проекты возвращены',
    'Не удалось вернуть скрытые проекты.',
  );
  const pickManualProject = () => mutateRoots(
    () => chooseFolder('pick-project'),
    () => 'Проект добавлен вручную',
    'Не удалось добавить проект.',
    true,
  );
  const removeManualProject = (path: string) => mutateRoots(
    () => removeManualProjectApi(path),
    () => 'Проект убран из списка',
    'Не удалось убрать проект.',
  );

  return {
    mutatingRoots,
    pickProjectRoot,
    renameProjectRoot,
    removeProjectRoot,
    excludeProject,
    unexcludeProject,
    clearExcludedProjects,
    pickManualProject,
    removeManualProject,
  };
}
