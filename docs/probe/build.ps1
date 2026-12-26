# Builds the probe with the C# compiler that ships with Windows. Nothing is installed.
$ErrorActionPreference='Stop'; Set-Location $PSScriptRoot; $fw='C:\Windows\Microsoft.NET\Framework64\v4.0.30319'; $csc="$fw\csc.exe"; $w="$fw\WPF"; $m='C:\Windows\System32\WinMetadata'
if (-not (Test-Path UIA.dll)) { throw 'UIA.dll missing: run make-uia.ps1 first' }
& $csc /nologo /target:winexe /platform:x64 /out:targets.exe "/r:$w\PresentationFramework.dll" "/r:$w\PresentationCore.dll" "/r:$w\WindowsBase.dll" /r:System.Xaml.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll targets.cs
& $csc /nologo /target:exe /platform:x64 /out:desk.exe desk.cs
& $csc /nologo /target:exe /platform:x64 /out:probe.exe /link:UIA.dll "/r:$m\Windows.Foundation.winmd" "/r:$m\Windows.Graphics.winmd" "/r:$fw\System.Runtime.dll" "/r:$fw\System.Runtime.InteropServices.WindowsRuntime.dll" "/r:$fw\System.Runtime.WindowsRuntime.dll" /r:System.Drawing.dll probe.cs native.cs wgc.cs
