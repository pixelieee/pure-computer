// WinForms and WPF test windows, and the plain window used to cover them. They log what they themselves received.
// targets.exe winforms|wpf|cover <outDir> <x,y,w,h>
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
  [STAThread] static void Main(string[] a) {
    log = Path.Combine(a[1], a[0] + ".log"); cmd = Path.Combine(a[1], a[0] + ".cmd");
    var b = a[2].Split(',').Select(int.Parse).ToArray();
    if (a[0] == "wpf") { new WpfWin(b).Run(); return; }
    Application.EnableVisualStyles();
    Application.Run(a[0] == "cover" ? (Form)new Quiet { Text = "CU-PROBE cover", BackColor = System.Drawing.Color.DarkSlateBlue, StartPosition = FormStartPosition.Manual, Bounds = new System.Drawing.Rectangle(b[0],b[1],b[2],b[3]) } : new WinF(b));
  }
}
class Quiet : Form {
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var c = base.CreateParams; c.ExStyle |= 0x80; return c; } } // tool window: no taskbar button
}
class WinF : Quiet {
  public WinF(int[] b) {
    Text = "CU-PROBE winforms"; StartPosition = FormStartPosition.Manual; Bounds = new System.Drawing.Rectangle(b[0],b[1],b[2],b[3]);
    var strip = new Panel { Bounds = R(0,0,600,60), BackColor = System.Drawing.Color.Gray };
    var btn = new Button { Text = "Press me", Bounds = R(8,70,200,28) };
    var field = new TextBox { AccessibleName = "Text field", Bounds = R(8,105,300,24), Text = "seed" };
    var rich = new RichTextBox { AccessibleName = "Rich box", Bounds = R(8,135,400,60), Text = "seed rich" };
    var check = new CheckBox { Text = "Check me", Bounds = R(8,200,200,24) };
    var pick = new ComboBox { AccessibleName = "Pick one", Bounds = R(8,230,200,24), DropDownStyle = ComboBoxStyle.DropDownList };
    pick.Items.AddRange(new object[] { "Alpha","Beta","Gamma" }); pick.SelectedIndex = 0;
    var list = new ListBox { AccessibleName = "Scroll area", Bounds = R(8,265,400,120) };
    for (int i = 0; i < 200; i++) list.Items.Add("Row " + i);
    Controls.AddRange(new Control[] { strip, btn, field, rich, check, pick, list });
    bool quiet = false; int top = 0; string sel = "";
    btn.Click += delegate { T.Log("click","btn"); };
    field.TextChanged += delegate { if (!quiet) T.Log("field", field.Text); };
    rich.TextChanged += delegate { if (!quiet) T.Log("rich", rich.Text); };
    check.CheckedChanged += delegate { if (!quiet) T.Log("check", check.Checked); };
    pick.SelectedIndexChanged += delegate { if (!quiet) T.Log("pick", pick.Text); };
    KeyEventHandler k = (s,e) => T.Log("key", e.KeyCode + (e.Control ? " ctrl" : "")); field.KeyDown += k; rich.KeyDown += k;
    Activated += delegate { T.Log("winfocus",1); }; Deactivate += delegate { T.Log("winblur",1); };
    Shown += delegate { T.Log("ready", System.Diagnostics.Process.GetCurrentProcess().Id); };
    var t = new Timer { Interval = 15 }; t.Tick += delegate {
      if (list.TopIndex != top) { top = list.TopIndex; if (!quiet) T.Log("scroll", top); }
      var s = field.SelectionLength == field.TextLength && field.TextLength > 0 ? "field" : rich.SelectionLength >= rich.TextLength && rich.TextLength > 0 ? "rich" : "";
      if (s != sel) { sel = s; if (s != "") T.Log("selall", s); }
      var c = T.Cmd(); if (c == null) return; quiet = true;
      if (c[1] == "reset") { field.Text = "seed"; rich.Text = "seed rich"; field.Select(0,0); rich.Select(0,0); check.Checked = false; pick.DroppedDown = false; pick.SelectedIndex = 0; list.TopIndex = 0; top = 0; sel = ""; }
      else if (c[1] == "color") strip.BackColor = System.Drawing.ColorTranslator.FromHtml("#" + c[2]);
      quiet = false; T.Log("ack", c[0]); }; t.Start();
  }
  static System.Drawing.Rectangle R(int x,int y,int w,int h) { return new System.Drawing.Rectangle(x,y,w,h); }
}
class WpfWin {
  readonly W.Window win = new W.Window();
  public WpfWin(int[] b) {
    win.Title = "CU-PROBE wpf"; win.ShowActivated = false; win.ShowInTaskbar = false; win.WindowStartupLocation = W.WindowStartupLocation.Manual;
    win.Left = b[0]; win.Top = b[1]; win.Width = b[2]; win.Height = b[3];
    var p = new WC.StackPanel();
    var strip = new WC.Border { Height = 60, Background = WM.Brushes.Gray };
    var btn = new WC.Button { Content = "Press me" }; var field = N(new WC.TextBox { Text = "seed" }, "Text field");
    var rich = N(new WC.RichTextBox { Height = 60 }, "Rich box"); Func<string> rt = () => new W.Documents.TextRange(rich.Document.ContentStart, rich.Document.ContentEnd).Text;
    rich.Document = new W.Documents.FlowDocument(new W.Documents.Paragraph(new W.Documents.Run("seed rich")));
    var check = new WC.CheckBox { Content = "Check me" }; var pick = N(new WC.ComboBox(), "Pick one");
    foreach (var s in new[] { "Alpha","Beta","Gamma" }) pick.Items.Add(new WC.ComboBoxItem { Content = s }); pick.SelectedIndex = 0;
    var list = N(new WC.ListBox { Height = 120 }, "Scroll area"); for (int i = 0; i < 200; i++) list.Items.Add("Row " + i);
    foreach (W.FrameworkElement e in new W.FrameworkElement[] { strip, btn, field, rich, check, pick, list }) { if (e != strip) e.Margin = new W.Thickness(8,4,8,4); p.Children.Add(e); }
    win.Content = p; bool quiet = false;
    btn.Click += delegate { T.Log("click","btn"); };
    field.TextChanged += delegate { if (!quiet) T.Log("field", field.Text); };
    rich.TextChanged += delegate { if (!quiet) T.Log("rich", rt()); };
    W.RoutedEventHandler ch = delegate { if (!quiet) T.Log("check", check.IsChecked); }; check.Checked += ch; check.Unchecked += ch;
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
      else if (c[1] == "color") strip.Background = new WM.SolidColorBrush((WM.Color)WM.ColorConverter.ConvertFromString("#" + c[2]));
      win.UpdateLayout(); quiet = false; T.Log("ack", c[0]); }; t.Start();
  }
  static TT N<TT>(TT e, string n) where TT : W.DependencyObject { W.Automation.AutomationProperties.SetName(e, n); return e; }
  public void Run() { new W.Application().Run(win); }
}
