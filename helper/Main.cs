// The native helper: reads one JSON request per line on stdin, answers with one JSON line on stdout.
//   request   {"id":1,"op":"tree",...}
//   answer    {"id":1,"ok":true,"result":{...}}  or  {"id":1,"ok":false,"error":{"code":"gone","message":"...","sent":false}}
//   event     {"id":1,"event":"sending"}   written right before the first thing that can change the program
//   stop      {"op":"stop","id":7}         nothing is sent for the requests up to 7 any more; it gets no answer
// It decides nothing about permission; src/ does that. It activates a window and sends input only in `Lent`, for a step
// that asks for it, and in `Front`. Started with the word `guard` it is the process that gives back what was lent.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

/// An expected failure. `Sent` says whether anything had reached the program by then.
class Fail : Exception {
  public readonly string Code;
  public Fail(string code, string message) : base(message) { Code = code; }
}

static class Program {
  const int Protocol = 4;
  const int TimedOut = unchecked((int)0x80131505); // How UI Automation says that a program did not answer.
  static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 };
  static readonly StreamWriter Out = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true, NewLine = "\n" };
  static readonly Queue<string> Lines = new Queue<string>();
  static object current;
  static bool sent;
  static volatile int stopped;

  static void Write(Dictionary<string, object> message) { lock (Out) Out.WriteLine(Json.Serialize(message)); }

  /// The request that is being worked on was stopped.
  public static bool Stopped { get { return current is int && (int)current <= stopped; } }

  /// Says that the next call can change the program. The caller of the helper counts on this order, and on this being
  /// asked before every such call: here a request ends that was stopped.
  public static void Sending() {
    if (Stopped) throw new Fail("stopped", "It was stopped.");
    if (sent) return;
    sent = true;
    Write(new Dictionary<string, object> { { "id", current }, { "event", "sending" } });
  }

  [MTAThread]
  static int Main(string[] args) {
    Win.SetProcessDpiAwarenessContext(new IntPtr(-4));
    if (args.Length == 5 && args[0] == "guard") return Guard.Wait(args.Skip(1).ToArray());
    var worker = new Thread(Work) { IsBackground = true };
    worker.SetApartmentState(ApartmentState.MTA);
    worker.Start();
    // Reading on its own thread: a stop counts at once, and when the parent goes away the helper ends, even in the
    // middle of a stuck call.
    using (var input = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false))) {
      string line;
      while ((line = input.ReadLine()) != null) {
        if (Stops(line)) continue;
        lock (Lines) { Lines.Enqueue(line); Monitor.Pulse(Lines); }
      }
    }
    Environment.Exit(0);
    return 0;
  }

  /// The next request, or null when none comes in time.
  static string Next(int ms) {
    lock (Lines) {
      while (Lines.Count == 0) if (!Monitor.Wait(Lines, ms)) return null;
      return Lines.Dequeue();
    }
  }

  static bool Stops(string line) {
    if (!line.StartsWith("{\"op\":\"stop\"", StringComparison.Ordinal)) return false;
    stopped = Number(new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(line), "id", 0);
    return true;
  }

  static void Work() {
    for (;;) {
      string line;
      line = Next(Stir.IdleMs);
      if (line == null) { Stir.Rest(); line = Next(Timeout.Infinite); } else Stir.RestWhenIdle();
      if (line.Trim().Length == 0) continue;
      current = null;
      sent = false;
      try {
        var request = Json.Deserialize<Dictionary<string, object>>(line);
        current = Get(request, "id");
        Write(new Dictionary<string, object> { { "id", current }, { "ok", true }, { "result", Handle(request) } });
      } catch (Exception error) {
        var fail = error as Fail ?? (error.HResult == TimedOut ? new Fail("busy", "The program did not answer in time.") : null);
        Write(new Dictionary<string, object> { { "id", current }, { "ok", false }, { "error", new Dictionary<string, object> {
          { "code", fail != null ? fail.Code : "internal" }, { "message", (fail ?? error).Message.Replace("\r\n", " ") }, { "sent", sent } } } });
      }
    }
  }

  static object Handle(Dictionary<string, object> request) {
    switch (Text(request, "op")) {
      case "hello": return new Dictionary<string, object> { { "protocol", Protocol }, { "platform", "windows" } };
      case "windows": return Win.List();
      case "tree": return Tree.Read(Win.Find(request));
      case "start": return Launch.Start(Text(request, "program"));
      case "show": return Front.Show(Win.Find(request));
      case "act": return Act.Run(Win.Find(request), request);
      case "calm": Stir.Calm(Number(request, "within", 0), Number(request, "quiet", 0)); return true;
      case "watch": return Watch.Start(Win.Find(request));
      case "taught": return new Dictionary<string, object> { { "signals", Watch.Take() } };
      case "picture": return Picture.Take(Win.Find(request), Get(request, "part") as Dictionary<string, object>, Number(request, "maxSide", 0), Flag(request, "small"), Text(request, "since"));
      default: throw new Fail("bad_request", "unknown op");
    }
  }

  public static object Get(Dictionary<string, object> from, string key) { object value; return from.TryGetValue(key, out value) ? value : null; }
  public static string Text(Dictionary<string, object> from, string key) { return Get(from, key) as string ?? ""; }
  public static bool Flag(Dictionary<string, object> from, string key) { var value = Get(from, key); return value is bool && (bool)value; }
  public static int Number(Dictionary<string, object> from, string key, int otherwise) { var value = Get(from, key); return value is int ? (int)value : otherwise; }
}
