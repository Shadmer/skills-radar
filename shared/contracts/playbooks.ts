import type { PaginationMeta, ScanWarning } from './common.js';
import type { HarnessId, SkillOrigin } from './scan.js';

export const playbookLimits = {
  title: 160, summary: 2000, category: 80, skills: 100, mcps: 64, name: 240,
  steps: 80, step: 2000, prompt: 60000, prompts: 15, condition: 600, instructions: 12000,
  projectRule: 800,
} as const;

export interface ProjectBinding {
  id: string;
  projectId: string;
  kind: 'kit' | 'playbook' | 'skill';
  targetId: string;
  condition: string;
  instructions: string;
}

export type PlaybookMode = 'chat' | 'project';

export interface PlaybookItem {
  id: string;
  title: string;
  category: string;
  mode?: PlaybookMode;
  projectRule?: string;
  summary: string;
  skills: string[];
  mcps: string[];
  steps: string[];
  promptTemplate: string;
  radarPrompts?: { title: string; text: string }[];
  radarKitId?: string;
  updatedBy: 'user' | 'agent';
  updatedAt: string;
  plugins?: string[];
  harnesses?: string[];
  tags?: string[];
}

export interface ResolvedPlaybookSkill {
  name: string;
  isAvailable: boolean;
  origins: { origin: SkillOrigin; harnessIds: HarnessId[]; pluginName: string | null }[];
  russianCommand: string | null;
}

export interface ResolvedPlaybookMcp {
  name: string;
  isAvailable: boolean;
  harnesses: HarnessId[];
}

export interface ResolvedPlaybook extends Omit<PlaybookItem, 'skills' | 'mcps'> {
  entryPath?: string;
  skills: ResolvedPlaybookSkill[];
  mcps: ResolvedPlaybookMcp[];
  placeholders: string[];
}

export interface KitFileRef {
  name: string;
  path: string;
  sizeBytes: number;
}

export interface KitSkillRef {
  name: string;
  source: 'table-ref' | 'library-ref' | 'bundled';
  url?: string;
  summary: string;
  bundledFilePath?: string;
  isInstalledGlobally: boolean;
  installedInHarnesses: HarnessId[];
}

export interface KitPromptEntry {
  title: string;
  file: string;
  path: string;
  sizeBytes: number;
  text?: string;
  placeholders?: string[];
}

export interface ExternalKit {
  id: string;
  origin?: 'personal' | 'archive';
  group: string | null;
  title: string;
  summary: string;
  path: string;
  entryPath?: string;
  prompts: KitFileRef[];
  docs: KitFileRef[];
  assets: KitFileRef[];
  skills: KitSkillRef[];
  managedBy?: 'skills-radar';
  mode?: PlaybookMode;
  projectRule?: string;
  mcps?: ResolvedPlaybookMcp[];
  steps?: string[];
  baseKitId?: string;
  migratedFrom?: string;
  promptEntries?: KitPromptEntry[];
  updatedBy?: 'user' | 'agent';
  updatedAt?: string;
}

export interface PlaybooksResponse {
  bindings?: ProjectBinding[];
  data: ResolvedPlaybook[];
  kits: ExternalKit[];
  personalKitsDir?: string | null;
  pagination: PaginationMeta;
  sourcePaths: { playbooksFile: string; kitsDir: string };
  warnings: ScanWarning[];
}
