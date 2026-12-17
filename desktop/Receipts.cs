using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("ARDC Receipts")]
[assembly: AssemblyProduct("ARDC Receipts")]
[assembly: AssemblyDescription("Prepare, save and print ARDC receipts")]
[assembly: AssemblyVersion("1.0.0.0")]

internal static class Receipts
{
    // Build resources contain the program only. Never unpack into the ledger directory.
    private static string PrepareApp()
    {
        var assembly = Assembly.GetExecutingAssembly();
        var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "ARDC Receipts", "app", assembly.ManifestModule.ModuleVersionId.ToString("N"));
        Directory.CreateDirectory(root);
        foreach (var name in assembly.GetManifestResourceNames())
        {
            var target = Path.Combine(root, name);
            if (File.Exists(target)) continue;
            var temp = target + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                using (var source = assembly.GetManifestResourceStream(name))
                using (var data = new DeflateStream(source, CompressionMode.Decompress))
                using (var file = File.Open(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    data.CopyTo(file);
                File.Move(temp, target);
            }
            finally
            {
                if (File.Exists(temp)) File.Delete(temp);
            }
        }
        return root;
    }

    private static string StartReceipts(string root)
    {
        var launch = new ProcessStartInfo(Path.Combine(root, "node.exe"), "--no-warnings server.js --desktop")
        {
            WorkingDirectory = root,
            UseShellExecute = false,
            CreateNoWindow = true,
            WindowStyle = ProcessWindowStyle.Hidden,
            RedirectStandardOutput = true
        };
        launch.EnvironmentVariables.Remove("NODE_OPTIONS");
        launch.EnvironmentVariables.Remove("NODE_PATH");
        using (var server = Process.Start(launch))
        {
            var ready = server.StandardOutput.ReadLineAsync();
            if (!ready.Wait(30000))
                throw new InvalidOperationException("Opening your receipts took too long. Please try again.");
            if (ready.Result == "UNAVAILABLE")
                throw new InvalidOperationException("Another program is using the receipt connection. Please close any older receipt app and try again.");
            ushort port;
            if (!ushort.TryParse(ready.Result, out port) || port == 0)
                throw new InvalidOperationException("Your saved receipts could not be opened. Check that you have free disk space and permission to save files on this PC.");
            return "http://127.0.0.1:" + port + "/GENERATE.html";
        }
    }

    private static void ShowForm(string url)
    {
        var locations = new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86,
            Environment.SpecialFolder.LocalApplicationData };
        // Keep the user's browser profile for existing draft and print adjustments.
        foreach (var browser in new[] { @"Google\Chrome\Application\chrome.exe", @"Microsoft\Edge\Application\msedge.exe" })
        {
            foreach (var location in locations)
            {
                var executable = Path.Combine(Environment.GetFolderPath(location), browser);
                if (!File.Exists(executable)) continue;
                Process.Start(new ProcessStartInfo(executable, "--app=" + url) { UseShellExecute = false });
                return;
            }
        }
        Process.Start(url);
    }

    [STAThread]
    private static int Main()
    {
        try
        {
            string url;
            using (var startup = new Mutex(false, @"Local\ARDC.Receipts.Start"))
            {
                try
                {
                    if (!startup.WaitOne(45000))
                        throw new InvalidOperationException("ARDC Receipts is still opening. Please try again in a moment.");
                }
                catch (AbandonedMutexException) { }
                try { url = StartReceipts(PrepareApp()); }
                finally { startup.ReleaseMutex(); }
            }
            ShowForm(url);
            return 0;
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message, "ARDC Receipts", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
