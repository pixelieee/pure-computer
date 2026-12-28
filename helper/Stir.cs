// Tells when a program has changed something and when it has come to rest, so that nobody waits longer than it takes.
// It hears that something happened, not what: that is read from the window afterwards.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
using UIA;

class Stir : IUIAutomationPropertyChangedEventHandler, IUIAutomationStructureChangedEventHandler {
  /// The notices of the pointer and of the blinking caret, which say nothing about the program.
  const int Pointer = -9, Caret = -8;
  /// A program that never rests, such as one that plays something, is read all the same after this time.
  const int Restless = 250;
  /// So long after the last action the program is no longer listened to: it costs the program a little.
  public const int IdleMs = 5000;
  /// These send notices of their own accord. Others, such as WPF, do so only for one who listens through UI Automation.
  static readonly HashSet<string> Speak = new HashSet<string> { "Win32", "WinForm", "Chrome" };

  static readonly object Gate = new object();
  static readonly Stopwatch Clock = Stopwatch.StartNew();
  static readonly Stir Handler = new Stir();
  static readonly Dictionary<IntPtr, IUIAutomationElement> Windows = new Dictionary<IntPtr, IUIAutomationElement>();
  static Notices notices;
  static int program;
  static bool stirred;
  static long last, used;

  static void Pulse() { lock (Gate) { stirred = true; last = Clock.ElapsedMilliseconds; Monitor.PulseAll(Gate); } }
  public void HandlePropertyChangedEvent(IUIAutomationElement sender, int id, object value) { Pulse(); }
  public void HandleStructureChangedEvent(IUIAutomationElement sender, StructureChangeType change, int[] id) { Pulse(); }

  /// Listens to the program of a window, instead of the one before.
  public static void Listen(IntPtr window) {
    int pid;
    used = Clock.ElapsedMilliseconds;
    Win.GetWindowThreadProcessId(window, out pid);
    if (pid != program) {
      Rest();
      program = pid;
      notices = new Notices(pid, 1, 0x7fffffff, (hook, what, from, part, child, thread, time) => { if (part != Pointer && part != Caret) Pulse(); });
    }
    if (Windows.ContainsKey(window)) return;
    Windows[window] = null;
    var root = Tree.Ui.ElementFromHandle(window);
    if (Speak.Contains(root.CurrentFrameworkId)) return;
    Windows[window] = root;
    Tree.Ui.AddPropertyChangedEventHandler(root, TreeScope.TreeScope_Subtree, null, Handler, new[] { 30005, 30010, 30045, 30070, 30079, 30086 });
    Tree.Ui.AddStructureChangedEventHandler(root, TreeScope.TreeScope_Subtree, null, Handler);
  }

  public static void RestWhenIdle() { if (Clock.ElapsedMilliseconds - used > IdleMs) Rest(); }

  /// Stops listening.
  public static void Rest() {
    if (notices == null) return;
    notices.Stop();
    notices = null;
    program = 0;
    foreach (var root in Windows.Values) if (root != null) {
      try { Tree.Ui.RemovePropertyChangedEventHandler(root, Handler); Tree.Ui.RemoveStructureChangedEventHandler(root, Handler); } catch (Exception) { } // Its window is closed.
    }
    Windows.Clear();
  }

  /// Only what is heard from now on counts for `Calm`.
  public static void Forget() { lock (Gate) stirred = false; }

  /// Waits for the next notice, at most `ms`.
  public static void Next(int ms) { lock (Gate) Monitor.Wait(Gate, ms); }

  /// Waits until something has changed, at most `within` ms, and then until nothing has for `quiet` ms.
  public static void Calm(int within, int quiet) {
    lock (Gate) {
      long start = Clock.ElapsedMilliseconds, left;
      while (!stirred && !Program.Stopped && (left = start + within - Clock.ElapsedMilliseconds) > 0) Monitor.Wait(Gate, (int)left);
      if (!stirred) return;
      long first = Clock.ElapsedMilliseconds;
      while (!Program.Stopped && (left = last + quiet - Clock.ElapsedMilliseconds) > 0 && Clock.ElapsedMilliseconds - first < Restless) Monitor.Wait(Gate, (int)left);
      stirred = false;
    }
  }
}
