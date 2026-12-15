import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { ApiError } from '../http/errors.js';
import { windowsFolderPicker, type FolderPicker } from './folderPicker.js';

const run = promisify(execFile);
const chooseFolder = [
  'on run argv',
  '  try',
  '    return POSIX path of (choose folder with prompt (item 1 of argv))',
  '  on error number -128',
  '    return ""',
  '  end try',
  'end run',
].join('\n');

type Runner = (command: string, args: string[]) => Promise<string>;

const execute: Runner = async (command, args) => {
  const { stdout } = await run(command, args, { timeout: 180_000, maxBuffer: 16_384, encoding: 'utf8' });
  return stdout;
};

export function desktopPicker(platform = process.platform, runner: Runner = execute): FolderPicker {
  if (platform === 'win32') return windowsFolderPicker();
  let active = false;
  return async (description = 'Skills Radar · Выбери папку') => {
    if (active) throw new ApiError('CONFLICT', 'Окно выбора папки уже открыто.');
    active = true;
    try {
      if (platform === 'linux' && runner === execute && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
        throw new Error('No desktop');
      }
      const raw = platform === 'darwin'
        ? await runner('/usr/bin/osascript', ['-e', chooseFolder, description])
        : await runner('zenity', ['--file-selection', '--directory', '--title=' + description]);
      const path = raw.replace(/\r?\n$/, '');
      if (!path) return null;
      if (!path.startsWith('/') || /[\r\n\0]/.test(path)) throw new Error('Invalid folder');
      return path;
    } catch (error) {
      if (platform === 'linux' && (error as { code?: unknown }).code === 1) return null;
      throw new ApiError('PICKER_UNAVAILABLE', 'Окно выбора папки недоступно.');
    } finally {
      active = false;
    }
  };
}
