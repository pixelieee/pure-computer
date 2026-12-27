// desk.exe <seconds> <command> <arguments...>: runs a command on a desktop of its own that nobody sees, passes its
// output on and gives its exit code. What runs there cannot reach the user's screen, focus or pointer. When this
// program ends, in whatever way, the system ends everything it started.
using System;
using System.ComponentModel;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;

static class Desk {
  /// One for each run, so that the windows of runs side by side do not cover each other.
  static readonly string Name = "pure-computer-test-" + System.Diagnostics.Process.GetCurrentProcess().Id;
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Startup { public int size; public string r, desktop, title; public int x, y, w, h, cx, cy, fill, flags; public short show, r2; public IntPtr r3, input, output, error; }
  [StructLayout(LayoutKind.Sequential)] struct Started { public IntPtr process, thread; public int pid, tid; }
  [StructLayout(LayoutKind.Sequential)] struct Limits { public long a, b; public int flags; public UIntPtr c, d; public int e; public UIntPtr f; public int g, h; public ulong i1, i2, i3, i4, i5, i6; public UIntPtr j, k, l, m; }
  [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string file, StringBuilder command, IntPtr a, IntPtr b, bool inherit, int flags, IntPtr env, string folder, ref Startup startup, out Started started);
  [DllImport("kernel32")] static extern IntPtr GetStdHandle(int which);
  [DllImport("kernel32")] static extern bool SetHandleInformation(IntPtr handle, int mask, int flags);
  [DllImport("kernel32", SetLastError = true)] static extern IntPtr CreateJobObject(IntPtr security, string name);
  [DllImport("kernel32", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int kind, ref Limits limits, int size);
  [DllImport("kernel32", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
  [DllImport("kernel32")] static extern int ResumeThread(IntPtr thread);
  [DllImport("kernel32")] static extern int WaitForSingleObject(IntPtr handle, int ms);
  [DllImport("kernel32")] static extern bool GetExitCodeProcess(IntPtr process, out int code);

  static void Must(bool ok) { if (!ok) throw new Win32Exception(); }

  static int Main(string[] args) {
    Must(CreateDesktop(Name, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero) != IntPtr.Zero);
    var job = CreateJobObject(IntPtr.Zero, null);
    var limits = new Limits { flags = 0x2000 }; // End all of it when the job is closed.
    Must(job != IntPtr.Zero && SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)));
    var startup = new Startup { desktop = Name, flags = 0x100, input = GetStdHandle(-10), output = GetStdHandle(-11), error = GetStdHandle(-12) };
    startup.size = Marshal.SizeOf(startup);
    SetHandleInformation(startup.output, 1, 1);
    SetHandleInformation(startup.error, 1, 1);
    Started started;
    var command = new StringBuilder(string.Join(" ", args.Skip(1).Select(arg => "\"" + arg + "\"")));
    Must(CreateProcess(null, command, IntPtr.Zero, IntPtr.Zero, true, 0x08000004, IntPtr.Zero, null, ref startup, out started));
    Must(AssignProcessToJobObject(job, started.process));
    ResumeThread(started.thread);
    if (WaitForSingleObject(started.process, int.Parse(args[0]) * 1000) != 0) { Console.WriteLine("The time is up; everything was ended."); return 2; }
    int code;
    GetExitCodeProcess(started.process, out code);
    return code;
  }
}
