// One picture of one of our own windows through Windows.Graphics.Capture. Returns the colour at a point of the frame.
using System; using System.Runtime.InteropServices; using System.Runtime.InteropServices.WindowsRuntime; using System.Threading;
using Windows.Graphics.Capture; using Windows.Graphics.DirectX; using Windows.Graphics.DirectX.Direct3D11;
[ComImport, Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IItemInterop { IntPtr CreateForWindow(IntPtr w, [In] ref Guid iid); }
[ComImport, Guid("A9B3D012-3DF2-4EE3-B8D1-8695F457D3C1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IDxgiAccess { IntPtr GetInterface([In] ref Guid iid); }
static class Wgc {
  [DllImport("d3d11")] static extern int D3D11CreateDevice(IntPtr a, int type, IntPtr s, int flags, IntPtr fl, int n, int sdk, out IntPtr dev, IntPtr lvl, out IntPtr ctx);
  [DllImport("d3d11")] static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr d, out IntPtr g);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int CreateTex(IntPtr t, int[] desc, IntPtr init, out IntPtr tex);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void GetDesc(IntPtr t, [Out] int[] desc);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void Copy(IntPtr t, IntPtr dst, IntPtr src);
  [StructLayout(LayoutKind.Sequential)] struct Mapped { public IntPtr p; public int row, depth; }
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Map(IntPtr t, IntPtr r, int sub, int type, int flags, out Mapped m);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void Unmap(IntPtr t, IntPtr r, int sub);
  static T V<T>(IntPtr o, int i) { return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(o), i * IntPtr.Size), typeof(T)); }
  static IntPtr dev, ctx; static IDirect3DDevice d; public static string Border = "?";
  static void Init() { if (d != null) return; Marshal.ThrowExceptionForHR(D3D11CreateDevice(IntPtr.Zero, 1, IntPtr.Zero, 0x20, IntPtr.Zero, 0, 7, out dev, IntPtr.Zero, out ctx));
    var iid = new Guid("54ec77fa-1377-44e6-8c32-88fd5f44c84c"); IntPtr dx, g; Marshal.ThrowExceptionForHR(Marshal.QueryInterface(dev, ref iid, out dx)); Marshal.ThrowExceptionForHR(CreateDirect3D11DeviceFromDXGIDevice(dx, out g)); d = (IDirect3DDevice)Marshal.GetObjectForIUnknown(g); }
  public static int Pixel(IntPtr hwnd, int x, int y, out int w, out int h) {
    if (!N.IsMine(hwnd)) throw new Exception("guard"); Init();
    var f = (IItemInterop)WindowsRuntimeMarshal.GetActivationFactory(typeof(GraphicsCaptureItem)); var iid = new Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760");
    var item = (GraphicsCaptureItem)Marshal.GetObjectForIUnknown(f.CreateForWindow(hwnd, ref iid));
    using (var pool = Direct3D11CaptureFramePool.CreateFreeThreaded(d, DirectXPixelFormat.B8G8R8A8UIntNormalized, 1, item.Size)) using (var s = pool.CreateCaptureSession(item)) {
      try { s.IsBorderRequired = false; Border = "off"; } catch (Exception e) { Border = e.GetType().Name; } try { s.IsCursorCaptureEnabled = false; } catch { }
      s.StartCapture(); Direct3D11CaptureFrame fr = null; var sw = System.Diagnostics.Stopwatch.StartNew(); while (fr == null && sw.ElapsedMilliseconds < 1000) { fr = pool.TryGetNextFrame(); if (fr == null) Thread.Sleep(2); }
      if (fr == null) throw new Exception("no frame in 1 s");
      using (fr) { w = fr.ContentSize.Width; h = fr.ContentSize.Height; var ti = new Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c"); var src = ((IDxgiAccess)(object)fr.Surface).GetInterface(ref ti);
        var desc = new int[11]; V<GetDesc>(src, 10)(src, desc); desc[7] = 3; desc[8] = 0; desc[9] = 0x20000; desc[10] = 0; IntPtr st; Marshal.ThrowExceptionForHR(V<CreateTex>(dev, 5)(dev, desc, IntPtr.Zero, out st));
        V<Copy>(ctx, 47)(ctx, st, src); Mapped m; Marshal.ThrowExceptionForHR(V<Map>(ctx, 14)(ctx, st, 0, 1, 0, out m)); var c = Marshal.ReadInt32(m.p, y * m.row + x * 4) & 0xffffff; V<Unmap>(ctx, 15)(ctx, st, 0); Marshal.Release(st); Marshal.Release(src); return c; } } }
}
