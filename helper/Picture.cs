// A picture of one window, also when other windows cover it: all of it or a part, in the size that is asked for.
// Nothing is brought to the front.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;

static class Picture {
  [DllImport("user32")] static extern bool PrintWindow(IntPtr window, IntPtr context, int flags);
  [DllImport("user32")] static extern int GetDpiForWindow(IntPtr window);
  [DllImport("user32")] static extern IntPtr MonitorFromWindow(IntPtr window, int otherwise);
  [DllImport("shcore")] static extern int GetDpiForMonitor(IntPtr monitor, int kind, out int across, out int down);
  static readonly ImageCodecInfo Jpeg = ImageCodecInfo.GetImageEncoders().First(codec => codec.FormatID == ImageFormat.Jpeg.Guid);

  /// `part` is in pixels of the window, or null for all of it. When the picture still has the stamp `since`, only that
  /// is said.
  public static object Take(IntPtr window, Dictionary<string, object> part, int maxSide, bool small, string since) {
    if (Win.IsIconic(window)) throw new Fail("unavailable", "A minimised window has no picture.");
    var frame = Win.Frame(window);
    var all = new Rectangle(0, 0, frame.R - frame.L, frame.B - frame.T);
    if (all.Width < 1 || all.Height < 1 || all.Width > 16384 || all.Height > 16384) throw new Fail("unavailable", "The window has no usable size.");
    var wanted = part == null ? all : Rectangle.Intersect(all, new Rectangle(Program.Number(part, "x", 0), Program.Number(part, "y", 0), Program.Number(part, "width", 0), Program.Number(part, "height", 0)));
    if (wanted.Width < 1 || wanted.Height < 1) throw new Fail("bad_request", "This part is outside the window.");
    double scale = Math.Min(1.0, (double)maxSide / Math.Max(wanted.Width, wanted.Height));
    int width = Math.Max(1, (int)Math.Round(wanted.Width * scale)), height = Math.Max(1, (int)Math.Round(wanted.Height * scale));
    using (var drawn = Draw(window, frame)) using (var result = new Bitmap(width, height, PixelFormat.Format24bppRgb)) {
      using (var g = Graphics.FromImage(result)) using (var edges = new ImageAttributes()) {
        edges.SetWrapMode(WrapMode.TileFlipXY); // Else the outermost pixels mix with black.
        g.InterpolationMode = scale == 1 ? InterpolationMode.NearestNeighbor : small ? InterpolationMode.HighQualityBilinear : InterpolationMode.HighQualityBicubic;
        g.PixelOffsetMode = PixelOffsetMode.Half;
        g.DrawImage(drawn, new Rectangle(0, 0, width, height), wanted.X, wanted.Y, wanted.Width, wanted.Height, GraphicsUnit.Pixel, edges);
      }
      var answer = new Dictionary<string, object> { { "width", width }, { "height", height }, { "stamp", Stamp(result) } };
      if ((string)answer["stamp"] == since) return answer;
      using (var bytes = new MemoryStream()) {
        if (small) using (var quality = new EncoderParameters(1)) { quality.Param[0] = new EncoderParameter(Encoder.Quality, 75L); result.Save(bytes, Jpeg, quality); }
        else result.Save(bytes, ImageFormat.Png);
        answer["data"] = Convert.ToBase64String(bytes.ToArray());
      }
      return answer;
    }
  }

  /// The whole window. It draws itself; where that gives nothing, the system's own copy of it is taken. That can be empty
  /// too: a window may ask Windows to leave it out of pictures.
  /// A program that knows nothing of the screen's scaling draws itself in its own size, and Windows stretches that on the
  /// screen. So does this, since everything else counts in pixels of the screen.
  static Bitmap Draw(IntPtr window, Win.Rect frame) {
    Win.Rect r;
    Win.GetWindowRect(window, out r);
    int its = GetDpiForWindow(window), screen, ignored;
    if (its == 0 || GetDpiForMonitor(MonitorFromWindow(window, 2), 0, out screen, out ignored) != 0) throw new Fail("gone", "The window is closed.");
    Func<int, int> own = pixels => (int)Math.Round((double)pixels * its / screen);
    var bounds = new Rectangle(own(frame.L - r.L), own(frame.T - r.T), own(frame.R - frame.L), own(frame.B - frame.T));
    using (var full = new Bitmap(own(r.R - r.L), own(r.B - r.T), PixelFormat.Format32bppRgb)) {
      bool ok;
      using (var g = Graphics.FromImage(full)) {
        var context = g.GetHdc();
        try { ok = PrintWindow(window, context, 2); } finally { g.ReleaseHdc(context); }
      }
      if (ok && !Blank(full, its)) {
        return Fit(full.Clone(Rectangle.Intersect(bounds, new Rectangle(Point.Empty, full.Size)), full.PixelFormat), frame);
      }
    }
    Bitmap copy = null;
    try { copy = Capture.Take(window); } catch (Exception) { }
    if (copy != null && !Blank(copy, screen)) return Fit(copy, frame);
    if (copy != null) copy.Dispose();
    throw new Fail("unavailable", "The window gave an empty picture.");
  }

  /// Stretches a picture to the window's size on the screen.
  static Bitmap Fit(Bitmap picture, Win.Rect frame) {
    var size = new Size(frame.R - frame.L, frame.B - frame.T);
    if (picture.Size == size) return picture;
    using (picture) return new Bitmap(picture, size);
  }

  /// One colour everywhere below the title bar: programs that draw with the graphics card can answer like that.
  static bool Blank(Bitmap picture, int dpi) {
    int first = 0, bar = 40 * dpi / 96;
    bool any = false;
    for (int i = 1; i < 40; i++) for (int j = 1; j < 40; j++) {
      int y = bar + (picture.Height - bar - 10) * j / 40, x = 10 + (picture.Width - 20) * i / 40;
      if (x < 0 || y < 0 || x >= picture.Width || y >= picture.Height) continue;
      int colour = picture.GetPixel(x, y).ToArgb();
      if (!any) { first = colour; any = true; } else if (colour != first) return false;
    }
    return any;
  }

  /// The same for two pictures only when they are the same.
  static string Stamp(Bitmap picture) {
    var data = picture.LockBits(new Rectangle(Point.Empty, picture.Size), ImageLockMode.ReadOnly, picture.PixelFormat);
    try {
      var bytes = new byte[data.Stride * data.Height];
      Marshal.Copy(data.Scan0, bytes, 0, bytes.Length);
      ulong hash = 14695981039346656037;
      foreach (var part in bytes) hash = (hash ^ part) * 1099511628211;
      return hash.ToString("x");
    } finally { picture.UnlockBits(data); }
  }
}
