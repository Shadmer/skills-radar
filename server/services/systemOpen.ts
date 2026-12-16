import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { promisify } from 'node:util';

import type { OpenPathInput, OpenPathResponse, RadarConfig } from '../../shared/contracts/index.js';
import { ApiError } from '../http/errors.js';
import { canScanLibraryFile, type LibraryConfig } from '../security/libraryPaths.js';
import {
  guardReference, isAllowedDirectory, isAllowedPath, isBlockedPath, isSafeAbsolute, verifyRegularKitMarker, type LibraryPreview,
} from '../security/pathGuard.js';
import { personalKitDirMarker, personalKitOpenMarker } from '../security/personalKit.js';
import { hasCode, isWithin, pathKey } from '../utils/fsSafe.js';

const run = promisify(execFile);

export const SAFE_OPEN_EXTENSIONS = new Set([
  '.md', '.txt', '.json', '.toml', '.yaml', '.yml',
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.pdf',
]);

export interface OpenCommand {
  command: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
}

export type OpenExecutor = (command: OpenCommand) => Promise<void>;

async function defaultExecutor({ command, args, env }: OpenCommand): Promise<void> {
  const isExplorer = basename(command).toLowerCase() === 'explorer.exe';
  try {
    await run(command, args, { env: env ?? process.env, windowsHide: !isExplorer, timeout: 15_000, maxBuffer: 16_384 });
  } catch (error) {
    // Windows explorer.exe often exits with code 1 after delegating to the running shell.
    if (process.platform === 'win32' && isExplorer && (error as { code?: unknown })?.code === 1) return;
    throw new ApiError('INTERNAL_ERROR', 'Не удалось открыть путь в системе.');
  }
}

const revealFileSource = `using System;
using System.Runtime.InteropServices;

public static class RadarShellReveal {
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  private static extern IntPtr ILCreateFromPathW(string pszPath);

  [DllImport("shell32.dll")]
  private static extern int SHOpenFolderAndSelectItems(IntPtr pidlFolder, uint cidl, IntPtr apidl, uint dwFlags);

  [DllImport("shell32.dll")]
  private static extern void ILFree(IntPtr pidl);

  public static void Reveal(string path) {
    if (string.IsNullOrEmpty(path)) throw new ArgumentException("Path is empty.");
    IntPtr pidl = ILCreateFromPathW(path);
    if (pidl == IntPtr.Zero) throw new InvalidOperationException("Cannot resolve shell item.");
    try {
      int hr = SHOpenFolderAndSelectItems(pidl, 0, IntPtr.Zero, 0);
      if (hr != 0) Marshal.ThrowExceptionForHR(hr);
    } finally {
      ILFree(pidl);
    }
  }
}`;

const revealFileScript = [
  "$ErrorActionPreference = 'Stop'",
  "if (-not ('RadarShellReveal' -as [type])) {",
  "  Add-Type -TypeDefinition @'",
  revealFileSource,
  "'@",
  '}',
  '[RadarShellReveal]::Reveal($env:RADAR_OPEN_TARGET)',
].join('\n');

function buildOpenCommand(canonical: string, mode: 'file' | 'reveal', isDir: boolean, platform: string): OpenCommand {
  if (platform === 'win32') {
    const sysRoot = process.env.SystemRoot || 'C:\\Windows';
    if (mode === 'reveal' && isDir) {
      return { command: join(sysRoot, 'explorer.exe'), args: [canonical] };
    }
    const powershell = join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    if (mode === 'reveal') {
      return {
        command: powershell,
        args: ['-NoProfile', '-NonInteractive', '-STA', '-Command', revealFileScript],
        env: { ...process.env, RADAR_OPEN_TARGET: canonical },
      };
    }
    return {
      command: powershell,
      args: ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:RADAR_OPEN_TARGET'],
      env: { ...process.env, RADAR_OPEN_TARGET: canonical },
    };
  }
  const revealFile = mode === 'reveal' && !isDir;
  if (platform === 'darwin') return { command: '/usr/bin/open', args: revealFile ? ['-R', canonical] : [canonical] };
  return { command: 'xdg-open', args: [revealFile ? dirname(canonical) : canonical] };
}

function assertSafeExtension(path: string): void {
  if (!SAFE_OPEN_EXTENSIONS.has(extname(basename(path).toLowerCase()))) {
    throw new ApiError('FILE_BLOCKED', 'Открытие этого типа файла запрещено.');
  }
}

