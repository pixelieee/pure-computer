# Builds UIA.dll, the .NET wrapper for Windows' own UI Automation type library. Needs Windows PowerShell 5.1.
param([Parameter(Mandatory)][string]$Folder)
Set-Location $Folder; [Environment]::CurrentDirectory = $Folder
Add-Type -TypeDefinition @'
using System; using System.Reflection; using System.Runtime.InteropServices;
public class UiaSink : ITypeLibImporterNotifySink {
  public void ReportEvent(ImporterEventKind k, int c, string m) { }
  public Assembly ResolveRef(object o) { return null; }
  [DllImport("oleaut32.dll", CharSet = CharSet.Unicode, PreserveSig = false)] static extern void LoadTypeLibEx(string f, int kind, [MarshalAs(UnmanagedType.Interface)] out object lib);
  public static void Make() { object t; LoadTypeLibEx(@"C:\Windows\System32\UIAutomationCore.dll", 2, out t); new TypeLibConverter().ConvertTypeLibToAssembly(t, "UIA.dll", 0, new UiaSink(), null, null, "UIA", null).Save("UIA.dll"); }
}
'@
[UiaSink]::Make()
