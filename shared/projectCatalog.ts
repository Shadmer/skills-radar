import type { DocumentRef, ProjectItem } from './contracts/index.js';
import { matches } from './search.js';

export function projectLocation(project: ProjectItem, rootLabel = project.rootId) {
  if (project.rootId === 'manual') {
    const parent = project.path.split(/[\\/]+/).filter(Boolean).at(-2);
    return parent ? rootLabel + ' / ' + parent : rootLabel;
  }
  return project.relativePath === project.name ? rootLabel : rootLabel + ' / ' + project.relativePath;
}

export function matchesProject(query: string, project: ProjectItem) {
  return matches(query, project.name, project.relativePath, project.path, project.rootId,
    ...project.markers, ...project.viewableFiles.map(file => file.name));
}

export function selectProjects(
  projects: ProjectItem[], query: string, filters: { root: string; marker: string }, id?: string, path?: string,
) {
  // An explicit selection must never fall back to another folder, even after a rescan.
  if (id !== undefined) return projects.filter(project => project.id === id && (path === undefined || project.path === path));
  return projects.filter(project => (!filters.root || project.rootId === filters.root)
    && (!filters.marker || project.markers.includes(filters.marker)) && matchesProject(query, project));
}

export function projectDocuments(files: DocumentRef[]) {
  const rules: DocumentRef[] = [];
  const local: DocumentRef[] = [];
  for (const file of files) {
    if (/^(AGENTS|CLAUDE)\.md$/i.test(file.name)) rules.push(file);
    else local.push(file);
  }
  return [
    { title: 'Инструкции', files: rules },
    { title: 'Локальные скиллы и настройки', files: local },
  ].filter(group => group.files.length);
}
