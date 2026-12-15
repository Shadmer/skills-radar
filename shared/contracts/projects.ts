import type { DocumentRef, PaginationMeta, ScanWarning } from './common.js';
import type { ProjectRoot } from './config.js';

export type ProjectRootConfig = ProjectRoot;
export type ProjectMarker = string;

export type ProjectRootAction =
  | { action: 'pick'; label?: string; maxDepth?: number }
  | { action: 'add'; path: string; label?: string; maxDepth?: number }
  | { action: 'rename'; id: string; label: string }
  | { action: 'remove'; id: string }
  | { action: 'exclude'; path: string }
  | { action: 'unexclude'; path: string }
  | { action: 'clear-excluded' }
  | { action: 'pick-project' }
  | { action: 'add-project'; path: string }
  | { action: 'remove-project'; path: string };

export interface ProjectRootsResponse {
  roots: ProjectRootConfig[];
  excludePaths: string[];
  manualPaths: string[];
  cancelled?: boolean;
  added?: ProjectRootConfig;
  addedPath?: string;
}

export interface ProjectItem {
  id: string;
  name: string;
  rootId: string;
  path: string;
  relativePath: string;
  depth: number;
  markers: ProjectMarker[];
  isCodexTrusted: boolean;
  viewableFiles: DocumentRef[];
}

export interface ProjectsResponse {
  data: ProjectItem[];
  pagination: PaginationMeta;
  scannedAt: string;
  roots: ProjectRoot[];
  excludePaths?: string[];
  manualPaths?: string[];
  warnings: ScanWarning[];
}
