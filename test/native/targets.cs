// WinForms and WPF test windows, and the plain window that covers them. They log what they themselves received, so
// that a test does not have to believe pure-computer's own report. Where `Place` says "not ours" they do not open.
//   targets.exe winforms|wpf|cover|black|shown|excluded <outDir> <x,y,w,h>
//   targets.exe desktop                        prints what kind of place it runs in
//   targets.exe place <pid> top|bottom|min|active|away  moves, minimises or activates a window of one of these programs
//   targets.exe scale                          prints how much the first screen enlarges: 1.25 for 125 %
//   targets.exe front                          prints the process of the window in front
//   targets.exe captured <pid> <helper>        prints the colour in the middle of what the helper's `Capture` gives of a window
//   targets.exe active <pid>                   prints whether that program's window has been activated
using System; using System.IO; using System.Linq; using System.Runtime.InteropServices; using System.Windows.Forms;
using W = System.Windows; using WC = System.Windows.Controls; using WM = System.Windows.Media;
static class T {
  static string log, cmd, last = "";
  static readonly DateTime E0 = new DateTime(1970,1,1,0,0,0,DateTimeKind.Utc);
  public static void Log(string n, object d) {
    var s = (long)(DateTime.UtcNow - E0).TotalMilliseconds + "|" + n + "|" + (d == null ? "" : d.ToString()).Replace("\r","~").Replace("\n","~").Replace("|","~") + "\n";
    using (var f = new FileStream(log, FileMode.Append, FileAccess.Write, FileShare.ReadWrite)) { var b = System.Text.Encoding.UTF8.GetBytes(s); f.Write(b,0,b.Length); }
  }
  public static string[] Cmd() {
    try { using (var f = new FileStream(cmd, FileMode.Open, FileAccess.Read, FileShare.ReadWrite)) using (var r = new StreamReader(f)) {
      var c = r.ReadToEnd(); if (c == last || !c.EndsWith(";")) return null; last = c; return c.TrimEnd(';').Split(' '); } } catch (IOException) { return null; }
  }
  [DllImport("kernel32")] static extern int GetCurrentThreadId();
  delegate bool EnumP(IntPtr h, IntPtr l); [DllImport("user32")] static extern bool EnumWindows(EnumP p, IntPtr l); [DllImport("user32")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid); [DllImport("user32")] static extern bool IsWindowVisible(IntPtr h); [DllImport("user32")] static extern IntPtr GetForegroundWindow(); [DllImport("user32", CharSet=CharSet.Unicode)] static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int hh, int f); [DllImport("user32")] static extern IntPtr SetActiveWindow(IntPtr h); [DllImport("user32")] static extern bool AttachThreadInput(int a, int b, bool on); [DllImport("user32")] static extern bool ShowWindow(IntPtr h, int c);
  [StructLayout(LayoutKind.Sequential)] struct Gui { public int size, flags; public IntPtr active, focus, capture, menu, move, caret; public int l, t, r, b; } [DllImport("user32")] static extern bool GetGUIThreadInfo(int t, ref Gui g);
  [DllImport("user32")] static extern bool SetProcessDpiAwarenessContext(IntPtr v); [DllImport("user32")] static extern int GetDpiForSystem();
  static IntPtr Top(int pid) { var found = IntPtr.Zero; EnumWindows((h, x) => { int p; GetWindowThreadProcessId(h, out p); if (p != pid || !IsWindowVisible(h) || GetWindowTextLength(h) == 0) return true; found = h; return false; }, IntPtr.Zero); return found; }
  [STAThread] static int Main(string[] a) {
    if (a[0] == "desktop") { Console.WriteLine(Place.Kind()); return 0; }
    if (Place.Kind() == "not ours") { Console.WriteLine("not on the test desktop"); return 1; }
    if (a[0] == "front") { int p; GetWindowThreadProcessId(GetForegroundWindow(), out p); Console.WriteLine(p); return 0; }
    if (a[0] == "scale") { SetProcessDpiAwarenessContext(new IntPtr(-4)); Console.WriteLine((GetDpiForSystem() / 96.0).ToString(System.Globalization.CultureInfo.InvariantCulture)); return 0; }
    if (a[0] == "captured") { SetProcessDpiAwarenessContext(new IntPtr(-4)); using (var copy = (System.Drawing.Bitmap)System.Reflection.Assembly.LoadFrom(a[2]).GetType("Capture").GetMethod("Take").Invoke(null, new object[] { Top(int.Parse(a[1])) })) Console.WriteLine(copy.GetPixel(copy.Width / 2, copy.Height / 2).Name.Substring(2)); return 0; }
    if (a[0] == "place") { var h = Top(int.Parse(a[1])); if (a[2] == "active") { int p, me = GetCurrentThreadId(), its = GetWindowThreadProcessId(h, out p); AttachThreadInput(me, its, true); SetActiveWindow(h); AttachThreadInput(me, its, false); } else if (a[2] == "min") ShowWindow(h, 7); else if (a[2] == "away") SetWindowPos(h, IntPtr.Zero, 500, 250, 640, 500, 0x14); else { ShowWindow(h, 4); SetWindowPos(h, (IntPtr)(a[2] == "bottom" ? 1 : 0), 0, 0, 0, 0, 0x13); } return 0; }
    if (a[0] == "active") { int p; var g = new Gui(); g.size = Marshal.SizeOf(g); GetGUIThreadInfo(GetWindowThreadProcessId(Top(int.Parse(a[1])), out p), ref g); Console.WriteLine(g.active != IntPtr.Zero ? "yes" : "no"); return 0; }
    log = Path.Combine(a[1], a[0] + ".log"); cmd = Path.Combine(a[1], a[0] + ".cmd");
    var b = a[2].Split(',').Select(int.Parse).ToArray();
    if (a[0] == "wpf") { new WpfWin(b).Run(); return 0; }
    Application.EnableVisualStyles();
    Application.Run(a[0] == "winforms" ? (Form)new WinF(b) : new Plain(a[0], b));
    return 0;
  }
}
class Quiet : Form {
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80; return c; } } // tool window: no taskbar button
}
/// Windows for the tests of pictures. `cover` and `black` have one colour; `shown` and `excluded` have a green field in the
/// middle, but `excluded` asks Windows to leave it out of pictures.
class Plain : Quiet {
  [DllImport("user32")] static extern bool SetWindowDisplayAffinity(IntPtr h, int how);
  void Green(System.Drawing.Graphics to) { using (var green = new System.Drawing.SolidBrush(System.Drawing.Color.FromArgb(0x20, 0xc0, 0x40))) to.FillRectangle(green, ClientSize.Width / 4, ClientSize.Height / 4, ClientSize.Width / 2, ClientSize.Height / 2); }
  public Plain(string kind, int[] b) {
    Text = "pure-computer-test " + kind; StartPosition = FormStartPosition.Manual; Bounds = new System.Drawing.Rectangle(b[0],b[1],b[2],b[3]);
    BackColor = kind == "black" ? System.Drawing.Color.Black : System.Drawing.Color.DarkSlateBlue;
    if (kind == "shown" || kind == "excluded") Paint += (o, e) => Green(e.Graphics);
    Shown += delegate { T.Log("ready", kind != "excluded" || SetWindowDisplayAffinity(Handle, 0x11)); };
  }
}
class WinF : Quiet {
  public WinF(int[] b) {
    Text = "pure-computer-test winforms"; StartPosition = FormStartPosition.Manual; Bounds = new System.Drawing.Rectangle(b[0],b[1],b[2],b[3]);
    bool quiet = false, between = false; var strip = new Panel { Bounds = R(0,0,600,60), BackColor = System.Drawing.Color.Gray }; int presses = 0; var said = new Label { Text = "Pressed 0 times", Bounds = R(215,75,200,20) }; Controls.Add(said);
    var btn = new Button { Text = "Press me", Bounds = R(8,70,200,28) };
    var field = new TextBox { AccessibleName = "Text field", Bounds = R(8,105,300,24), Text = "seed" };
    var rich = new RichTextBox { AccessibleName = "Rich box", Bounds = R(8,135,400,60), Text = "seed rich" };
    var check = new CheckBox { Text = "Check me", Bounds = R(8,200,200,24) };
    var pick = new ComboBox { AccessibleName = "Pick one", Bounds = R(8,230,200,24), DropDownStyle = ComboBoxStyle.DropDownList };
    pick.Items.AddRange(new object[] { "Alpha","Beta","Gamma" }); pick.SelectedIndex = 0;
    var list = new ListBox { AccessibleName = "Scroll area", Bounds = R(8,265,400,120) };
    for (int i = 0; i < 200; i++) list.Items.Add("Row " + i); list.SelectedIndexChanged += delegate { if (!quiet) T.Log("row", list.SelectedItem); };
    var tick = new MenuItem("Wrap lines"); tick.Click += delegate { tick.Checked = !tick.Checked; T.Log("menu", "wrap"); };
    Menu = new MainMenu(new[] { new MenuItem("Tools", new[] { tick, new MenuItem("-"), new MenuItem("Not now") { Enabled = false }, new MenuItem("More", new[] { new MenuItem("Count", delegate { T.Log("menu", "count"); }) }) }) });
    var tabs = new TabControl { Bounds = R(415,65,40,320) }; foreach (var page in new[] { "One", "Two" }) { tabs.TabPages.Add(page); tabs.TabPages[tabs.TabCount - 1].Controls.Add(new Label { Text = "Page " + page }); } tabs.SelectedIndexChanged += delegate { if (!quiet) T.Log("tab", tabs.SelectedTab.Text); }; Controls.Add(tabs);
    var secret = new TextBox { AccessibleName = "Password", UseSystemPasswordChar = true, Text = "hunter2", Bounds = R(8,390,200,24) };
    var remove = new Button { Text = "Delete all", Bounds = R(215,390,90,28) }; var ask = new Button { Text = "Open dialog", Bounds = R(310,390,100,28) }; var dead = new Button { Text = "Cannot press", Enabled = false, Bounds = R(8,425,120,28) };
    Controls.AddRange(new Control[] { strip, btn, field, rich, check, pick, list, secret, remove, ask, dead });
    remove.Click += delegate { T.Log("deleted", 1); }; secret.TextChanged += delegate { T.Log("secret", 1); };
    ask.Click += delegate { var d = new Quiet { Text = "Really remove it?", Bounds = new System.Drawing.Rectangle(Left + 40, Top + 80, 260, 140), StartPosition = FormStartPosition.Manual }; var ok = new Button { Text = "OK", Bounds = R(8,50,80,28), DialogResult = DialogResult.OK }; d.Controls.Add(new Label { Text = "Delete the file?", Bounds = R(8,10,200,20) }); d.Controls.Add(ok); T.Log("dialog", d.ShowDialog(this)); };
    int top = 0; string sel = "";
    btn.Click += delegate { T.Log("click","btn"); said.Text = "Pressed " + ++presses + " times"; };
    field.TextChanged += delegate { if (!quiet) T.Log("field", field.Text); };
    rich.TextChanged += delegate { if (!quiet) T.Log("rich", rich.Text); };
    check.CheckedChanged += delegate { if (!quiet) T.Log("check", check.Checked); };
    pick.DropDown += delegate { T.Log("dropdown", 1); };
    check.CheckedChanged += delegate { if (between) new Quiet { Text = "Something else", Bounds = new System.Drawing.Rectangle(Left + 40, Top + 80, 260, 140), StartPosition = FormStartPosition.Manual }.ShowDialog(this); };
    pick.SelectedIndexChanged += delegate { if (!quiet) T.Log("pick", pick.Text); };
    KeyEventHandler k = (s,e) => T.Log("key", e.KeyCode + (e.Control ? " ctrl" : "")); field.KeyDown += k; rich.KeyDown += k;
    Activated += delegate { T.Log("winfocus",1); }; Deactivate += delegate { T.Log("winblur",1); };
    Shown += delegate { T.Log("ready", System.Diagnostics.Process.GetCurrentProcess().Id); };
    var t = new Timer { Interval = 15 }; t.Tick += delegate {
      if (list.TopIndex != top) { top = list.TopIndex; if (!quiet) T.Log("scroll", top); }
      var s = field.SelectionLength == field.TextLength && field.TextLength > 0 ? "field" : rich.SelectionLength >= rich.TextLength && rich.TextLength > 0 ? "rich" : "";
      if (s != sel) { sel = s; if (s != "") T.Log("selall", s); }
      var c = T.Cmd(); if (c == null) return; quiet = true;
      if (c[1] == "reset") { field.Text = "seed"; rich.Text = "seed rich"; field.Select(0,0); rich.Select(0,0); check.Checked = false; pick.DroppedDown = false; pick.SelectedIndex = 0; list.ClearSelected(); list.TopIndex = 0; top = 0; tabs.SelectedIndex = 0; sel = ""; }
      else if (c[1] == "relabel") btn.Text = "Bitte klicken";
      else if (c[1] == "rows") for (int i = list.Items.Count; i < int.Parse(c[2]); i++) list.Items.Add("Row " + i);
      else if (c[1] == "between") between = true;
      else if (c[1] == "busy") { T.Log("busy", 1); System.Threading.Thread.Sleep(int.Parse(c[2])); }
      else if (c[1] == "color") strip.BackColor = System.Drawing.ColorTranslator.FromHtml("#" + c[2]);
      quiet = false; T.Log("ack", c[0]); }; t.Start();
  }
  static System.Drawing.Rectangle R(int x,int y,int w,int h) { return new System.Drawing.Rectangle(x,y,w,h); }
}
class WpfWin {
  readonly W.Window win = new W.Window();
  public WpfWin(int[] b) {
    win.Title = "pure-computer-test wpf"; win.ShowActivated = false; win.ShowInTaskbar = false; win.WindowStartupLocation = W.WindowStartupLocation.Manual;
    win.Left = b[0]; win.Top = b[1]; win.Width = b[2]; win.Height = b[3];
    var p = new WC.StackPanel();
    var strip = new WC.Border { Height = 60, Background = WM.Brushes.Gray };
    var btn = new WC.Button { Content = "Press me" }; var secret = N(new WC.PasswordBox { Password = "hunter2" }, "Password"); secret.PasswordChanged += delegate { T.Log("secret", 1); }; var field = N(new WC.TextBox { Text = "seed" }, "Text field");
    var rich = N(new WC.RichTextBox { Height = 60 }, "Rich box"); Func<string> rt = () => new W.Documents.TextRange(rich.Document.ContentStart, rich.Document.ContentEnd).Text;
    rich.Document = new W.Documents.FlowDocument(new W.Documents.Paragraph(new W.Documents.Run("seed rich")));
    var check = new WC.CheckBox { Content = "Check me" }; var pick = N(new WC.ComboBox(), "Pick one");
    foreach (var s in new[] { "Alpha","Beta","Gamma" }) pick.Items.Add(new WC.ComboBoxItem { Content = s }); pick.SelectedIndex = 0;
    var list = N(new WC.ListBox { Height = 120 }, "Scroll area"); for (int i = 0; i < 200; i++) list.Items.Add("Row " + i);
    foreach (W.FrameworkElement e in new W.FrameworkElement[] { strip, btn, field, rich, check, pick, list, secret }) { if (e != strip) e.Margin = new W.Thickness(8,4,8,4); p.Children.Add(e); }
    int presses = 0; var said = new WC.TextBlock { Text = "Pressed 0 times" }; p.Children.Add(said);
    win.Content = p; bool quiet = false;
    btn.Click += delegate { T.Log("click","btn"); said.Text = "Pressed " + ++presses + " times"; };
    field.TextChanged += delegate { if (!quiet) T.Log("field", field.Text); };
    rich.TextChanged += delegate { if (!quiet) T.Log("rich", rt()); };
    W.RoutedEventHandler ch = delegate { if (!quiet) T.Log("check", check.IsChecked); }; check.Checked += ch; check.Unchecked += ch;
    pick.DropDownOpened += delegate { T.Log("dropdown", 1); };
    pick.SelectionChanged += delegate { if (!quiet) T.Log("pick", ((WC.ComboBoxItem)pick.SelectedItem).Content); };
    list.AddHandler(WC.ScrollViewer.ScrollChangedEvent, new WC.ScrollChangedEventHandler((s,e) => { if (!quiet && e.VerticalChange != 0) T.Log("scroll", e.VerticalOffset); }));
    win.PreviewKeyDown += (s,e) => T.Log("key", e.Key + ((e.KeyboardDevice.Modifiers & W.Input.ModifierKeys.Control) != 0 ? " ctrl" : ""));
    field.SelectionChanged += delegate { if (!quiet && field.SelectionLength > 0 && field.SelectionLength == field.Text.Length) T.Log("selall","field"); };
    rich.SelectionChanged += delegate { if (!quiet && rich.Selection.Text.Trim().Length > 0 && rich.Selection.Text.Trim() == rt().Trim()) T.Log("selall","rich"); };
    win.Activated += delegate { T.Log("winfocus",1); }; win.Deactivated += delegate { T.Log("winblur",1); };
    win.ContentRendered += delegate { T.Log("ready", System.Diagnostics.Process.GetCurrentProcess().Id); };
    var t = new W.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(15) }; t.Tick += delegate {
      var c = T.Cmd(); if (c == null) return; quiet = true;
      if (c[1] == "reset") { field.Text = "seed"; field.Select(0,0); rich.Document.Blocks.Clear(); rich.Document.Blocks.Add(new W.Documents.Paragraph(new W.Documents.Run("seed rich"))); rich.Selection.Select(rich.Document.ContentStart, rich.Document.ContentStart);
        check.IsChecked = false; pick.IsDropDownOpen = false; pick.SelectedIndex = 0; list.ScrollIntoView(list.Items[0]); W.Input.Keyboard.ClearFocus(); }
      else if (c[1] == "relabel") btn.Content = "Bitte klicken";
      else if (c[1] == "rows") { WC.VirtualizingStackPanel.SetIsVirtualizing(list, false); for (int i = list.Items.Count; i < int.Parse(c[2]); i++) list.Items.Add("Row " + i); }
      else if (c[1] == "user" && c[2] == "hurry") { quiet = false; Hurry(field, c[3], btn); }
      else if (c[1] == "user") { quiet = false; User(c[2] == "press" ? btn : c[2] == "check" ? check : c[2] == "field" ? field : c[2] == "pick" ? pick : c[2] == "row" ? list : (WC.Control)secret, c.Length > 3 ? c[3] : ""); }
      else if (c[1] == "color") strip.Background = new WM.SolidColorBrush((WM.Color)WM.ColorConverter.ConvertFromString("#" + c[2]));
      win.UpdateLayout(); quiet = false; T.Log("ack", c[0]); }; t.Start();
  }
  /// Letter by letter and then a press, all of it waiting in the queue for input already.
  static void Hurry(WC.TextBox field, string text, WC.Button button) {
    Action<Action> queue = act => field.Dispatcher.BeginInvoke(W.Threading.DispatcherPriority.Input, act);
    queue(() => { field.Focus(); field.SelectAll(); });
    foreach (var letter in text) { var typed = letter.ToString(); queue(() => { field.SelectedText = typed; field.CaretIndex = field.Text.Length; }); }
    queue(() => User(button, ""));
  }
  /// What a mouse or a keyboard would have made of this control.
  static void User(WC.Control on, string text) {
    on.Focus();
    var button = on as WC.Primitives.ButtonBase; var field = on as WC.TextBox; var choice = on as WC.ComboBox; var list = on as WC.ListBox; var secret = on as WC.PasswordBox;
    if (button != null) typeof(WC.Primitives.ButtonBase).GetMethod("OnClick", System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic).Invoke(button, null);
    if (field != null) field.Text = text;
    if (secret != null) secret.Password = text;
    if (choice != null) choice.SelectedIndex = 1;
    if (list != null) { list.SelectedIndex = 3; ((W.UIElement)list.ItemContainerGenerator.ContainerFromIndex(3)).Focus(); }
  }
  static TT N<TT>(TT e, string n) where TT : W.DependencyObject { W.Automation.AutomationProperties.SetName(e, n); return e; }
  public void Run() { new W.Application().Run(win); }
}
