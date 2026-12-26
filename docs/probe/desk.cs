// desk.exe <command line...> : runs a command on a hidden desktop of its own, waits for it, then drops the desktop.
// Nothing started this way can reach the user's screen, focus or pointer. Used for trying things out first.
using System; using System.Runtime.InteropServices; using System.Text;
class D {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] struct SI { public int cb; public string r, desk, title; public int x,y,w,h,cx,cy,fa,fl; public short sw, r2; public IntPtr r3, i, o, e; }
  [StructLayout(LayoutKind.Sequential)] struct PI { public IntPtr p, t; public int pid, tid; }
  [DllImport("user32", CharSet=CharSet.Unicode, SetLastError=true)] static extern IntPtr CreateDesktop(string n, IntPtr d, IntPtr m, int f, uint a, IntPtr s);
  [DllImport("kernel32", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcess(string a, StringBuilder c, IntPtr s, IntPtr t, bool ih, int f, IntPtr e, string d, ref SI si, out PI pi);
  [DllImport("kernel32")] static extern int WaitForSingleObject(IntPtr h, int ms);
  static int Main(string[] a) {
    var h = CreateDesktop("cuprobe", IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero); if (h == IntPtr.Zero) { Console.WriteLine("no desktop " + Marshal.GetLastWin32Error()); return 1; }
    var si = new SI(); si.cb = Marshal.SizeOf(si); si.desk = "cuprobe"; PI pi;
    if (!CreateProcess(null, new StringBuilder(string.Join(" ", a)), IntPtr.Zero, IntPtr.Zero, false, 0x08000000, IntPtr.Zero, null, ref si, out pi)) { Console.WriteLine("start failed " + Marshal.GetLastWin32Error()); return 1; }
    return WaitForSingleObject(pi.p, 1000*60*30) == 0 ? 0 : 2;
  }
}
