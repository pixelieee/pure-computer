// One action on one element, without the pointer, the keyboard focus or the foreground; `Lent` does those that need them.
// Every check comes before Program.Sending(); after it the caller has to assume that the program was changed.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using UIA;

static class Act {
  [DllImport("user32", EntryPoint = "PostMessageW")] static extern bool PostMessage(IntPtr window, int message, IntPtr w, IntPtr l);
  [DllImport("user32", EntryPoint = "SendMessageTimeoutW", CharSet = CharSet.Unicode)] static extern IntPtr SendText(IntPtr window, int message, IntPtr w, string l, int flags, int ms, out IntPtr result);
  [DllImport("user32", EntryPoint = "SendMessageTimeoutW")] static extern IntPtr SendNumber(IntPtr window, int message, IntPtr w, IntPtr l, int flags, int ms, out IntPtr result);
  [DllImport("user32")] static extern bool IsWindowEnabled(IntPtr window);
  [DllImport("user32")] static extern int MapVirtualKey(int key, int kind);
  [DllImport("user32")] static extern IntPtr GetParent(IntPtr window);
  [DllImport("user32")] static extern int GetDlgCtrlID(IntPtr window);

  /// How long an action may block before we stop waiting for it: a button that opens a dialog can block until it is closed.
  const int CallMs = 1500;
  static readonly string[] Typing = { "Edit", "RichEdit", "ListBox", "ComboBox", "SysListView32", "SysTreeView32" };
  // Plain keys only. A posted Ctrl or Shift does not count as held, and Tab moves the focus.
  static readonly Dictionary<string, int> Keys = new Dictionary<string, int> {
    { "Enter", 13 }, { "Escape", 27 }, { "PageUp", 33 }, { "PageDown", 34 }, { "End", 35 }, { "Home", 36 }, { "Left", 37 }, { "Up", 38 }, { "Right", 39 }, { "Down", 40 }, { "Backspace", 8 }, { "Delete", 46 } };

  /// Frameworks put the name of the classic control into one of their own, such as WindowsForms10.COMBOBOX.app.0.
  public static bool IsClassic(IntPtr control, string name) {
    foreach (var part in Win.Class(control).Split('.')) if (part.StartsWith(name, StringComparison.OrdinalIgnoreCase)) return true;
    return false;
  }
  public static bool TakesKeys(IntPtr control) {
    foreach (var name in Typing) if (IsClassic(control, name)) return true;
    return false;
  }

  /// Opening one of these draws a list over whatever the user is looking at.
  public static bool OpensDropDown(string role, bool expands) { return role == "combo" || expands && (role == "menuitem" || role == "splitbutton"); }

  static bool InCombo(IUIAutomationElement e) { var parent = Tree.Ui.ControlViewWalker.GetParentElement(e); return parent != null && parent.CurrentControlType == 50003; }

  static T Pattern<T>(IUIAutomationElement e, int id) where T : class {
    var pattern = e.GetCurrentPattern(id) as T;
    if (pattern == null) throw new Fail("unavailable", "The program does not offer this action on the element.");
    return pattern;
  }

  public class Done { public string Method, Before, After; public bool Reached, Already, Unheard, NotGivenBack; }

  public static object Run(IntPtr window, Dictionary<string, object> request) {
    var known = Tree.Find(window, Program.Number(request, "node", -1));
    var e = known.Element;
    var expect = Program.Get(request, "expect") as Dictionary<string, object>;
    string role = "menuitem", name;
    try { if (e != null) role = Tree.Role(e.CurrentControlType); name = e != null ? e.CurrentName ?? "" : known.Entry.Name; } catch (COMException) { throw new Fail("gone", "The element is no longer in the window."); }
    if (expect == null || role != Program.Text(expect, "role") || Cut(name) != Program.Text(expect, "name")) throw new Fail("changed", "The element is not what it was.");
    if (e != null && e.CurrentIsPassword != 0) throw new Fail("password", "This is a password field.");
    if (!IsWindowEnabled(window)) throw new Fail("disabled", "Another window of the program waits for an answer first.");
    if (e != null && e.CurrentIsEnabled == 0) throw new Fail("disabled", "The element is disabled.");

