// The pipe to the native helper: time limits, a helper that dies, and what is known to have been sent.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { HelperProcess } from "../dist/helper.js";

const script = join(import.meta.dirname, "fixtures", "helper-process.mjs");
const start = (t, ...args) => {
  const helper = new HelperProcess({ command: process.execPath, args: [script, ...args], timeout: 1000 });
  t.after(() => helper.close());
  return helper;
};
const failure = (helper, node) => helper.request("act", { node }).then(assert.fail, ({ code, sent }) => ({ code, sent }));

test("a request that hangs ends the helper, and says whether its action had gone out", async (t) => {
  const helper = start(t);
  assert.deepEqual(await failure(helper, "hang"), { code: "timeout", sent: true });
  assert.deepEqual(await failure(helper, "silent"), { code: "timeout", sent: false });
  assert.deepEqual(await helper.request("windows", {}), []);
  assert.equal(helper.generation, 3); // Element numbers of the first two mean nothing now.
});

test("a helper that crashes or talks nonsense fails what waits for it", async (t) => {
  const helper = start(t);
  assert.deepEqual(await failure(helper, "refuse"), { code: "disabled", sent: false });
  assert.deepEqual(await failure(helper, "crash"), { code: "lost", sent: true });
  assert.deepEqual(await failure(helper, "garbage"), { code: "lost", sent: false });
});

test("a stop reaches the helper while it is busy", async (t) => {
  const helper = start(t);
  const waiting = failure(helper, "wait");
  await helper.request("windows", {});
  helper.stop();
  assert.deepEqual(await waiting, { code: "stopped", sent: false });
});

test("a helper of another version and one that does not start are said to be so", async (t) => {
  await assert.rejects(start(t, "7").request("windows", {}), /another version/);
  const missing = new HelperProcess({ command: join(import.meta.dirname, "no-such-helper") });
  await assert.rejects(missing.request("windows", {}), /could not be started/);
});

test("the helper's source has no call that could disturb the user", () => {
  const folder = join(import.meta.dirname, "..", "helper");
  // Front.cs puts a window in front when the user has asked for it, and only `show` leads there. The others are for a
  // step with the mouse and the keyboard that the user has lent, and only `foreground` in a request leads there.
  const lent = ["Front.cs", "Guard.cs", "Lent.cs", "Lookout.cs", "Strokes.cs"];
  const files = readdirSync(folder).filter((file) => !lent.includes(file));
  const source = files.map((file) => readFileSync(join(folder, file), "utf8").replace(/^\s*\/\/.*$/gm, "")).join("\n");
  const forbidden =
    /SetForegroundWindow|BringWindowToTop|SwitchToThisWindow|SetActiveWindow|(?<!Auto)SetFocus\b|SendInput|mouse_event|keybd_event|SetCursorPos|SetWindowPos|ShowWindow|AttachThreadInput|SetKeyboardState|0x20[0-9A-E]\b/i;
  assert.equal(forbidden.exec(source)?.[0], undefined);
  assert.deepEqual(source.match(/.*\bFront\..*/g), ['      case "show": return Front.Show(Win.Find(request));']);
  assert.deepEqual(
    source.match(/.*\b(Guard|Lent|Lookout|Strokes)\..*/g).map((line) => line.trim()),
    [
      'else if (lent) done = Lent.Perform(window, target, e, what, Program.Text(request, "value"), settle);',
      'if (args.Length == 5 && args[0] == "guard") return Guard.Wait(args.Skip(1).ToArray());',
    ],
  );
  assert.match(source, /bool lent = Program\.Flag\(request, "foreground"\);/);
  assert.match(source, /AutoSetFocus = 0/);
  assert.doesNotMatch(source, /SetWindowsHook|GetAsyncKeyState|GetKeyState|GetKeyboardState|RawInput|RegisterHotKey/i, "nor listens to keys");
});
