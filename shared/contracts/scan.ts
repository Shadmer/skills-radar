import type { DocumentRef, ScanWarning } from './common.js';
import type { InboxInfo } from './config.js';
import type { HookItem } from './hooks.js';
import type { NoteKey, NotesCatalog } from './notes.js';

export type HarnessId = 'antigravity' | 'codex' | 'claudeCode' | 'cursor';
export type HarnessStatus = 'installed' | 'partial' | 'not-found';

export interface HarnessReport {
  id: HarnessId;
  displayName: string;
  status: HarnessStatus;
  configPaths: string[];
  isGlobalAgentsLinked: boolean;
  skillCount: number;
  pluginCount: number;
  mcpCount: number;
  hookCount?: number;
  trustedProjectCount: number;
}

export type SkillOrigin = 'global' | 'harness-plugin' | 'harness-builtin';

export interface SkillItem {
  /** One-off use by absolute path. Never advertise a bundled helper as installed. */
  bundledFor?: { root: string; inboxStatus: InboxInfo['status'] };
  /** Bundled exercise only. These skills are not installed in the user's agent. */
  demoProject?: string;
  id: string;
  name: string;
  origin: SkillOrigin;
  category: string | null;
  description: string;
  displayName?: string;
  shortDescription?: string;
  tags?: string[];
  isRadar?: boolean;
  replaces?: string;
  isScenario?: boolean;
  scenarioMode?: 'setup' | 'task';
  scenarioWhen?: string;
  scenarioSteps?: string[];
  skillRefs?: string[];
  relatedFiles?: { name: string; path: string }[];
  duplicatePath?: string;
  russianCommand: string | null;
  commandHint: string | null;
  isLocalFork: boolean;
  sourceNote: string | null;
  harnessIds: HarnessId[];
  pluginName: string | null;
  filePath: string;
  noteKey: NoteKey;
}

export type PluginGroup =
  | 'authored' | 'app-backed' | 'bundled' | 'runtime' | 'curated' | 'antigravity-plugin';

export interface WorkshopRelease {
  pluginId?: string;
  releaseId?: string;
  source?: string;
  package?: string;
}

export interface PluginItem {
  id: string;
  slug: string;
  displayName: string;
  harnessId: HarnessId;
  marketplace: string | null;
  group: PluginGroup;
  version: string | null;
  isEnabled: boolean | null;
  shortDescription: string;
  defaultPrompt: string | string[] | null;
  skillNames: string[];
  tags?: string[];
  manifestPath: string | null;
  dirPath?: string | null;
  workshopRelease?: WorkshopRelease;
  noteKey: NoteKey;
}

export interface HarnessMcp {
  harnessId: HarnessId;
  transport: 'stdio' | 'sse' | 'streamable-http' | 'unknown';
  source: 'config' | 'plugin';
  pluginName?: string;
  command: string | null;
  argsPreview: string[];
  urlHost: string | null;
  isEnabled: boolean | null;
  envKeys: string[];
  headerKeys: string[];
  configPath?: string | null;
}

export interface McpMatrixEntry {
  name: string;
  connections: HarnessMcp[];
  isSharedAcrossInstalled: boolean;
  noteKey: NoteKey;
}

export interface EnvironmentStats {
  harnessCount: number;
  installedHarnessCount: number;
  skillCount: number;
  globalSkillCount: number;
  builtinSkillCount: number;
  pluginCount: number;
  mcpCount: number;
  hookCount?: number;
}

export interface ScanSnapshot {
  scannedAt: string;
  durationMs: number;
  warnings: ScanWarning[];
  harnesses: HarnessReport[];
  skills: SkillItem[];
  plugins: PluginItem[];
  mcpServers: McpMatrixEntry[];
  hooks?: HookItem[];
  rulesAndGuides: DocumentRef[];
  notes: NotesCatalog;
  stats: EnvironmentStats;
}
