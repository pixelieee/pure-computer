// The picture of a window from the system's own composition (Windows.Graphics.Capture), for programs that draw with the
// graphics card and give nothing when they are asked to draw themselves. Slower, and not there on a desktop that is
// not shown.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.WindowsRuntime;
using System.Threading;
using Windows.Graphics.Capture;
using Windows.Graphics.DirectX;
using Windows.Graphics.DirectX.Direct3D11;

static class Capture {
  [ComImport, Guid("3628E81B-3CAC-4C60-B7F4-23CE0E0C3356"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IForWindow { IntPtr CreateForWindow(IntPtr window, [In] ref Guid kind); }
  [ComImport, Guid("A9B3D012-3DF2-4EE3-B8D1-8695F457D3C1"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAccess { IntPtr GetInterface([In] ref Guid kind); }
  [StructLayout(LayoutKind.Sequential)] struct Mapped { public IntPtr data; public int row, depth; }
  // Direct3D has no .NET wrapper in Windows, so its methods are called by their place in the interface.
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int CreateTexture2D(IntPtr device, int[] description, IntPtr initial, out IntPtr texture);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void GetDescription(IntPtr texture, [Out] int[] description);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void CopyResource(IntPtr context, IntPtr to, IntPtr from);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Map(IntPtr context, IntPtr resource, int part, int kind, int flags, out Mapped mapped);
  [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate void Unmap(IntPtr context, IntPtr resource, int part);
  [DllImport("d3d11")] static extern int D3D11CreateDevice(IntPtr adapter, int type, IntPtr software, int flags, IntPtr levels, int count, int version, out IntPtr device, IntPtr level, out IntPtr context);
  [DllImport("d3d11")] static extern int CreateDirect3D11DeviceFromDXGIDevice(IntPtr dxgi, out IntPtr device);

  const int FirstFrameMs = 1000;
  static IntPtr device, context;
  static IDirect3DDevice shared;

  static T Method<T>(IntPtr of, int place) { return (T)(object)Marshal.GetDelegateForFunctionPointer(Marshal.ReadIntPtr(Marshal.ReadIntPtr(of), place * IntPtr.Size), typeof(T)); }
  static void Must(int result) { Marshal.ThrowExceptionForHR(result); }

  static void Prepare() {
    if (shared != null) return;
    Must(D3D11CreateDevice(IntPtr.Zero, 1, IntPtr.Zero, 0x20, IntPtr.Zero, 0, 7, out device, IntPtr.Zero, out context));
    var kind = new Guid("54ec77fa-1377-44e6-8c32-88fd5f44c84c");
    IntPtr dxgi, wrapped;
    Must(Marshal.QueryInterface(device, ref kind, out dxgi));
    Must(CreateDirect3D11DeviceFromDXGIDevice(dxgi, out wrapped));
    Marshal.Release(dxgi);
    shared = (IDirect3DDevice)Marshal.GetObjectForIUnknown(wrapped);
    Marshal.Release(wrapped);
  }

  /// Throws when the system gives no picture of this window.
  public static Bitmap Take(IntPtr window) {
    var factory = (IForWindow)WindowsRuntimeMarshal.GetActivationFactory(typeof(GraphicsCaptureItem));
    var kind = new Guid("79C3F95B-31F7-4EC2-A464-632EF5D30760");
    var made = factory.CreateForWindow(window, ref kind);
    var item = (GraphicsCaptureItem)Marshal.GetObjectForIUnknown(made);
    Marshal.Release(made);
    Prepare();
    using (var pool = Direct3D11CaptureFramePool.CreateFreeThreaded(shared, DirectXPixelFormat.B8G8R8A8UIntNormalized, 1, item.Size)) using (var session = pool.CreateCaptureSession(item)) {
      // Without this Windows draws a yellow edge around the user's window. Versions before Windows 11 cannot leave it out.
      try { session.IsBorderRequired = false; } catch (Exception) { }
      session.IsCursorCaptureEnabled = false;
      session.StartCapture();
      for (var watch = Stopwatch.StartNew(); watch.ElapsedMilliseconds < FirstFrameMs; Thread.Sleep(2)) using (var frame = pool.TryGetNextFrame()) if (frame != null) return Read(frame);
      throw new TimeoutException();
    }
  }

  static Bitmap Read(Direct3D11CaptureFrame frame) {
    var kind = new Guid("6f15aaf2-d208-4e89-9ab4-489535d34f9c");
    IntPtr source = ((IAccess)(object)frame.Surface).GetInterface(ref kind), copy = IntPtr.Zero;
    try {
      var description = new int[11];
      Method<GetDescription>(source, 10)(source, description);
      description[7] = 3; // A copy that the processor may read, and nothing else.
      description[8] = 0;
      description[9] = 0x20000;
      description[10] = 0;
      Must(Method<CreateTexture2D>(device, 5)(device, description, IntPtr.Zero, out copy));
      Method<CopyResource>(context, 47)(context, copy, source);
      Mapped mapped;
      Must(Method<Map>(context, 14)(context, copy, 0, 1, 0, out mapped));
      try {
        using (var view = new Bitmap(frame.ContentSize.Width, frame.ContentSize.Height, mapped.row, PixelFormat.Format32bppRgb, mapped.data)) return new Bitmap(view);
      } finally { Method<Unmap>(context, 15)(context, copy, 0); }
    } finally {
      if (copy != IntPtr.Zero) Marshal.Release(copy);
      Marshal.Release(source);
    }
  }
}
