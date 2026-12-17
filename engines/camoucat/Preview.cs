using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

partial class Shield {
    sealed partial class ResidentTray {
        [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr w, IntPtr dc, uint flags);
        [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr w, out RECT rect);
        int capturing;
        long captureStartedAt;

        static readonly Regex SensitiveTitle = new Regex(
            @"(?:\b(?:sign[\s-]?in|log[\s-]?in|password|passcode|otp|2fa|two[\s-]?factor|checkout|banking)\b|登录|密码|验证码|安全验证|网银|支付)",
            RegexOptions.IgnoreCase | RegexOptions.Compiled
        );

        static string PageTitle(IntPtr w) {
            var text = new StringBuilder(512);
            GetWindowText(w, text, text.Capacity);
            return text.ToString();
        }

        static bool Eligible(IntPtr w, int owner) {
            uint pid;
            GetWindowThreadProcessId(w, out pid);
            return pid == owner && IsWindowVisible(w) &&
                IsWindowEnabled(w) && !IsIconic(w);
        }

        // One thumbnail per settled tab/title change. The panel and sensitive auth/banking
        // pages never become thumbnails.
        void Preview(Personal item) {
            var w = item.primary;
            if (!item.windows.Contains(w) || !Eligible(w, item.browser.Id)) return;
            string title = PageTitle(w);
            if (title != item.page) {
                item.page = title;
                item.captureAt = clock.ElapsedMilliseconds + 750;
            }
            if (item.captureAt == 0 || clock.ElapsedMilliseconds < item.captureAt) return;
            if (title.Length == 0 || title.StartsWith("Open Ego", StringComparison.Ordinal) || SensitiveTitle.IsMatch(title)) {
                item.captureAt = 0;
                return;
            }
            // Watchdog: release stuck capture flag if a hung renderer stalled PrintWindow > 8s
            if (Volatile.Read(ref capturing) != 0 && clock.ElapsedMilliseconds - Volatile.Read(ref captureStartedAt) > 8000) {
                Interlocked.Exchange(ref capturing, 0);
            }
            if (Interlocked.CompareExchange(ref capturing, 1, 0) != 0) return;
            Volatile.Write(ref captureStartedAt, clock.ElapsedMilliseconds);
            item.captureAt = 0;
            int owner = item.browser.Id, launcher = item.launcher.Id;
            ThreadPool.QueueUserWorkItem(delegate {
                try {
                    if (!Eligible(w, owner) || PageTitle(w) != title) return;
                    string jpeg = Thumbnail(w);
                    if (jpeg != null && Eligible(w, owner) && PageTitle(w) == title)
                        Console.WriteLine("preview " + launcher + " " + jpeg);
                } catch (ExternalException) {
                } catch (ArgumentException) {
                } catch (IOException) {
                } catch (OutOfMemoryException) {
                } finally {
                    Interlocked.Exchange(ref capturing, 0);
                }
            });
        }

        static string Thumbnail(IntPtr w) {
            RECT r;
            if (!GetClientRect(w, out r)) return null;
            int width = r.right, height = r.bottom;
            int dpi = SafeDpi(w);
            // Omit native tabs and address bar. Never read the desktop or
            // fall back to screen coordinates if the window cannot be drawn.
            int top = (int)Math.Ceiling(116.0 * dpi / 96.0);
            if (width < 240 || height - top < 120 || (long)width * height > 10000000) return null;
            using (var frame = new Bitmap(width, height, PixelFormat.Format24bppRgb)) {
                using (var g = Graphics.FromImage(frame)) {
                    IntPtr dc = g.GetHdc();
                    try { if (!PrintWindow(w, dc, 3)) return null; } finally { g.ReleaseHdc(dc); }
                }
                var scale = Math.Min(1.0, Math.Min(768.0 / width, 540.0 / (height - top)));
                int tw = Math.Max(1, (int)(width * scale));
                int th = Math.Max(1, (int)((height - top) * scale));
                using (var thumb = new Bitmap(tw, th))
                using (var bytes = new MemoryStream()) {
                    using (var g = Graphics.FromImage(thumb)) {
                        g.InterpolationMode = InterpolationMode.HighQualityBilinear;
                        g.DrawImage(frame, new Rectangle(0, 0, thumb.Width, thumb.Height),
                            new Rectangle(0, top, width, height - top), GraphicsUnit.Pixel);
                    }
                    bool varied = false;
                    var first = thumb.GetPixel(0, 0);
                    for (int y = 0; y < thumb.Height && !varied; y += 7)
                        for (int x = 0; x < thumb.Width; x += 7)
                            if (thumb.GetPixel(x, y) != first) { varied = true; break; }
                    if (!varied) return null;
                    thumb.Save(bytes, ImageFormat.Jpeg);
                    return bytes.Length <= 256 * 1024 ? Convert.ToBase64String(bytes.ToArray()) : null;
                }
            }
        }
    }
}
