// Cross-platform desktop entry point. The controller owns the server lifecycle.
using System.Diagnostics;
using System.Runtime.InteropServices;

internal static class SkillsRadar
{
    private static int Main(string[] args)
    {
        bool silent = args.Length == 1 && args[0] == "--no-browser";
        bool stop = args.Length == 1 && args[0] == "--stop";
        if (args.Length != 0 && !silent && !stop) return 2;

        bool windows = OperatingSystem.IsWindows();
        string home = Path.TrimEndingDirectorySeparator(Path.GetFullPath(AppContext.BaseDirectory));
        try
        {
            string? node = FindNode(home, windows);
            string controller = Path.Combine(home, "launcher", "radar-ctl.mjs");
            if (node is null || !File.Exists(controller) ||
                !File.Exists(Path.Combine(home, "dist", "web", "index.html")) ||
                !File.Exists(Path.Combine(home, "dist", "server", "server", "index.js")))
                throw new FileNotFoundException(windows
                    ? "Распакуйте ZIP целиком. Оставьте SkillsRadar.exe рядом с папками runtime, dist и launcher."
                    : "Распакуйте архив целиком. Оставьте SkillsRadar рядом с папками dist и launcher. Нужен Node.js 20.12 или новее в PATH.");

            var launch = new ProcessStartInfo
            {
                FileName = node,
                WorkingDirectory = home,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardError = true,
                RedirectStandardOutput = !OperatingSystem.IsWindows(),
            };
            launch.ArgumentList.Add(controller);
            launch.ArgumentList.Add(stop ? "stop" : "start");
            if (silent) launch.ArgumentList.Add("--no-browser");
            launch.Environment.Remove("NODE_OPTIONS");
            launch.Environment.Remove("NODE_PATH");
            if (!windows)
            {
                // The controller calls ps, lsof or ss; GUI sessions can start with a minimal PATH.
                string path = launch.Environment.TryGetValue("PATH", out string? current) ? current ?? "" : "";
                launch.Environment["PATH"] = (path.Length > 0 ? path + ":" : "") + "/usr/bin:/bin:/usr/sbin:/sbin";
            }
            using var child = Process.Start(launch) ?? throw new InvalidOperationException("Не удалось запустить Node.js.");
            // Read the redirected output before waiting, so a full pipe cannot block the controller.
            var stdout = child.StandardOutput.ReadToEndAsync();
            string error = child.StandardError.ReadToEnd();
            child.WaitForExit();
            // In a terminal, keep the controller's own messages visible, as the .cmd launchers do.
            if (!windows && !Console.IsOutputRedirected)
                Console.WriteLine(stdout.Result.TrimEnd());
            if (child.ExitCode != 0 && !silent)
                ShowError(child.ExitCode == 2
                    ? "Уже запущена другая версия. Завершите её лаунчером из прежней папки: " +
                      (windows ? @"launcher\stop-radar.cmd" : "./SkillsRadar --stop") + "."
                    : "Проверьте, что папка доступна для записи и порт Radar свободен.\n\n" + error.Trim());
            return child.ExitCode;
        }
        catch (Exception ex)
        {
            if (!silent) ShowError(ex.Message);
            return 1;
        }
    }

    // Windows Portable bundles runtime/node.exe. Other packages use runtime/bin/node or Node.js from PATH.
    private static string? FindNode(string home, bool windows)
    {
        string name = windows ? "node.exe" : "node";
        foreach (string bundled in new[] { Path.Combine(home, "runtime", name), Path.Combine(home, "runtime", "bin", name) })
            if (File.Exists(bundled)) return bundled;
        if (windows) return null;

        var directories = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries).ToList();
        // Apps opened from Finder or a desktop menu may not inherit the shell PATH.
        directories.AddRange(new[] { "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin" });
        foreach (string directory in directories)
        {
            if (string.IsNullOrWhiteSpace(directory)) continue;
            try
            {
                string candidate = Path.Combine(directory.Trim('"'), name);
                if (File.Exists(candidate)) return candidate;
            }
            catch (ArgumentException) { /* ignore malformed PATH entries */ }
        }
        return null;
    }

    private static void ShowError(string text)
    {
        if (OperatingSystem.IsWindows())
        {
            const uint MB_ICONWARNING = 0x30, MB_SETFOREGROUND = 0x10000;
            MessageBoxW(IntPtr.Zero, text, "Skills Radar", MB_ICONWARNING | MB_SETFOREGROUND);
            return;
        }
        try
        {
            if (OperatingSystem.IsMacOS() && Run("/usr/bin/osascript",
                    ["-e", "on run argv", "-e", "display dialog (item 1 of argv) with title \"Skills Radar\" buttons {\"OK\"} default button 1 with icon caution", "-e", "end run", text]))
                return;
            if (OperatingSystem.IsLinux())
            {
                if (HasDisplay() && FindTool("zenity") is string zenity && Run(zenity, ["--warning", "--title=Skills Radar", "--text=" + text]))
                    return;
                if (HasDisplay() && FindTool("kdialog") is string kdialog && Run(kdialog, ["--title", "Skills Radar", "--sorry", text]))
                    return;
                if (FindTool("notify-send") is string notify && Run(notify, ["--app-name=Skills Radar", "Skills Radar", text]))
                    return;
            }
        }
        catch { /* fall back to the terminal */ }
        Console.Error.WriteLine("Skills Radar: " + text);
    }

    private static bool HasDisplay() =>
        !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("DISPLAY")) ||
        !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("WAYLAND_DISPLAY"));

    private static string? FindTool(string name)
    {
        foreach (string directory in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
        {
            if (string.IsNullOrWhiteSpace(directory)) continue;
            string candidate = Path.Combine(directory, name);
            if (File.Exists(candidate)) return candidate;
        }
        return null;
    }

    // Returns true when the tool ran and the user closed the message.
    private static bool Run(string file, string[] arguments)
    {
        var start = new ProcessStartInfo { FileName = file, UseShellExecute = false, RedirectStandardOutput = true, RedirectStandardError = true };
        foreach (string argument in arguments) start.ArgumentList.Add(argument);
        using var process = Process.Start(start);
        if (process is null) return false;
        if (!process.WaitForExit(10 * 60 * 1000)) return false;
        return process.ExitCode == 0;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern int MessageBoxW(IntPtr hWnd, string text, string caption, uint type);
}
