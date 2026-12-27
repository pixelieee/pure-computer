// The menus of a classic window, read and used without opening them: a menu that opens lies over whatever the user is
// looking at. The entries come from the menu itself, and an entry is chosen by the notice that a user's choice sends.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

static class Menu {
  [StructLayout(LayoutKind.Sequential)] struct Info { public int size, mask, type, state; public int id; public IntPtr sub, on, off, data, text; public int length; public IntPtr bitmap; }
  [StructLayout(LayoutKind.Sequential)] struct MenuInfo { public int size, mask, style, max; public IntPtr back; public int help; public IntPtr data; }
  [DllImport("user32")] public static extern IntPtr GetMenu(IntPtr window);
  [DllImport("user32")] public static extern int GetMenuItemCount(IntPtr menu);
  [DllImport("user32")] static extern IntPtr GetSubMenu(IntPtr menu, int position);
  [DllImport("user32", EntryPoint = "GetMenuItemInfoW", CharSet = CharSet.Unicode)] static extern bool GetMenuItemInfo(IntPtr menu, int position, bool byPosition, ref Info info);
  [DllImport("user32", EntryPoint = "GetMenuStringW", CharSet = CharSet.Unicode)] static extern int GetMenuString(IntPtr menu, int position, StringBuilder text, int max, int flags);
  [DllImport("user32")] static extern bool GetMenuInfo(IntPtr menu, ref MenuInfo info);
  [DllImport("user32")] static extern bool IsWindowEnabled(IntPtr window);
  [DllImport("user32", EntryPoint = "PostMessageW")] static extern bool PostMessage(IntPtr window, int message, IntPtr w, IntPtr l);
  [DllImport("user32", EntryPoint = "SendMessageTimeoutW")] static extern IntPtr SendMessage(IntPtr window, int message, IntPtr w, IntPtr l, int flags, int ms, out IntPtr result);

  const int MaxDepth = 4;

  /// One entry: where it is, and what it was when it was read.
  public class Entry {
    public IntPtr Of; public int Position, Id, Depth; public string Name, Path; public bool Disabled, Checked, Opens;
  }

  /// The entries below the entry of the menu bar at `position`, in order.
  public static List<Entry> Below(IntPtr window, int position) {
    var entries = new List<Entry>();
    var bar = GetMenu(window);
    var info = new MenuInfo { size = Marshal.SizeOf(typeof(MenuInfo)), mask = 0x10 };
    // Some programs want to hear of positions instead of numbers; those are left to the user.
    if (GetMenuInfo(bar, ref info) && (info.style & 0x08000000) != 0) return entries;
    Add(window, GetSubMenu(bar, position), position, 1, position.ToString(), entries);
    return entries;
  }

  static void Add(IntPtr window, IntPtr menu, int position, int depth, string path, List<Entry> entries) {
    if (menu == IntPtr.Zero || depth > MaxDepth) return;
    IntPtr ignored;
    // Programs set what is grey and what is ticked when a menu is about to open.
    if (IsWindowEnabled(window)) SendMessage(window, 0x117, menu, (IntPtr)position, 2, 200, out ignored);
    for (int i = 0, count = GetMenuItemCount(menu); i < count; i++) {
      var entry = Read(menu, i);
      if (entry == null) continue;
      entry.Depth = depth;
      entry.Path = path + "." + i;
      entries.Add(entry);
      if (entry.Opens) Add(window, GetSubMenu(menu, i), i, depth + 1, entry.Path, entries);
    }
  }

  /// An entry, or null for a line between entries and for one that the program draws itself.
  static Entry Read(IntPtr menu, int position) {
    var info = new Info { size = Marshal.SizeOf(typeof(Info)), mask = 0x1 | 0x2 | 0x4 | 0x100 };
    if (!GetMenuItemInfo(menu, position, true, ref info) || (info.type & 0x800) != 0) return null;
    var text = new StringBuilder(512);
    GetMenuString(menu, position, text, text.Capacity, 0x400);
    var name = text.ToString().Split('\t')[0].Replace("&&", "\u0001").Replace("&", "").Replace('\u0001', '&').Trim();
    if (name == "") return null;
    return new Entry { Of = menu, Position = position, Id = info.id, Name = name, Disabled = (info.state & 0x3) != 0, Checked = (info.state & 0x8) != 0, Opens = info.sub != IntPtr.Zero };
  }

  public static void Choose(IntPtr window, Entry entry) {
    var now = Read(entry.Of, entry.Position);
    if (now == null || now.Name != entry.Name || now.Id != entry.Id) throw new Fail("changed", "The menu is not what it was.");
    if (now.Disabled) throw new Fail("disabled", "The menu entry is disabled.");
    if (now.Opens) throw new Fail("dropdown", "This opens a menu over the user's windows. Its entries can be used directly.");
    Program.Sending();
    if (!PostMessage(window, 0x111, (IntPtr)(entry.Id & 0xffff), IntPtr.Zero)) throw new Fail("internal", "The choice could not be sent.");
  }
}
