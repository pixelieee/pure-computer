// What only the desktop that people see can show: which window is in front. Runs on a machine that is thrown away.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { ask, assertTestDesktop, electron, TestWindow } from "./windows.mjs";

assert.equal(assertTestDesktop(), "visible");
const hands = (...args) => execFileSync(join(resolve(import.meta.dirname, "..", ".."), "dist", "test-native", "hands.exe"), args.map(String));
const front = () => Number(ask("front"));
let host;
let target;
let other;
before(async () => {
  assert.ok(electron, "PURE_COMPUTER_ELECTRON names an electron.exe");
  host = new TestWindow("electron", 0);
  target = new TestWindow("winforms", 0);
  other = new TestWindow("cover", 1);
  for (const window of [host, target, other]) assert.ok(await window.logged(/^ready/, 0, 15_000));
});
after(() => Promise.all([host, target, other].map((window) => window?.close())));

/** The host shows the window with the library. Gives what the library answered. */
async function show() {
  const from = host.log().length;
  await host.order(`show ${target.child.pid}`);
  assert.ok(await host.logged(/^shown/, from, 10_000), host.log().slice(from));
  return /\|shown\|(.*)/.exec(host.log().slice(from))[1];
}

test("a host that the user is in can put a window in front", async () => {
  hands("front", host.child.pid);
  hands("click", "150,110");
  for (let i = 0; i < 40 && front() !== host.child.pid; i++);
  assert.equal(front(), host.child.pid, "the click made the host the front window");
  assert.equal(await show(), "true");
  assert.equal(front(), target.child.pid);
});

test("a host that the user is not in is told whether Windows let it", async (t) => {
  hands("front", other.child.pid);
  hands("click", "600,400");
  for (let i = 0; i < 40 && front() !== other.child.pid; i++);
  assert.equal(front(), other.child.pid, "the click made the other window the front one");
  const shown = await show();
  t.diagnostic(`shown ${shown}`);
  assert.equal(shown, String(front() === target.child.pid));
});
