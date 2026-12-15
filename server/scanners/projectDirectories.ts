import { realpath } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';

import type { ProjectItem, ProjectsConfig, ScanWarning } from '../../shared/contracts/index.js';
import { projectPathExcluded } from '../security/pathGuard.js';
import { fileInfo, listEntries, pathKey, warn } from '../utils/fsSafe.js';

type ProjectDirectory = Omit<ProjectItem, 'isCodexTrusted' | 'viewableFiles'>;
type HookDirectory = { path: string; name: string; noteScope: string };
const hookDirectories = ['.agents', '.codex', '.claude', '.cursor'];

async function localDirectory(path: string) {
  return (await fileInfo(path))?.isDirectory() && pathKey(await realpath(path)) === pathKey(path);
}

// Keep the 0.4.0 manual:App[-N] order. Reserve slots in config order before checking visibility
// so hiding a project or losing a drive cannot redirect its links to a sibling.
function manualDirectories(config: ProjectsConfig, projects: Map<string, ProjectDirectory>) {
  const paths = new Map((config.manualPaths ?? []).map(path => [pathKey(path), path]));
  const used = new Set([...projects.values()].map(item => item.id.toLowerCase()));
  return [...paths].map(([key, path]) => {
    const name = basename(path) || path;
    const baseId = 'manual:' + name;
    let id = baseId;
    for (let suffix = 2; used.has(id.toLowerCase()); suffix++) id = baseId + '-' + suffix;
    used.add(id.toLowerCase());
    return { key, path, name, id, baseId };
  });
}

export async function discoverProjectDirectories(
  config: ProjectsConfig, warnings: ScanWarning[], source: 'projects' | 'hooks',
) {
  const projects = new Map<string, ProjectDirectory>();
  const hooks = new Map<string, HookDirectory>();
  const markerDirs = new Set(config.agentMarkers.map(marker => marker.split(/[/\\]/)[0].toLowerCase()));
  const hookMarkers = [...new Set([...config.agentMarkers, ...hookDirectories])];

  async function inspect(dir: string, scanHooks: boolean) {
    const names = scanHooks ? hookMarkers : config.agentMarkers;
    const found = await Promise.all(names.map(async name => {
      try {
        const info = await fileInfo(join(dir, name));
        if (info?.isFile() || info?.isDirectory()) return name;
      } catch {
        warn(warnings, source, 'Project marker could not be inspected.', join(dir, name));
      }
    }));
    return {
      markers: config.agentMarkers.filter(name => found.includes(name)),
      hasHooks: scanHooks && hookDirectories.some(name => found.includes(name)),
    };
  }

  for (const root of config.roots) {
    async function visit(path: string, depth: number, scanHooks: boolean) {
      if (projectPathExcluded(config, root.path, path)) return;
      const key = pathKey(path);
      const { markers, hasHooks } = await inspect(path, scanHooks);
      const relativePath = relative(root.path, path).split(sep).join('/') || '.';
      const id = root.id + ':' + relativePath;
      const name = basename(path) || root.label;
      if (markers.length && !projects.has(key)) {
        projects.set(key, { id, name, rootId: root.id, path, relativePath, depth, markers });
      }
      if (hasHooks && !hooks.has(key)) hooks.set(key, { path, name, noteScope: id });
      if (depth >= root.maxDepth) return;
      for (const entry of await listEntries(path, warnings, source)) {
        if (entry.isDirectory() && !markerDirs.has(entry.name.toLowerCase())) {
          await visit(join(path, entry.name), depth + 1, scanHooks && !entry.name.startsWith('.'));
        }
      }
    }

    try {
      if (await localDirectory(root.path)) await visit(root.path, 0, source === 'hooks');
      else if (source === 'projects') warn(warnings, source, 'Project root is unavailable.', root.path);
    } catch {
      warn(warnings, source, 'Project root could not be scanned.', root.path);
    }
  }

  for (const { key, path, name, id, baseId } of manualDirectories(config, projects)) {
    if (projectPathExcluded(config, path, path)) continue;
    try {
      if (!await localDirectory(path)) continue;
      if (!projects.has(key)) {
        const { markers } = await inspect(path, false);
        projects.set(key, { id, name, rootId: 'manual', path, relativePath: name, depth: 0, markers });
      }
      // 0.4.0 keyed notes by basename plus the full config path, without a collision suffix.
      if (source === 'hooks' && !hooks.has(key)) hooks.set(key, { path, name, noteScope: baseId });
    } catch {
      warn(warnings, source, 'Manual project could not be scanned.', path);
    }
  }
  return { projects, hooks };
}
