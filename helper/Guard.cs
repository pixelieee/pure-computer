// Gives back what the user lent: the window that was in front, and the pointer. It is a process of its own that waits
// for the end of the one that borrowed them, so it does so also when that one dies in the middle.
using System;
using System.Diagnostics;
using System.Globalization;

sealed class Guard : IDisposable {
  const string Over = "over";
  readonly Process process;
  bool over;

  /// `program` is the process whose window will be in front meanwhile.
  public Guard(IntPtr former, Win.Point pointer, int program) {
    var arguments = string.Format(CultureInfo.InvariantCulture, "guard {0} {1} {2} {3}", former.ToInt64(), pointer.X, pointer.Y, program);
    process = Process.Start(new ProcessStartInfo(typeof(Guard).Assembly.Location, arguments) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardInput = true, RedirectStandardOutput = true });
    if (process.StandardOutput.ReadLine() != "ready") throw new Fail("internal", "The process that gives everything back did not start.");
  }

  /// Must be said before the pointer goes there.
  public void PointerGoes(Win.Point to) {
    process.StandardInput.WriteLine(string.Format(CultureInfo.InvariantCulture, "{0} {1}", to.X, to.Y));
    process.StandardInput.Flush();
    if (process.StandardOutput.ReadLine() != "ready") throw new Fail("internal", "The process that gives everything back has ended.");
  }

  /// Has everything given back. False when Windows did not let the former window come to the front again.
  public bool GiveBack() {
    if (!over) { over = true; process.StandardInput.WriteLine(Over); process.StandardInput.Close(); }
    return process.WaitForExit(3000) && process.ExitCode == 0;
  }

  public void Dispose() { GiveBack(); process.Dispose(); }

  /// The life of that process.
  public static int Wait(string[] args) {
    var numbers = Array.ConvertAll(args, text => long.Parse(text, CultureInfo.InvariantCulture));
    var former = new IntPtr(numbers[0]);
    Win.Point pointer = new Win.Point { X = (int)numbers[1], Y = (int)numbers[2] }, last = pointer;
    Console.WriteLine("ready");
    string line;
    for (; (line = Console.In.ReadLine()) != null && line != Over; Console.WriteLine("ready")) {
      var at = line.Split(' ');
      last = new Win.Point { X = int.Parse(at[0], CultureInfo.InvariantCulture), Y = int.Parse(at[1], CultureInfo.InvariantCulture) };
    }
    if (line == null) Strokes.LetGo(); // It died, perhaps between a key's way down and its way up.
    // Where the user has moved it since, it is theirs already. The same holds for a window that they went to.
    var now = Strokes.Position();
    if (now.X == last.X && now.Y == last.Y && (last.X != pointer.X || last.Y != pointer.Y)) Strokes.Go(pointer);
    int owner;
    var front = Win.GetForegroundWindow();
    Win.GetWindowThreadProcessId(front, out owner);
    if (front == former || !Win.IsWindow(former) || front != IntPtr.Zero && owner != numbers[3]) return 0;
    return Front.Put(former, () => false) ? 0 : 1;
  }
}
