// The library against real windows: a stop in the middle of the work, and a program that is started.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { createHand, programKey } from "../../dist/index.js";
import { startHelper } from "../../dist/helper.js";
import { assertTestDesktop, programs, TestWindow } from "./windows.mjs";

assertTestDesktop();
const charmap = join(process.env.SystemRoot, "System32", "charmap.exe");
const allowed = new Map([...programs, charmap].map((path) => [programKey(path), "act"]));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
let window;
let hand;
let field;

before(async () => {
  window = new TestWindow("winforms");
  assert.ok(await window.logged(/^ready/, 0, 15_000), "the window opened");
  hand = createHand({ permissions: () => allowed, ask: async () => false });
  const [{ ref }] = await hand.open(programs[0]);
  field = (await hand.look(ref, { find: "Text field" })).view.lines[0].split(" ")[0];
});
after(async () => {
  hand.close();
  await window.close();
});

/** When the window logged that its field got one of our texts, in ms. */
const arrivals = (from) =>
  [
    ...window
      .log()
      .slice(from)
      .matchAll(/^(\d+)\|field\|text/gm),
  ].map((match) => Number(match[1]));

test("after a stop in a list of steps nothing arrives any more", async () => {
  const from = window.log().length;
  const steps = Array.from({ length: 20 }, (_, i) => ({ do: "set", element: field, value: `text ${i}` }));
  const acting = hand.act(steps);
  while (arrivals(from).length < 3) await sleep(5);
  const stopped = Date.now();
  hand.stop();
  const records = await acting;
  const answered = Date.now() - stopped;
  await sleep(600);
  const times = arrivals(from);
  assert.ok(times.length < 20, "it was stopped in the middle");
  assert.ok(times.at(-1) - stopped <= 200, `the last text came ${times.at(-1) - stopped} ms after the stop`);
  assert.ok(answered < 1000, `the call ended ${answered} ms after the stop`);
  assert.equal(records.at(-1).refusal ?? "cancelled", "cancelled");
  hand.resume();
});

test("what the helper holds back because the program is busy is not sent once it was stopped", async () => {
  const helper = startHelper();
  try {
    const { id, pid, started } = (await helper.request("windows", {})).find((info) => info.pid === window.child.pid);
    const { nodes } = await helper.request("tree", { window: { id, pid, started } });
    const { n, role, name } = nodes.find((node) => node.name === "Text field");
    const from = window.log().length;
    const ordered = window.order("busy 900");
    while (!/\|busy\|/.test(window.log().slice(from))) await sleep(5);
    const request = { window: { id, pid, started }, node: n, expect: { role, name }, do: "set", value: "text that is late", settle: 100 };
    const failed = helper.request("act", request).then(assert.fail, ({ code, sent }) => ({ code, sent }));
    await sleep(100);
    helper.stop();
    assert.deepEqual(await failed, { code: "stopped", sent: false });
    await ordered;
    await sleep(200);
    assert.deepEqual(arrivals(from), []);
  } finally {
    helper.close();
  }
});

test("the folder for a host works wherever it is copied to", async () => {
  const root = resolve(import.meta.dirname, "..", "..");
  execFileSync(process.execPath, [join(root, "scripts", "build-host.mjs")], { windowsHide: true });
  const copied = mkdtempSync(join(tmpdir(), "pure-computer-host-"));
  cpSync(join(root, "dist", "host"), copied, { recursive: true });
  assert.ok(!existsSync(join(copied, "main.js")), "the terminal program is not in it");
  const library = await import(pathToFileURL(join(copied, "index.js")).href);
  const other = library.createHand({ permissions: () => allowed, ask: async () => false });
  try {
    assert.ok((await other.windows()).some(({ info }) => info.pid === window.child.pid));
  } finally {
    other.close();
    // Windows lets go of the helper's file only once its process has ended.
    rmSync(copied, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
  }
});

test("a program that is not open is started, and only once", async () => {
  const [{ info }] = await hand.open(charmap);
  try {
    assert.equal(programKey(info.program), programKey(charmap));
    assert.ok(info.name && !/\.exe/i.test(info.name), "it has a name for the user");
    assert.equal((await hand.open(charmap))[0].info.pid, info.pid);
  } finally {
    process.kill(info.pid);
  }
});