function allowedDir(baseConfig: RadarConfig, activeConfig: LibraryConfig, candidate: string, library?: LibraryPreview) {
  return isAllowedDirectory(baseConfig, candidate, library)
    && (!library || !isWithin(library.root, candidate) || canScanLibraryFile(activeConfig, candidate));
}

export function createSystemOpenService(executor: OpenExecutor = defaultExecutor, platform = process.platform) {
  async function open(
    input: OpenPathInput, baseConfig: RadarConfig, activeConfig: LibraryConfig = baseConfig, library?: LibraryPreview,
  ): Promise<OpenPathResponse> {
    if (!isSafeAbsolute(input.path)) throw new ApiError('PATH_NOT_ALLOWED', 'Only safe absolute paths are allowed.');
    const target = resolve(input.path);
    if (isBlockedPath(baseConfig, target)) throw new ApiError('FILE_BLOCKED', 'The file type is blocked.');
    if (input.mode === 'file') {
      if (!isAllowedPath(baseConfig, target, library, true)) throw new ApiError('PATH_NOT_ALLOWED', 'Path is outside the allowed locations.');
      assertSafeExtension(target);
    } else if (!isAllowedPath(baseConfig, target, library, true) && !allowedDir(baseConfig, activeConfig, target, library)) {
      throw new ApiError('PATH_NOT_ALLOWED', 'Path is outside the allowed locations.');
    }

    let canonical: string;
    let info: Awaited<ReturnType<typeof stat>>;
    try {
      canonical = await realpath(target);
      info = await stat(canonical);
    } catch (error) {
      if (hasCode(error, 'ENOENT', 'ENOTDIR')) throw new ApiError('NOT_FOUND', 'Path was not found.');
      if (hasCode(error, 'EACCES', 'EPERM', 'ELOOP')) throw new ApiError('FILE_BLOCKED', 'Path is not accessible.');
      throw error;
    }

    const kits = join(baseConfig.paths.globalAgentsDir, 'kits');
    const protectedRoots = [kits, join(baseConfig.paths.globalAgentsDir, 'inbox'), ...(library ? [library.root] : [])];
    const linked = pathKey(target) !== pathKey(canonical)
      && protectedRoots.some(root => isWithin(root, target) || isWithin(root, canonical));
    if (linked || !isSafeAbsolute(canonical)) throw new ApiError('PATH_NOT_ALLOWED', 'Resolved path is outside the allowed locations.');
    if (isBlockedPath(baseConfig, canonical)) throw new ApiError('FILE_BLOCKED', 'The file type is blocked.');
    guardReference(baseConfig, library, target, canonical, info);

    if (input.mode === 'file') {
      if (!isAllowedPath(baseConfig, canonical, library, true)) throw new ApiError('PATH_NOT_ALLOWED', 'Resolved path is outside the allowed locations.');
      assertSafeExtension(canonical);
      if (!info.isFile()) throw new ApiError('FILE_BLOCKED', 'Only regular files are supported.');
      if (isWithin(kits, canonical)) {
        await verifyRegularKitMarker(personalKitOpenMarker(kits, canonical));
        if (info.nlink !== 1) throw new ApiError('PATH_NOT_ALLOWED', 'Only regular personal kit documents are supported.');
      }
      await executor(buildOpenCommand(canonical, 'file', false, platform));
      return { ok: true, path: canonical, mode: 'file' };
    }

    if (info.isFile()) {
      if (!isAllowedPath(baseConfig, canonical, library, true)) throw new ApiError('PATH_NOT_ALLOWED', 'Resolved path is outside the allowed locations.');
      if (isWithin(kits, canonical)) {
        await verifyRegularKitMarker(personalKitOpenMarker(kits, canonical));
        if (info.nlink !== 1) throw new ApiError('PATH_NOT_ALLOWED', 'Only regular personal kit documents are supported.');
      }
    } else if (info.isDirectory()) {
      if (!allowedDir(baseConfig, activeConfig, canonical, library)) throw new ApiError('PATH_NOT_ALLOWED', 'Resolved path is outside the allowed locations.');
      if (isWithin(kits, canonical) && pathKey(kits) !== pathKey(canonical)) {
        await verifyRegularKitMarker(personalKitDirMarker(kits, canonical));
      }
    } else {
      throw new ApiError('FILE_BLOCKED', 'Only regular files and directories are supported.');
    }

    await executor(buildOpenCommand(canonical, 'reveal', info.isDirectory(), platform));
    return { ok: true, path: canonical, mode: 'reveal' };
  }

  return { open };
}

export type SystemOpenService = ReturnType<typeof createSystemOpenService>;
