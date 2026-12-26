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
  static bool web; // The window that is being read belongs to a browser engine.

  class Known { public int Number; public IUIAutomationElement Element; }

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
    foreach (var id in new[] { 30000, 30003, 30005, 30010, 30011, 30019, 30020, 30022, 30028, 30031, 30034, 30035, 30036, 30041, 30043, 30046, 30070, 30079, 30086 }) request.AddProperty(id);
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
    Walk(root, 0, false, before, now, nodes, ref values, ref cut);
    foreach (var gone in new List<IntPtr>(Windows.Keys)) if (!Win.IsWindow(gone)) Windows.Remove(gone);
    Windows[window] = now; // What is gone from the window loses its number for good.
    return new Dictionary<string, object> { { "nodes", nodes }, { "cut", cut }, { "undescribed", undescribed }, { "minimised", Win.IsIconic(window) } };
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
    var parts = e.GetCachedPropertyValue(30000) as int[];
    string key = parts != null && parts.Length > 0 ? string.Join(".", parts) : "none-" + nodes.Count;
    if (now.ContainsKey(key)) key += "/" + nodes.Count;
    Known known;
    if (!before.TryGetValue(key, out known)) known = new Known { Number = ++last };
    known.Element = e;
    now[key] = known;

    string role = Role(e.CachedControlType);
    bool password = Has(e, 30019), expands = Has(e, 30028);
    var node = new Dictionary<string, object> { { "n", known.Number }, { "depth", depth }, { "role", role }, { "name", Cut(e.CachedName) } };
    var id = e.CachedAutomationId;
    if (!string.IsNullOrEmpty(id)) node["id"] = Cut(id);
    if (e.CachedIsEnabled == 0) node["disabled"] = true;
    if (e.CachedIsOffscreen != 0) node["offscreen"] = true;
    if (password) node["password"] = true;
    if (Has(e, 30041)) { int state = State(e, 30086); node["checked"] = state == 1 ? "on" : state == 0 ? "off" : "mixed"; }
    if (Has(e, 30036) && Has(e, 30079)) node["selected"] = true;
    int expansion = State(e, 30070);
    if (expands && expansion != 3) node["expanded"] = expansion != 0;
    bool hasValue = Has(e, 30043), readOnly = Has(e, 30046);
    if (hasValue && !password && (role == "field" || role == "combo" || role == "spinner" || role == "slider") && values++ < MaxValues) {
      try { node["value"] = Cut(e.GetCurrentPropertyValue(30045) as string); } catch (Exception) { }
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
      bool classic = e.CachedNativeWindowHandle != IntPtr.Zero && Act.TakesKeys(e.CachedNativeWindowHandle);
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
    for (int i = 0; children != null && i < children.Length; i++) Walk(children.GetElement(i), depth + 1, role == "combo", before, now, nodes, ref values, ref cut);
  }

  /// A box in a web page that holds formatted text. The engine writes into it without telling the page, so the text
  /// shows while the program does not know of it. An empty one cannot be told from a plain text area.
  public static bool IsRich(IUIAutomationElement field) { return field.FindFirst(TreeScope.TreeScope_Children, Ui.ControlViewCondition) != null; }

  public static IUIAutomationElement Element(IntPtr window, int number) {
    Dictionary<string, Known> known;
    if (Windows.TryGetValue(window, out known)) foreach (var entry in known.Values) if (entry.Number == number) return entry.Element;
    throw new Fail("gone", "The element is no longer in the window.");
  }
}
