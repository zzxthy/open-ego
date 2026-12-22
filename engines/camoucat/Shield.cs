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
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int dwAttribute, ref int pvAttribute, int cbAttribute);
    [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr w);
    [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32First(IntPtr snap, ref ProcessEntry row);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32Next(IntPtr snap, ref ProcessEntry row);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

    const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
    const int DWMWA_USE_IMMERSIVE_DARK_MODE_OLD = 19;
    const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
    const uint WM_SETICON = 0x0080;
    const uint SWP_NOMOVE = 0x0002;
    const uint SWP_NOSIZE = 0x0001;
    const uint SWP_NOZORDER = 0x0004;
    const uint SWP_NOACTIVATE = 0x0010;
    const uint SWP_SHOWWINDOW = 0x0040;
    static Icon cachedAppIcon;
    static readonly HashSet<IntPtr> styledWindows = new HashSet<IntPtr>();

    static void StyleDarkWindow(IntPtr w) {
        if (w == IntPtr.Zero || styledWindows.Contains(w)) return;
        styledWindows.Add(w);
        try {
            int dark = 1;
            if (DwmSetWindowAttribute(w, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int)) != 0) {
                DwmSetWindowAttribute(w, DWMWA_USE_IMMERSIVE_DARK_MODE_OLD, ref dark, sizeof(int));
            }
        } catch {
        }
        try {
            if (cachedAppIcon == null) cachedAppIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            if (cachedAppIcon != null) {
                SendMessage(w, WM_SETICON, new IntPtr(0), cachedAppIcon.Handle);
                SendMessage(w, WM_SETICON, new IntPtr(1), cachedAppIcon.Handle);
            }
        } catch {
        }
    }

    static List<IntPtr> FindBrowserWindowsForPids(string exe, IEnumerable<int> pids) {
        var allowed = new HashSet<int>();
        foreach (int pid in pids) {
            if (pid <= 0) continue;
            try {
                using (var p = Process.GetProcessById(pid)) {
                    if (!p.HasExited && String.Equals(p.MainModule.FileName, exe, StringComparison.OrdinalIgnoreCase)) {
                        allowed.Add(pid);
                    }
                }
            } catch {
            }
        }
        var found = new Dictionary<int, IntPtr>();
        if (allowed.Count == 0) return new List<IntPtr>();
        EnumWindows(delegate (IntPtr w, IntPtr unused) {
            uint pid;
            GetWindowThreadProcessId(w, out pid);
            if (!allowed.Contains((int)pid)) return true;
            var name = new StringBuilder(80);
            GetClassName(w, name, 80);
            if (name.ToString() != "MozillaWindowClass") return true;
            RECT r;
            bool okBounds = GetWindowRect(w, out r);
            if (!IsWindowVisible(w) && !IsIconic(w)) return true;
            if (!IsIconic(w) && okBounds && (r.right - r.left < 160 || r.bottom - r.top < 120)) return true;
            if (!found.ContainsKey((int)pid)) found[(int)pid] = w;
            return true;
        }, IntPtr.Zero);
        var ordered = new List<IntPtr>();
        foreach (int pid in pids) {
            IntPtr h;
            if (found.TryGetValue(pid, out h) && !ordered.Contains(h)) ordered.Add(h);
        }
        return ordered;
    }

    static void PositionWindow(IntPtr w, int x, int y, int width, int height) {
        if (IsIconic(w) || IsZoomed(w)) ShowWindowAsync(w, 9);
        else ShowWindowAsync(w, 5);
        SetWindowPos(w, IntPtr.Zero, x, y, Math.Max(320, width), Math.Max(240, height), SWP_NOZORDER | SWP_SHOWWINDOW);
        StyleDarkWindow(w);
    }

    static void TileInArea(List<IntPtr> windows, Rectangle area) {
        int n = windows.Count;
        if (n == 0) return;
        int cols = n == 1 ? 1 : (n <= 2 && area.Width < area.Height * 1.1 ? 1 : (int)Math.Ceiling(Math.Sqrt(n)));
        int rows = (int)Math.Ceiling((double)n / cols);
        int cellW = area.Width / cols;
        int cellH = area.Height / rows;
        for (int i = 0; i < n; i++) {
            int col = i % cols;
            int row = i / cols;
            int x = area.Left + col * cellW;
            int y = area.Top + row * cellH;
            int w = (col == cols - 1) ? (area.Right - x) : cellW;
            int h = (row == rows - 1) ? (area.Bottom - y) : cellH;
            PositionWindow(windows[i], x, y, w, h);
        }
    }

    static int ArrangeWindows(string exe, string mode, int primaryPid, int[] taskPids) {
        Rectangle work = Screen.PrimaryScreen.WorkingArea;
        var primaryList = primaryPid > 0 ? FindBrowserWindowsForPids(exe, new[] { primaryPid }) : new List<IntPtr>();
        var taskList = FindBrowserWindowsForPids(exe, taskPids);
        AllowSetForegroundWindow(-1);
        if (mode == "minimize_all") {
            foreach (var w in taskList) ShowWindowAsync(w, 6);
            if (primaryList.Count > 0) {
                if (IsIconic(primaryList[0])) ShowWindowAsync(primaryList[0], 9);
                SetForegroundWindow(primaryList[0]);
            }
            return 0;
        }
        if (mode == "show_all") {
            foreach (var w in taskList) {
                if (IsIconic(w)) ShowWindowAsync(w, 9);
                else ShowWindowAsync(w, 5);
                SetForegroundWindow(w);
            }
            return 0;
        }
        if (mode == "focus_pid") {
            IntPtr target = taskList.Count > 0 ? taskList[0] : (primaryList.Count > 0 ? primaryList[0] : IntPtr.Zero);
            if (target == IntPtr.Zero) return 2;
            if (IsIconic(target)) ShowWindowAsync(target, 9);
            else ShowWindowAsync(target, 5);
            SetForegroundWindow(target);
            return 0;
        }
        if (mode == "grid") {
            if (taskList.Count > 0) {
                TileInArea(taskList, work);
                SetForegroundWindow(taskList[0]);
            } else if (primaryList.Count > 0) {
                PositionWindow(primaryList[0], work.Left + 24, work.Top + 16, work.Width - 48, work.Height - 32);
                SetForegroundWindow(primaryList[0]);
            }
            return 0;
        }
        // Default: "split" — Primary window on left (54%), task windows tiled on right (46%)
        if (primaryList.Count > 0 && taskList.Count > 0) {
            int splitX = (int)(work.Width * 0.54);
            PositionWindow(primaryList[0], work.Left, work.Top, splitX, work.Height);
            var rightArea = new Rectangle(work.Left + splitX, work.Top, work.Width - splitX, work.Height);
            TileInArea(taskList, rightArea);
            SetForegroundWindow(primaryList[0]);
            return 0;
        }
        if (primaryList.Count > 0) {
            int padX = Math.Min(40, work.Width / 24);
            int padY = Math.Min(24, work.Height / 24);
            PositionWindow(primaryList[0], work.Left + padX, work.Top + padY, work.Width - padX * 2, work.Height - padY * 2);
            SetForegroundWindow(primaryList[0]);
            return 0;
        }
        if (taskList.Count > 0) {
            TileInArea(taskList, work);
            SetForegroundWindow(taskList[0]);
            return 0;
        }
        return 0;
    }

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

    sealed class AgentCursorHud : Layer {
        const int WS_EX_LAYERED = 0x00080000;
        const int WS_EX_TRANSPARENT = 0x00000020;
        const int WS_EX_TOOLWINDOW = 0x00000080;
        const int WS_EX_NOACTIVATE = 0x08000000;
        const int WM_NCHITTEST = 0x0084;
        const int HTTRANSPARENT = -1;
        readonly Color keyColor = Color.FromArgb(255, 0, 255);
        string caption = "";
        float scale = 1f;
        Font labelFont;
        int lastDpi = 0;

        public AgentCursorHud() {
            BackColor = keyColor;
            TransparencyKey = keyColor;
            DoubleBuffered = true;
            ShowInTaskbar = false;
        }

        protected override void WndProc(ref Message m) {
            if (m.Msg == WM_NCHITTEST) {
                m.Result = new IntPtr(HTTRANSPARENT);
                return;
            }
            base.WndProc(ref m);
        }

        protected override CreateParams CreateParams {
            get {
                var p = base.CreateParams;
                p.ExStyle |= WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
                return p;
            }
        }

        int D(int value) { return (int)Math.Round(value * scale); }

        public void PositionAt(RECT windowBounds, RECT frameBounds, int dpi, int cssX, int cssY, int ox, int oy, string text) {
            if (dpi != lastDpi || labelFont == null) {
                lastDpi = dpi;
                scale = dpi / 96f;
                if (labelFont != null) labelFont.Dispose();
                labelFont = new Font("Segoe UI", 8.5f * scale, FontStyle.Bold, GraphicsUnit.Pixel);
            }
            caption = text ?? "";
            int targetX = windowBounds.left + D((ox > 0 ? ox : 0) + cssX);
            int targetY = windowBounds.top + D((oy > 0 ? oy : 78) + cssY);
            Size textSize = caption.Length > 0
                ? TextRenderer.MeasureText(caption, labelFont, Size.Empty, TextFormatFlags.NoPadding | TextFormatFlags.NoPrefix)
                : Size.Empty;
            int w = caption.Length > 0 ? Math.Min(D(260), D(20) + textSize.Width + D(16)) : D(24);
            int h = D(34);
            int clampedX = Math.Max(frameBounds.left + D(4), Math.Min(frameBounds.right - w - D(4), targetX - D(2)));
            int clampedY = Math.Max(frameBounds.top + D(4), Math.Min(frameBounds.bottom - h - D(4), targetY - D(2)));
            SetBounds(clampedX, clampedY, w, h);
            Invalidate();
        }

        protected override void OnPaintBackground(PaintEventArgs e) {
            e.Graphics.Clear(keyColor);
        }

        protected override void OnPaint(PaintEventArgs e) {
            if (labelFont == null) return;
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.None;
            var arrow = new PointF[] {
                new PointF(D(2), D(2)),
                new PointF(D(2), D(20)),
                new PointF(D(7), D(15)),
                new PointF(D(11), D(22)),
                new PointF(D(14), D(20)),
                new PointF(D(10), D(14)),
                new PointF(D(17), D(14))
            };
            using (var fill = new SolidBrush(Color.FromArgb(44, 130, 232)))
            using (var border = new Pen(Color.White, Math.Max(1.2f, scale))) {
                g.FillPolygon(fill, arrow);
                g.DrawPolygon(border, arrow);
            }
            if (caption.Length > 0) {
                int pillX = D(20);
                int pillY = D(10);
                int pillW = Math.Max(D(20), Width - pillX - D(2));
                int pillH = D(22);
                var rect = new Rectangle(pillX, pillY, pillW, pillH);
                using (var bg = new SolidBrush(Color.FromArgb(20, 44, 52)))
                using (var border = new Pen(Color.FromArgb(88, 178, 255), Math.Max(1f, scale))) {
                    g.FillRectangle(bg, rect);
                    g.DrawRectangle(border, rect);
                }
                TextRenderer.DrawText(
                    g,
                    caption,
                    labelFont,
                    new Rectangle(pillX + D(6), pillY, Math.Max(4, pillW - D(12)), pillH),
                    Color.White,
                    TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding | TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis | TextFormatFlags.VerticalCenter
                );
            }
        }

        protected override void Dispose(bool disposing) {
            if (disposing && labelFont != null) labelFont.Dispose();
            base.Dispose(disposing);
        }
    }

    sealed class CursorState {
        public bool Active;
        public bool Enabled = true;
        public bool HasPosition;
        public int CurrentX;
        public int CurrentY;
        public int StartX;
        public int StartY;
        public int TargetX;
        public int TargetY;
        public int MoveStartedAt;
        public int OffsetX;
        public int OffsetY;
        public string Label = "";
        public int ExpiresAt;

        public void MoveTo(int x, int y, int ox, int oy, string label) {
            if (!HasPosition) {
                CurrentX = StartX = TargetX = x;
                CurrentY = StartY = TargetY = y;
                HasPosition = true;
            } else {
                StartX = CurrentX;
                StartY = CurrentY;
                TargetX = x;
                TargetY = y;
            }
            OffsetX = ox;
            OffsetY = oy;
            Label = label ?? "";
            MoveStartedAt = Environment.TickCount;
            ExpiresAt = MoveStartedAt + 2400;
            Active = true;
        }

        public void Advance() {
            if (!Active || !HasPosition) return;
            int elapsed = Environment.TickCount - MoveStartedAt;
            if (elapsed >= 140) {
                CurrentX = TargetX;
                CurrentY = TargetY;
                return;
            }
            double t = Math.Max(0.0, Math.Min(1.0, elapsed / 140.0));
            double ease = 1.0 - Math.Pow(1.0 - t, 3.0);
            CurrentX = (int)Math.Round(StartX + (TargetX - StartX) * ease);
            CurrentY = (int)Math.Round(StartY + (TargetY - StartY) * ease);
        }
    }

    sealed class Cover : IDisposable {
        readonly Window target;
        readonly int ownerPid;
        readonly Layer shade = new Layer();
        readonly Toolbar bar = new Toolbar();
        readonly AgentCursorHud cursorHud = new AgentCursorHud();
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
        public bool Update(string mode, CursorState cursor) {
            var w = target.Handle;
            if (!StillOwned()) return false;
            if (mode == "finished") {
                if (disabled) EnableWindow(w, true);
                disabled = false;
                cursorHud.Hide();
                shade.Hide();
                bar.Hide();
                return true;
            }
            bool locked = mode != "manual";
            if (locked && IsWindowEnabled(w)) { EnableWindow(w, false); disabled = true; }
            if (!locked && disabled) { cursorHud.Hide(); shade.Hide(); EnableWindow(w, true); disabled = false; }
            if (locked == IsWindowEnabled(w)) return false;
            RECT r;
            if (IsIconic(w) || !VisibleBounds(w, out r)) { cursorHud.Hide(); bar.Hide(); shade.Hide(); return true; }
            if (locked) {
                shade.SetBounds(r.left, r.top, r.right - r.left, r.bottom - r.top);
                if (!shade.Visible) shade.Show(target);
            }
            bar.LayoutBar(r, SafeDpi(w), mode);
            if (!bar.Visible) bar.Show(target);
            bool showCursor = mode == "running" && cursor != null && cursor.Enabled && cursor.Active && (cursor.ExpiresAt - Environment.TickCount) > 0;
            if (showCursor) {
                cursor.Advance();
                RECT rawRect;
                if (!GetWindowRect(w, out rawRect)) rawRect = r;
                cursorHud.PositionAt(rawRect, r, SafeDpi(w), cursor.CurrentX, cursor.CurrentY, cursor.OffsetX, cursor.OffsetY, cursor.Label);
                if (!cursorHud.Visible) cursorHud.Show(target);
            } else if (cursorHud.Visible) {
                cursorHud.Hide();
            }
            // Keep stacking strictly owned by the browser window (never HWND_TOPMOST):
            // cursorHud above bar above shade, so other apps naturally cover it when unfocused.
            if (locked && shade.Visible && bar.Visible) {
                if (cursorHud.Visible) {
                    SetWindowPos(bar.Handle, cursorHud.Handle, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
                }
                SetWindowPos(shade.Handle, bar.Handle, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            }
            return !locked || (shade.Visible && !IsWindowEnabled(w));
        }
        public void Dispose() {
            cursorHud.Dispose();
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
    readonly CursorState cursorState = new CursorState();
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
                if (s[0] == "cursor_hide") {
                    cursorState.Active = false;
                    continue;
                }
                if (s[0] == "cursor_enabled" && s.Length >= 2) {
                    cursorState.Enabled = s[1] == "1";
                    if (!cursorState.Enabled) cursorState.Active = false;
                    continue;
                }
                if (s[0] == "cursor" && s.Length >= 6) {
                    int cx, cy, ox, oy;
                    if (Int32.TryParse(s[1], out cx) && Int32.TryParse(s[2], out cy)
                        && Int32.TryParse(s[3], out ox) && Int32.TryParse(s[4], out oy)) {
                        string decodedLabel = "";
                        if (s[5] != "-") {
                            try {
                                string decoded = Encoding.UTF8.GetString(Convert.FromBase64String(s[5]));
                                decodedLabel = decoded.Length > 48 ? decoded.Substring(0, 48) : decoded;
                            } catch {
                                decodedLabel = "";
                            }
                        }
                        cursorState.MoveTo(cx, cy, ox, oy, decodedLabel);
                    }
                    continue;
                }
                if (s.Length >= 2) {
                    mode = s[0];
                    if (mode != "running") cursorState.Active = false;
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
            StyleDarkWindow(w);
            if (!covers.ContainsKey(w)) covers[w] = new Cover(w, browser.Id);
            ok &= covers[w].Update(mode, cursorState);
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
        if (args.Length >= 4 && args[0] == "layout") {
            EnablePerMonitorDpi();
            int primaryPid = 0;
            Int32.TryParse(args[3], out primaryPid);
            var taskPids = new List<int>();
            for (int i = 4; i < args.Length; i++) {
                int p;
                if (Int32.TryParse(args[i], out p) && p > 0) taskPids.Add(p);
            }
            return ArrangeWindows(args[1], args[2], primaryPid, taskPids.ToArray());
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
