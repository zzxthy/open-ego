using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

partial class Shield {
    [DllImport("user32.dll")] static extern bool DestroyIcon(IntPtr icon);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr w, uint message, IntPtr first, IntPtr second);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr w, uint command);
    [StructLayout(LayoutKind.Sequential)]
    struct Placement {
        public int length, flags, show;
        public Point min, max;
        public RECT normal;
    }
    [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr w, ref Placement value);
    [DllImport("user32.dll")] static extern bool SetWindowPlacement(IntPtr w, ref Placement value);
    const string Parked = "OpenEgo.HiddenPersonal";
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool SetProp(IntPtr w, string key, IntPtr value);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetProp(IntPtr w, string key);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr RemoveProp(IntPtr w, string key);
    [StructLayout(LayoutKind.Sequential)]
    struct MemoryStatus {
        public uint length, load;
        public ulong totalPhysical, freePhysical, totalCommit, freeCommit, totalVirtual, freeVirtual, extended;
    }
    [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx(ref MemoryStatus status);

    sealed partial class ResidentTray : ApplicationContext {
        readonly NotifyIcon icon = new NotifyIcon();
        readonly ContextMenuStrip menu = new ContextMenuStrip();
        readonly ToolStripMenuItem status = new ToolStripMenuItem(IsZh ? "正在准备任务引擎" : "Preparing task engine");
        readonly ToolStripMenuItem preheat = new ToolStripMenuItem(IsZh ? "预热任务引擎" : "Pre-warm task engine");
        readonly Stopwatch clock = Stopwatch.StartNew();
        long nextCheck;

        static void Memory() {
            var mem = new MemoryStatus();
            mem.length = (uint)Marshal.SizeOf(mem);
            if (GlobalMemoryStatusEx(ref mem))
                Console.WriteLine("memory " + (mem.freePhysical >> 20) + " " + (mem.freeCommit >> 20));
            else Console.WriteLine("memory 0 0");
        }

        readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
        readonly Queue<string> lines = new Queue<string>();
        readonly string exe;

        // Only launchers received over the host's private stdin are tracked.
        // Task windows have their own controls and are never hidden here.
        sealed class Personal {
            public Process launcher, browser;
            public IntPtr primary;
            public string page;
            public long captureAt;
            public bool closing;
            public long closeSentAt;
            public List<IntPtr> windows = new List<IntPtr>();
            public HashSet<IntPtr> hidden = new HashSet<IntPtr>();
            public HashSet<IntPtr> closed = new HashSet<IntPtr>();
            public void Dispose() {
                if (browser != null && browser != launcher) browser.Dispose();
                launcher.Dispose();
            }
        }

        readonly Dictionary<int, Personal> entries = new Dictionary<int, Personal>();
        readonly bool resident;
        Personal selected, pending;
        bool ending, collapsed, quitting;
        Placement placement;

        static Icon Logo() {
            try {
                var embedded = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (embedded != null) return embedded;
            } catch {
            }
            using (var b = new Bitmap(64, 64))
            using (var g = Graphics.FromImage(b))
            using (var p = new Pen(Color.White, 5f)) {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                using (var fill = new SolidBrush(Color.FromArgb(42, 91, 200))) g.FillEllipse(fill, 1, 1, 62, 62);
                p.StartCap = p.EndCap = LineCap.Round;
                g.DrawArc(p, 12, 12, 40, 40, 56, 263);
                g.DrawLine(p, 25, 32, 50, 32);
                g.DrawLine(p, 42, 24, 50, 32);
                g.DrawLine(p, 42, 40, 50, 32);
                IntPtr h = b.GetHicon();
                try {
                    using (var temp = Icon.FromHandle(h)) return (Icon)temp.Clone();
                } finally {
                    DestroyIcon(h);
                }
            }
        }

        public ResidentTray(string executable, bool showTray) {
            exe = executable;
            resident = showTray;
            status.Enabled = false;
            menu.Items.Add(IsZh ? "打开 Open Ego" : "Open Open Ego", null, delegate { Console.WriteLine("open"); });
            menu.Items.Add(IsZh ? "左右分屏 (主窗口 + 任务窗口)" : "Split View (Primary + Tasks)", null, delegate { Console.WriteLine("split"); });
            menu.Items.Add(IsZh ? "收起个人窗口" : "Minimize Personal Window", null, delegate { Collapse(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(status);
            preheat.CheckOnClick = true;
            preheat.Checked = true;
            preheat.Click += delegate { Console.WriteLine(preheat.Checked ? "enable" : "disable"); };
            menu.Items.Add(preheat);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(IsZh ? "退出 Open Ego" : "Quit Open Ego", null, delegate { Console.WriteLine("quit"); });
            icon.Icon = Logo();
            icon.Text = "Open Ego";
            icon.ContextMenuStrip = menu;
            icon.MouseClick += delegate (object sender, MouseEventArgs e) { if (e.Button == MouseButtons.Left) Console.WriteLine("open"); };
            icon.BalloonTipClicked += delegate { Console.WriteLine("open"); };
            icon.Visible = resident;
            var reader = new Thread(delegate () {
                while (true) {
                    var line = Console.ReadLine();
                    lock (lines) lines.Enqueue(line ?? "exit");
                    if (line == null) return;
                }
            });
            reader.IsBackground = true;
            reader.Start();
            timer.Interval = 100;
            timer.Tick += delegate { PollTray(); };
            timer.Start();
            Memory();
            Console.WriteLine("ready");
        }

        void Collapse() {
            if (resident) { collapsed = true; pending = null; }
        }

        void Focus(Personal item) {
            if (quitting) {
                foreach (var e in entries.Values) { e.closing = false; e.closeSentAt = 0; e.closed.Clear(); }
                quitting = false;
            }
            item.closing = false;
            item.closeSentAt = 0;
            item.closed.Clear();
            pending = item;
            collapsed = false;
            timer.Interval = 30;
        }

        void Command(string line) {
            if (string.IsNullOrWhiteSpace(line)) return;
            var parts = line.Trim().Split(' ');
            int pid;
            if (parts[0] == "exit") { ExitThread(); return; }
            if (parts.Length == 2 && Int32.TryParse(parts[1], out pid)) {
                Personal item;
                if (parts[0] == "watch" && !entries.ContainsKey(pid)) {
                    try {
                        var process = Process.GetProcessById(pid);
                        if (!String.Equals(process.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase)) {
                            process.Dispose();
                            return;
                        }
                        entries[pid] = new Personal { launcher = process };
                    } catch (ArgumentException) {
                    } catch (InvalidOperationException) {
                    } catch (System.ComponentModel.Win32Exception) {
                    }
                } else if (entries.TryGetValue(pid, out item)) {
                    if (parts[0] == "forget") {
                        if (pending == item) pending = null;
                        if (selected == item) selected = null;
                        entries.Remove(pid);
                        item.Dispose();
                    }
                    if (parts[0] == "focus") Focus(item);
                    if (parts[0] == "close") { item.closing = true; item.closeSentAt = 0; }
                    if (parts[0] == "hide" && (item == selected || item == pending)) Collapse();
                }
                return;
            }
            if (line == "close") {
                quitting = true;
                pending = null;
                foreach (var e in entries.Values) { e.closing = true; e.closeSentAt = 0; }
                return;
            }
            if (line == "hide") { Collapse(); return; }
            if (line == "request" || line == "handoff" || line == "error") {
                string text = IsZh
                    ? (line == "request" ? "有新的任务授权请求，点击打开。" : line == "handoff" ? "Agent 请求你接管任务。" : "请打开 Open Ego 检查窗口状态。")
                    : (line == "request" ? "New task authorization request." : line == "handoff" ? "Agent requested human handoff." : "Open Ego needs your attention.");
                icon.ShowBalloonTip(5000, "Open Ego", text, ToolTipIcon.Info);
                return;
            }
            if (line == "enable" || line == "disable") { preheat.Checked = line == "enable"; return; }
            if (line == "warm" || line == "busy" || line == "cold" || line == "warming" || line == "limited" || line == "off") {
                status.Text = IsZh
                    ? (line == "warm" ? "任务引擎已就绪" : line == "busy" ? "任务执行中" : line == "warming" ? "正在准备任务引擎" :
                        line == "limited" ? "内存紧张，已暂停预热" : line == "off" ? "按需启动任务引擎" : "任务引擎未就绪")
                    : (line == "warm" ? "Task engine ready" : line == "busy" ? "Task running" : line == "warming" ? "Warming task engine" :
                        line == "limited" ? "Paused (low memory)" : line == "off" ? "On-demand task engine" : "Task engine cold");
                string tip = "Open Ego · " + status.Text;
                icon.Text = tip.Length > 63 ? tip.Substring(0, 63) : tip;
            }
        }

        bool Match(Personal item, uint pid) {
            if (item.browser != null) return !item.browser.HasExited && item.browser.Id == pid;
            if (item.launcher.HasExited) return false;
            if (pid != item.launcher.Id && !Owns(pid, (uint)item.launcher.Id, exe)) return false;
            try {
                var proc = Process.GetProcessById((int)pid);
                if (!String.Equals(proc.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase)) { proc.Dispose(); return false; }
                item.browser = proc;
                Console.WriteLine("bound " + item.launcher.Id + " " + proc.Id);
                return true;
            } catch (ArgumentException) {
            } catch (InvalidOperationException) {
            } catch (System.ComponentModel.Win32Exception) {
            }
            return false;
        }

        void Scan() {
            if (entries.Count == 0) return;
            foreach (var e in entries.Values) e.windows.Clear();
            EnumWindows(delegate (IntPtr w, IntPtr unused) {
                if (GetWindow(w, 4) != IntPtr.Zero) return true;
                uint pid;
                GetWindowThreadProcessId(w, out pid);
                var name = new StringBuilder(80);
                GetClassName(w, name, 80);
                if (name.ToString() != "MozillaWindowClass") return true;
                foreach (var item in entries.Values) {
                    if (item.browser != null && item.browser.Id != pid) continue;
                    bool hidden = !IsWindowVisible(w);
                    if (hidden && !item.hidden.Contains(w) && GetProp(w, Parked) != new IntPtr(item.launcher.Id)) continue;
                    if (!Match(item, pid)) continue;
                    if (hidden) item.hidden.Add(w);
                    StyleDarkWindow(w);
                    item.windows.Add(w);
                    break;
                }
                return true;
            }, IntPtr.Zero);

            bool activate = pending != null && pending.windows.Count != 0;
            bool switching = activate && pending != selected;
            if (selected != null && selected.windows.Count > 0 && !collapsed) {
                var w = selected.windows[0];
                if (IsIconic(w)) { if (!activate) Collapse(); } else if (IsWindowVisible(w)) {
                    var value = new Placement { length = Marshal.SizeOf(typeof(Placement)) };
                    if (GetWindowPlacement(w, ref value)) placement = value;
                }
            }
            if (activate) { selected = pending; pending = null; }
            if (selected != null && !selected.closing && !collapsed && !quitting && selected.windows.Count > 0) {
                // Rebind primary if the initial window was closed while a secondary window remains
                if (selected.primary == IntPtr.Zero || !selected.windows.Contains(selected.primary)) {
                    selected.primary = selected.windows[0];
                }
                Preview(selected);
            }
            if (pending == null && timer.Interval != 100) timer.Interval = 100;
            foreach (var item in entries.Values) {
                foreach (var w in item.windows) {
                    if (item.closing) {
                        if (item.closed.Add(w)) {
                            item.closeSentAt = clock.ElapsedMilliseconds;
                            PostMessage(w, 0x0010, IntPtr.Zero, IntPtr.Zero);
                        } else if (!IsWindowVisible(w) && item.closeSentAt > 0 && clock.ElapsedMilliseconds - item.closeSentAt > 1500) {
                            // Un-hide so a beforeunload confirmation prompt is never trapped invisibly
                            RemoveProp(w, Parked);
                            item.hidden.Remove(w);
                            ShowWindowAsync(w, 5);
                            SetForegroundWindow(w);
                        }
                    } else if (item != selected || collapsed) {
                        if (IsWindowVisible(w)) {
                            SetProp(w, Parked, new IntPtr(item.launcher.Id));
                            item.hidden.Add(w);
                            ShowWindowAsync(w, 0);
                        }
                    }
                }
            }
            if (!activate || selected.closing) return;
            var main = selected.windows[0];
            foreach (var w in selected.windows) {
                bool hidden = selected.hidden.Remove(w) || !IsWindowVisible(w);
                if (hidden) RemoveProp(w, Parked);
                if (w == main && switching && placement.length != 0) {
                    var value = placement;
                    value.flags = 4; // WPF_ASYNCWINDOWPLACEMENT
                    value.show = value.show == 3 ? 3 : 1;
                    if (SetWindowPlacement(w, ref value)) continue;
                }
                if (IsIconic(w)) ShowWindowAsync(w, 9);
                else if (hidden) ShowWindowAsync(w, 5);
            }
            AllowSetForegroundWindow(-1);
            SetForegroundWindow(main);
        }

        void PollTray() {
            lock (lines) while (lines.Count > 0 && !ending) Command(lines.Dequeue());
            if (!ending && clock.ElapsedMilliseconds >= nextCheck) { Memory(); nextCheck = clock.ElapsedMilliseconds + 2000; }
            if (!ending) Scan();
        }

        protected override void ExitThreadCore() {
            if (!ending) {
                ending = true;
                timer.Stop();
                timer.Dispose();
                foreach (var entry in entries.Values) {
                    foreach (var w in entry.hidden) {
                        uint pid;
                        GetWindowThreadProcessId(w, out pid);
                        if (entry.browser != null && !entry.browser.HasExited && pid == entry.browser.Id) {
                            RemoveProp(w, Parked);
                            ShowWindowAsync(w, 9);
                        }
                    }
                    entry.Dispose();
                }
                icon.Visible = false;
                var art = icon.Icon;
                icon.Dispose();
                if (art != null) art.Dispose();
                menu.Dispose();
            }
            base.ExitThreadCore();
        }
    }
}
