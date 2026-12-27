// The only place that puts a window in front of the others: when the user has asked for it, never for an action.
using System;
using System.Runtime.InteropServices;

static class Front {
  [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32")] static extern bool ShowWindowAsync(IntPtr window, int how);

  /// Gives whether Windows let it: it does while the user is in the program that started this one.
  public static object Show(IntPtr window) {
    Program.Sending();
    if (Win.IsIconic(window)) ShowWindowAsync(window, 9);
    return SetForegroundWindow(window);
  }
}
