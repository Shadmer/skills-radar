import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, realpath, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { Dirent, Stats } from 'node:fs';

import type { ScanWarning } from '../../shared/contracts/index.js';
import { ApiError } from '../http/errors.js';

const noFollow = process.platform === 'win32' ? 0 : constants.O_NOFOLLOW;
const windows = process.platform === 'win32';
export const DEFAULT_READ_LIMIT = 512 * 1024;

export function hasCode(error: unknown, ...codes: string[]): boolean {
  return error instanceof Error && 'code' in error && codes.some(code => code === error.code);
}

export function pathKey(filePath: string): string {
  const resolved = resolve(filePath);
  return windows ? resolved.toLowerCase() : resolved;
}

export function isWithin(root: string, candidate: string): boolean {
  const location = relative(pathKey(root), pathKey(candidate));
  return location !== '..' && !location.startsWith('..' + sep) && !isAbsolute(location);
}

export function portablePath(path: string) {
  const home = homedir();
  return (isWithin(home, path) ? join('~', relative(home, path)) : path).split(sep).join('/');
}

export async function fileInfo(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (hasCode(error, 'ENOENT', 'ENOTDIR')) return undefined;
    throw error;
  }
}

export function warn(warnings: ScanWarning[], source: string, message: string, path?: string): void {
  warnings.push({ source, message, ...(path ? { path } : {}) });
}

export async function listEntries(path: string, warnings: ScanWarning[], source: string): Promise<Dirent[]> {
  try {
    if (!(await fileInfo(path))?.isDirectory()) return [];
    if (pathKey(await realpath(path)) !== pathKey(path)) return [];
    const items = await readdir(path, { withFileTypes: true });
    return items.filter(entry => !entry.isSymbolicLink())
      .sort((left, right) => left.name.localeCompare(right.name));
  } catch {
    warn(warnings, source, 'Directory could not be listed.', path);
    return [];
  }
}

export async function readText(path: string, limit = DEFAULT_READ_LIMIT, verify?: (stat: Stats) => Promise<void>) {
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | noFollow);
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new ApiError('FILE_BLOCKED', 'Only regular files are supported.');
    if (stat.size > limit) throw new ApiError('FILE_TOO_LARGE', 'File exceeds the configured size limit.');
    if (verify) await verify(stat);

    const chunks: Buffer[] = [];
    let sizeBytes = 0;
    while (true) {
      const buffer = Buffer.allocUnsafe(Math.min(64 * 1024, limit + 1 - sizeBytes));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (!bytesRead) break;
      sizeBytes += bytesRead;
      if (sizeBytes > limit) throw new ApiError('FILE_TOO_LARGE', 'File exceeds the configured size limit.');
      chunks.push(buffer.subarray(0, bytesRead));
    }
    const bytes = Buffer.concat(chunks, sizeBytes);
    if (verify) await verify(stat);
    if (bytes.includes(0)) throw new ApiError('FILE_BLOCKED', 'Binary files are not supported.');
    let content: string;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new ApiError('FILE_BLOCKED', 'Only UTF-8 text files are supported.');
    }
    return { content, sizeBytes };
  } finally {
    await handle.close();
  }
}

export async function readOptional<T>(
  path: string, source: string, warnings: ScanWarning[], parse: (text: string) => T, required = false,
): Promise<T | undefined> {
  try {
    if (!(await fileInfo(path))?.isFile()) {
      if (required) warn(warnings, source, 'Required regular file is missing.', path);
      return undefined;
    }
    if (pathKey(await realpath(path)) !== pathKey(path)) {
      warn(warnings, source, 'File resolves through a linked directory.', path);
      return undefined;
    }
    return parse((await readText(path)).content);
  } catch {
    warn(warnings, source, 'File could not be read or parsed.', path);
    return undefined;
  }
}

async function renameAtomic(from: string, to: string): Promise<void> {
  const maxAttempts = windows ? 4 : 1;
  for (let attempt = 1; ; attempt++) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (attempt >= maxAttempts || !hasCode(error, 'EPERM', 'EBUSY', 'EACCES')) throw error;
      await new Promise(done => setTimeout(done, 30));
    }
  }
}

export async function atomicWriteText(
  path: string,
  text: string,
  verify: () => Promise<void> = async () => undefined,
): Promise<void> {
  await verify();
  const temporary = `${path}.tmp.${process.pid}.${randomBytes(6).toString('hex')}`;
  const parent = dirname(path);
  const parentInfo = await lstat(parent);
  const handle = await open(temporary, 'wx', 0o600);
  let temporaryInfo: Stats | undefined;
  try {
    try {
      temporaryInfo = await handle.stat();
      await handle.writeFile(text, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await verify();
    await renameAtomic(temporary, path);
  } catch (error) {
    await (async () => {
      const currentParent = await lstat(parent);
      const currentFile = await lstat(temporary);
      const sameFile = temporaryInfo
        ? currentFile.dev === temporaryInfo.dev && currentFile.ino === temporaryInfo.ino
        : currentFile.isFile() && !currentFile.isSymbolicLink() && currentFile.nlink === 1;
      if (currentParent.dev === parentInfo.dev && currentParent.ino === parentInfo.ino && sameFile) {
        await rm(temporary, { force: true });
      }
    })().catch(() => undefined);
    throw error;
  }
}

export async function atomicWriteJson(path: string, value: unknown, verify: () => Promise<void>): Promise<void> {
  return atomicWriteText(path, JSON.stringify(value, null, 2) + '\n', verify);
}
