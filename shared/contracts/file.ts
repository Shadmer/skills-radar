export interface FileViewResponse {
  path: string;
  name: string;
  extension: string;
  sizeBytes: number;
  lineCount: number;
  isRedacted: boolean;
  redactedFieldsCount: number;
  content: string;
}

export interface SummaryResponse {
  format: 'markdown';
  generatedAt: string;
  charCount: number;
  content: string;
}

export interface OpenPathInput {
  path: string;
  mode: 'file' | 'reveal';
  libraryId?: string;
}

export interface OpenPathResponse {
  ok: true;
  path: string;
  mode: 'file' | 'reveal';
}
