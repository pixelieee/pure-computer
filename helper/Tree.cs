// The controls of a window as a flat list in reading order, each with its depth, its state and what can be done with it.
using System;
using System.Collections.Generic;
using System.Threading;
using UIA;

static class Tree {
  /// More than this is cut off, and the answer says so.
  const int MaxNodes = 3000, MaxValues = 200, MaxText = 2000;
  public static readonly IUIAutomation2 Ui = Create();
  static readonly IUIAutomationCacheRequest Cached = Request();
  static readonly Dictionary<IntPtr, Dictionary<string, Known>> Windows = new Dictionary<IntPtr, Dictionary<string, Known>>();
  static int last;
  static IntPtr reading;
  static Win.Rect frame; // Where that window is on the screen.
  static bool web; // The window that is being read belongs to a browser engine.

  /// An element of the window: as UI Automation knows it, or an entry of a closed menu.
  public class Known { public int Number; public string Key; public IntPtr Control; public IUIAutomationElement Element; public Menu.Entry Entry; }

  static readonly Dictionary<int, string> Roles = new Dictionary<int, string> {
    { 50000, "button" }, { 50001, "calendar" }, { 50002, "checkbox" }, { 50003, "combo" }, { 50004, "field" }, { 50005, "link" }, { 50006, "image" },
    { 50007, "item" }, { 50008, "list" }, { 50009, "menu" }, { 50010, "menubar" }, { 50011, "menuitem" }, { 50012, "progress" }, { 50013, "radio" },
    { 50014, "scrollbar" }, { 50015, "slider" }, { 50016, "spinner" }, { 50017, "statusbar" }, { 50018, "tabs" }, { 50019, "tab" }, { 50020, "text" },
    { 50021, "toolbar" }, { 50022, "tooltip" }, { 50023, "tree" }, { 50024, "treeitem" }, { 50025, "custom" }, { 50026, "group" }, { 50027, "thumb" },
    { 50028, "table" }, { 50029, "row" }, { 50030, "document" }, { 50031, "splitbutton" }, { 50032, "window" }, { 50033, "pane" }, { 50034, "header" },
    { 50035, "column" }, { 50036, "table" }, { 50037, "titlebar" }, { 50038, "separator" } };

  static IUIAutomation2 Create() {
    var ui = (IUIAutomation2)new CUIAutomation8();
    ui.AutoSetFocus = 0; // Without this every action would first give the element the focus, and its window the foreground.
    ui.ConnectionTimeout = 3000;
    ui.TransactionTimeout = 6000;
    return ui;
  }

  static IUIAutomationCacheRequest Request() {
    var request = Ui.CreateCacheRequest();
    // Values are not among them: they are read one by one, after the password fields are known.
    foreach (var id in new[] { 30000, 30001, 30003, 30005, 30008, 30010, 30011, 30019, 30020, 30022, 30028, 30031, 30034, 30035, 30036, 30041, 30043, 30046, 30070, 30079, 30086 }) request.AddProperty(id);
    request.TreeScope = TreeScope.TreeScope_Subtree;
    request.TreeFilter = Ui.ControlViewCondition;
    return request;
  }

  public static string Role(int type) { string role; return Roles.TryGetValue(type, out role) ? role : "custom"; }
  static bool Has(IUIAutomationElement e, int id) { var value = e.GetCachedPropertyValue(id); return value is bool && (bool)value; }
  static int State(IUIAutomationElement e, int id) { var value = e.GetCachedPropertyValue(id); return value is int ? (int)value : 0; }
  static string Cut(string text) { return text == null ? "" : text.Length > MaxText ? text.Substring(0, MaxText) : text; }

