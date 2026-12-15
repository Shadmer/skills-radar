import type { NoteKey } from './notes.js';
import type { HarnessId } from './scan.js';

export type HookScope = 'global' | 'project' | 'shared-script';
export type HookSourceKind = HarnessId | 'shared';

export interface HookItem {
  id: string;
  noteKey: NoteKey;
  name: string;
  source: HookSourceKind;
  scope: HookScope;
  event: string;
  matcher: string | null;
  command: string;
  timeoutSec: number | null;
  isEnabled: boolean | null;
  configPath: string;
  scriptPath?: string | null;
  projectId?: string | null;
  projectPath?: string;
  projectName?: string | null;
}
