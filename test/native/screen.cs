// screen.exe <width> <height> <percent>: the size and the scaling of the only screen, on a machine that is thrown away.
// Windows has no documented call for the scaling. This is the one that its own settings use: steps from the size that it
// recommends, one for each of 100, 125, 150 and 175 percent.
using System;
using System.Runtime.InteropServices;
using System.Threading;

static class Screen {
  [StructLayout(LayoutKind.Sequential)] struct Luid { public uint low; public int high; }
  [StructLayout(LayoutKind.Sequential)] struct Header { public int type, size; public Luid adapter; public uint id; }
  [StructLayout(LayoutKind.Sequential)] struct Scaling { public Header header; public int min, now, max; }
  [StructLayout(LayoutKind.Sequential)] struct Scale { public Header header; public int step; }
  [StructLayout(LayoutKind.Sequential)] struct Route { public Luid adapter; public uint id; [MarshalAs(UnmanagedType.ByValArray, SizeConst = 15)] public uint[] rest; }
  [StructLayout(LayoutKind.Sequential)] struct RouteMode { [MarshalAs(UnmanagedType.ByValArray, SizeConst = 16)] public uint[] all; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Mode { [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string name; public short version, driver, size, extra; public int fields; [MarshalAs(UnmanagedType.ByValArray, SizeConst = 13)] public short[] a; [MarshalAs(UnmanagedType.ByValArray, SizeConst = 33)] public short[] b; public int bits, width, height; [MarshalAs(UnmanagedType.ByValArray, SizeConst = 10)] public int[] c; }
  [StructLayout(LayoutKind.Sequential)] struct Point { public int x, y; }
  [DllImport("user32")] static extern int GetDisplayConfigBufferSizes(int which, out int routes, out int modes);
  [DllImport("user32")] static extern int QueryDisplayConfig(int which, ref int routes, [Out] Route[] all, ref int modes, [Out] RouteMode[] sizes, IntPtr topology);
  [DllImport("user32")] static extern int DisplayConfigGetDeviceInfo(ref Scaling scaling);
  [DllImport("user32")] static extern int DisplayConfigSetDeviceInfo(ref Scale scale);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettings(string device, int which, ref Mode mode);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettings(ref Mode mode, int flags);
  [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32")] static extern IntPtr MonitorFromPoint(Point point, int otherwise);
  [DllImport("user32")] static extern int GetSystemMetrics(int which);
  [DllImport("shcore")] static extern int GetDpiForMonitor(IntPtr monitor, int kind, out int x, out int y);

  static int Main(string[] args) {
    if (!Place.ThrownAway) { Console.WriteLine("This changes the screen: only on a machine that is thrown away."); return 1; }
    SetProcessDpiAwarenessContext(new IntPtr(-4));
    int width = int.Parse(args[0]), height = int.Parse(args[1]), percent = int.Parse(args[2]);
    var mode = new Mode { size = (short)Marshal.SizeOf(typeof(Mode)) };
    EnumDisplaySettings(null, -1, ref mode);
    mode.width = width;
    mode.height = height;
    mode.fields = 0x180000;
    int result = ChangeDisplaySettings(ref mode, 0), routes, modes;
    Thread.Sleep(1000);
    GetDisplayConfigBufferSizes(2, out routes, out modes);
    var all = new Route[routes];
    QueryDisplayConfig(2, ref routes, all, ref modes, new RouteMode[modes], IntPtr.Zero);
    var scaling = new Scaling { header = new Header { type = -3, size = Marshal.SizeOf(typeof(Scaling)), adapter = all[0].adapter, id = all[0].id } };
    DisplayConfigGetDeviceInfo(ref scaling);
    var scale = new Scale { header = new Header { type = -4, size = Marshal.SizeOf(typeof(Scale)), adapter = all[0].adapter, id = all[0].id }, step = scaling.min + (percent - 100) / 25 };
    result |= DisplayConfigSetDeviceInfo(ref scale);
    Thread.Sleep(1000);
    int x, y;
    GetDpiForMonitor(MonitorFromPoint(new Point(), 2), 0, out x, out y);
    Console.WriteLine("screen {0}x{1} at {2} %", GetSystemMetrics(0), GetSystemMetrics(1), x * 100 / 96);
    return result == 0 && GetSystemMetrics(0) == width && x * 100 / 96 == percent ? 0 : 1;
  }
}
