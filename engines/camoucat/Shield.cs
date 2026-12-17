using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

// This helper only owns overlays for a single direct child of the Open Ego
// process. Never find a browser by title, foreground state or name alone.
partial class Shield : ApplicationContext {
    delegate bool Visitor(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visitor visit, IntPtr data);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
    [DllImport("user32.dll")] static extern int GetDpiForWindow(IntPtr w);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr w);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr w, int command);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr w);
    [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int processId);
    [DllImport("user32.dll")] static extern bool EnableWindow(IntPtr w, bool enable);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out RECT r);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr mode);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder name, int length);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr w, StringBuilder text, int length);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);
    [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32First(IntPtr snap, ref ProcessEntry row);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32Next(IntPtr snap, ref ProcessEntry row);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

    const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
    const uint SWP_NOMOVE = 0x0002;
    const uint SWP_NOSIZE = 0x0001;
    const uint SWP_NOACTIVATE = 0x0010;

    static readonly bool IsZh = CultureInfo.CurrentUICulture.Name.StartsWith("zh", StringComparison.OrdinalIgnoreCase);

    static void EnablePerMonitorDpi() {
        try {
            SetProcessDpiAwarenessContext(new IntPtr(-4));
        } catch (EntryPointNotFoundException) {
        } catch (DllNotFoundException) {
        }
    }

    static int SafeDpi(IntPtr w) {
        try {
            int dpi = GetDpiForWindow(w);
            return dpi > 0 ? dpi : 96;
        } catch (EntryPointNotFoundException) {
            return 96;
        }
    }

    static bool VisibleBounds(IntPtr w, out RECT r) {
        try {
            if (DwmGetWindowAttribute(w, DWMWA_EXTENDED_FRAME_BOUNDS, out r, Marshal.SizeOf(typeof(RECT))) == 0) {
                if (r.right > r.left && r.bottom > r.top) return true;
            }
        } catch (EntryPointNotFoundException) {
        } catch (DllNotFoundException) {
        }
        return GetWindowRect(w, out r) && r.right > r.left && r.bottom > r.top;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct ProcessEntry {
        public uint size, usage, pid;
        public UIntPtr heap;
        public uint module, threads, parent;
        public int priority;
        public uint flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string exe;
    }

    // Match only an Open Ego child (possibly under the native launcher).
    // The per-launch marker is set on the still-empty tab, before navigation.
    static bool Owns(uint pid, uint host, string exe) {
        var snap = CreateToolhelp32Snapshot(2, 0);
        if (snap == new IntPtr(-1)) return false;
        try {
            var parents = new Dictionary<uint, uint>();
            var row = new ProcessEntry();
            row.size = (uint)Marshal.SizeOf(row);
            if (!Process32First(snap, ref row)) return false;
            do {
                if (String.Equals(row.exe, Path.GetFileName(exe), StringComparison.OrdinalIgnoreCase))
                    parents[row.pid] = row.parent;
            } while (Process32Next(snap, ref row));
            uint parent, grand;
            return parents.TryGetValue(pid, out parent) &&
                   (parent == host || (parents.TryGetValue(parent, out grand) && grand == host));
        } finally {
            CloseHandle(snap);
        }
    }

    static Process TaskBrowser(uint host, string exe, string marker) {
        var clock = Stopwatch.StartNew();
        while (clock.ElapsedMilliseconds < 9000) {
            Process match = null;
            EnumWindows(delegate (IntPtr w, IntPtr unused) {
                if (!IsWindowVisible(w)) return true;
                var buf = new StringBuilder(160);
                GetClassName(w, buf, 160);
                if (buf.ToString() != "MozillaWindowClass") return true;
                GetWindowText(w, buf, 160);
                if (!buf.ToString().StartsWith(marker, StringComparison.Ordinal)) return true;
                uint pid;
                GetWindowThreadProcessId(w, out pid);
                if (!Owns(pid, host, exe)) return true;
                try {
                    var p = Process.GetProcessById((int)pid);
                    if (!String.Equals(p.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase)) {
                        p.Dispose();
                        return true;
                    }
                    match = p;
                    return false;
                } catch (ArgumentException) {
                } catch (InvalidOperationException) {
                } catch (System.ComponentModel.Win32Exception) {
                }
                return true;
            }, IntPtr.Zero);
            if (match != null) return match;
            Thread.Sleep(40);
        }
        return null;
    }

    static bool FocusOwnedBrowser(uint host, string exe) {
        IntPtr target = IntPtr.Zero;
        EnumWindows(delegate (IntPtr w, IntPtr unused) {
            if (!IsWindowVisible(w)) return true;
            var buf = new StringBuilder(128);
            GetClassName(w, buf, 128);
            if (buf.ToString() != "MozillaWindowClass") return true;
            uint pid;
            GetWindowThreadProcessId(w, out pid);
            if (!Owns(pid, host, exe)) return true;
            try {
                using (var p = Process.GetProcessById((int)pid)) {
                    if (!String.Equals(p.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase)) return true;
                    target = w;
                    return false;
                }
            } catch (ArgumentException) {
            } catch (InvalidOperationException) {
            } catch (System.ComponentModel.Win32Exception) {
            }
            return true;
        }, IntPtr.Zero);
        if (target == IntPtr.Zero) return false;
        if (IsIconic(target)) ShowWindowAsync(target, 9);
        AllowSetForegroundWindow(-1);
        SetForegroundWindow(target);
        return true;
    }

    struct RECT { public int left, top, right, bottom; }
    sealed class Window : IWin32Window {
        public IntPtr Handle { get; private set; }
        public Window(IntPtr w) { Handle = w; }
    }

    class Layer : Form {
        protected override bool ShowWithoutActivation { get { return true; } }
        protected override CreateParams CreateParams {
            get { var p = base.CreateParams; p.ExStyle |= 0x08000080; return p; }
        }
        protected override void OnFormClosing(FormClosingEventArgs e) {
            if (e.CloseReason == CloseReason.UserClosing) e.Cancel = true;
            base.OnFormClosing(e);
        }
        public Layer() {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            BackColor = Color.FromArgb(20, 35, 58);
            AutoScaleMode = AutoScaleMode.None;
        }
    }

    static GraphicsPath Rounded(RectangleF r, float radius) {
        var path = new GraphicsPath();
        if (r.Width <= 0 || r.Height <= 0) {
            path.AddRectangle(new RectangleF(r.Left, r.Top, Math.Max(1f, r.Width), Math.Max(1f, r.Height)));
            return path;
        }
        float d = Math.Max(1f, Math.Min(radius * 2, Math.Min(r.Width, r.Height)));
        path.AddArc(r.Left, r.Top, d, d, 180, 90);
        path.AddArc(r.Right - d, r.Top, d, d, 270, 90);
        path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
        path.AddArc(r.Left, r.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }

    sealed class ActionButton : Button {
        readonly bool stop;
        bool hot, down;
        public ActionButton(bool isStop) {
            stop = isStop;
            DoubleBuffered = true;
            FlatStyle = FlatStyle.Flat;
            Cursor = Cursors.Hand;
            UseVisualStyleBackColor = false;
            BackColor = Color.FromArgb(20, 44, 48);
            AccessibleRole = AccessibleRole.PushButton;
            FlatAppearance.BorderSize = 0;
            TabStop = true;
            ForeColor = stop ? Color.FromArgb(255, 148, 128) : Color.White;
        }
        protected override void OnMouseEnter(EventArgs e) { hot = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hot = down = false; Invalidate(); base.OnMouseLeave(e); }
        protected override void OnMouseDown(MouseEventArgs e) { down = true; Invalidate(); base.OnMouseDown(e); }
        protected override void OnMouseUp(MouseEventArgs e) { down = false; Invalidate(); base.OnMouseUp(e); }
        protected override void OnPaint(PaintEventArgs e) {
            if (Width < 4 || Height < 4) return;
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            bool hc = SystemInformation.HighContrast;
            using (var bg = new SolidBrush(hc ? SystemColors.Window : BackColor)) g.FillRectangle(bg, ClientRectangle);
            float inset = down ? 2 : 1;
            using (var shape = Rounded(new RectangleF(inset, inset, Math.Max(1f, Width - 2 * inset), Math.Max(1f, Height - 2 * inset)), Height * .31f)) {
                var color = hc
                    ? (hot ? SystemColors.Highlight : SystemColors.Control)
                    : (stop ? Color.FromArgb(hot ? 45 : 0, 255, 105, 90) : hot ? Color.FromArgb(38, 255, 255, 255) : Color.FromArgb(82, 0, 15, 20));
                using (var brush = new SolidBrush(color)) g.FillPath(brush, shape);
                if (hc || (Focused && ShowFocusCues)) {
                    using (var p = new Pen(hc ? SystemColors.WindowText : Color.FromArgb(127, 199, 255), 2)) g.DrawPath(p, shape);
                }
            }
            var rect = ClientRectangle;
            if (down) rect.Offset(0, 1);
            using (var text = new SolidBrush(hc ? (hot ? SystemColors.HighlightText : SystemColors.ControlText) : ForeColor))
            using (var format = new StringFormat()) {
                format.Alignment = StringAlignment.Center;
                format.LineAlignment = StringAlignment.Center;
                format.FormatFlags = StringFormatFlags.NoWrap;
                g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
                g.DrawString(Text, Font, text, rect, format);
            }
        }
    }

    sealed class Toolbar : Layer {
        readonly ActionButton toggle = new ActionButton(false), stop = new ActionButton(true);
        string mode = "";
        float scale = 1;
        Font titleFont, subFont, actionFont;
        int moveX, moveY;
        Point grip, initial;
        RECT lastBounds;
        bool dragging;
        public Toolbar() {
            Text = IsZh ? "Open Ego · 任务控制" : "Open Ego · Task Control";
            AccessibleName = IsZh ? "任务控制" : "Task Control";
            AccessibleRole = AccessibleRole.ToolBar;
            DoubleBuffered = true;
            Cursor = Cursors.SizeAll;
            Controls.Add(toggle);
            Controls.Add(stop);
            toggle.Click += delegate { Console.WriteLine(mode == "manual" ? "resume" : "take"); };
            stop.AccessibleName = stop.Text = IsZh ? "停止" : "Stop";
            stop.Click += delegate { Console.WriteLine("stop"); };
            MouseDown += delegate (object sender, MouseEventArgs e) {
                if (e.Button != MouseButtons.Left) return;
                dragging = true;
                Capture = true;
                grip = Control.MousePosition;
                initial = new Point(moveX, moveY);
            };
            MouseMove += delegate {
                if (!dragging) return;
                var now = Control.MousePosition;
                moveX = initial.X + now.X - grip.X;
                moveY = initial.Y + now.Y - grip.Y;
                ApplyPosition(lastBounds);
            };
            MouseUp += delegate { dragging = false; Capture = false; };
            DoubleClick += delegate { moveX = moveY = 0; ApplyPosition(lastBounds); };
        }
        int D(float n) { return (int)Math.Round(n * scale); }
        void ReleaseFonts() {
            if (titleFont != null) { titleFont.Dispose(); subFont.Dispose(); actionFont.Dispose(); }
        }
        protected override void Dispose(bool disposing) {
            if (disposing) {
                ReleaseFonts();
                if (Region != null) { Region.Dispose(); Region = null; }
            }
            base.Dispose(disposing);
        }
        static string PickFontFamily() {
            try {
                using (var f = new Font("Segoe UI", 12f)) {
                    if (IsZh) return "Microsoft YaHei UI";
                    return f.Name;
                }
            } catch {
                return SystemFonts.MessageBoxFont.Name;
            }
        }
        void ApplyPosition(RECT r) {
            int w = r.right - r.left, h = r.bottom - r.top;
            if (w <= 0 || h <= 0) return;
            int bw = Math.Min(Math.Max(200, w - D(24)), D(440)), bh = D(62);
            int x = r.left + (w - bw) / 2, y = r.bottom - bh - D(29);
            moveX = Math.Max(r.left - x, Math.Min(moveX, r.right - bw - x));
            moveY = Math.Max(r.top - y, Math.Min(moveY, r.bottom - bh - y));
            SetBounds(x + moveX, y + moveY, bw, bh);
        }
        public void LayoutBar(RECT r, int dpi, string next) {
            lastBounds = r;
            var s = Math.Max(1f, dpi / 96f);
            if (scale > 0 && Math.Abs(s - scale) > 0.01f) {
                moveX = (int)Math.Round(moveX * (s / scale));
                moveY = (int)Math.Round(moveY * (s / scale));
            }
            var updated = mode != next || Math.Abs(scale - s) > 0.01f || titleFont == null;
            mode = next;
            if (Math.Abs(scale - s) > 0.01f || titleFont == null) {
                ReleaseFonts();
                scale = s;
                string family = PickFontFamily();
                titleFont = new Font(family, 14 * scale, FontStyle.Bold, GraphicsUnit.Pixel);
                subFont = new Font(family, 12 * scale, FontStyle.Regular, GraphicsUnit.Pixel);
                actionFont = new Font(family, 13 * scale, FontStyle.Bold, GraphicsUnit.Pixel);
                toggle.Font = stop.Font = actionFont;
            }
            int prevW = Width, prevH = Height;
            ApplyPosition(r);
            bool resize = Width != prevW || Height != prevH;
            if (!updated && !resize) return;
            using (var shape = Rounded(new RectangleF(0, 0, Width, Height), D(19))) {
                var oldRegion = Region;
                Region = new Region(shape);
                if (oldRegion != null) oldRegion.Dispose();
            }
            bool manual = mode == "manual";
            toggle.AccessibleName = toggle.Text = IsZh
                ? (manual ? "交还并继续" : "接管")
                : (manual ? "Hand Back" : "Take Over");
            int sw = Math.Max(D(48), TextRenderer.MeasureText(stop.Text, actionFont).Width + D(18));
            int tw = Math.Max(D(manual ? 96 : 62), TextRenderer.MeasureText(toggle.Text, actionFont).Width + D(20));
            int right = Width - D(10);
            stop.SetBounds(right - sw, D(13), sw, D(36));
            toggle.SetBounds(right - sw - tw - D(5), D(13), tw, D(36));
            Invalidate(true);
        }
        protected override void OnPaintBackground(PaintEventArgs e) {
            if (Width < 2 || Height < 2) return;
            if (SystemInformation.HighContrast) {
                using (var b = new SolidBrush(SystemColors.Window)) e.Graphics.FillRectangle(b, ClientRectangle);
                return;
            }
            using (var brush = new LinearGradientBrush(ClientRectangle, Color.FromArgb(30, 52, 56), Color.FromArgb(17, 42, 45), 12f))
                e.Graphics.FillRectangle(brush, ClientRectangle);
        }
        protected override void OnPaint(PaintEventArgs e) {
            if (titleFont == null) return;
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            bool hc = SystemInformation.HighContrast;
            using (var line = new Pen(hc ? SystemColors.WindowText : Color.FromArgb(48, 255, 255, 255), scale))
            using (var path = Rounded(new RectangleF(.6f, .6f, Math.Max(1f, Width - 1.2f), Math.Max(1f, Height - 1.2f)), D(19)))
                g.DrawPath(line, path);
            bool compact = Width < D(340);
            if (!compact) {
                var state = g.Save();
                g.ScaleTransform(scale, scale);
                using (var pen = new Pen(hc ? SystemColors.WindowText : Color.FromArgb(124, 210, 229, 230), 1.6f)) {
                    pen.StartCap = pen.EndCap = LineCap.Round;
                    g.DrawLine(pen, 12, 26, 12, 36);
                    g.DrawLine(pen, 16, 26, 16, 36);
                }
                using (var pen = new Pen(hc ? SystemColors.WindowText : Color.FromArgb(239, 248, 249), 1.7f)) {
                    pen.StartCap = pen.EndCap = LineCap.Round;
                    for (int i = 0; i < 8; i++) {
                        if (i == 1) continue;
                        double angle = i * Math.PI / 4;
                        float dx = (float)Math.Cos(angle), dy = (float)Math.Sin(angle);
                        g.DrawLine(pen, 39 + dx * 5, 29 + dy * 5, 39 + dx * 8, 29 + dy * 8);
                    }
                }
                g.FillPolygon(hc ? SystemBrushes.WindowText : Brushes.White,
                    new PointF[] { new PointF(39, 29), new PointF(42, 42), new PointF(45, 36.5f), new PointF(51, 34) });
                g.Restore(state);
            }
            int left = D(compact ? 13 : 63), width = toggle.Left - left - D(8);
            if (width < 8) return;
            bool manual = mode == "manual", wait = mode == "waiting";
            var flags = TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis | TextFormatFlags.VerticalCenter;
            TextRenderer.DrawText(g, taskName, titleFont, new Rectangle(left, D(8), width, D(23)), hc ? SystemColors.WindowText : Color.White, flags);
            var color = hc ? SystemColors.WindowText : (manual ? Color.FromArgb(135, 228, 190) : wait ? Color.FromArgb(255, 208, 127) : Color.FromArgb(101, 183, 255));
            string sub = IsZh
                ? (manual ? "你正在控制" : wait ? "Agent 请求你接管" : "Agent 正在控制")
                : (manual ? "You are in control" : wait ? "Agent requested handoff" : "Agent is in control");
            TextRenderer.DrawText(g, sub, subFont, new Rectangle(left, D(32), width, D(21)), color, flags);
        }
    }

    sealed class Cover : IDisposable {
        readonly Window target;
        readonly int ownerPid;
        readonly Layer shade = new Layer();
        readonly Toolbar bar = new Toolbar();
        bool disabled;
        public Cover(IntPtr hwnd, int pid) {
            target = new Window(hwnd);
            ownerPid = pid;
            shade.BackColor = Color.FromArgb(59, 123, 221);
            shade.Opacity = 0.09;
            shade.Cursor = Cursors.No;
        }
        bool StillOwned() {
            uint pid;
            GetWindowThreadProcessId(target.Handle, out pid);
            return pid == (uint)ownerPid;
        }
        public bool Update(string mode) {
            var w = target.Handle;
            if (!StillOwned()) return false;
            if (mode == "finished") {
                if (disabled) EnableWindow(w, true);
                disabled = false;
                shade.Hide();
                bar.Hide();
                return true;
            }
            bool locked = mode != "manual";
            if (locked && IsWindowEnabled(w)) { EnableWindow(w, false); disabled = true; }
            if (!locked && disabled) { shade.Hide(); EnableWindow(w, true); disabled = false; }
            if (locked == IsWindowEnabled(w)) return false;
            RECT r;
            if (IsIconic(w) || !VisibleBounds(w, out r)) { bar.Hide(); shade.Hide(); return true; }
            if (locked) {
                shade.SetBounds(r.left, r.top, r.right - r.left, r.bottom - r.top);
                if (!shade.Visible) shade.Show(target);
            }
            bar.LayoutBar(r, SafeDpi(w), mode);
            if (!bar.Visible) bar.Show(target);
            // Explicitly guarantee the floating toolbar stays above the translucent shade
            if (locked && shade.Visible && bar.Visible) {
                SetWindowPos(shade.Handle, bar.Handle, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            }
            return !locked || (shade.Visible && !IsWindowEnabled(w));
        }
        public void Dispose() {
            bar.Dispose();
            shade.Dispose();
            if (disabled && StillOwned()) EnableWindow(target.Handle, true);
        }
    }

    readonly Process browser;
    readonly Process hostProcess;
    static string taskName = "Open Ego";
    readonly Dictionary<IntPtr, Cover> covers = new Dictionary<IntPtr, Cover>();
    readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer();
    readonly Queue<string> input = new Queue<string>();
    readonly Queue<string> pendingAcks = new Queue<string>();
    string mode = "running";
    bool hostLost = false;
    int misses = 0;

    Shield(Process p, Process host) {
        browser = p;
        hostProcess = host;
        pendingAcks.Enqueue("0");
        var reader = new Thread(delegate () {
            while (true) {
                string line = Console.ReadLine();
                lock (input) input.Enqueue(line ?? "__eof__");
                if (line == null) return;
            }
        });
        reader.IsBackground = true;
        reader.Start();
        timer.Interval = 40;
        timer.Tick += delegate { Poll(); };
        timer.Start();
    }

    void TerminateOrphanBrowser() {
        try {
            if (!browser.HasExited && mode != "finished") {
                browser.Kill();
            }
        } catch {
        }
    }

    void Poll() {
        if (browser.HasExited) { ExitThread(); return; }
        if (hostProcess != null) {
            try {
                if (hostProcess.HasExited) {
                    hostLost = true;
                    TerminateOrphanBrowser();
                    ExitThread();
                    return;
                }
            } catch {
            }
        }
        lock (input) {
            while (input.Count > 0) {
                var raw = input.Dequeue();
                if (raw == "__eof__") {
                    hostLost = true;
                    TerminateOrphanBrowser();
                    ExitThread();
                    return;
                }
                if (string.IsNullOrWhiteSpace(raw)) continue;
                var s = raw.Trim().Split(' ');
                if (s[0] == "exit") { ExitThread(); return; }
                if (s.Length >= 2) {
                    mode = s[0];
                    pendingAcks.Enqueue(s[1]);
                }
            }
        }
        var windows = new List<IntPtr>();
        EnumWindows(delegate (IntPtr w, IntPtr data) {
            uint pid;
            GetWindowThreadProcessId(w, out pid);
            if (pid == browser.Id && IsWindowVisible(w)) {
                var name = new StringBuilder(128);
                GetClassName(w, name, 128);
                if (name.ToString() == "MozillaWindowClass") windows.Add(w);
            }
            return true;
        }, IntPtr.Zero);
        foreach (var w in new List<IntPtr>(covers.Keys)) {
            if (!windows.Contains(w)) {
                covers[w].Dispose();
                covers.Remove(w);
            }
        }
        bool ok = windows.Count > 0;
        foreach (var w in windows) {
            if (!covers.ContainsKey(w)) covers[w] = new Cover(w, browser.Id);
            ok &= covers[w].Update(mode);
        }
        if (!ok) {
            if (++misses >= 75) {
                Console.Error.WriteLine("No confirmed shield, visible windows: " + windows.Count);
                ExitThread();
            }
            return;
        }
        misses = 0;
        while (pendingAcks.Count > 0) {
            string nextAck = pendingAcks.Dequeue();
            Console.WriteLine("state " + nextAck + " " + mode + " " + windows.Count + " " + browser.Id);
        }
    }

    protected override void ExitThreadCore() {
        timer.Stop();
        timer.Dispose();
        if (hostLost) TerminateOrphanBrowser();
        foreach (var c in covers.Values) c.Dispose();
        covers.Clear();
        if (hostProcess != null) hostProcess.Dispose();
        base.ExitThreadCore();
    }

    [STAThread]
    static int Main(string[] args) {
        if (args.Length == 2 && (args[0] == "tray" || args[0] == "switcher")) {
            EnablePerMonitorDpi();
            Application.EnableVisualStyles();
            using (var tray = new ResidentTray(args[1], args[0] == "tray")) Application.Run(tray);
            return 0;
        }
        if (args.Length == 2 && (args[0] == "pick" || args[0] == "save")) {
            EnablePerMonitorDpi();
            Application.EnableVisualStyles();
            using (FileDialog dialog = args[0] == "pick" ? (FileDialog)new OpenFileDialog() : new SaveFileDialog()) {
                dialog.Title = Encoding.UTF8.GetString(Convert.FromBase64String(args[1]));
                dialog.RestoreDirectory = true;
                if (dialog.ShowDialog() == DialogResult.OK)
                    Console.WriteLine(Convert.ToBase64String(Encoding.UTF8.GetBytes(dialog.FileName)));
            }
            return 0;
        }
        if (args.Length != 4) return 1;
        bool focus = args[3] == "focus";
        if (!focus) taskName = Encoding.UTF8.GetString(Convert.FromBase64String(args[3]));
        EnablePerMonitorDpi();
        Application.EnableVisualStyles();
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
        int parent;
        if (!int.TryParse(args[0], out parent) || parent <= 0) return 1;
        if (!focus) {
            if (!args[2].StartsWith("Open Ego ") || args[2].Length != 25) return 2;
            Process hostProc = null;
            try { hostProc = Process.GetProcessById(parent); } catch { }
            using (var p = TaskBrowser((uint)parent, args[1], args[2])) {
                if (p == null) {
                    if (hostProc != null) hostProc.Dispose();
                    return 2;
                }
                Application.Run(new Shield(p, hostProc));
                return 0;
            }
        }
        // Personal window activation via native process tree snapshot (no WMI dependency).
        return FocusOwnedBrowser((uint)parent, args[1]) ? 0 : 2;
    }
}
