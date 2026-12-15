import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ApiError } from '../http/errors.js';

const run = promisify(execFile);

export type FolderPicker = (description?: string) => Promise<string | null>;

const defaultDescription = 'Skills Radar — выберите библиотеку со skills, AGENTS.md, CLAUDE.md или playbooks.json. Только чтение.';

// The system dialog is the sole source of this path. Description is passed via env, never interpolated.
const nativePickerSource = `
using System;
using System.Runtime.InteropServices;

public static class RadarNativeFolderPicker {
  private const uint FosPickFolders = 0x00000020u;
  private const uint FosForceFileSystem = 0x00000040u;
  private const uint FosPathMustExist = 0x00000800u;
  private const uint SigdnFileSysPath = 0x80058000u;
  private const int HResultCancelled = unchecked((int)0x800704C7);
  private static readonly IntPtr HwndTopMost = new IntPtr(-1);
  private const uint SwpNoSize = 0x0001u;
  private const uint SwpNoMove = 0x0002u;
  private const uint SwpShowWindow = 0x0040u;

  [DllImport("user32.dll", SetLastError = true)]
  private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint uFlags);

  [DllImport("user32.dll")]
  private static extern bool SetForegroundWindow(IntPtr hWnd);

  public static void EnsureTopMost(IntPtr hWnd) {
    if (hWnd == IntPtr.Zero) return;
    SetWindowPos(hWnd, HwndTopMost, 0, 0, 0, 0, SwpNoMove | SwpNoSize | SwpShowWindow);
    SetForegroundWindow(hWnd);
  }

  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
  private class FileOpenDialogCom {}

  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IFileOpenDialogBase {
    [PreserveSig] int Show(IntPtr owner);
    void SetFileTypes(uint count, IntPtr specs);
    void SetFileTypeIndex(uint index);
    void GetFileTypeIndex(out uint index);
    void Advise(IntPtr events, out uint cookie);
    void Unadvise(uint cookie);
    void SetOptions(uint flags);
    void GetOptions(out uint flags);
    void SetDefaultFolder(IShellItem folder);
    void SetFolder(IShellItem folder);
    void GetFolder(out IShellItem folder);
    void GetCurrentSelection(out IShellItem item);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void GetResult(out IShellItem item);
    void AddPlace(IShellItem item, int alignment);
    void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string ext);
    void Close(int hr);
    void SetClientGuid(ref Guid guid);
    void ClearClientData();
    void SetFilter(IntPtr filter);
  }

  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IShellItem {
    void BindToHandler(IntPtr ctx, ref Guid handlerId, ref Guid riid, out IntPtr result);
    void GetParent(out IShellItem parent);
    void GetDisplayName(uint format, [MarshalAs(UnmanagedType.LPWStr)] out string name);
    void GetAttributes(uint mask, out uint attributes);
    void Compare(IShellItem other, uint hint, out int order);
  }

  public static string Pick(string title, IntPtr owner) {
    IFileOpenDialogBase dialog = null;
    IShellItem item = null;
    try {
      dialog = (IFileOpenDialogBase)new FileOpenDialogCom();
      uint flags;
      dialog.GetOptions(out flags);
      dialog.SetOptions(flags | FosPickFolders | FosForceFileSystem | FosPathMustExist);
      if (!string.IsNullOrEmpty(title)) dialog.SetTitle(title);
      int hr = dialog.Show(owner);
      if (hr == HResultCancelled) return null;
      if (hr != 0) Marshal.ThrowExceptionForHR(hr);
      dialog.GetResult(out item);
      string path;
      item.GetDisplayName(SigdnFileSysPath, out path);
      return path;
    } finally {
      if (item != null) Marshal.FinalReleaseComObject(item);
      if (dialog != null) Marshal.FinalReleaseComObject(dialog);
    }
  }
}
`;

const showDialog = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$owner = New-Object System.Windows.Forms.Form
$owner.ShowInTaskbar = $false
$owner.FormBorderStyle = 'FixedToolWindow'
$owner.Opacity = 0
$owner.StartPosition = 'Manual'
$owner.Location = New-Object System.Drawing.Point(-32000, -32000)
$owner.Size = New-Object System.Drawing.Size(1, 1)
$owner.TopMost = $true
try {
  $selected = $null
  try {
    if (-not ('RadarNativeFolderPicker' -as [type])) {
      Add-Type -TypeDefinition @'
${nativePickerSource}
'@
    }
    $owner.Show()
    $owner.Activate()
    [RadarNativeFolderPicker]::EnsureTopMost($owner.Handle)
    $selected = [RadarNativeFolderPicker]::Pick($env:RADAR_PICKER_DESCRIPTION, $owner.Handle)
  } catch {
    if (-not $owner.Visible) {
      $owner.Show()
      $owner.Activate()
    }
    $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
    $dialog.ShowNewFolderButton = $false
    $dialog.Description = $env:RADAR_PICKER_DESCRIPTION
    try {
      if ($dialog.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
        $selected = $dialog.SelectedPath
      }
    } finally {
      $dialog.Dispose()
    }
  }
  if ($selected) {
    [Console]::Write($selected)
  }
} finally {
  $owner.Close()
  $owner.Dispose()
}
`;

type PickerRunner = (file: string, args: string[], env: NodeJS.ProcessEnv) => Promise<string>;

const defaultRunner: PickerRunner = async (executable, args, env) => {
  const { stdout } = await run(executable, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 180_000,
    maxBuffer: 16_384,
    env,
  });
  return stdout;
};

export function windowsFolderPicker(options: { runner?: PickerRunner; platform?: string } = {}): FolderPicker {
  const { runner = defaultRunner, platform = process.platform } = options;
  let busy = false;
  return async (description?: string) => {
    if (busy) throw new ApiError('CONFLICT', 'Окно выбора папки уже открыто.');
    if (platform !== 'win32' || !process.env.SystemRoot) {
      throw new ApiError('BAD_REQUEST', 'Выбор папки через системный диалог доступен в Windows.');
    }
    busy = true;
    try {
      const executable = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      const stdout = await runner(executable, ['-NoProfile', '-NonInteractive', '-STA', '-Command', showDialog], {
        ...process.env, RADAR_PICKER_DESCRIPTION: description ?? defaultDescription,
      });
      return stdout || null;
    } catch {
      throw new ApiError('INTERNAL_ERROR', 'Не удалось выбрать папку. Повторите попытку.');
    } finally {
      busy = false;
    }
  };
}
