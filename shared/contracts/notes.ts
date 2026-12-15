export type NoteKey = `${'skill' | 'plugin' | 'plugin-skill' | 'mcp' | 'kit' | 'harness' | 'playbook' | 'hook'}:${string}`;

export interface NoteEntry {
  status: string;
  comment: string;
  tags?: string[];
  projectRule?: string;
  updatedBy: 'user' | 'agent';
  updatedAt: string;
  [field: string]: unknown;
}

export interface NotesCatalog {
  version: number;
  updatedAt: string;
  statuses?: string[];
  notes: Record<string, NoteEntry>;
  [field: string]: unknown;
}
