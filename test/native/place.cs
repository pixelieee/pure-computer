// Where a test program runs: on the hidden desktop of the tests, on the screen of a machine that is thrown away after the
// checks, or somewhere else, where it must not do anything.
using System;
using System.Runtime.InteropServices;
using System.Text;

static class Place {
  public const string Hidden = "pure-computer-test-";
  [DllImport("user32")] static extern IntPtr GetThreadDesktop(int thread);
  [DllImport("kernel32")] static extern int GetCurrentThreadId();
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr handle, int what, StringBuilder text, int size, out int needed);

  /// GitHub sets both, the second only on its own machines.
  public static bool ThrownAway { get { return Environment.GetEnvironmentVariable("GITHUB_ACTIONS") == "true" && Environment.GetEnvironmentVariable("RUNNER_ENVIRONMENT") == "github-hosted"; } }

  /// `hidden`, `visible`, or `not ours`.
  public static string Kind() {
    int needed;
    var name = new StringBuilder(256);
    GetUserObjectInformation(GetThreadDesktop(GetCurrentThreadId()), 2, name, 512, out needed);
    return name.ToString().StartsWith(Hidden, StringComparison.Ordinal) ? "hidden" : ThrownAway ? "visible" : "not ours";
  }
}
