// Watches for the user's own hands while their mouse and keyboard are lent. It learns that something was moved or
// pressed, never what: no key is looked at, kept or held back.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;

sealed class Lookout : IDisposable {
  delegate IntPtr Hook(int code, IntPtr what, IntPtr data);
  [StructLayout(LayoutKind.Sequential)] struct Last { public int size; public uint time; }
  [StructLayout(LayoutKind.Sequential)] struct Message { public IntPtr window; public int kind; public IntPtr w, l; public int time, x, y; }
  [DllImport("user32", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int kind, Hook hook, IntPtr module, int thread);
  [DllImport("user32")] static extern bool UnhookWindowsHookEx(IntPtr hook);
  [DllImport("user32")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr what, IntPtr data);
  [DllImport("user32")] static extern int GetMessage(out Message message, IntPtr window, int from, int to);
  [DllImport("user32")] static extern bool PostThreadMessage(int thread, int message, IntPtr w, IntPtr l);
  [DllImport("user32")] static extern bool GetLastInputInfo(ref Last last);
  [DllImport("user32")] static extern IntPtr GetThreadDesktop(int thread);
  [DllImport("user32")] static extern bool GetUserObjectInformation(IntPtr handle, int what, out int value, int size, out int needed);
  [DllImport("kernel32")] static extern int GetCurrentThreadId();
  [DllImport("kernel32")] static extern IntPtr GetModuleHandle(string name);

  /// How long the user must have kept still before anything is lent, and how long that is waited for.
  const int StillMs = 700, PatienceMs = 5000;
  /// When the last input was, if it was ours and nobody has touched anything since.
  static uint ours;

  readonly Thread thread;
  readonly ManualResetEvent ready = new ManualResetEvent(false);
  int id;
  bool listening;
  volatile bool touched;

  /// Whether the user has moved or pressed something since this began to listen.
  public bool Touched { get { return touched; } }

  public Lookout() {
    int input, needed;
    // Windows sends input to the desktop that the user is at, whoever makes it. From any other one it would reach them.
    if (!GetUserObjectInformation(GetThreadDesktop(GetCurrentThreadId()), 6, out input, 4, out needed) || input == 0) throw new Fail("unavailable", "The user's mouse and keyboard are not on this desktop.");
    thread = new Thread(Listen) { IsBackground = true, Priority = ThreadPriority.Highest };
    thread.Start();
    ready.WaitOne();
    if (!listening) { Dispose(); throw new Fail("unavailable", "Windows does not tell when the user moves the mouse or types."); }
  }

  void Listen() {
    id = GetCurrentThreadId();
    Hook mouse = (code, what, data) => Heard(code, what, data, 24), keys = (code, what, data) => Heard(code, what, data, 16);
    IntPtr module = GetModuleHandle(null), first = SetWindowsHookEx(14, mouse, module, 0), second = SetWindowsHookEx(13, keys, module, 0);
    listening = first != IntPtr.Zero && second != IntPtr.Zero;
    ready.Set();
    Message message;
    while (listening && GetMessage(out message, IntPtr.Zero, 0, 0) > 0) { }
    UnhookWindowsHookEx(first);
    UnhookWindowsHookEx(second);
    GC.KeepAlive(mouse);
    GC.KeepAlive(keys);
  }

  IntPtr Heard(int code, IntPtr what, IntPtr data, int mark) {
    if (code >= 0 && Marshal.ReadIntPtr(data, mark) != Strokes.Mark) touched = true;
    return CallNextHookEx(IntPtr.Zero, code, what, data);
  }

  static uint LastInput() { var last = new Last { size = 8 }; GetLastInputInfo(ref last); return last.time; }

  static bool Held() {
    for (int key = 1; key < 255; key++) if (Strokes.Down(key)) return true;
    return false;
  }

  /// Waits until the user rests, and begins anew to listen for them.
  public void Await() {
    for (var watch = Stopwatch.StartNew(); watch.ElapsedMilliseconds < PatienceMs; Thread.Sleep(20)) {
      if (Program.Stopped) throw new Fail("stopped", "It was stopped.");
      touched = false;
      uint last = LastInput();
      if ((last == ours || unchecked((uint)Environment.TickCount - last) >= StillMs) && !Held() && !touched) return;
    }
    throw new Fail("interrupted", "The user is using the mouse or the keyboard.");
  }

  /// Ends. Nobody has to wait for the user to rest from what was our own input.
  public void Dispose() {
    if (!touched) ours = LastInput();
    PostThreadMessage(id, 0x12, IntPtr.Zero, IntPtr.Zero);
    thread.Join(1000);
  }
}