  public static object Read(IntPtr window) {
    IUIAutomationElement root = null;
    var nodes = new List<object>();
    bool cut = false;
    // An engine that builds its tree on demand answers the first reads with an empty document.
    for (int i = 0; ; i++) {
      root = Ui.ElementFromHandleBuildCache(window, Cached);
      if (!Win.PausesWhenHidden(window) || i == 20 || !Empty(root)) break;
      Thread.Sleep(100);
    }
    Dictionary<string, Known> before;
    if (!Windows.TryGetValue(window, out before)) before = new Dictionary<string, Known>();
    var now = new Dictionary<string, Known>();
    int values = 0;
    web = Win.PausesWhenHidden(window);
    bool undescribed = web && Empty(root);
    reading = window;
    frame = Win.Frame(window);
    Walk(root, 0, false, before, now, nodes, ref values, ref cut);
    foreach (var gone in new List<IntPtr>(Windows.Keys)) if (!Win.IsWindow(gone)) Windows.Remove(gone);
    Windows[window] = now; // What is gone from the window loses its number for good.
    return new Dictionary<string, object> { { "nodes", nodes }, { "cut", cut }, { "undescribed", undescribed }, { "minimised", Win.IsIconic(window) }, { "width", frame.R - frame.L }, { "height", frame.B - frame.T } };
  }

  static bool Empty(IUIAutomationElement root) {
    int documents = 0, inside = 0;
    Count(root, false, ref documents, ref inside);
    return documents == 0 || inside == 0;
  }

  static void Count(IUIAutomationElement e, bool within, ref int documents, ref int inside) {
    if (within) inside++;
    if (e.CachedControlType == 50030) { documents++; within = true; }
    var children = e.GetCachedChildren();
    for (int i = 0; children != null && i < children.Length && inside == 0; i++) Count(children.GetElement(i), within, ref documents, ref inside);
  }

  static void Walk(IUIAutomationElement e, int depth, bool inCombo, Dictionary<string, Known> before, Dictionary<string, Known> now, List<object> nodes, ref int values, ref bool cut) {
    if (nodes.Count >= MaxNodes || depth > 200) { cut = true; return; }
    if (e.CachedNativeWindowHandle != IntPtr.Zero && Win.IsOther(reading, e.CachedNativeWindowHandle)) return;
    string key = Key(e.GetCachedPropertyValue(30000)) ?? "none-" + nodes.Count;
    if (now.ContainsKey(key)) key += "/" + nodes.Count;
    var known = Know(key, before, now);
    known.Element = e;
    known.Control = e.CachedNativeWindowHandle;

    string role = Role(e.CachedControlType);
    bool password = Has(e, 30019), expands = Has(e, 30028);
    var node = new Dictionary<string, object> { { "n", known.Number }, { "depth", depth }, { "role", role }, { "name", Cut(e.CachedName) } };
    var id = e.CachedAutomationId;
    if (!string.IsNullOrEmpty(id)) node["id"] = Cut(id);
    if (e.CachedIsEnabled == 0) node["disabled"] = true;
    if (e.CachedIsOffscreen != 0) node["offscreen"] = true;
    if (password) node["password"] = true;
    var box = e.CachedBoundingRectangle;
    if (box.right > box.left && box.bottom > box.top) node["box"] = new Dictionary<string, object> { { "x", box.left - frame.L }, { "y", box.top - frame.T }, { "width", box.right - box.left }, { "height", box.bottom - box.top } };
    if ((password || role == "combo") && Has(e, 30008)) node["focused"] = true;
    if (Has(e, 30041)) { int state = State(e, 30086); node["checked"] = state == 1 ? "on" : state == 0 ? "off" : "mixed"; }
    if (Has(e, 30036) && Has(e, 30079)) node["selected"] = true;
    int expansion = State(e, 30070);
    if (expands && expansion != 3) node["expanded"] = expansion != 0;
    bool hasValue = Has(e, 30043), readOnly = Has(e, 30046);
    bool classic = e.CachedNativeWindowHandle != IntPtr.Zero && Act.TakesKeys(e.CachedNativeWindowHandle);
    if (hasValue && !password && (role == "field" || role == "combo" || role == "spinner" || role == "slider" || classic && role == "document") && values++ < MaxValues) {
      try { node["value"] = Cut(Value(e.GetCurrentPropertyValue(30045) as string)); } catch (Exception) { }
    }

    if (role == "combo" && !hasValue && values++ < MaxValues) {
      try { var chosen = ((IUIAutomationSelectionPattern)e.GetCurrentPattern(10001)).GetCurrentSelection(); if (chosen.Length == 1) node["value"] = Cut(chosen.GetElement(0).CurrentName); } catch (Exception) { }
    }

    var children = e.GetCachedChildren();
    bool rich = web && role == "field" && children != null && children.Length > 0;
    if (rich) node["richText"] = true;
    var can = new List<string>();
    if (!password) {
      if (Act.OpensDropDown(role, expands) || inCombo && role == "button") node["dropdown"] = true;
      else {
        if (Has(e, 30031)) can.Add("press");
        if (expands && expansion != 3) can.Add("expand");
      }
      if (role == "combo") can.Add("select");
      if (hasValue && !readOnly && !rich && (role == "field" || role == "spinner" || classic && role == "document")) can.Add("set");
      if (Has(e, 30041)) can.Add("check");
      if (Has(e, 30036)) can.Add("select");
      if (Has(e, 30034)) can.Add("scroll");
      if (Has(e, 30035)) can.Add("show");
      if (classic) can.Add("key");
    }
    node["can"] = can;
    nodes.Add(node);
    if (password) return; // Some programs repeat the content of a field as text below it.
    // The menu bar of a classic window, unlike that of its title bar, has the window's menu behind it.
    bool menus = role == "menubar" && children != null && Menu.GetMenuItemCount(Menu.GetMenu(reading)) == children.Length && e.CachedAutomationId == "MenuBar";
    for (int i = 0; children != null && i < children.Length; i++) {
      int at = nodes.Count;
      Walk(children.GetElement(i), depth + 1, role == "combo", before, now, nodes, ref values, ref cut);
      if (!menus || at == nodes.Count) continue;
      var below = Menu.Below(reading, i);
      if (below.Count > 0) ((Dictionary<string, object>)nodes[at])["menu"] = true;
      foreach (var entry in below) {
        if (nodes.Count >= MaxNodes) { cut = true; return; }
        nodes.Add(Describe(entry, depth + 1, before, now));
      }
    }
  }

