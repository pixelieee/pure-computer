// The only place that puts a window in front of the others: when the user has asked to see it, and for the moment in
// which they lend their mouse and keyboard.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

static class Front {
  [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32")] static extern bool ShowWindowAsync(IntPtr window, int how);
  [DllImport("user32")] static extern IntPtr GetAncestor(IntPtr window, int kind);

  /// Gives whether Windows let it: it does while the user is in the program that started this one.
  public static object Show(IntPtr window) {
    Program.Sending();
    if (Win.IsIconic(window)) ShowWindowAsync(window, 9);
    return SetForegroundWindow(window);
  }

  /// Whether a window is in front, where people see it. One that is minimised without another taking its place still counts
  /// as in front for Windows.
  public static bool Is(IntPtr window) { return GetAncestor(Win.GetForegroundWindow(), 2) == window && !Win.IsIconic(window); }

  /// Whether the window in front is one of this program, or none for the moment, as while it changes.
  public static bool IsOf(int program) {
    int owner;
    var front = Win.GetForegroundWindow();
    Win.GetWindowThreadProcessId(front, out owner);
    return front == IntPtr.Zero || owner == program;
  }

  /// Asks Windows to put a window in front. It lets the program do that which made the last input, so the pointer is first
  /// moved by nothing.
  public static void Ask(IntPtr window) {
    Strokes.Nothing();
    SetForegroundWindow(window);
  }

  /// Puts a window in front, and gives whether it got there. A program that starts or is busy can need a second request.
  public static bool Put(IntPtr window, Func<bool> enough) {
    for (int i = 0; i < 5 && !enough(); i++) {
      Ask(window);
      for (var watch = Stopwatch.StartNew(); watch.ElapsedMilliseconds < 200 && !enough(); Thread.Sleep(5)) if (Is(window)) return true;
    }
    return false;
  }
}
