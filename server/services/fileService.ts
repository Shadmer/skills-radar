import { basename, extname } from 'node:path';

import type { FileViewResponse, RadarConfig } from '../../shared/contracts/index.js';
import { ApiError } from '../http/errors.js';
import { guardFile, type LibraryPreview } from '../security/pathGuard.js';
import type { Redactor } from '../security/redact.js';
import { hasCode, pathKey, readText } from '../utils/fsSafe.js';

export async function viewFile(
  config: RadarConfig, redactor: Redactor, input: string, library?: LibraryPreview,
): Promise<FileViewResponse> {
  const target = await guardFile(config, input, library);
  const extension = extname(target.canonical).toLowerCase();
  const verify = async (opened: { dev: number; ino: number }) => {
    const current = await guardFile(config, input, library);
    if (pathKey(target.canonical) !== pathKey(current.canonical)
      || current.dev !== target.dev || current.ino !== target.ino
      || opened.dev !== target.dev || opened.ino !== target.ino) {
      throw new ApiError('PATH_NOT_ALLOWED', 'The file changed during access.');
    }
  };

  let file: Awaited<ReturnType<typeof readText>>;
  try {
    file = await readText(target.canonical, config.security.maxFileBytes, verify);
  } catch (error) {
    if (hasCode(error, 'ENOENT', 'ENOTDIR')) throw new ApiError('NOT_FOUND', 'File was not found.');
    if (hasCode(error, 'EACCES', 'EPERM', 'ELOOP')) throw new ApiError('FILE_BLOCKED', 'File is not accessible.');
    throw error;
  }
  const { content, count } = redactor.redactText(file.content, extension);
  return {
    path: target.path,
    name: basename(target.path),
    extension,
    sizeBytes: file.sizeBytes,
    lineCount: content ? content.split(/\r\n|\r|\n/).length - Number(/[\r\n]$/.test(content)) : 0,
    isRedacted: count > 0,
    redactedFieldsCount: count,
    content,
  };
}
