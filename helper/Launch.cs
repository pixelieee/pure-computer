// Starts a program and asks it to show its window without making it the active one. Most do as they are asked; the
// rest is held back by Windows, which lets no program take the foreground that a background one has started.
using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

static class Launch {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Startup { public int size; public string r, desktop, title; public int x, y, w, h, cx, cy, fill, flags; public short show, r2; public IntPtr r3, input, output, error; }
  [StructLayout(LayoutKind.Sequential)] struct Started { public IntPtr process, thread; public int pid, tid; }
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string file, StringBuilder command, IntPtr a, IntPtr b, bool inherit, int flags, IntPtr env, string folder, ref Startup startup, out Started started);
  [DllImport("kernel32")] static extern bool CloseHandle(IntPtr handle);

  /// `program` is a full path; it gets no arguments.
  public static object Start(string program) {
    if (!Path.IsPathRooted(program) || !File.Exists(program)) throw new Fail("unavailable", "There is no such program.");
    var startup = new Startup { flags = 1, show = 4 };
    startup.size = Marshal.SizeOf(startup);
    Started started;
    Program.Sending();
    if (!CreateProcess(program, new StringBuilder("\"" + program + "\""), IntPtr.Zero, IntPtr.Zero, false, 0, IntPtr.Zero, Path.GetDirectoryName(program), ref startup, out started)) {
      int error = Marshal.GetLastWin32Error();
      if (error == 740) throw new Fail("elevated", "The program asks for administrator rights.");
      throw new Fail("unavailable", "The program could not be started: " + new Win32Exception(error).Message);
    }
    CloseHandle(started.thread);
    CloseHandle(started.process);
    return true;
  }
}
