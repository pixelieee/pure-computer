// While the user shows a routine: tells which elements of one program they use. It hears the accessibility events of
// that program's windows and nothing else, no key and no pointer, and passes on where something happened, never what
// was typed. Classic controls tell UI Automation too little about a click, so their own notices are heard as well.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;
using UIA;

class Watch : IUIAutomationEventHandler, IUIAutomationPropertyChangedEventHandler {
  delegate void Notice(IntPtr hook, int what, IntPtr window, int part, int child, int thread, int time);
  [StructLayout(LayoutKind.Sequential)] struct Message { public IntPtr window; public int id; public IntPtr w, l; public int time, x, y; }
  [StructLayout(LayoutKind.Sequential)] struct Gui { public int size, flags; public IntPtr active, focus, capture, menu, move, caret; public int l, t, r, b; }
  [DllImport("user32")] static extern IntPtr SetWinEventHook(int first, int last, IntPtr module, Notice notice, int pid, int thread, int flags);
  [DllImport("user32")] static extern int GetMessage(out Message message, IntPtr window, int first, int last);
  [DllImport("user32")] static extern bool GetGUIThreadInfo(int thread, ref Gui gui);
  [DllImport("user32")] static extern bool IsChild(IntPtr parent, IntPtr window);

  const int CaptureStart = 0x8, CaptureEnd = 0x9, Selection = 0x8006, SelectionWithin = 0x8009, State = 0x800A, Value = 0x800E, Invoked = 0x8013, Menus = -3;

  /// Something the user did: with the control or the element that it happened in, or the number of a menu entry.
  class Signal { public string Kind; public IntPtr Control; public string Key; public int Entry; }

  static readonly List<Signal> Heard = new List<Signal>();
  static readonly HashSet<IntPtr> Watched = new HashSet<IntPtr>();
  static readonly Notice OnNotice = Hear; // Kept, because Windows holds only a pointer to it.
  static readonly Watch Handler = new Watch();
  static int program;
  static IntPtr held; // The classic button that the pointer or a key holds down, and when it last changed its look.
  static int changed;

  static void Add(Signal signal) { lock (Heard) Heard.Add(signal); }

  /// Begins to listen to a window. The first one decides on the program; windows of another are refused.
  public static object Start(IntPtr window) {
    int pid;
    Win.GetWindowThreadProcessId(window, out pid);
    if (program == 0) {
      program = pid;
      var ready = new ManualResetEvent(false);
      new Thread(() => {
        SetWinEventHook(CaptureStart, Invoked, IntPtr.Zero, OnNotice, pid, 0, 0);
        ready.Set();
        Message message;
        while (GetMessage(out message, IntPtr.Zero, 0, 0) > 0) { }
      }) { IsBackground = true }.Start();
      ready.WaitOne();
    }
    if (pid != program) throw new Fail("bad_request", "Only one program can be watched.");
    if (!Watched.Add(window)) return true;
    var root = Tree.Ui.ElementFromHandle(window);
    Tree.Ui.AddAutomationEventHandler(20009, root, TreeScope.TreeScope_Subtree, null, Handler);
    Tree.Ui.AddAutomationEventHandler(20012, root, TreeScope.TreeScope_Subtree, null, Handler);
    Tree.Ui.AddPropertyChangedEventHandler(root, TreeScope.TreeScope_Subtree, null, Handler, new[] { 30045, 30070, 30079, 30086 });
    return true;
  }

  static void Hear(IntPtr hook, int what, IntPtr window, int part, int child, int thread, int time) {
    if (what == Invoked) { if (part == Menus && child != 0) Add(new Signal { Kind = "press", Entry = child }); return; }
    if (what == CaptureStart) { held = window; changed = 0; return; }
    if (what == State && window == held) changed = time;
    if (what == CaptureEnd) {
      // A button that is let go changes its look in the same moment. One that the pointer had left did so before.
      bool button = Act.IsClassic(window, "Button");
      if (!button || window == held && changed != 0 && time - changed < 50) Add(new Signal { Kind = button ? "press" : "state", Control = window });
      held = IntPtr.Zero;
    } else if ((what >= Selection && what <= SelectionWithin || what == State || what == Value) && HasFocus(window, thread)) Add(new Signal { Kind = what == Value ? "text" : "state", Control = window });
  }

  /// Programs change their own controls all the time; what the user does happens where the keyboard focus is.
  static bool HasFocus(IntPtr window, int thread) {
    var gui = new Gui { size = Marshal.SizeOf(typeof(Gui)) };
    return GetGUIThreadInfo(thread, ref gui) && gui.focus != IntPtr.Zero && (gui.focus == window || IsChild(window, gui.focus));
  }

  void Hear(IUIAutomationElement element, string kind) {
    try {
      if (kind == "press" || element.CurrentHasKeyboardFocus != 0) Add(new Signal { Kind = kind, Key = Tree.Key(element.GetRuntimeId()) });
    } catch (COMException) { } // It is gone already.
  }
  public void HandleAutomationEvent(IUIAutomationElement sender, int id) { Hear(sender, id == 20009 ? "press" : "state"); }
  public void HandlePropertyChangedEvent(IUIAutomationElement sender, int id, object value) { Hear(sender, id == 30045 ? "text" : "state"); }

  /// What was heard since the last call, in order. An element that nobody can name any more has the number 0.
  public static object Take() {
    Signal[] heard;
    lock (Heard) { heard = Heard.ToArray(); Heard.Clear(); }
    var signals = new List<object>();
    bool read = false;
    foreach (var signal in heard) {
      Func<Tree.Known, bool> meant = known =>
        signal.Entry != 0 ? known.Entry != null && known.Entry.Id == signal.Entry : signal.Key != null ? known.Key == signal.Key : known.Control == signal.Control;
      int number = Tree.Number(meant);
      if (number == 0 && !read) {
        // New since the windows were read last.
        foreach (var window in Watched) if (Win.IsWindow(window)) Tree.Read(window);
        read = true;
        number = Tree.Number(meant);
      }
      signals.Add(new Dictionary<string, object> { { "kind", signal.Kind }, { "n", number } });
    }
    return signals;
  }
}
