// Compiles the native helper with the C# compiler that is part of Windows. Elsewhere there is nothing to compile.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const out = join(root, "dist", "helper");
const framework = join(process.env.SystemRoot ?? "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319");
const run = (file, args) => {
  try {
    execFileSync(file, args, { cwd: out, stdio: "pipe", windowsHide: true });
  } catch (error) {
    console.error(`${error.stdout ?? ""}${error.stderr ?? ""}`.trim() || error.message);
    process.exit(1);
  }
};

if (process.platform !== "win32") {
  console.log("pure-computer helper: Windows only for now, not built here");
} else {
  mkdirSync(out, { recursive: true });
  // The wrapper for UI Automation is made from the description that Windows ships in its own library, once.
  if (!existsSync(join(out, "UIA.dll"))) {
    run("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(root, "scripts", "make-uia.ps1"), out]);
  }
  const sources = readdirSync(join(root, "helper"), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".cs"))
    .map((entry) => join(root, "helper", entry.name));
  const flags = ["/nologo", "/optimize", "/target:exe", "/platform:x64", "/out:pure-computer-helper.exe", "/link:UIA.dll"];
  // The last five are for Windows.Graphics.Capture, which .NET knows from the descriptions that come with Windows.
  const metadata = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WinMetadata");
  const libraries = [
    "System.Drawing.dll",
    "System.Web.Extensions.dll",
    ...["Windows.Foundation.winmd", "Windows.Graphics.winmd"].map((file) => join(metadata, file)),
    ...["System.Runtime.dll", "System.Runtime.WindowsRuntime.dll", "System.Runtime.InteropServices.WindowsRuntime.dll"].map((file) =>
      join(framework, file),
    ),
  ];
  run(join(framework, "csc.exe"), [...flags, ...libraries.map((file) => `/r:${file}`), ...sources]);
}
