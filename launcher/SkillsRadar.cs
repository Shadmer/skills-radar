// Windows x64 portable entry point. The controller owns the server lifecycle.
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle("Skills Radar")]
[assembly: AssemblyProduct("Skills Radar")]
[assembly: AssemblyDescription("Skills Radar · локальная библиотека ИИ-инструментов")]
[assembly: AssemblyVersion("RADAR_VERSION.0")]
[assembly: AssemblyFileVersion("RADAR_VERSION.0")]

internal static class SkillsRadar
{
    [STAThread]
    private static int Main(string[] args)
    {
        bool silent = args.Length == 1 && args[0] == "--no-browser";
        bool stop = args.Length == 1 && args[0] == "--stop";
        if (args.Length != 0 && !silent && !stop) return 2;

        string home = AppDomain.CurrentDomain.BaseDirectory;
        string node = Path.Combine(home, "runtime", "node.exe");
        string controller = Path.Combine(home, "launcher", "radar-ctl.mjs");
        try
        {
            if (!File.Exists(node) || !File.Exists(controller) ||
                !File.Exists(Path.Combine(home, "dist", "web", "index.html")) ||
                !File.Exists(Path.Combine(home, "dist", "server", "server", "index.js")))
                throw new FileNotFoundException("Распакуйте ZIP целиком. Оставьте SkillsRadar.exe рядом с папками runtime, dist и launcher.");

            var launch = new ProcessStartInfo {
                FileName = node,
                WorkingDirectory = home,
                Arguments = "\"" + controller + "\" " + (stop ? "stop" : silent ? "start --no-browser" : "start"),
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardError = true
            };
            launch.EnvironmentVariables.Remove("NODE_OPTIONS");
            launch.EnvironmentVariables.Remove("NODE_PATH");
            using (var child = Process.Start(launch))
            {
                string error = child.StandardError.ReadToEnd();
                child.WaitForExit();
                if (child.ExitCode != 0 && !silent)
                    ShowError(child.ExitCode == 2
                        ? @"Уже запущена другая версия. Завершите её через launcher\stop-radar.cmd в прежней папке."
                        : "Проверьте, что папка доступна для записи и порт Radar свободен.\n\n" + error.Trim());
                return child.ExitCode;
            }
        }
        catch (Exception ex)
        {
            if (!silent) ShowError(ex.Message);
            return 1;
        }
    }

    private static void ShowError(string text)
    {
        MessageBox.Show(text, "Skills Radar", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }
}
