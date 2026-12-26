// Tests the native helper against test windows of our own, on a desktop that nobody sees. Nothing appears on the
// user's screen. The Electron part runs when DESKHAND_ELECTRON names an electron.exe.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

if (process.platform !== "win32") {
  console.log("The native tests need Windows.");
  process.exit(0);
}
const root = resolve(import.meta.dirname, "..");
const out = join(root, "dist", "test-native");
const source = join(root, "test", "native");
const framework = join(process.env.SystemRoot ?? "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319");
const wpf = ["PresentationFramework", "PresentationCore", "WindowsBase"].map((name) => `/r:${join(framework, "WPF", name)}.dll`);
mkdirSync(out, { recursive: true });
const compile = (name, ...args) =>
  execFileSync(join(framework, "csc.exe"), ["/nologo", "/platform:x64", "/target:exe", `/out:${name}.exe`, ...args, join(source, `${name}.cs`)], {
    cwd: out,
    stdio: ["ignore", "inherit", "inherit"],
    windowsHide: true,
  });
compile("desk");
compile("targets", ...wpf, "/r:System.Xaml.dll", "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll");
const run = spawnSync(join(out, "desk.exe"), ["120", process.execPath, join(source, "native.test.mjs")], {
  stdio: ["ignore", "inherit", "inherit"],
  windowsHide: true,
});
process.exit(run.status ?? 1);
