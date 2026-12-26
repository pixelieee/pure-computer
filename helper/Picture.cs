// A picture of one window, also when other windows cover it. The window draws itself; nothing is brought to the front.
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

static class Picture {
  [DllImport("user32")] static extern bool PrintWindow(IntPtr window, IntPtr context, int flags);

  public static object Take(IntPtr window, int maxSide) {
    if (Win.IsIconic(window)) throw new Fail("unavailable", "A minimised window has no picture.");
    Win.Rect r;
    Win.GetWindowRect(window, out r);
    int width = r.R - r.L, height = r.B - r.T;
    if (width < 1 || height < 1 || width > 16384 || height > 16384) throw new Fail("unavailable", "The window has no usable size.");
    using (var full = new Bitmap(width, height, PixelFormat.Format32bppRgb)) {
      using (var g = Graphics.FromImage(full)) {
        var context = g.GetHdc();
        bool ok;
        try { ok = PrintWindow(window, context, 2); } finally { g.ReleaseHdc(context); }
        if (!ok) throw new Fail("unavailable", "The window gave no picture.");
      }
      if (Blank(full)) throw new Fail("unavailable", "The window gave an empty picture.");
      double scale = Math.Min(1.0, (double)maxSide / Math.Max(width, height));
      int w = Math.Max(1, (int)Math.Round(width * scale)), h = Math.Max(1, (int)Math.Round(height * scale));
      using (var small = new Bitmap(w, h, PixelFormat.Format24bppRgb)) {
        using (var g = Graphics.FromImage(small)) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.DrawImage(full, 0, 0, w, h); }
        using (var bytes = new MemoryStream()) {
          small.Save(bytes, ImageFormat.Png);
          return new Dictionary<string, object> { { "png", Convert.ToBase64String(bytes.ToArray()) }, { "width", w }, { "height", h } };
        }
      }
    }
  }

  /// One colour everywhere below the title bar: programs that draw with the graphics card can answer like that.
  static bool Blank(Bitmap picture) {
    int first = 0;
    bool any = false;
    for (int i = 1; i < 40; i++) for (int j = 1; j < 40; j++) {
      int y = 40 + (picture.Height - 50) * j / 40, x = 10 + (picture.Width - 20) * i / 40;
      if (x < 0 || y < 0 || x >= picture.Width || y >= picture.Height) continue;
      int colour = picture.GetPixel(x, y).ToArgb();
      if (!any) { first = colour; any = true; } else if (colour != first) return false;
    }
    return any;
  }
}
