// hands.exe click <x,y> | move <dx,dy> | key <code>: a person's mouse and keyboard, as real input of the whole computer.
// `front <pid>` puts a window of that program in front without any input, as a program does that wants to be seen.
// Only on a machine that is thrown away.
using System;
using System.Linq;
using System.Runtime.InteropServices;
using System.Threading;

static class Hands {
  [StructLayout(LayoutKind.Sequential)] struct Mouse { public int x, y, data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct Key { public short code, scan; public int flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct Either { [FieldOffset(0)] public Mouse mouse; [FieldOffset(0)] public Key key; }
  [StructLayout(LayoutKind.Sequential)] struct Input { public int type; public Either what; }
  [DllImport("user32", SetLastError = true)] static extern int SendInput(int count, Input[] inputs, int size);
  [DllImport("user32")] static extern bool SetCursorPos(int x, int y);
  delegate bool Each(IntPtr window, IntPtr data);
  [DllImport("user32")] static extern bool EnumWindows(Each each, IntPtr data);
  [DllImport("user32")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32")] static extern int GetWindowThreadProcessId(IntPtr window, out int pid);
  [DllImport("user32")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32")] static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("user32")] static extern bool AttachThreadInput(int from, int to, bool on);
  [DllImport("kernel32")] static extern int GetCurrentThreadId();
  [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);

  static void Send(Input input) { if (SendInput(1, new[] { input }, Marshal.SizeOf(typeof(Input))) != 1) throw new System.ComponentModel.Win32Exception(); }
  static void Pointer(int flags, int x, int y) { Send(new Input { what = new Either { mouse = new Mouse { flags = flags, x = x, y = y } } }); }

  static void Front(int program) {
    int pid, me = GetCurrentThreadId(), its = GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    AttachThreadInput(me, its, true);
    EnumWindows((window, data) => { GetWindowThreadProcessId(window, out pid); if (pid != program || !IsWindowVisible(window)) return true; SetForegroundWindow(window); return false; }, IntPtr.Zero);
    AttachThreadInput(me, its, false);
  }

  static int Main(string[] args) {
    if (!Place.ThrownAway) { Console.WriteLine("This uses the real mouse and keyboard: only on a machine that is thrown away."); return 1; }
    SetProcessDpiAwarenessContext(new IntPtr(-4));
    var at = args[1].Split(',').Select(int.Parse).ToArray();
    if (args[0] == "click") { SetCursorPos(at[0], at[1]); Pointer(1, 0, 0); Pointer(2, 0, 0); Thread.Sleep(30); Pointer(4, 0, 0); }
    if (args[0] == "move") Pointer(1, at[0], at[1]);
    if (args[0] == "key") foreach (var flags in new[] { 0, 2 }) Send(new Input { type = 1, what = new Either { key = new Key { code = (short)at[0], flags = flags } } });
    if (args[0] == "front") Front(at[0]);
    return 0;
  }
}
