// Plays the user in a classic program on the test desktop: posts the messages that a mouse and a keyboard would have
// put into the program's queue. pure-computer itself has nothing like it.
//   user.exe <pid> click <control> [x,y]     a control by its text, or by its class and number such as Edit:0
//   user.exe <pid> type <control> <text>
//   user.exe <pid> menu <letters>            Alt and a letter, then more letters
// Several of them with the word `then` between them follow each other without a pause.
using System; using System.Collections.Generic; using System.Linq; using System.Runtime.InteropServices; using System.Text; using System.Threading;
static class User {
  delegate bool Each(IntPtr window, IntPtr data);
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int L, T, R, B; }
  [DllImport("user32")] static extern bool EnumWindows(Each each, IntPtr data);
  [DllImport("user32")] static extern bool EnumChildWindows(IntPtr parent, Each each, IntPtr data);
  [DllImport("user32")] static extern int GetWindowThreadProcessId(IntPtr window, out int pid);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32")] static extern bool IsWindowEnabled(IntPtr window);
  [DllImport("user32")] static extern bool GetClientRect(IntPtr window, out Rect rect);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int max);
  [DllImport("user32", CharSet = CharSet.Unicode, EntryPoint = "SendMessageW")] static extern IntPtr GetText(IntPtr window, int message, IntPtr max, StringBuilder text);
  [DllImport("user32", EntryPoint = "PostMessageW")] static extern bool Post(IntPtr window, int message, IntPtr w, IntPtr l);
  [DllImport("user32")] static extern IntPtr GetThreadDesktop(int thread);
  [DllImport("kernel32")] static extern int GetCurrentThreadId();
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr handle, int what, StringBuilder text, int size, out int need);

  static string Class(IntPtr w) { var s = new StringBuilder(256); GetClassName(w, s, 256); return s.ToString(); }
  static string Text(IntPtr w) { var s = new StringBuilder(512); GetText(w, 0xD, (IntPtr)512, s); return s.ToString().Replace("&", ""); }

  static int Main(string[] all) {
    int need; var desk = new StringBuilder(256);
    GetUserObjectInformation(GetThreadDesktop(GetCurrentThreadId()), 2, desk, 512, out need);
    if (!desk.ToString().StartsWith("pure-computer-test-")) { Console.WriteLine("not on the test desktop"); return 1; }
    for (var rest = all.Skip(1); rest.Any(); rest = rest.SkipWhile(word => word != "then").Skip(1)) {
      int failed = Act(new[] { all[0] }.Concat(rest.TakeWhile(word => word != "then")).ToArray());
      if (failed != 0) return failed;
    }
    return 0;
  }

  static int Act(string[] a) {
    var windows = new List<IntPtr>();
    EnumWindows((w, x) => { int pid; GetWindowThreadProcessId(w, out pid); if (pid == int.Parse(a[0]) && IsWindowVisible(w) && IsWindowEnabled(w) && Text(w) != "") windows.Add(w); return true; }, IntPtr.Zero);
    if (windows.Count == 0) { Console.WriteLine("no window"); return 1; }
    var top = windows[0]; // The one in front: a dialog, when there is one.
    if (a[1] == "menu") {
      Post(top, 0x112, (IntPtr)0xF100, (IntPtr)a[2][0]);
      foreach (var letter in a[2].Skip(1)) { Thread.Sleep(150); Post(top, 0x102, (IntPtr)letter, IntPtr.Zero); }
      return 0;
    }
    var controls = new List<IntPtr>();
    EnumChildWindows(top, (w, x) => { if (IsWindowVisible(w)) controls.Add(w); return true; }, IntPtr.Zero);
    var name = a[2].Split(':');
    var control = name.Length == 2 ? controls.Where(w => Class(w).IndexOf(name[0], StringComparison.OrdinalIgnoreCase) >= 0).ElementAtOrDefault(int.Parse(name[1])) : controls.FirstOrDefault(w => Text(w) == a[2]);
    if (control == IntPtr.Zero) { Console.WriteLine("no control " + a[2] + ": " + string.Join(", ", controls.Select(w => Class(w) + " " + Text(w)))); return 1; }
    Rect r; GetClientRect(control, out r);
    var at = a[1] == "click" && a.Length > 3 ? a[3].Split(',').Select(int.Parse).ToArray() : new[] { r.R / 2, r.B / 2 };
    var point = (IntPtr)(at[1] << 16 | at[0]);
    Post(control, 0x200, IntPtr.Zero, point); Post(control, 0x201, (IntPtr)1, point); Post(control, 0x202, IntPtr.Zero, point);
    if (a[1] == "type") Post(control, 0xB1, IntPtr.Zero, (IntPtr)(-1)); // Everything is marked, as with Ctrl+A.
    if (a[1] == "type") foreach (var letter in a[3]) { Thread.Sleep(15); Post(control, 0x102, (IntPtr)letter, IntPtr.Zero); }
    return 0;
  }
}