  static Known Know(string key, Dictionary<string, Known> before, Dictionary<string, Known> now) {
    Known known;
    if (!before.TryGetValue(key, out known)) known = new Known { Number = ++last, Key = key };
    now[key] = known;
    return known;
  }

  static object Describe(Menu.Entry entry, int depth, Dictionary<string, Known> before, Dictionary<string, Known> now) {
    var known = Know("menu-" + entry.Path + "-" + entry.Id + "-" + entry.Name, before, now);
    known.Entry = entry;
    var node = new Dictionary<string, object> { { "n", known.Number }, { "depth", depth + entry.Depth }, { "role", "menuitem" }, { "name", Cut(entry.Name) }, { "inMenu", true } };
    if (entry.Disabled) node["disabled"] = true;
    if (entry.Checked) node["checked"] = "on";
    node["can"] = entry.Opens ? new string[0] : new[] { "press" };
    return node;
  }

  /// A rich edit control ends every text with a paragraph mark that nobody wrote.
  public static string Value(string text) { return text == null ? "" : text.EndsWith("\r") ? text.Substring(0, text.Length - 1) : text; }

  /// A box in a web page that holds formatted text. The engine writes into it without telling the page, so the text
  /// shows while the program does not know of it. An empty one cannot be told from a plain text area.
  public static bool IsRich(IUIAutomationElement field) { return field.FindFirst(TreeScope.TreeScope_Children, Ui.ControlViewCondition) != null; }

  /// The key of an element, from the id that UI Automation gives it for as long as it lives.
  public static string Key(object id) { var parts = id as int[]; return parts != null && parts.Length > 0 ? string.Join(".", parts) : null; }

  /// The number of the element that `meant` accepts, from the last readings of all windows, or 0.
  public static int Number(Func<Known, bool> meant) {
    foreach (var known in Windows.Values) foreach (var element in known.Values) if (meant(element)) return element.Number;
    return 0;
  }

  public static Known Find(IntPtr window, int number) {
    Dictionary<string, Known> known;
    if (Windows.TryGetValue(window, out known)) foreach (var entry in known.Values) if (entry.Number == number) return entry;
    throw new Fail("gone", "The element is no longer in the window.");
  }
}
