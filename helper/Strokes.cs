// Real input of the whole computer, as a mouse and a keyboard make it. Everything that is pressed is let go in the same
// call. Windows still takes it one by one, so what is down when this process dies in the middle is left to `Guard`.
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

static class Strokes {
  [StructLayout(LayoutKind.Sequential)] struct Mouse { public int x, y, data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct Key { public ushort code, scan; public int flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct Either { [FieldOffset(0)] public Mouse mouse; [FieldOffset(0)] public Key key; }
  [StructLayout(LayoutKind.Sequential)] struct Input { public int type; public Either what; }
  [DllImport("user32")] static extern int SendInput(int count, Input[] inputs, int size);
  [DllImport("user32")] static extern int GetSystemMetrics(int which);
  [DllImport("user32")] static extern short GetAsyncKeyState(int key);
  [DllImport("user32")] static extern bool GetCursorPos(out Win.Point point);

  /// Goes with every input of ours, so that `Lookout` can tell it from the user's.
  public static readonly IntPtr Mark = new IntPtr(0x70757265);

  const int Move = 1, LeftDown = 2, LeftUp = 4, RightDown = 8, RightUp = 16, WholeDesktop = 0x4000, Absolute = 0x8000;
  const int Extended = 1, Up = 2, Letter = 4;
  static readonly Dictionary<string, int> Named = new Dictionary<string, int> {
    { "Ctrl", 17 }, { "Shift", 16 }, { "Alt", 18 }, { "Enter", 13 }, { "Escape", 27 }, { "Tab", 9 }, { "Space", 32 }, { "Backspace", 8 },
    { "PageUp", 33 }, { "PageDown", 34 }, { "End", 35 }, { "Home", 36 }, { "Left", 37 }, { "Up", 38 }, { "Right", 39 }, { "Down", 40 }, { "Delete", 46 } };

  static Input Pointer(int flags, int x = 0, int y = 0) { return new Input { what = new Either { mouse = new Mouse { flags = flags, x = x, y = y, extra = Mark } } }; }
  static Input Stroke(int code, int scan, int flags) { return new Input { type = 1, what = new Either { key = new Key { code = (ushort)code, scan = (ushort)scan, flags = flags, extra = Mark } } }; }

  static void Send(params Input[] inputs) {
    if (SendInput(inputs.Length, inputs, Marshal.SizeOf(typeof(Input))) != inputs.Length) throw new Fail("unavailable", "Windows did not take the input.");
  }

  public static void Nothing() { Send(Pointer(Move)); }

  public static Win.Point Position() { Win.Point point; GetCursorPos(out point); return point; }

  /// Moves the pointer to a point of the screen.
  public static void Go(Win.Point to) {
    int left = GetSystemMetrics(76), top = GetSystemMetrics(77), width = GetSystemMetrics(78), height = GetSystemMetrics(79);
    // Windows counts 65536 steps across all screens and rounds down; the middle of the pixel is safe from that.
    Send(Pointer(Move | Absolute | WholeDesktop, (int)(((to.X - left) * 65536L + 32768) / width), (int)(((to.Y - top) * 65536L + 32768) / height)));
  }

  public static void Click() {
    bool swapped = GetSystemMetrics(23) != 0;
    Send(Pointer(swapped ? RightDown : LeftDown), Pointer(swapped ? RightUp : LeftUp));
  }

  /// Whether a key or a button is down. A letter that is typed counts as the key 231.
  public static bool Down(int key) { return GetAsyncKeyState(key) < 0; }

  /// Lets go of every key and button that is down.
  public static void LetGo() {
    for (int key = 1; key < 255; key++) if (Down(key)) Send(key == 1 ? Pointer(LeftUp) : key == 2 ? Pointer(RightUp) : Stroke(key, 0, Up));
  }

  /// One letter as a program gets it, whatever the keyboard's language is.
  public static void Type(string letter) {
    var all = new List<Input>(); // Two halves for those outside the basic plane, such as an emoji.
    foreach (var half in letter) { all.Add(Stroke(0, half, Letter)); all.Add(Stroke(0, half, Letter | Up)); }
    Send(all.ToArray());
  }

  /// Keys that are held together, such as `Ctrl+B`. Null when one of them has no such name.
  public static int[] Parse(string keys) {
    var codes = new List<int>();
    foreach (var name in keys.Split('+')) {
      int code, number;
      if (Named.TryGetValue(name, out code)) codes.Add(code);
      else if (name.Length == 1 && (name[0] >= 'A' && name[0] <= 'Z' || name[0] >= '0' && name[0] <= '9')) codes.Add(name[0]);
      else if (name.Length > 1 && name[0] == 'F' && int.TryParse(name.Substring(1), out number) && number >= 1 && number <= 12) codes.Add(111 + number);
      else return null;
    }
    return codes.ToArray();
  }

  public static void Press(int[] keys) {
    var all = new List<Input>();
    foreach (var key in keys) all.Add(Stroke(key, 0, key >= 33 && key <= 46 ? Extended : 0));
    for (int i = keys.Length - 1; i >= 0; i--) all.Add(Stroke(keys[i], 0, Up | (keys[i] >= 33 && keys[i] <= 46 ? Extended : 0)));
    Send(all.ToArray());
  }
}
