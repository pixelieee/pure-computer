// Win32 calls, the guard that keeps every message inside our own test windows, and the watcher for user disturbance.
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text; using System.Threading;
static class N {
  // True only on the hidden desktop made by desk.exe. On the user's desktop posted input is refused outright:
  // a posted click made the Electron window take the front there, and minimising it did not give the front back.
  public static readonly bool Hidden = DesktopName() == "cuprobe";
  [DllImport("user32")] static extern IntPtr GetThreadDesktop(int t); [DllImport("user32", CharSet=CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int i, StringBuilder s, int n, out int need);
  static string DesktopName() { var s = new StringBuilder(256); int n; GetUserObjectInformation(GetThreadDesktop(GetCurrentThreadId()), 2, s, 512, out n); return s.ToString(); }
  public static void Abort() { Console.WriteLine("ABORT: our window came to the front on the user's desktop; all test windows closed"); foreach (var id in Mine) try { System.Diagnostics.Process.GetProcessById(id).Kill(); } catch { } Environment.Exit(3); }
  [StructLayout(LayoutKind.Sequential)] struct GTI { public int cb, flags; public IntPtr active, focus, capture, menu, move, caret; public RC rc; }
  [DllImport("user32")] static extern bool GetGUIThreadInfo(int t, ref GTI g); [DllImport("user32", EntryPoint="GetWindowLongPtrW")] static extern IntPtr GetWL(IntPtr h, int i); [DllImport("user32", EntryPoint="SetWindowLongPtrW")] static extern IntPtr SetWL(IntPtr h, int i, IntPtr v);
  // Whether the window's own thread considers it active: on the hidden desktop this shows that an action asked for activation.
  public static bool SelfActive(IntPtr h) { int p; var g = new GTI(); g.cb = Marshal.SizeOf(g); GetGUIThreadInfo(GetWindowThreadProcessId(h, out p), ref g); return g.active != IntPtr.Zero; }
  public static void NoActivate(IntPtr h) { Guard(h); SetWL(h, -20, (IntPtr)(GetWL(h, -20).ToInt64() | 0x08000000)); }
  [StructLayout(LayoutKind.Sequential)] public struct PT { public int X, Y; } [StructLayout(LayoutKind.Sequential)] public struct RC { public int L,T,R,B; }
  [StructLayout(LayoutKind.Sequential)] public struct LII { public uint cb, t; }
  public delegate bool EnumP(IntPtr h, IntPtr l);
  [DllImport("user32")] public static extern bool EnumWindows(EnumP p, IntPtr l);
  [DllImport("user32")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32")] public static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32")] public static extern bool GetCursorPos(out PT p); [DllImport("user32")] public static extern bool GetLastInputInfo(ref LII l);
  [DllImport("user32")] public static extern bool IsWindowVisible(IntPtr h); [DllImport("user32")] public static extern bool IsIconic(IntPtr h); [DllImport("user32")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32")] public static extern bool GetWindowRect(IntPtr h, out RC r); [DllImport("user32")] public static extern bool ScreenToClient(IntPtr h, ref PT p); [DllImport("user32")] public static extern bool ClientToScreen(IntPtr h, ref PT p);
  [DllImport("user32")] static extern IntPtr RealChildWindowFromPoint(IntPtr h, PT p); [DllImport("user32")] public static extern IntPtr WindowFromPoint(PT p); [DllImport("user32")] public static extern IntPtr GetAncestor(IntPtr h, int f);
  [DllImport("user32", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32", CharSet=CharSet.Unicode, EntryPoint="PostMessageW")] static extern bool PostMessage(IntPtr h, int m, IntPtr w, IntPtr l);
  [DllImport("user32", CharSet=CharSet.Unicode, EntryPoint="SendMessageTimeoutW")] static extern IntPtr SendMessageTimeout(IntPtr h, int m, IntPtr w, IntPtr l, int f, int t, out IntPtr r);
  [DllImport("user32")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x,int y,int w,int hh,int f); [DllImport("user32")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32")] public static extern int MapVirtualKey(int k, int t); [DllImport("user32")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32")] static extern bool AttachThreadInput(int a, int b, bool on); [DllImport("user32")] static extern IntPtr SetFocus(IntPtr h);
  [DllImport("user32")] static extern bool GetKeyboardState(byte[] b); [DllImport("user32")] static extern bool SetKeyboardState(byte[] b); [DllImport("kernel32")] static extern int GetCurrentThreadId();
  [DllImport("user32")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, int f);

  public static readonly HashSet<int> Mine = new HashSet<int>();
  public static int Pid(IntPtr h) { int p; GetWindowThreadProcessId(h, out p); return p; }
  public static bool IsMine(IntPtr h) { return h != IntPtr.Zero && Mine.Contains(Pid(h)); }
  static void OnlyHidden() { if (!Hidden) throw new Probe.Refuse("posted input is not allowed on the user's desktop"); }
  static void Guard(IntPtr h) { if (!IsMine(h)) throw new Exception("guard: not our window"); }
  public static void Post(IntPtr h, int m, long w, long l) { OnlyHidden(); Guard(h); if (!PostMessage(h, m, (IntPtr)w, (IntPtr)l)) throw new Exception("post failed"); }
  public static void Send(IntPtr h, int m, long w, long l) { OnlyHidden(); Guard(h); IntPtr r; SendMessageTimeout(h, m, (IntPtr)w, (IntPtr)l, 2, 1000, out r); }
  public static void Place(IntPtr h, IntPtr after) { Guard(h); if (after.ToInt64() > 1) Guard(after); SetWindowPos(h, after, 0,0,0,0, 0x1|0x2|0x10|0x200); }
  public static void Show(IntPtr h, int c) { Guard(h); if (c != 4 && c != 7) throw new Exception("only non-activating shows"); ShowWindow(h, c); }
  public static IntPtr Deepest(IntPtr root, PT screen) { var h = root; for (;;) { var p = screen; ScreenToClient(h, ref p); var c = RealChildWindowFromPoint(h, p); if (c == IntPtr.Zero || c == h || !IsMine(c)) return h; h = c; } }
  public static string Class(IntPtr h) { var s = new StringBuilder(128); GetClassName(h, s, 128); return s.ToString(); }
  static long LP(IntPtr h, PT s) { ScreenToClient(h, ref s); return (s.Y << 16) | (s.X & 0xffff); }
  public static void Click(IntPtr h, PT s) { var l = LP(h, s); Post(h, 0x200, 0, l); Post(h, 0x201, 1, l); Post(h, 0x202, 0, l); }
  public static void Wheel(IntPtr h, PT s, int notches) { Post(h, 0x20A, ((long)(notches*120) << 16) & 0xffff0000L, ((long)s.Y << 16) | (uint)(s.X & 0xffff)); }
  public static void Down(IntPtr h, int vk) { Post(h, 0x100, vk, 1 | (MapVirtualKey(vk,0) << 16)); }
  public static void Up(IntPtr h, int vk) { Post(h, 0x101, vk, 1 | (MapVirtualKey(vk,0) << 16) | 0xC0000000L); }
  public static void Key(IntPtr h, int vk) { Down(h, vk); Up(h, vk); }
  public static void Chars(IntPtr h, string s) { foreach (var c in s) Post(h, 0x102, c, 1); }
  // Joins only OUR window's input queue (never the user's) to give it a focus or a held Ctrl inside that queue.
  public static void InQueue(IntPtr h, bool focus, bool ctrl, Action a) {
    OnlyHidden(); Guard(h); if (IsMine(GetForegroundWindow())) throw new Exception("guard: our window is in front");
    int p, t = GetWindowThreadProcessId(h, out p), me = GetCurrentThreadId(); if (!AttachThreadInput(me, t, true)) throw new Exception("attach failed");
    var k = new byte[256]; try { if (focus) SetFocus(h); if (ctrl) { GetKeyboardState(k); k[0x11] = 0x80; k[0xA2] = 0x80; SetKeyboardState(k); } a(); if (ctrl) { Thread.Sleep(60); k[0x11] = 0; k[0xA2] = 0; SetKeyboardState(k); } } finally { AttachThreadInput(me, t, false); }
  }
  [DllImport("user32")] public static extern bool SystemParametersInfo(int a, int b, ref int c, int d);
  [DllImport("user32")] static extern IntPtr SetCapture(IntPtr h); [DllImport("user32")] static extern bool ReleaseCapture();
  // WPF drops posted mouse input unless the pointer is over it or it holds the capture; this lends it the capture inside its own queue.
  public static void CapturedClick(IntPtr h, PT s) { InQueue(h, false, false, () => { SetCapture(h); try { var l = LP(h, s); Send(h, 0x200, 0, l + 3); Send(h, 0x200, 0, l); Send(h, 0x201, 1, l); Send(h, 0x202, 0, l); Thread.Sleep(60); } finally { ReleaseCapture(); } }); }
  public static List<IntPtr> ZOrder() { var l = new List<IntPtr>(); EnumWindows((h,x) => { if (IsWindowVisible(h)) l.Add(h); return true; }, IntPtr.Zero); return l; }
}
// Watches from before an action until after it: did our window come to the front, move up, open a popup, or did the pointer move?
class Watch {
  readonly IntPtr target; readonly HashSet<IntPtr> above = new HashSet<IntPtr>(), known; N.PT cur; uint input; readonly Thread th; volatile bool stop;
  public bool Fore, Raised, Popup, Cursor, UserActive;
  static uint Last() { var l = new N.LII(); l.cb = 8; N.GetLastInputInfo(ref l); return l.t; }
  public Watch(IntPtr t) {
    target = t; var z = N.ZOrder(); known = new HashSet<IntPtr>(z); foreach (var h in z) { if (h == t) break; above.Add(h); }
    input = Last(); N.GetCursorPos(out cur); th = new Thread(() => { int i = 0; while (!stop) { Look(i++ % 5 == 0); Thread.Sleep(2); } Look(true); }); th.Start(); }
  void Look(bool z) {
    if (N.IsMine(N.GetForegroundWindow())) { Fore = true; if (!N.Hidden) N.Abort(); }
    N.PT p; N.GetCursorPos(out p); if (Last() != input) UserActive = true; else if (p.X != cur.X || p.Y != cur.Y) Cursor = true;
    if (!z) return; bool past = false; foreach (var h in N.ZOrder()) { if (h == target) past = true; else if (past && above.Contains(h) && !N.IsIconic(h)) Raised = true; if (!known.Contains(h) && N.IsMine(h)) Popup = true; }
  }
  public void Stop() { stop = true; th.Join(); }
}