    int settle = Program.Number(request, "settle", 500), target, front;
    Win.GetWindowThreadProcessId(window, out target);
    Win.GetWindowThreadProcessId(Win.GetForegroundWindow(), out front);
    var watch = Stopwatch.StartNew();
    string what = Program.Text(request, "do");
    bool lent = Program.Flag(request, "foreground");
    if (e == null && lent) throw new Fail("unavailable", "An entry of a closed menu can only be pressed in the background.");
    if (e == null && what != "press") throw new Fail("unavailable", "A menu entry can only be pressed.");
    Stir.Listen(window);
    Stir.Forget();
    Done done;
    if (e == null) { Menu.Choose(window, known.Entry); done = new Done { Method = "control message" }; }
    else if (lent) done = Lent.Perform(window, target, e, what, Program.Text(request, "value"), settle);
    else done = Perform(window, e, role, what, Program.Text(request, "value"), settle);
    int now;
    Win.GetWindowThreadProcessId(Win.GetForegroundWindow(), out now);
    var result = new Dictionary<string, object> { { "method", done.Method }, { "reached", done.Reached }, { "already", done.Already }, { "unheard", done.Unheard }, { "notGivenBack", done.NotGivenBack }, { "cameToFront", now == target && front != target }, { "ms", watch.ElapsedMilliseconds } };
    if (done.Before != null) result["before"] = done.Before;
    if (done.After != null) result["after"] = done.After;
    return result;
  }

  static string Cut(string text) { return text.Length > 2000 ? text.Substring(0, 2000) : text; }

