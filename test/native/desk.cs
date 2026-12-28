// desk.exe hidden|visible <seconds> <command> <arguments...>: runs a command on a desktop of its own that nobody sees, passes its
// output on and gives its exit code. What runs there cannot reach the user's screen, focus or pointer. When this
// program ends, in whatever way, the system ends everything it started. Where this program has administrator rights, as
// on the machines of the checks, the command does not get them: pure-computer refuses programs that have them.
// With `visible` it runs on the desktop that people see. That is for a machine that is thrown away, and refused elsewhere.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;

static class Desk {
  /// One for each run, so that the windows of runs side by side do not cover each other.
  static readonly string Name = Place.Hidden + System.Diagnostics.Process.GetCurrentProcess().Id;
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Startup { public int size; public string r, desktop, title; public int x, y, w, h, cx, cy, fill, flags; public short show, r2; public IntPtr r3, input, output, error; }
  [StructLayout(LayoutKind.Sequential)] struct Started { public IntPtr process, thread; public int pid, tid; }
  [StructLayout(LayoutKind.Sequential)] struct Limits { public long a, b; public int flags; public UIntPtr c, d; public int e; public UIntPtr f; public int g, h; public ulong i1, i2, i3, i4, i5, i6; public UIntPtr j, k, l, m; }
  [StructLayout(LayoutKind.Sequential)] struct Label { public IntPtr sid; public int attributes; }
  [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
  [DllImport("advapi32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(string text, int revision, out IntPtr descriptor, IntPtr size);
  [DllImport("advapi32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool ConvertStringSidToSid(string text, out IntPtr sid);
  [DllImport("advapi32", SetLastError = true)] static extern bool CreateRestrictedToken(IntPtr token, int flags, int disabled, IntPtr a, int deleted, IntPtr b, int restricting, IntPtr c, out IntPtr made);
  [DllImport("advapi32", SetLastError = true)] static extern bool SetTokenInformation(IntPtr token, int kind, ref Label value, int size);
  [DllImport("advapi32", SetLastError = true)] static extern bool SetTokenInformation(IntPtr token, int kind, ref IntPtr value, int size);
  [DllImport("advapi32", SetLastError = true)] static extern bool GetSecurityDescriptorDacl(IntPtr descriptor, out bool there, out IntPtr list, out bool byDefault);
  [DllImport("advapi32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcessAsUser(IntPtr token, string file, StringBuilder command, IntPtr a, IntPtr b, bool inherit, int flags, IntPtr env, string folder, ref Startup startup, out Started started);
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
    var user = WindowsIdentity.GetCurrent(TokenAccessLevels.MaximumAllowed);
    int ms = int.Parse(args[1]) * 1000;
    if (args[0] != "hidden" && !Place.ThrownAway) { Console.WriteLine("The visible desktop is used only on a machine that is thrown away."); return 1; }
    // Without the rights of an administrator from here on: a desktop that was made with them is closed to who has none.
    if (new WindowsPrincipal(user).IsInRole(WindowsBuiltInRole.Administrator))
      return Run(Lowered(user), null, new[] { System.Diagnostics.Process.GetCurrentProcess().MainModule.FileName }.Concat(args), ms + 5000);
    if (args[0] != "hidden") return Run(user.Token, null, args.Skip(2), ms);
    Must(CreateDesktop(Name, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero) != IntPtr.Zero);
    return Run(user.Token, Name, args.Skip(2), ms);
  }

  static IntPtr Lowered(WindowsIdentity user) {
    IntPtr made, descriptor, list;
    bool there, byDefault;
    Must(CreateRestrictedToken(user.Token, 4, 0, IntPtr.Zero, 0, IntPtr.Zero, 0, IntPtr.Zero, out made));
    var medium = new Label { attributes = 0x20 };
    Must(ConvertStringSidToSid("S-1-16-8192", out medium.sid));
    Must(SetTokenInformation(made, 25, ref medium, Marshal.SizeOf(medium)));
    // Who may open what it makes. That was administrators only, so it could not have opened its own things.
    Must(ConvertStringSecurityDescriptorToSecurityDescriptor("D:(A;;GA;;;" + user.User + ")(A;;GA;;;SY)", 1, out descriptor, IntPtr.Zero));
    Must(GetSecurityDescriptorDacl(descriptor, out there, out list, out byDefault));
    Must(SetTokenInformation(made, 6, ref list, IntPtr.Size));
    return made;
  }

  static int Run(IntPtr token, string desktop, IEnumerable<string> words, int ms) {
    var job = CreateJobObject(IntPtr.Zero, null);
    var limits = new Limits { flags = 0x2000 }; // End all of it when the job is closed.
    Must(job != IntPtr.Zero && SetInformationJobObject(job, 9, ref limits, Marshal.SizeOf(limits)));
    var startup = new Startup { desktop = desktop, flags = 0x100, input = GetStdHandle(-10), output = GetStdHandle(-11), error = GetStdHandle(-12) };
    startup.size = Marshal.SizeOf(startup);
    SetHandleInformation(startup.output, 1, 1);
    SetHandleInformation(startup.error, 1, 1);
    Started started;
    var command = new StringBuilder(string.Join(" ", words.Select(word => "\"" + word + "\"")));
    Must(CreateProcessAsUser(token, null, command, IntPtr.Zero, IntPtr.Zero, true, 0x08000004, IntPtr.Zero, null, ref startup, out started));
    Must(AssignProcessToJobObject(job, started.process));
    ResumeThread(started.thread);
    if (WaitForSingleObject(started.process, ms) != 0) { Console.WriteLine("The time is up; everything was ended."); return 2; }
    int code;
    GetExitCodeProcess(started.process, out code);
    if (code < 0) Console.WriteLine("The command could not run: 0x" + code.ToString("X8"));
    return code;
  }
}
