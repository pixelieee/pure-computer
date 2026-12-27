// Tests the native helper against test windows of our own, on a desktop that nobody sees. Nothing appears on the
// user's screen. The Electron part runs when PURE_COMPUTER_ELECTRON names an electron.exe. With the word `everyday` and the
// name of a program, or with `everyday-routines` or `everyday-teach`, it uses programs that come with Windows instead.
// `visible` is for the machines of the checks only: the desktop that people see, in several scalings, with real input.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

if (process.platform !== "win32") {
  console.log("The native tests need Windows.");
  process.exit(0);
}
if (process.argv[2] === "visible" && (process.env.GITHUB_ACTIONS !== "true" || process.env.RUNNER_ENVIRONMENT !== "github-hosted")) {
  console.log("These tests take the screen, the mouse and the keyboard. They run only on a machine that is thrown away.");
  process.exit(1);
}
const root = resolve(import.meta.dirname, "..");
const out = join(root, "dist", "test-native");
const source = join(root, "test", "native");
const framework = join(process.env.SystemRoot ?? "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319");
const wpf = ["PresentationFramework", "PresentationCore", "WindowsBase"].map((name) => `/r:${join(framework, "WPF", name)}.dll`);
mkdirSync(out, { recursive: true });
const compile = (name, ...args) =>
  execFileSync(
    join(framework, "csc.exe"),
    ["/nologo", "/platform:x64", "/target:exe", `/out:${name}.exe`, ...args, join(source, `${name}.cs`), join(source, "place.cs")],
    {
      cwd: out,
      stdio: ["ignore", "inherit", "inherit"],
      windowsHide: true,
    },
  );
compile("desk");
compile("user");
compile("hands");
compile("screen");
compile("targets", ...wpf, "/r:System.Xaml.dll", "/r:System.Windows.Forms.dll", "/r:System.Drawing.dll");
const [kind, ...rest] = process.argv.slice(2);
let failed = false;
const run = (place, file, ...args) => {
  const seconds = kind === "speed" || kind === "hurry" ? "900" : "300";
  const reporter = file.endsWith(".test.mjs") ? ["--test-reporter=spec"] : [];
  const words = [place, seconds, process.execPath, ...reporter, join(source, file), ...args];
  if (spawnSync(join(out, "desk.exe"), words, { stdio: ["ignore", "inherit", "inherit"], windowsHide: true }).status !== 0) failed = true;
};
const screen = (...size) => execFileSync(join(out, "screen.exe"), size.map(String), { stdio: "inherit" });

if (kind === "visible") {
  run("hidden", "lent.test.mjs");
  run("visible", "lent.test.mjs");
  run("visible", "visible.test.mjs");
  run("visible", "pictures.test.mjs");
  for (const percent of [125, 150, 175]) {
    screen(1920, 1080, percent);
    run("visible", "pictures.test.mjs");
    if (percent !== 150) continue;
    run("visible", "lent.test.mjs");
    run("visible", "native.test.mjs");
  }
  screen(1024, 768, 100);
} else {
  for (const file of kind ? [`${kind}.mjs`] : ["native.test.mjs", "teach.test.mjs", "library.test.mjs", "pictures.test.mjs"])
    run("hidden", file, ...rest);
}
process.exit(failed ? 1 : 0);
