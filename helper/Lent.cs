// One step with the user's own mouse and keyboard, which they have lent for it. The window comes to the front, and
// before every single input it is asked whether the user has touched anything and whether the window is still in front.
// If not, nothing more is sent.
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading;
using UIA;

static class Lent {
  [StructLayout(LayoutKind.Sequential)] struct Gui { public int size, flags; public IntPtr active, focus, capture, menu, move, caret; public Win.Rect box; }
  /// For thread 0: of the window in front.
  [DllImport("user32")] static extern bool GetGUIThreadInfo(int thread, ref Gui info);
  [DllImport("user32")] static extern IntPtr WindowFromPoint(Win.Point point);
  [DllImport("user32")] static extern IntPtr GetAncestor(IntPtr window, int kind);

  /// How long a program may take to put the keyboard into a field, and when it is asked again: Electron can miss the first
  /// request while its window comes to the front.
  const int FocusMs = 2000, AgainMs = 250;
  /// How long a field must have had the keyboard before anything is typed: Electron can lose it again right after it got it.
  const int KeptMs = 40;
  /// How long the window stays in front after the last input at least, and at most when the program gives no sign.
  const int ArriveMs = 50, AnswerMs = 200;

  public static Act.Done Perform(IntPtr window, int program, IUIAutomationElement e, string what, string value, int settle) {
    var keys = what == "key" ? Strokes.Parse(value) : what == "set" ? Strokes.Parse("Ctrl+A") : null;
    if (what == "key" && keys == null) throw new Fail("bad_request", "There is no such key.");
    if (what != "key" && what != "set" && what != "press") throw new Fail("bad_request", "This is not done with the mouse or the keyboard.");
    if (Win.IsIconic(window)) throw new Fail("unavailable", "The window is minimised.");
    var done = new Act.Done { Method = what == "press" ? "mouse" : "keyboard" };
    using (var lookout = new Lookout()) {
      lookout.Await();
      using (var guard = new Guard(Win.GetForegroundWindow(), Strokes.Position(), program)) {
        Action<bool> look = ours => {
          if (lookout.Touched) throw new Fail("interrupted", "The user moved the mouse or typed, so it was stopped at once.");
          if (!ours) throw new Fail("interrupted", "Another window is in front, so nothing more was sent.");
          Program.Sending();
        };
        // While a field gets the keyboard nothing is typed, and Electron puts a window of its own in front for a moment.
        Action wait = () => look(Front.IsOf(program)), check = () => {
          look(Front.Is(window));
          Stir.Forget(); // What it says of the time before the input does not mean that the input has arrived.
        };
        if (lookout.Touched) throw new Fail("interrupted", "The user is using the mouse or the keyboard.");
        Program.Sending();
        bool there = Front.Is(window) || Front.Put(window, () => lookout.Touched || Program.Stopped);
        if (!there && !lookout.Touched && !Program.Stopped) throw new Fail("unavailable", "The window did not come to the front, so nothing was typed or clicked.");
        check();
        if (what == "press") Press(window, e, guard, check);
        else {
          Focus(window, e, wait);
          check();
          if (what == "set") Write(window, e, keys, value, settle, check, done);
          else Strokes.Press(keys);
        }
        Thread.Sleep(ArriveMs);
        Stir.Calm(AnswerMs, 30);
        done.NotGivenBack = !guard.GiveBack();
      }
    }
    return done;
  }

  static void Press(IntPtr window, IUIAutomationElement e, Guard guard, Action check) {
    var box = e.CurrentBoundingRectangle;
    var middle = new Win.Point { X = (box.left + box.right) / 2, Y = (box.top + box.bottom) / 2 };
    if (GetAncestor(WindowFromPoint(middle), 2) != window || !Holds(e, Tree.Ui.ElementFromPoint(new tagPOINT { x = middle.X, y = middle.Y }))) throw new Fail("unavailable", "Something else is where the element is, so nothing was clicked.");
    guard.PointerGoes(middle);
    check();
    Strokes.Go(middle);
    var now = Strokes.Position();
    if (now.X != middle.X || now.Y != middle.Y) throw new Fail("interrupted", "The pointer did not stay where it was put, so nothing was clicked.");
    check();
    Strokes.Click();
  }

  static void Focus(IntPtr window, IUIAutomationElement e, Action wait) {
    for (int i = 0; i < FocusMs / AgainMs; i++) {
      wait();
      if (i > 0 && Win.GetForegroundWindow() != window) Front.Ask(window); // The other one of Electron was left in front, which takes no keys.
      else e.SetFocus();
      var kept = new Stopwatch();
      for (var watch = Stopwatch.StartNew(); watch.ElapsedMilliseconds < AgainMs; Thread.Sleep(5)) {
        if (!HasKeyboard(window, e)) kept.Reset();
        else if (kept.ElapsedMilliseconds >= KeptMs) return;
        else kept.Start();
        wait();
      }
    }
    throw new Fail("unavailable", "The element does not take the keyboard, so nothing was typed.");
  }

  /// Whether letters go to an element now. A program can name it as the one with the keyboard a moment before its window has
  /// the keyboard, and what is typed then is lost.
  static bool HasKeyboard(IntPtr window, IUIAutomationElement e) {
    var now = new Gui { size = Marshal.SizeOf(typeof(Gui)) };
    return Win.GetForegroundWindow() == window && GetGUIThreadInfo(0, ref now) && now.focus != IntPtr.Zero && Holds(e, Tree.Ui.GetFocusedElement());
  }

  /// Whether an element is `outer` or in it.
  static bool Holds(IUIAutomationElement outer, IUIAutomationElement inner) {
    for (int i = 0; inner != null && i < 64; i++, inner = Tree.Ui.RawViewWalker.GetParentElement(inner)) if (Tree.Ui.CompareElements(outer, inner) != 0) return true;
    return false;
  }

  /// Replaces the text of a field, letter by letter.
  static void Write(IntPtr window, IUIAutomationElement e, int[] all, string text, int settle, Action check, Act.Done done) {
    var field = e.GetCurrentPattern(10002) as IUIAutomationValuePattern;
    if (field != null) done.Before = Tree.Value(field.CurrentValue);
    Strokes.Press(all);
    if (text == "") { check(); Strokes.Press(Strokes.Parse("Delete")); }
    for (int i = 0, length; i < text.Length; i += length) {
      length = char.IsSurrogatePair(text, i) ? 2 : 1;
      // A program can move the keyboard by itself, such as to a field for a password.
      bool here = HasKeyboard(window, e);
      check(); // Before the reason: another window in front has the keyboard too.
      if (!here) throw new Fail("interrupted", "The program moved the keyboard elsewhere, so the rest was not typed.");
      Strokes.Type(text.Substring(i, length));
    }
    if (field == null) return;
    for (var watch = Stopwatch.StartNew(); ; Stir.Next(15)) {
      done.After = Tree.Value(field.CurrentValue);
      done.Reached = Act.Same(done.After, text);
      if (done.Reached || watch.ElapsedMilliseconds >= settle || Program.Stopped) return;
    }
  }
}