  static Done Perform(IntPtr window, IUIAutomationElement e, string role, string what, string value, int settle) {
    bool expands = e.GetCurrentPattern(10005) != null;
    switch (what) {
      case "press": {
        if (OpensDropDown(role, expands) || role == "button" && InCombo(e)) throw new Fail("dropdown", "Pressing this opens a list over the user's windows.");
        var invoke = Pattern<IUIAutomationInvokePattern>(e, 10000);
        var control = e.CurrentNativeWindowHandle;
        if (role == "button" && control != IntPtr.Zero && control != window && IsClassic(control, "Button")) {
          // The notice that a press sends to the program. Through accessibility the call would last as long as a dialog
          // that the button opens, and the whole program could not be read until then.
          Program.Sending();
          if (!PostMessage(GetParent(control), 0x111, (IntPtr)(GetDlgCtrlID(control) & 0xffff), control)) throw new Fail("internal", "The press could not be sent.");
          return new Done { Method = "control message" };
        }
        Send(() => invoke.Invoke());
        return new Done { Method = "accessibility" };
      }
      case "set": {
        var field = Pattern<IUIAutomationValuePattern>(e, 10002);
        if (field.CurrentIsReadOnly != 0) throw new Fail("unavailable", "The field is read-only.");
        bool web = role == "field" && Win.PausesWhenHidden(window);
        if (web && Tree.IsRich(e)) throw new Fail("unavailable", "In this rich text box the text would show, but the program would not learn of it.");
        var control = e.CurrentNativeWindowHandle;
        bool classic = control != IntPtr.Zero && (IsClassic(control, "Edit") || IsClassic(control, "RichEdit"));
        var written = Change(() => { if (classic) Write(control, value); else field.SetValue(value); }, () => Tree.Value(field.CurrentValue), now => Same(now, value), settle, classic ? "control message" : "accessibility");
        if (web && value != "" && Tree.IsRich(e)) { written.Unheard = true; written.Reached = false; }
        return written;
      }
      case "check": {
        var toggle = Pattern<IUIAutomationTogglePattern>(e, 10015);
        Func<string> read = () => { var s = toggle.CurrentToggleState; return s == ToggleState.ToggleState_On ? "on" : s == ToggleState.ToggleState_Off ? "off" : "mixed"; };
        if (read() == value) return new Done { Method = "none", Before = value, After = value, Reached = true, Already = true };
        var control = e.CurrentNativeWindowHandle;
        // The message that such a box has for this. Accessibility would wait, as above, for a dialog that the box opens.
        if (control != IntPtr.Zero && control != window && IsClassic(control, "Button")) return Change(() => PostMessage(control, 0xF5, IntPtr.Zero, IntPtr.Zero), read, now => now == value, settle, "control message");
        var done = Change(() => toggle.Toggle(), read, now => now == value, settle);
        // A box with three states can need a second step. Only after the first one was seen: a blind second step could undo it.
        if (!done.Reached && done.After != done.Before) { var second = Change(() => toggle.Toggle(), read, now => now == value, settle); second.Before = done.Before; return second; }
        return done;
      }
      case "select": return role == "combo" ? Choose(e, value, settle) : Select(e, settle);
      case "expand":
      case "collapse": {
        if (OpensDropDown(role, expands)) throw new Fail("dropdown", "Opening this shows a list over the user's windows.");
        var item = Pattern<IUIAutomationExpandCollapsePattern>(e, 10005);
        string wanted = what == "expand" ? "open" : "closed";
        Func<string> read = () => item.CurrentExpandCollapseState == ExpandCollapseState.ExpandCollapseState_Collapsed ? "closed" : "open";
        if (read() == wanted) return new Done { Method = "none", Before = wanted, After = wanted, Reached = true, Already = true };
        return Change(() => { if (wanted == "open") item.Expand(); else item.Collapse(); }, read, now => now == wanted, settle);
      }
      case "scroll": {
        bool across = value == "left" || value == "right";
        var area = Pattern<IUIAutomationScrollPattern>(e, 10004);
        if ((across ? area.CurrentHorizontallyScrollable : area.CurrentVerticallyScrollable) == 0) throw new Fail("unavailable", "The area does not scroll that way.");
        var step = value == "up" || value == "left" ? ScrollAmount.ScrollAmount_LargeDecrement : ScrollAmount.ScrollAmount_LargeIncrement;
        Func<string> read = () => (across ? area.CurrentHorizontalScrollPercent : area.CurrentVerticalScrollPercent).ToString("0.#", System.Globalization.CultureInfo.InvariantCulture) + "%";
        string start = read();
        return Change(() => area.Scroll(across ? step : ScrollAmount.ScrollAmount_NoAmount, across ? ScrollAmount.ScrollAmount_NoAmount : step), read, now => now != start, settle);
      }
      case "show": {
        var shown = Pattern<IUIAutomationScrollItemPattern>(e, 10017);
        return Change(() => shown.ScrollIntoView(), () => e.CurrentIsOffscreen != 0 ? "out of view" : "in view", now => now == "in view", settle);
      }
      case "key": {
        int key;
        if (!Keys.TryGetValue(value, out key)) throw new Fail("bad_request", "This key cannot be sent.");
        var control = e.CurrentNativeWindowHandle;
        if (control == IntPtr.Zero || control == window || !TakesKeys(control)) throw new Fail("unavailable", "Keys reach only classic controls in the background.");
        bool extended = key >= 33 && key <= 46;
        long scan = 1 | ((long)MapVirtualKey(key, 0) << 16) | (extended ? 1L << 24 : 0);
        Program.Sending();
        if (!PostMessage(control, 0x100, (IntPtr)key, (IntPtr)scan) || !PostMessage(control, 0x101, (IntPtr)key, (IntPtr)(scan | 0xC0000000L))) throw new Fail("internal", "The key could not be sent.");
        return new Done { Method = "control message" };
      }
      default: throw new Fail("bad_request", "unknown action");
    }
  }

  /// Replaces the text the way that typing does. Accessibility would put a new text in, which the control takes for one
  /// that nobody changed: the program closes without a question, and the text is lost.
  static void Write(IntPtr control, string text) {
    IntPtr ignored;
    SendNumber(control, 0xB1, IntPtr.Zero, new IntPtr(-1), 2, CallMs, out ignored);
    Program.Sending(); // A busy program can take its time for the line before.
    SendText(control, 0xC2, new IntPtr(1), text.Replace("\r\n", "\n").Replace("\n", "\r\n"), 2, CallMs, out ignored);
  }

  public static bool Same(string a, string b) { return Plain(a) == Plain(b); }
  static string Plain(string text) { return text.Replace("\r\n", "\n").Replace('\r', '\n').TrimEnd('\n'); }

  static void Send(Action call) {
    Program.Sending();
    var task = Task.Run(call);
    try { task.Wait(CallMs); } catch (AggregateException error) {
      if (error.InnerException is Fail) throw error.InnerException;
      throw new Fail("internal", "The program reported a problem: " + error.InnerException.Message.Trim());
    }
  }

