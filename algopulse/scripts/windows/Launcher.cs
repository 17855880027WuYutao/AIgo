using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("AlgoPulse 智脉")]
[assembly: AssemblyProduct("AlgoPulse")]
[assembly: AssemblyVersion("1.0.0.0")]

internal static class Launcher
{
    private const string Address = "http://127.0.0.1:17852";
    private const string Home = Address + "/?workspace=canvas&view=home";

    [STAThread]
    private static int Main(string[] args)
    {
        bool verify = Array.IndexOf(args, "--verify") >= 0;
        Application.EnableVisualStyles();
        using (var instance = new Mutex(false, "Local\\AlgoPulseWindowsLauncher"))
        {
            bool acquired;
            try { acquired = instance.WaitOne(0); }
            catch (AbandonedMutexException) { acquired = true; }

            if (!acquired)
            {
                if (verify) return 2;
                if (WaitForServer(null)) OpenCanvas();
                return 0;
            }

            var log = new System.Text.StringBuilder();
            try
            {
                string directory = InstallPayload();
                using (var server = StartServer(directory, log))
                {
                    try
                    {
                        if (!WaitForServer(server))
                            throw new InvalidOperationException("本地服务没有启动。请检查端口 17852 是否被占用。");
                        if (verify) return VerifyPython() ? 0 : 3;
                        using (var menu = new ContextMenuStrip())
                        using (var tray = new NotifyIcon())
                        {
                            menu.Items.Add("打开画布", null, (sender, e) => OpenCanvas());
                            menu.Items.Add("退出 AlgoPulse", null, (sender, e) => Application.ExitThread());
                            tray.Icon = System.Drawing.SystemIcons.Application;
                            tray.Text = "AlgoPulse 智脉";
                            tray.ContextMenuStrip = menu;
                            tray.DoubleClick += (sender, e) => OpenCanvas();
                            tray.Visible = true;
                            OpenCanvas();
                            Application.Run();
                        }
                    }
                    finally
                    {
                        if (!server.HasExited)
                        {
                            server.Kill();
                            server.WaitForExit(3000);
                        }
                    }
                }
            }
            catch (Exception error)
            {
                string details;
                lock (log) { details = log.ToString(); }
                if (!verify)
                    MessageBox.Show(error.Message + "\n\n" + details, "AlgoPulse 启动失败", MessageBoxButtons.OK, MessageBoxIcon.Error);
                return 1;
            }
            finally { instance.ReleaseMutex(); }
            return 0;
        }
    }

    private static string InstallPayload()
    {
        string cache = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AlgoPulse", "releases");
        Directory.CreateDirectory(cache);
        using (var payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("AlgoPulsePayload"))
        using (var sha = SHA256.Create())
        {
            string version = BitConverter.ToString(sha.ComputeHash(payload)).Replace("-", "").Substring(0, 16);
            string install = Path.Combine(cache, version);
            if (File.Exists(Path.Combine(install, "client", "dist", "index.html")) &&
                File.Exists(Path.Combine(install, "runtime", "python", "python.exe"))) return install;

            string temporary = Path.Combine(cache, version + "-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(temporary);
            try
            {
                payload.Position = 0;
                using (var zip = new ZipArchive(payload, ZipArchiveMode.Read))
                    zip.ExtractToDirectory(temporary);
                // An interrupted or manually altered install can be replaced safely.
                if (Directory.Exists(install)) Directory.Move(install, temporary + "-previous");
                Directory.Move(temporary, install);
            }
            finally
            {
                if (Directory.Exists(temporary)) Directory.Delete(temporary, true);
            }
            return install;
        }
    }

    private static Process StartServer(string directory, System.Text.StringBuilder log)
    {
        var info = new ProcessStartInfo
        {
            FileName = Path.Combine(directory, "runtime", "node.exe"),
            Arguments = "server/index.js",
            WorkingDirectory = directory,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        };
        info.EnvironmentVariables["ALGOPULSE_PYTHON"] = Path.Combine(directory, "runtime", "python", "python.exe");
        info.EnvironmentVariables["ALGOPULSE_DESKTOP"] = "1";
        info.EnvironmentVariables["HOST"] = "127.0.0.1";
        info.EnvironmentVariables["PORT"] = "17852";
        info.EnvironmentVariables.Remove("NODE_OPTIONS");
        var server = Process.Start(info);
        DataReceivedEventHandler record = (sender, e) =>
        {
            if (e.Data == null) return;
            lock (log) { if (log.Length < 4000) log.AppendLine(e.Data); }
        };
        server.OutputDataReceived += record;
        server.ErrorDataReceived += record;
        server.BeginOutputReadLine();
        server.BeginErrorReadLine();
        return server;
    }

    private static bool WaitForServer(Process server)
    {
        for (int attempt = 0; attempt < 75; attempt++)
        {
            if (server != null && server.HasExited) return false;
            try
            {
                using (var web = new WebClient { Proxy = null })
                    if (web.DownloadString(Address + "/api/health").Contains("\"desktop\":true")) return true;
            }
            catch (WebException) { }
            Thread.Sleep(200);
        }
        return false;
    }

    private static bool VerifyPython()
    {
        using (var web = new WebClient { Proxy = null })
        {
            web.Headers[HttpRequestHeader.ContentType] = "application/json";
            string result = web.UploadString(Address + "/api/analyze", "POST",
                "{\"code\":\"def solve(x):\\n    return x * 2\",\"problemId\":\"custom\",\"input\":{\"x\":21},\"entryPoint\":\"solve\"}");
            return result.Contains("\"return_value\":42") &&
                web.DownloadString(Home).Contains("<div id=\"root\"");
        }
    }

    private static void OpenCanvas()
    {
        try { Process.Start(new ProcessStartInfo(Home) { UseShellExecute = true }); }
        catch (Exception error) { MessageBox.Show(Home + "\n\n" + error.Message, "请在浏览器中打开画布"); }
    }
}
