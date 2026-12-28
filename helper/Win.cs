// Top-level windows: which there are, whose they are, and whether they can be seen. Reads only.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

static class Win {
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
  delegate bool EnumProc(IntPtr window, IntPtr data);
  [DllImport("user32")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32")] static extern bool EnumWindows(EnumProc proc, IntPtr data);
  [DllImport("user32")] static extern bool EnumChildWindows(IntPtr parent, EnumProc proc, IntPtr data);
  [DllImport("user32")] public static extern bool IsWindow(IntPtr window);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32")] public static extern bool IsIconic(IntPtr window);
  [DllImport("user32")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32")] public static extern int GetWindowThreadProcessId(IntPtr window, out int pid);
  [DllImport("user32")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32")] static extern IntPtr WindowFromPoint(Point point);
  [DllImport("user32")] static extern IntPtr GetAncestor(IntPtr window, int kind);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int max);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int max);
  [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out int value, int size);
  [DllImport("dwmapi")] static extern int DwmGetWindowAttribute(IntPtr window, int attribute, out Rect value, int size);
  [DllImport("kernel32")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
  [DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);
  [DllImport("kernel32", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr process, int flags, StringBuilder text, ref int size);
  [DllImport("kernel32")] static extern bool GetProcessTimes(IntPtr process, out long created, out long exited, out long kernel, out long user);
  [DllImport("advapi32")] static extern bool OpenProcessToken(IntPtr process, int access, out IntPtr token);
  [DllImport("advapi32")] static extern bool GetTokenInformation(IntPtr token, int kind, out int value, int size, out int needed);

  static readonly HashSet<string> Shell = new HashSet<string> { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "NotifyIconOverflowWindow" };
  static readonly HashSet<string> Terminals = new HashSet<string> { "ConsoleWindowClass", "PseudoConsoleWindow", "CASCADIA_HOSTING_WINDOW_CLASS", "mintty", "VirtualConsoleClass", "PuTTY" };
  static readonly HashSet<string> Credentials = new HashSet<string> { "Credential Dialog Xaml Host", "$$$Secure UAP Dummy Window Class For Interim Dialog" };

  public static string Class(IntPtr window) { var text = new StringBuilder(256); GetClassName(window, text, 256); return text.ToString(); }
  static string Title(IntPtr window) { var text = new StringBuilder(1024); GetWindowText(window, text, 1024); return text.ToString(); }

  /// The engine behind Chrome and Electron stops updating a window that nobody can see.
  public static bool PausesWhenHidden(IntPtr window) { return Class(window).StartsWith("Chrome_WidgetWin", StringComparison.Ordinal); }

  /// The part of a window that is drawn, on the screen. Windows adds an invisible edge around it to grab it by.
  public static Rect Frame(IntPtr window) {
    Rect frame;
    if (DwmGetWindowAttribute(window, 9, out frame, 16) != 0) GetWindowRect(window, out frame);
    return frame;
  }

  /// The process that owns the content. Store apps share one frame program; the app itself is behind a child window.
  static int Owner(IntPtr window) {
    int pid;
    GetWindowThreadProcessId(window, out pid);
    if (Class(window) != "ApplicationFrameWindow") return pid;
    int inner = 0;
    EnumChildWindows(window, (child, data) => { int other; GetWindowThreadProcessId(child, out other); if (other != pid) { inner = other; return false; } return true; }, IntPtr.Zero);
    return inner; // 0: not known, and a window of an unknown program is refused.
  }

  class Owned { public string Path = "", Started = "", Original = "", Name = ""; public bool Elevated = true; }

  static Owned Describe(int pid) {
    var owned = new Owned();
    var process = pid == 0 ? IntPtr.Zero : OpenProcess(0x1000, false, pid);
    if (process == IntPtr.Zero) return owned;
    try {
      var text = new StringBuilder(32768);
      int size = text.Capacity;
      if (QueryFullProcessImageName(process, 0, text, ref size)) owned.Path = text.ToString();
      long created, exited, kernel, user;
      if (GetProcessTimes(process, out created, out exited, out kernel, out user)) owned.Started = created.ToString(CultureInfo.InvariantCulture);
      IntPtr token;
      if (OpenProcessToken(process, 8, out token)) {
        int value, needed;
        if (GetTokenInformation(token, 20, out value, 4, out needed)) owned.Elevated = value != 0;
        CloseHandle(token);
      }
    } finally { CloseHandle(process); }
    try {
      var version = FileVersionInfo.GetVersionInfo(owned.Path);
      owned.Original = version.OriginalFilename ?? "";
      owned.Name = (version.FileDescription ?? "").Trim();
    } catch (Exception) { }
    return owned;
  }

  /// True when no part of the window can be seen (25 points are looked at).
  static bool Hidden(IntPtr window) {
    Rect r;
    if (IsIconic(window) || !GetWindowRect(window, out r)) return true;
    for (int i = 1; i < 6; i++) for (int j = 1; j < 6; j++)
      if (GetAncestor(WindowFromPoint(new Point { X = r.L + (r.R - r.L) * i / 6, Y = r.T + (r.B - r.T) * j / 6 }), 2) == window) return false;
    return true;
  }

  static Dictionary<string, object> Info(IntPtr window, Dictionary<int, Owned> known) {
    int pid = Owner(window);
    Owned owned;
    if (!known.TryGetValue(pid, out owned)) known[pid] = owned = Describe(pid);
    var name = Class(window);
    var frame = Frame(window);
    var box = new Dictionary<string, object> { { "x", frame.L }, { "y", frame.T }, { "width", frame.R - frame.L }, { "height", frame.B - frame.T } };
    return new Dictionary<string, object> {
      { "id", window.ToInt64().ToString("x") }, { "pid", pid }, { "started", owned.Started }, { "program", owned.Path }, { "originalName", owned.Original }, { "name", owned.Name },
      { "title", Title(window) }, { "kind", Terminals.Contains(name) ? "terminal" : Credentials.Contains(name) ? "credentials" : "normal" },
      { "elevated", owned.Elevated }, { "box", box }, { "minimised", IsIconic(window) }, { "hidden", Hidden(window) }, { "pausesWhenHidden", PausesWhenHidden(window) } };
  }

  /// Whether a top-level window is one for the user, and not an unnamed part of another such as an open list.
  static bool OfItsOwn(IntPtr window) { return IsWindowVisible(window) && (Title(window).Length > 0 || Class(window) == "#32770"); }

  /// Whether `inner`, found inside `window`, is really another window that is listed by itself, such as a dialog.
  public static bool IsOther(IntPtr window, IntPtr inner) { return inner != window && GetAncestor(inner, 2) == inner && OfItsOwn(inner); }

  public static object List() {
    var list = new List<object>();
    var known = new Dictionary<int, Owned>();
    EnumWindows((window, data) => {
      int cloaked;
      var name = Class(window);
      if (!OfItsOwn(window) || Shell.Contains(name)) return true;
      if (DwmGetWindowAttribute(window, 14, out cloaked, 4) == 0 && (cloaked & ~1) != 0) return true; // Another virtual desktop, or a suspended app.
      list.Add(Info(window, known));
      return true;
    }, IntPtr.Zero);
    return list;
  }

  /// The window of a request, checked to be still the same one: handles are used again by the system.
  public static IntPtr Find(Dictionary<string, object> request) {
    var asked = Program.Get(request, "window") as Dictionary<string, object>;
    if (asked == null) throw new Fail("bad_request", "no window");
    var window = new IntPtr(long.Parse(Program.Text(asked, "id"), NumberStyles.HexNumber, CultureInfo.InvariantCulture));
    int pid = IsWindow(window) ? Owner(window) : 0;
    if (pid == 0 || pid != Program.Number(asked, "pid", -1) || Describe(pid).Started != Program.Text(asked, "started")) throw new Fail("gone", "The window is closed.");
    if (Describe(pid).Elevated) throw new Fail("elevated", "The window runs with administrator rights.");
    return window;
  }
}
