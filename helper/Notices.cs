// Hears the accessibility notices of one program, on a thread of its own. Windows calls back here, not in the program.
using System;
using System.Runtime.InteropServices;
using System.Threading;

class Notices {
  public delegate void Notice(IntPtr hook, int what, IntPtr window, int part, int child, int thread, int time);
  [StructLayout(LayoutKind.Sequential)] struct Message { public IntPtr window; public int id; public IntPtr w, l; public int time, x, y; }
  [DllImport("user32")] static extern IntPtr SetWinEventHook(int first, int last, IntPtr module, Notice notice, int pid, int thread, int flags);
  [DllImport("user32")] static extern bool UnhookWinEvent(IntPtr hook);
  [DllImport("user32")] static extern int GetMessage(out Message message, IntPtr window, int first, int last);
  [DllImport("user32")] static extern bool PostThreadMessage(int thread, int message, IntPtr w, IntPtr l);
  [DllImport("kernel32")] static extern int GetCurrentThreadId();

  readonly Notice notice; // Kept, because Windows holds only a pointer to it.
  int thread;

  /// Listens to the notices from `first` to `last` until `Stop`.
  public Notices(int pid, int first, int last, Notice notice) {
    this.notice = notice;
    var ready = new ManualResetEvent(false);
    new Thread(() => {
      thread = GetCurrentThreadId();
      var hook = SetWinEventHook(first, last, IntPtr.Zero, this.notice, pid, 0, 0);
      ready.Set();
      Message message;
      while (GetMessage(out message, IntPtr.Zero, 0, 0) > 0) { }
      UnhookWinEvent(hook);
    }) { IsBackground = true }.Start();
    ready.WaitOne();
  }

  public void Stop() { PostThreadMessage(thread, 0x12, IntPtr.Zero, IntPtr.Zero); }
}