  static Done Change(Action call, Func<string> read, Func<string, bool> reached, int settle, string method = "accessibility") {
    var done = new Done { Method = method, Before = read() };
    Send(call);
    var watch = Stopwatch.StartNew();
    for (;;) {
      try { done.After = read(); } catch (COMException) { return done; } // The element went away with the change.
      done.Reached = reached(done.After);
      if (done.Reached || watch.ElapsedMilliseconds >= settle || Program.Stopped) return done;
      Stir.Next(15);
    }
  }

  static Done Select(IUIAutomationElement e, int settle) {
    var item = Pattern<IUIAutomationSelectionItemPattern>(e, 10010);
    Func<string> read = () => item.CurrentIsSelected != 0 ? "selected" : "not selected";
    if (read() == "selected") return new Done { Method = "none", Before = "selected", After = "selected", Reached = true, Already = true };
    var list = Tree.Ui.ControlViewWalker.GetParentElement(e);
    var control = list == null ? IntPtr.Zero : list.CurrentNativeWindowHandle;
    bool silent = control != IntPtr.Zero && (IsClassic(control, "ListBox") || IsClassic(control, "ComboLBox"));
    if (control != IntPtr.Zero && e.CurrentControlType == 50019 && IsClassic(control, "SysTabControl32")) {
      // Accessibility only marks the tab; the program would go on showing the page it has.
      int index = 0;
      for (var other = Tree.Ui.ControlViewWalker.GetPreviousSiblingElement(e); other != null; other = Tree.Ui.ControlViewWalker.GetPreviousSiblingElement(other)) if (other.CurrentControlType == 50019) index++;
      return Change(() => Ask(control, 0x1330, index), read, now => now == "selected", settle, "control message");
    }
    return Change(() => { item.Select(); if (silent) Notify(control, 1); }, read, now => now == "selected", settle);
  }

  /// Classic lists change silently; the program learns of it from the notice that a user's choice would send.
  static void Notify(IntPtr control, int what) {
    IntPtr ignored;
    SendNumber(GetParent(control), 0x111, (IntPtr)((what << 16) | (GetDlgCtrlID(control) & 0xffff)), control, 2, CallMs, out ignored);
  }

  /// Chooses from a list that stays closed.
  static Done Choose(IUIAutomationElement combo, string option, int settle) {
    var control = combo.CurrentNativeWindowHandle;
    if (control != IntPtr.Zero && IsClassic(control, "ComboBox")) return ChooseClassic(control, option, settle);
    IUIAutomationElement found = null;
    var container = combo.GetCurrentPattern(10019) as IUIAutomationItemContainerPattern;
    if (container != null) found = container.FindItemByProperty(null, 30005, option);
    if (found == null) found = combo.FindFirst(TreeScope.TreeScope_Descendants, Tree.Ui.CreateAndCondition(Tree.Ui.CreatePropertyCondition(30003, 50007), Tree.Ui.CreatePropertyCondition(30005, option)));
    if (found != null) return Select(found, settle);
    if (container != null) throw new Fail("no_option", "The list has no such entry.");
    throw new Fail("dropdown", "The entries exist only while the list is open, and opening it draws it over the user's windows.");
  }

  static int Ask(IntPtr control, int message, int w) {
    IntPtr answer;
    if (SendNumber(control, message, (IntPtr)w, IntPtr.Zero, 2, 1000, out answer) == IntPtr.Zero) throw new Fail("unavailable", "The program does not answer.");
    return answer.ToInt32();
  }

  static Done ChooseClassic(IntPtr control, string option, int settle) {
    IntPtr answer;
    if (SendText(control, 0x158, new IntPtr(-1), option, 2, 1000, out answer) == IntPtr.Zero) throw new Fail("unavailable", "The program does not answer.");
    int index = answer.ToInt32();
    if (index < 0) throw new Fail("no_option", "The list has no such entry.");
    if (Ask(control, 0x147, 0) == index) return new Done { Method = "none", Before = option, After = option, Reached = true, Already = true };
    return Change(() => {
      Ask(control, 0x14E, index);
      Notify(control, 1);
    }, () => "entry " + (Ask(control, 0x147, 0) + 1), now => now == "entry " + (index + 1), settle, "control message");
  }
}
