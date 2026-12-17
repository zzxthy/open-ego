using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Text;
using System.Windows.Forms;

[assembly: AssemblyTitle("Open Ego")]
[assembly: AssemblyProduct("Open Ego")]
[assembly: AssemblyCompany("Open Ego Contributors")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

static class OpenEgoLauncher {
    static string QuoteArg(string arg) {
        if (string.IsNullOrEmpty(arg)) return "\"\"";
        if (arg.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return arg;
        var sb = new StringBuilder();
        sb.Append('"');
        int backslashes = 0;
        foreach (char c in arg) {
            if (c == '\\') {
                backslashes++;
            } else if (c == '"') {
                sb.Append('\\', backslashes * 2 + 1);
                sb.Append('"');
                backslashes = 0;
            } else {
                if (backslashes > 0) {
                    sb.Append('\\', backslashes);
                    backslashes = 0;
                }
                sb.Append(c);
            }
        }
        if (backslashes > 0) sb.Append('\\', backslashes * 2);
        sb.Append('"');
        return sb.ToString();
    }

    [STAThread]
    static int Main(string[] args) {
        try {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string bundledNode = Path.Combine(baseDir, "node.exe");
            string nodeExe = File.Exists(bundledNode) ? bundledNode : "node";
            string script = Path.Combine(baseDir, "tools", "launch.cjs");
            if (!File.Exists(script)) {
                MessageBox.Show(
                    "Unable to find Open Ego runtime script:\n" + script,
                    "Open Ego",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return 1;
            }

            var argBuilder = new StringBuilder();
            argBuilder.Append("--no-warnings ");
            argBuilder.Append(QuoteArg(script));
            foreach (string a in args) {
                argBuilder.Append(' ');
                argBuilder.Append(QuoteArg(a));
            }

            var psi = new ProcessStartInfo {
                FileName = nodeExe,
                Arguments = argBuilder.ToString(),
                WorkingDirectory = baseDir,
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden,
                RedirectStandardError = true,
                StandardErrorEncoding = Encoding.UTF8,
            };

            using (var proc = Process.Start(psi)) {
                if (proc == null) return 1;
                string stderr = proc.StandardError.ReadToEnd();
                proc.WaitForExit();
                if (proc.ExitCode != 0) {
                    string detail = string.IsNullOrWhiteSpace(stderr)
                        ? "Open Ego exited with code " + proc.ExitCode
                        : stderr.Trim();
                    MessageBox.Show(detail, "Open Ego", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                return proc.ExitCode;
            }
        } catch (Exception ex) {
            MessageBox.Show(
                "Open Ego failed to start:\n" + ex.Message,
                "Open Ego",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error
            );
            return 1;
        }
    }
}
