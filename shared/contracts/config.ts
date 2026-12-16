import type { SkillItem } from './scan.js';

export interface LibraryRoot {
  id: string;
  label: string;
  path: string;
}

export interface InboxInfo {
  path: string;
  status: 'ready' | 'missing' | 'unavailable';
  count: number;
  truncated?: boolean;
}

export interface LibrariesResponse {
  libraries: LibraryRoot[];
  bundledHelpers?: SkillItem[];
  inbox?: InboxInfo;
}

export interface ProjectRoot {
  id: string;
  label: string;
  path: string;
  maxDepth: number;
}

export interface ProjectsConfig {
  roots: ProjectRoot[];
  excludeDirs: string[];
  excludePaths: string[];
  manualPaths?: string[];
  agentMarkers: string[];
}

interface HarnessLocation {
  enabled: boolean;
  homeDir: string;
}

export interface SecurityConfig {
  maxFileBytes: number;
  allowedTextExtensions: string[];
  blockedFileNames: string[];
  blockedExtensions: string[];
  secretKeyPattern: string;
  redactBlocks: string[];
}

export interface RadarConfig {
  version: 1;
  libraries?: LibraryRoot[];
  server: { host: '127.0.0.1'; port: number };
  paths: {
    globalAgentsDir: string;
    catalogNotesFile: string;
    playbooksFile: string;
    kitsDir: string;
    pluginsWorkshopDir: string;
    accountReleasesFile: string;
  };
  harnesses: {
    antigravity: { enabled: boolean; configDir: string; builtinSkillsDir: string };
    codex: HarnessLocation;
    claudeCode: HarnessLocation;
    cursor: HarnessLocation;
  };
  projects: ProjectsConfig;
  security: SecurityConfig;
  cache: { scanTtlMs: number; projectsTtlMs: number };
}

export type SanitizedConfigResponse = Omit<RadarConfig, 'security' | 'libraries'> & {
  security: Pick<SecurityConfig, 'maxFileBytes' | 'allowedTextExtensions'>;
};
