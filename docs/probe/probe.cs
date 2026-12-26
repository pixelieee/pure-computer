// probe.exe <outDir> <kinds,> <states,> <reps> <label> [x,y] : runs every action on our own test windows and writes results.csv.
// An action counts as "worked" only when the test window itself logged the effect.
using System; using System.Collections.Generic; using System.Diagnostics; using System.Drawing; using System.IO; using System.Linq; using System.Text.RegularExpressions; using System.Threading; using UIA;
partial class Probe {
  static readonly string EL = Environment.GetEnvironmentVariable("CU_ELECTRON") ?? "electron.exe";
  static string dir, label, kind, state; static IntPtr win, cover; static IUIAutomation2 ui; static IUIAutomationCacheRequest cr; static int cmdN, reps, clicks, from; static StreamWriter csv; static string note2 = "";
  static string Reveal() { int px = -1; try { Bitmap b; N.RC r; N.GetWindowRect(win, out r); using (b = new Bitmap(r.R - r.L, r.B - r.T)) { using (var g = Graphics.FromImage(b)) { var dc = g.GetHdc(); N.PrintWindow(win, dc, 2); g.ReleaseHdc(dc); } px = b.GetPixel(200, 60).ToArgb() & 0xffffff; } } catch { } var z = N.ZOrder(); return "restored: rank " + z.IndexOf(win) + " of " + z.Count + ", pixel " + px.ToString("x6"); }
  static string LogText() { try { using (var f = new FileStream(Path.Combine(dir, kind + ".log"), FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)) using (var r = new StreamReader(f)) return r.ReadToEnd(); } catch (IOException) { return ""; } }
  static bool Wait(int from, string re, int ms, out long at, out string line) { var sw = Stopwatch.StartNew(); for (;;) { var t = LogText(); if (t.Length > from) foreach (var l in t.Substring(from).Split('\n')) { var i = l.IndexOf('|'); if (i > 0 && Regex.IsMatch(l.Substring(i + 1), re, RegexOptions.IgnoreCase)) { at = long.Parse(l.Substring(0, i)); line = l.Substring(i + 1); return true; } }
      if (sw.ElapsedMilliseconds > ms) { at = 0; line = ""; return false; } Thread.Sleep(4); } }
  static long Now() { return (long)(DateTime.UtcNow - new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc)).TotalMilliseconds; }
  static void Cmd(string c) { var n = (++cmdN).ToString(); int from = LogText().Length; for (int i = 0; ; i++) try { File.WriteAllText(Path.Combine(dir, kind + ".cmd"), n + " " + c + ";"); break; } catch (IOException) { if (i > 50) throw; Thread.Sleep(5); }
    long a; string l; if (!Wait(from, "^ack\\|" + n + "$", 3000, out a, out l)) Console.WriteLine("  no ack: " + kind + " " + c); Thread.Sleep(30); }
  static Process Start(string exe, string args) { var p = Process.Start(new ProcessStartInfo(exe, args) { UseShellExecute = false }); N.Mine.Add(p.Id); return p; }
  static IntPtr Find(int pid, string title) { for (int i = 0; i < 1500; i++) { IntPtr r = IntPtr.Zero; N.EnumWindows((h, x) => { if (N.Pid(h) == pid && N.IsWindowVisible(h)) { var s = N.Class(h); if (s.StartsWith("Chrome_WidgetWin") || s.StartsWith("HwndWrapper") || s.StartsWith("WindowsForms")) { r = h; return false; } } return true; }, IntPtr.Zero); if (r != IntPtr.Zero) return r; Thread.Sleep(10); } throw new Exception("no window " + title); }
  static IUIAutomationElement El(string name, params int[] types) {
    try { return ElIn(win, name, types); } catch (Refuse) { foreach (var h in N.ZOrder()) if (h != win && h != cover && N.IsMine(h) && N.Pid(h) == N.Pid(win)) try { return ElIn(h, name, types); } catch (Refuse) { } throw; } }
  static IUIAutomationElement ElIn(IntPtr root, string name, int[] types) { var a = ui.ElementFromHandle(root).FindAllBuildCache(TreeScope.TreeScope_Subtree, ui.CreatePropertyCondition(30005, name), cr); IUIAutomationElement best = null; for (int i = 0; i < a.Length; i++) { var e = a.GetElement(i); if (types.Contains(e.CachedControlType)) return e; if (best == null) best = e; } if (best == null) throw new Refuse("element not in tree: " + name); return best; }
  public class Refuse : Exception { public Refuse(string m) : base(m) { } }
  static T Pat<T>(IUIAutomationElement e, int id) where T : class { var p = e.GetCurrentPattern(id) as T; if (p == null) throw new Refuse("no pattern " + id); return p; }
  static N.PT Mid(IUIAutomationElement e) { var r = e.CurrentBoundingRectangle; if (state == "min" || r.right <= r.left) throw new Refuse("no screen position"); clicks++; return new N.PT { X = (r.left + r.right) / 2 + (clicks % 2 == 0 ? -5 : 5), Y = (r.top + r.bottom) / 2 }; }
  static IntPtr At(N.PT p, bool root) { return root ? win : N.Deepest(win, p); }
  static bool actMode, noact, only; static Process cur;
  static void Launch(string box) { File.Delete(Path.Combine(dir, kind + ".log")); File.Delete(Path.Combine(dir, kind + ".cmd")); cur = kind == "electron" ? Start(EL, "\"" + Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "electron-app") + "\" --out=\"" + dir + "\" --box=" + box) : Start(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "targets.exe"), kind + " \"" + dir + "\" " + box); win = Find(cur.Id, kind); long at; string ln; Wait(0, "^ready", 15000, out at, out ln); for (int i = 0; i < 400; i++) try { El("Press me", 50000); break; } catch (Refuse) { Thread.Sleep(10); } if (noact) N.NoActivate(win); }
  // Activation check, hidden desktop only: a fresh window per try, so "was it active before" is always no.
  static void RunAct(string action, string method, string expect, Action<string> act) {
    int worked = 0, active = 0, before = 0, n = 0; string note = ""; for (int i = 0; i < reps; i++) { try { cur.Kill(); cur.WaitForExit(3000); } catch { } Thread.Sleep(150); Launch("100,100,460,640"); Cmd("reset"); if (N.SelfActive(win)) before++; from = LogText().Length; var tok = "t" + (char)('a' + i) + (100 + i);
      try { act(tok); } catch (Refuse e) { note = "refused: " + e.Message; break; } catch (Exception e) { note = e.Message; } n++; long at; string l; bool ok = Wait(from, expect.Replace("$", tok), 500, out at, out l); if (!ok && kind == "electron") { Cmd("query"); ok = Wait(from, expect.Replace("$", tok), 50, out at, out l); } Thread.Sleep(100); if (ok) worked++; bool a = N.SelfActive(win); if (a) active++; Row("activation:" + action, method + (noact ? "+noactivate" : ""), i, ok ? "ok" : "fail", 0, a ? "asked for activation" : "stayed inactive"); }
    csv.Flush(); Console.WriteLine("  {0,-9} {1,-24} worked {2}/{3}, asked for activation {4}/{3}{5} {6}", action, method, worked, n, active, before > 0 ? " (already active before: " + before + ")" : "", note); }
  static void Run(string action, string method, string expect, Action<string> act) {
    if (actMode) { RunAct(action, method, expect, act); return; }
    if (!N.Hidden && !method.StartsWith("uia") && method != "behind+minimise") return;
    int okN = 0; string note0 = ""; for (int i = 0; i < reps; i++) {
      Cmd("reset"); var tok = "t" + (char)('a' + i % 26) + (100 + i); var exp = expect.Replace("$", tok); from = LogText().Length; var vis = Visible(); var w = new Watch(win); Thread.Sleep(8); var t0 = Now(); var sw = Stopwatch.StartNew(); string note = ""; bool refused = false;
      try { act(tok); } catch (Refuse e) { refused = true; note = e.Message; } catch (Exception e) { note = e.GetType().Name + " " + e.Message; }
      var call = sw.Elapsed.TotalMilliseconds; long at = 0; string line = ""; bool ok = !refused && Wait(from, exp, 500, out at, out line); bool late = false; if (!ok && !refused && kind == "electron") { Cmd("query"); ok = late = Wait(from, exp, 50, out at, out line); } Thread.Sleep(refused ? 5 : 90); w.Stop();
      if (ok) okN++; else if (note2 != "") { note = note2; note2 = ""; } else if (note == "") { var t = LogText(); note = "saw: " + string.Join(" ; ", t.Substring(Math.Min(from, t.Length)).Split('\n').Where(s => s.Contains('|')).Select(s => s.Substring(s.IndexOf('|') + 1)).Take(5)); }
      if (note != "" && note0 == "") note0 = note;
      csv.WriteLine(string.Join("\t", label, kind, state, action, method, i, ok ? "ok" : refused ? "refused" : "fail", call.ToString("0.0"), ok && !late ? Math.Max(0, at - t0).ToString() : "", w.Fore ? 1 : 0, w.Raised ? 1 : 0, w.Popup ? 1 : 0, w.Cursor ? 1 : 0, w.UserActive ? 1 : 0, vis, (late ? "state only, no event: " : "") + (note != "" ? note : line).Replace('\t', ' ').Replace("\r", "").Replace("\n", " ")));
      if (w.Fore) { Console.WriteLine("  STOP " + method + ": our window came to the front"); break; }
      if (w.Popup && state == "covered" && label.StartsWith("real") && i >= 2) { Console.WriteLine("  (stopped after 3: opens a popup over the user's windows)"); break; }
      if (refused && i == 0) { break; } }
    csv.Flush(); Console.WriteLine("  {0,-9} {1,-20} {2}/{3} {4}", action, method, okN, reps, note0); }
  static void State(string s) { state = s; if (s == "min") { N.Show(win, 7); Thread.Sleep(500); return; } if (N.IsIconic(win)) { N.Show(win, 4); Thread.Sleep(400); }
    if (s == "covered") { N.Place(cover, new IntPtr(1)); N.Place(win, new IntPtr(1)); } else { N.Place(win, IntPtr.Zero); } Thread.Sleep(500); }
  static string Visible() { N.RC r; N.GetWindowRect(win, out r); int v = 0, n = 0; for (int i = 1; i < 6; i++) for (int j = 1; j < 6; j++) { n++; if (N.GetAncestor(N.WindowFromPoint(new N.PT { X = r.L + (r.R - r.L) * i / 6, Y = r.T + (r.B - r.T) * j / 6 }), 2) == win) v++; } return v + "/" + n; }
  static void Row(string action, string method, int i, string res, double ms, string note) { csv.WriteLine(string.Join("\t", label, kind, state, action, method, i, res, ms.ToString("0.0"), "", 0, 0, 0, 0, 0, "", note)); }
  static void Read() { var ms = new List<double>(); int n = 0; for (int i = 0; i < reps; i++) { var w = new Watch(win); var sw = Stopwatch.StartNew(); var a = ui.ElementFromHandle(win).FindAllBuildCache(TreeScope.TreeScope_Subtree, ui.ControlViewCondition, cr); n = a.Length; bool ok = false; for (int j = 0; j < n; j++) if (a.GetElement(j).CachedName == "Press me") ok = true; var t = sw.Elapsed.TotalMilliseconds; w.Stop(); ms.Add(t); Row("read", "uia", i, ok ? "ok" : "fail", t, n + " elements" + (w.Fore || w.Raised ? " DISTURB" : "")); } ms.Sort(); Console.WriteLine("  read      {0} elements, median {1:0} ms", n, ms[ms.Count / 2]); }
  static void Picture(string m) { int ok = 0; string note = ""; for (int i = 0; i < reps; i++) { int want = (0x103050 + i * 0x0b1d07) & 0xffffff; Cmd("color " + want.ToString("x6")); Thread.Sleep(60); var w = new Watch(win); var sw = Stopwatch.StartNew(); int got = -1; string nn = ""; try {
        N.RC r; N.GetWindowRect(win, out r); var c = new N.PT(); N.ClientToScreen(win, ref c); int x = c.X - r.L + 200, y = c.Y - r.T + 30;
        if (m == "wgc") { int ww, hh; got = Wgc.Pixel(win, x - 7, y, out ww, out hh); nn = ww + "x" + hh; } else using (var b = new Bitmap(Math.Max(1, r.R - r.L), Math.Max(1, r.B - r.T))) { using (var g = Graphics.FromImage(b)) { var dc = g.GetHdc(); N.PrintWindow(win, dc, 2); g.ReleaseHdc(dc); } nn = b.Width + "x" + b.Height; if (x < b.Width && y < b.Height && x >= 0 && y >= 0) got = b.GetPixel(x, y).ToArgb() & 0xffffff; }
      } catch (Exception e) { nn = e.GetType().Name + " " + e.Message; } var ms = sw.Elapsed.TotalMilliseconds; w.Stop(); bool good = got >= 0 && Enumerable.Range(0, 3).All(k => Math.Abs(((got >> 8 * k) & 255) - ((want >> 8 * k) & 255)) <= 6); if (good) ok++; else note = "want " + want.ToString("x6") + " got " + got.ToString("x6") + " " + nn; Row("picture", m, i, good ? "ok" : "fail", ms, good ? nn : note); if (w.Fore || w.Raised) Console.WriteLine("  DISTURB picture"); }
    Console.WriteLine("  picture   {0,-20} {1}/{2} {3}", m, ok, reps, note + (m == "wgc" ? " border=" + Wgc.Border : "")); }
  // Does the control tree follow a change the page made by itself?
  static void Fresh() { int ok = 0; string vis = ""; var ms = new List<double>(); for (int i = 0; i < reps; i++) { var tok = "new" + (500 + i); int f0 = LogText().Length; Cmd("text " + tok); var sw = Stopwatch.StartNew(); bool hit = false; while (!hit && sw.ElapsedMilliseconds < 1500) { try { El(tok, 50000); hit = true; } catch (Refuse) { Thread.Sleep(10); } } var t = sw.Elapsed.TotalMilliseconds; f0 = LogText().Length; Cmd("query"); long at; string l; Wait(f0, "^vis", 50, out at, out l); vis += l.Contains("hidden") ? "h" : "v"; if (hit) { ok++; ms.Add(t); } Row("freshtree", "uia", i, hit ? "ok" : "fail", t, l); } ms.Sort(); Console.WriteLine("  freshtree uia {0}/{1} median {2:0} ms, page visibility per try {3}", ok, reps, ms.Count > 0 ? ms[ms.Count / 2] : 0, vis); }
  // After our own change, does UI Automation report the new state? (what "act, then check" relies on)
  static void ReadBack() { int ok = 0, ok2 = 0; for (int i = 0; i < reps; i++) { Cmd("reset"); var tok = "rb" + (700 + i); bool a = false, b = false; try { Pat<IUIAutomationValuePattern>(El("Text field", 50004), 10002).SetValue(tok); Pat<IUIAutomationTogglePattern>(El("Check me", 50002), 10015).Toggle(); var sw = Stopwatch.StartNew(); while (sw.ElapsedMilliseconds < 1500 && !(a && b)) { a = Pat<IUIAutomationValuePattern>(El("Text field", 50004), 10002).CurrentValue == tok; b = Pat<IUIAutomationTogglePattern>(El("Check me", 50002), 10015).CurrentToggleState == ToggleState.ToggleState_On; if (!(a && b)) Thread.Sleep(10); } Row("readback", "uia", i, a && b ? "ok" : "fail", sw.Elapsed.TotalMilliseconds, "value " + a + " toggle " + b); } catch (Exception e) { Row("readback", "uia", i, "fail", 0, e.Message); } if (a) ok++; if (b) ok2++; } Console.WriteLine("  readback  value {0}/{2}, toggle {1}/{2}", ok, ok2, reps); }
  static void Actions(string level) {
    if (kind == "electron" && !actMode) Fresh(); if (!actMode) ReadBack(); if (level == "fresh") return;
    if (level == "check") { int keep = reps; reps = 60; Run("control", "uia-none", "^never$", t => { }); reps = keep; if (kind == "electron") { Fresh(); Run("ctrl+a", "uia-textrange", "^selall", t => Pat<IUIAutomationTextPattern>(El("Rich box", 50004), 10014).DocumentRange.Select()); Picture("wgc"); Fresh(); } return; } bool risky = level == "all";
    bool e = kind == "electron"; var roots = e && level == "all" && actMode ? new[] { false, true } : new[] { false }; int ed = 50004, doc = 50030;
    if (!only) { Run("click", "uia-invoke", "^click", t => Pat<IUIAutomationInvokePattern>(El("Press me", 50000), 10000).Invoke());
    Run("set", "uia-value", "^field\\|.*$", t => Pat<IUIAutomationValuePattern>(El("Text field", ed), 10002).SetValue(t));
    Run("type", "uia-value", "^rich\\|.*$", t => Pat<IUIAutomationValuePattern>(El("Rich box", ed, doc), 10002).SetValue(t));
    Run("type", "uia-legacy-value", "^rich\\|.*$", t => Pat<IUIAutomationLegacyIAccessiblePattern>(El("Rich box", ed, doc), 10018).SetValue(t));
    Run("ctrl+a", "uia-textrange", "^selall", t => Pat<IUIAutomationTextPattern>(El("Rich box", ed, doc), 10014).DocumentRange.Select());
    Run("toggle", "uia-toggle", "^check\\|True", t => Pat<IUIAutomationTogglePattern>(El("Check me", 50002), 10015).Toggle());
    Run("select", "uia-item", "^pick\\|Beta", t => Pat<IUIAutomationSelectionItemPattern>(El("Beta", 50007), 10010).Select());
    Run("select", "uia-value", "^pick\\|Beta", t => Pat<IUIAutomationValuePattern>(El("Pick one", 50003), 10002).SetValue("Beta"));
    Run("select", "uia-expand+item", "^pick\\|Beta", t => { var x = Pat<IUIAutomationExpandCollapsePattern>(El("Pick one", 50003), 10005); x.Expand(); Thread.Sleep(120); try { Pat<IUIAutomationSelectionItemPattern>(El("Beta", 50007), 10010).Select(); } finally { try { x.Collapse(); } catch { } } });
    Run("scroll", "uia-scroll", "^scroll\\|[1-9]", t => Pat<IUIAutomationScrollPattern>(El("Scroll area", 50008, 50033, 50026), 10004).SetScrollPercent(-1, 50));
    Run("scroll", "uia-scrollitem", "^scroll\\|[1-9]", t => Pat<IUIAutomationScrollItemPattern>(El("Row 150", 50007, 50020), 10017).ScrollIntoView());
    }
    // No click at all: put the caret with UI Automation's text range, then post characters. With "focusmsg" the window is
    // only told it has the keyboard focus (WM_SETFOCUS); the real focus never moves.
    Action<string, Action<IntPtr>, bool> caret = (n, f, msg) => { Pat<IUIAutomationTextPattern>(El(n, ed, doc), 10014).DocumentRange.Select(); Thread.Sleep(40); var h = kind == "winforms" ? El(n, ed, doc).CurrentNativeWindowHandle : win; if (msg) N.Send(h, 7, 0, 0); f(h); if (msg) { Thread.Sleep(60); N.Send(h, 8, 0, 0); } };
    if (only) foreach (var msg in new[] { false, true }) { var m = msg ? "textrange+focusmsg" : "textrange";
      Run("type", m + "+chars", "^rich\\|.*$", t => caret("Rich box", h => N.Chars(h, t), msg));
      Run("type", m + "+keys", "^rich\\|.*$", t => caret("Rich box", h => { foreach (var c in t.ToUpper()) N.Key(h, c); }, msg));
      Run("set", m + "+chars", "^field\\|.*$", t => caret("Text field", h => N.Chars(h, t), msg));
      Run("enter", m + "+key", "^key\\|(Enter|Return)", t => caret("Rich box", h => N.Key(h, 13), msg)); }
    if (only) return;
    foreach (var rt in roots) { var sfx = rt ? "-root" : "";
      Func<string, int, IntPtr> clk = (n, ty) => { var p = Mid(El(n, ty, doc)); var h = At(p, rt); N.Click(h, p); Thread.Sleep(60); return h; };
      Run("click", "post-click" + sfx, "^click", t => { clk("Press me", 50000); });
      Run("set", "post-click+chars" + sfx, "^field\\|.*$", t => N.Chars(clk("Text field", ed), t));
      Run("type", "post-click+keys" + sfx, "^rich\\|.*$", t => { var h = clk("Rich box", ed); foreach (var c in t.ToUpper()) N.Key(h, c); });
      Run("type", "post-click+chars" + sfx, "^rich\\|.*$", t => N.Chars(clk("Rich box", ed), t));
      Run("enter", "post-click+key" + sfx, "^key\\|(Enter|Return)", t => N.Key(clk("Rich box", ed), 13));
      Run("ctrl+a", "post-click+keys" + sfx, "^selall", t => { var h = clk("Rich box", ed); from = LogText().Length; N.Down(h, 17); N.Key(h, 65); N.Up(h, 17); });
      Run("ctrl+a", "post+queue-ctrl" + sfx, "^selall", t => { var h = clk("Rich box", ed); from = LogText().Length; N.InQueue(h, false, true, () => N.Key(h, 65)); });
      Run("toggle", "post-click" + sfx, "^check\\|True", t => { clk("Check me", 50002); });
      Run("scroll", "post-wheel" + sfx, "^scroll\\|[1-9]", t => { var p = Mid(El("Scroll area", 50008, 50033, 50026)); N.Wheel(At(p, rt), p, -3); });
      if (level != "plain") Run("select", "post-click+keys" + sfx, "^pick\\|Beta", t => { var h = clk("Pick one", 50003); Thread.Sleep(100); N.Key(h, 40); Thread.Sleep(30); N.Key(h, 13); Thread.Sleep(50); N.Key(h, 27); });
    }
    if (kind == "winforms") Run("select", "post-keys", "^pick\\|Beta", t => N.Key(El("Pick one", 50003).CurrentNativeWindowHandle, 40));
    if (kind == "wpf") { Func<string, int, IntPtr> cap = (n, ty) => { var p = Mid(El(n, ty, doc)); N.CapturedClick(win, p); return win; };
      Run("click", "borrowed-capture", "^click", t => { cap("Press me", 50000); });
      Run("toggle", "borrowed-capture", "^check\\|True", t => { cap("Check me", 50002); });
      Run("type", "borrowed-capture+chars", "^rich\\|.*$", t => N.Chars(cap("Rich box", ed), t));
      Run("enter", "borrowed-capture+key", "^key\\|(Enter|Return)", t => N.Key(cap("Rich box", ed), 13)); }
    if (state == "min") Run("reveal", "behind+minimise", "^never$", t => { N.Place(win, new IntPtr(1)); N.Show(win, 4); N.Place(win, new IntPtr(1)); Thread.Sleep(250); note2 = Reveal(); N.Show(win, 7); Thread.Sleep(150); });
    if (risky) { Func<IntPtr> hh = () => { if (kind != "winforms") return win; return El("Rich box", ed, doc).CurrentNativeWindowHandle; };
      Run("type", "queue-focus+chars", "^rich\\|.*$", t => { var h = hh(); if (state != "min") { var p = Mid(El("Rich box", ed, doc)); N.Click(At(p, false), p); Thread.Sleep(50); } N.InQueue(h, true, false, () => { N.Chars(h, t); Thread.Sleep(60); }); });
      Run("type", "uia-setfocus+chars", "^rich\\|.*$", t => { var x = El("Rich box", ed, doc); x.SetFocus(); Thread.Sleep(50); N.Chars(hh(), t); }); }
  }
  [MTAThread] static void Main(string[] a) {
    N.SetProcessDpiAwarenessContext(new IntPtr(-4)); dir = a[0]; reps = int.Parse(a[3]); label = a[4]; var level = a.Length > 6 ? a[6] : "plain"; Directory.CreateDirectory(dir); var xy = a.Length > 5 ? a[5] : "2090,730"; var box = xy + ",460,640";
    int lk = 0; N.SystemParametersInfo(0x2000, 0, ref lk, 0); Console.SetOut(new StreamWriter(Path.Combine(dir, "probe-" + label + ".txt")) { AutoFlush = true }); csv = new StreamWriter(Path.Combine(dir, "results-" + label + ".csv")); csv.WriteLine("label\tkind\tstate\taction\tmethod\trep\tresult\tcallMs\teffectMs\tforeground\traised\tpopup\tcursor\tuserActive\tvisible\tnote");
    Console.WriteLine("foreground lock timeout " + lk); ui = (IUIAutomation2)new CUIAutomation8(); ui.AutoSetFocus = 0; ui.ConnectionTimeout = 5000; ui.TransactionTimeout = 5000; cr = ui.CreateCacheRequest(); foreach (var p in new[] { 30005, 30003, 30001, 30011, 30031, 30043, 30041, 30010 }) cr.AddProperty(p);
    if (level.StartsWith("activation")) { if (!N.Hidden) { Console.WriteLine("hidden desktop only"); return; } actMode = true; noact = level == "activation+noact"; only = level == "activation+caret"; state = "front"; foreach (var k in a[1].Split(',')) { kind = k; Console.WriteLine("== " + k + (noact ? " with WS_EX_NOACTIVATE" : "")); Launch("100,100,460,640"); Actions("all"); try { cur.Kill(); } catch { } } csv.Close(); Console.WriteLine("done"); return; }
    if (level == "dump") { kind = a[1]; state = "front"; Launch("100,100,460,640"); var x = Pat<IUIAutomationExpandCollapsePattern>(El("Pick one", 50003), 10005); x.Expand(); Thread.Sleep(600); Console.WriteLine("state after expand " + x.CurrentExpandCollapseState); foreach (var h in N.ZOrder()) if (N.IsMine(h)) { Console.WriteLine("window " + N.Class(h)); var all = ui.ElementFromHandle(h).FindAllBuildCache(TreeScope.TreeScope_Subtree, ui.RawViewCondition, cr); for (int i = 0; i < all.Length; i++) { var q = all.GetElement(i); if (!q.CachedName.StartsWith("Row ")) Console.WriteLine("   " + q.CachedControlType + " " + q.CachedName); } } cur.Kill(); return; }
    var me = AppDomain.CurrentDomain.BaseDirectory;
    foreach (var k in a[1].Split(',')) { kind = k; state = "start"; File.Delete(Path.Combine(dir, k + ".log")); File.Delete(Path.Combine(dir, k + ".cmd")); Process p = null, c = null; Console.WriteLine("== " + k);
      try {
        var z0 = N.GetForegroundWindow(); var sw = Stopwatch.StartNew();
        p = k == "electron" ? Start(EL, "\"" + Path.Combine(me, "electron-app") + "\" --out=\"" + dir + "\" --box=" + box + " " + (Environment.GetEnvironmentVariable("CU_FLAGS") ?? "")) : Start(Path.Combine(me, "targets.exe"), k + " \"" + dir + "\" " + box);
        win = Find(p.Id, k); Console.WriteLine("  window after {0} ms, in front={1}", sw.ElapsedMilliseconds, N.IsMine(N.GetForegroundWindow())); long at; string ln; Wait(0, "^ready", 15000, out at, out ln);
        sw.Restart(); int tries = 0; for (; sw.ElapsedMilliseconds < 20000; tries++) { try { El("Press me", 50000); break; } catch (Refuse) { Thread.Sleep(10); } } Row("coldread", "uia", 0, "ok", sw.Elapsed.TotalMilliseconds, tries + " empty reads first"); Console.WriteLine("  first useful read {0} ms, {1} empty reads", sw.ElapsedMilliseconds, tries);
        c = Start(Path.Combine(me, "targets.exe"), "cover \"" + dir + "\" " + xy + ",460,640"); cover = Find(c.Id, "cover"); N.Place(cover, new IntPtr(1));
        foreach (var s in a[2].Split(',')) { State(s); Console.WriteLine(" -- " + s + " visible points " + Visible() + " iconic=" + N.IsIconic(win)); Read(); Picture("printwindow"); Picture("wgc"); Actions(level); Console.WriteLine("  visible points at end " + Visible()); }
      } catch (Exception e) { Console.WriteLine("  ERROR " + e); }
      finally { foreach (var q in new[] { c, p }) if (q != null) try { if (!q.HasExited) { q.Kill(); q.WaitForExit(3000); } } catch { } } }
    csv.Close(); Console.WriteLine("done");
  }
}
