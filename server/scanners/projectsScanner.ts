import { join, relative, sep } from 'node:path';

import type { DocumentRef, ProjectItem, ProjectsConfig, ScanWarning } from '../../shared/contracts/index.js';
import { projectPathExcluded } from '../security/pathGuard.js';
import { fileInfo, listEntries, warn } from '../utils/fsSafe.js';
import { discoverProjectDirectories } from './projectDirectories.js';

const directFiles = ['AGENTS.md', 'CLAUDE.md'];

async function viewableFiles(dir: string, config: ProjectsConfig, warnings: ScanWarning[]): Promise<DocumentRef[]> {
  const files: DocumentRef[] = [];
  const add = (path: string) => files.push({ name: relative(dir, path).split(sep).join('/'), path });
  for (const name of directFiles) {
    const path = join(dir, name);
    if ((await fileInfo(path))?.isFile()) add(path);
  }

  async function findAgentDocs(path: string, depth: number) {
    for (const entry of await listEntries(path, warnings, 'projects')) {
      const candidate = join(path, entry.name);
      if (projectPathExcluded(config, dir, candidate)) continue;
      if (entry.isFile() && /\.md$/i.test(entry.name)) add(candidate);
      if (entry.isDirectory() && depth < 6) await findAgentDocs(candidate, depth + 1);
    }
  }
  await findAgentDocs(join(dir, '.agents'), 0);
  await findAgentDocs(join(dir, '.cursor'), 0);
  return files.filter(file => !projectPathExcluded(config, dir, file.path));
}

async function safeViewableFiles(dir: string, config: ProjectsConfig, warnings: ScanWarning[]) {
  return viewableFiles(dir, config, warnings).catch(() => {
    warn(warnings, 'projects', 'Project documents could not be inspected.', dir);
    return [];
  });
}

export async function scanProjects(config: ProjectsConfig, trusted: ReadonlySet<string>) {
  const data: ProjectItem[] = [];
  const warnings: ScanWarning[] = [];
  const { projects } = await discoverProjectDirectories(config, warnings, 'projects');
  for (const [key, project] of projects) {
    data.push({
      ...project, isCodexTrusted: trusted.has(key),
      viewableFiles: await safeViewableFiles(project.path, config, warnings),
    });
  }

  return {
    data: data.sort((left, right) => left.rootId.localeCompare(right.rootId)
      || left.relativePath.localeCompare(right.relativePath, undefined, { numeric: true })
      || left.id.localeCompare(right.id, undefined, { numeric: true })),
    scannedAt: new Date().toISOString(),
    roots: config.roots,
    excludePaths: [...config.excludePaths],
    manualPaths: [...(config.manualPaths ?? [])],
    warnings,
  };
}
