import { realpath } from 'node:fs/promises';

import type { NotesCatalog, RadarConfig } from '../../shared/contracts/index.js';
import { ApiError } from '../http/errors.js';
import { maskTokenText } from '../security/redact.js';
import { fileInfo, pathKey, readText } from '../utils/fsSafe.js';
import { isRecord } from '../utils/values.js';

const defaultStatuses = ['active', 'rare', 'watch', 'project-only', 'remove-candidate'];

export function emptyCatalog(): NotesCatalog {
  return { version: 1, updatedAt: '', statuses: [...defaultStatuses], notes: {} };
}

function parseCatalog(text: string): NotesCatalog {
  let catalog: unknown;
  try {
    catalog = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new ApiError('VALIDATION_ERROR', 'Проверьте синтаксис файла catalog-notes.json.');
  }
  if (!isRecord(catalog) || typeof catalog.version !== 'number' || typeof catalog.updatedAt !== 'string'
    || !isRecord(catalog.notes) || (catalog.statuses !== undefined
      && (!Array.isArray(catalog.statuses) || !catalog.statuses.every(status => typeof status === 'string')))) {
    throw new ApiError('VALIDATION_ERROR', 'Проверьте структуру файла catalog-notes.json.');
  }
  for (const note of Object.values(catalog.notes)) {
    if (!isRecord(note) || typeof note.status !== 'string' || typeof note.comment !== 'string'
      || (note.updatedBy !== 'user' && note.updatedBy !== 'agent') || typeof note.updatedAt !== 'string'
      || (note.tags !== undefined && (!Array.isArray(note.tags) || !note.tags.every(tag => typeof tag === 'string')))
      || (note.projectRule !== undefined && typeof note.projectRule !== 'string')) {
      throw new ApiError('VALIDATION_ERROR', 'Проверьте поля заметок в catalog-notes.json.');
    }
  }
  const parsed = catalog as NotesCatalog;
  // Project only fields needed by the reader. Preserve the source and ignore extension data.
  return {
    version: parsed.version, updatedAt: parsed.updatedAt, statuses: parsed.statuses,
    notes: Object.fromEntries(Object.entries(parsed.notes).map(([key, note]) => [key, {
      status: note.status, comment: maskTokenText(note.comment), updatedBy: note.updatedBy, updatedAt: note.updatedAt,
      ...(note.tags && { tags: note.tags.map(tag => maskTokenText(tag)) }),
      ...(note.projectRule && { projectRule: maskTokenText(note.projectRule) }),
    }])),
  };
}

export function createNotesService(config: RadarConfig) {
  const path = config.paths.catalogNotesFile;
  const limit = config.security.maxFileBytes;
  async function readSource() {
    const info = await fileInfo(path);
    if (!info) return undefined;
    if (!info.isFile() || info.nlink !== 1 || pathKey(await realpath(path)) !== pathKey(path)) {
      throw new ApiError('PATH_NOT_ALLOWED', 'Notes must be a regular file at the configured location.');
    }
    return (await readText(path, limit, async opened => {
      if (opened.nlink !== 1 || opened.dev !== info.dev || opened.ino !== info.ino) {
        throw new ApiError('PATH_NOT_ALLOWED', 'Notes file changed during access.');
      }
    })).content;
  }

  async function read(): Promise<NotesCatalog> {
    const text = await readSource();
    return text === undefined ? emptyCatalog() : parseCatalog(text);
  }
  return { read };
}

export type NotesService = ReturnType<typeof createNotesService>;
