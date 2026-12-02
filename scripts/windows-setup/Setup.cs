using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Windows.Forms;

internal static class Setup
{
    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        string programs = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Islet");
        string target = Path.Combine(programs, Release.Build);
        string executable = Path.Combine(target, "Islet.exe");
        var form = new Form {
            Text = "Islet setup", ClientSize = new Size(510, 220), StartPosition = FormStartPosition.CenterScreen,
            FormBorderStyle = FormBorderStyle.FixedDialog, MaximizeBox = false, MinimizeBox = true,
            AutoScaleMode = AutoScaleMode.Dpi, Font = SystemFonts.MessageBoxFont
        };
        var heading = new Label { Left = 22, Top = 20, Width = 470, Height = 32, Text = "Install Islet for Windows", Font = new Font(form.Font.FontFamily, 14, FontStyle.Bold) };
        var status = new Label { Left = 24, Top = 63, Width = 465, Height = 73 };
        status.Text = "Setup downloads the Electron runtime (about 158 MB) from GitHub and checks its SHA-256 before installing Islet for your Windows account.";
        var progress = new ProgressBar { Left = 24, Top = 140, Width = 462, Height = 10 };
        var action = new Button { Left = 350, Top = 169, Width = 136, Height = 32, Text = "Install Islet" };
        var cancel = new Button { Left = 245, Top = 169, Width = 96, Height = 32, Text = "Cancel", DialogResult = DialogResult.Cancel };
        form.Controls.AddRange(new Control[] { heading, status, progress, action, cancel });
        form.AcceptButton = action;
        form.CancelButton = cancel;
        bool installing = false;
        bool ready = File.Exists(executable);
        WebClient downloading = null;
        if (ready) { heading.Text = "Islet is installed"; status.Text = "Your desktop companion is ready to open."; action.Text = "Open Islet"; }
        cancel.Click += (sender, args) => form.Close();
        form.FormClosing += (sender, args) => {
            if (!installing) return;
            args.Cancel = true;
            if (downloading != null) {
                status.Text = "Stopping the download…";
                cancel.Enabled = false;
                downloading.CancelAsync();
            }
        };
        action.Click += async (sender, args) => {
            if (ready) {
                try { Process.Start(executable); form.Close(); }
                catch (Exception error) { MessageBox.Show(form, error.Message, "Could not open Islet"); }
                return;
            }
            installing = true;
            action.Enabled = false;
            bool cancelled = false;
            string stage = Path.Combine(programs, ".islet-setup-" + Guid.NewGuid().ToString("N"));
            try {
                Directory.CreateDirectory(stage);
                string archive = Path.Combine(stage, "electron.zip");
                status.Text = "Downloading Electron " + Release.Runtime + " from github.com/electron/electron…";
                ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
                using (var client = new WebClient()) {
                    downloading = client;
                    client.Headers[HttpRequestHeader.UserAgent] = "Islet-Setup/" + Release.Version;
                    client.DownloadProgressChanged += (s, e) => { progress.Value = Math.Max(0, Math.Min(100, e.ProgressPercentage)); };
                    await client.DownloadFileTaskAsync(new Uri(Release.Url), archive);
                }
                downloading = null;
                cancel.Enabled = false;
                status.Text = "Verifying the download and unpacking Islet…";
                progress.Style = ProgressBarStyle.Marquee;
                await Task.Run(() => InstallFiles(archive, stage, target));
                ready = true;
                heading.Text = "Islet is ready";
                try {
                    MakeShortcut(executable, Environment.GetFolderPath(Environment.SpecialFolder.Programs));
                    status.Text = "Open Islet now or find it in your Start menu. Press Ctrl + Shift + Space to open its panel.";
                } catch {
                    status.Text = "Open Islet now. You can also run it from " + target;
                }
                action.Text = "Open Islet";
                cancel.Text = "Close";
            } catch (OperationCanceledException) {
                cancelled = true;
            } catch (Exception error) {
                heading.Text = "Setup could not finish";
                status.Text = error.Message;
                action.Text = "Retry";
            } finally {
                downloading = null;
                try { if (Directory.Exists(stage)) Directory.Delete(stage, true); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
                progress.Style = ProgressBarStyle.Blocks;
                progress.Value = ready ? 100 : 0;
                installing = false;
                action.Enabled = cancel.Enabled = true;
            }
            if (cancelled) form.Close();
        };
        Application.Run(form);
    }

    internal static void InstallFiles(string archive, string stage, string target)
    {
        string hash;
        using (var input = File.OpenRead(archive))
        using (var sha = SHA256.Create())
            hash = BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "");
        if (!string.Equals(hash, Release.Hash, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("The Electron download did not match its published checksum. Retry to download it again.");

        string assembled = Path.Combine(stage, "desktop");
        ZipFile.ExtractToDirectory(archive, assembled);
        using (var payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("islet-app.zip"))
        using (var zip = new ZipArchive(payload, ZipArchiveMode.Read))
            zip.ExtractToDirectory(assembled);
        File.Move(Path.Combine(assembled, "electron.exe"), Path.Combine(assembled, "Islet.exe"));
        try { Directory.Move(assembled, target); }
        catch (IOException) { if (!File.Exists(Path.Combine(target, "Islet.exe"))) throw; }
    }

    internal static void MakeShortcut(string executable, string programs)
    {
        var shellType = Type.GetTypeFromProgID("WScript.Shell", true);
        dynamic shell = Activator.CreateInstance(shellType);
        dynamic shortcut = shell.CreateShortcut(Path.Combine(programs, "Islet.lnk"));
        shortcut.TargetPath = executable;
        shortcut.WorkingDirectory = Path.GetDirectoryName(executable);
        shortcut.Description = "Open your Islet desktop companion";
        shortcut.Save();
    }
}
