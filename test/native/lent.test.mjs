// The user's own mouse and keyboard, on a machine that is thrown away: what a step does with them, that everything is
// given back, and that it ends at the first touch of the user. They are played by a process of its own, `hands`.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { after, before, beforeEach, describe, test } from "node:test";
import { createHand, programKey } from "../../dist/index.js";
import { ask, assertTestDesktop, electron, hands, handsExe, programs, TestWindow } from "./windows.mjs";

const place = assertTestDesktop();
assert.ok(electron, "PURE_COMPUTER_ELECTRON names an electron.exe");
const allowed = new Map(programs.map((path) => [programKey(path), "act"]));
const newHand = () => createHand({ permissions: () => allowed, ask: async () => false, lend: async () => true });
const front = () => Number(ask("front"));
const px = (own) => Math.round(own * Number(ask("scale")));
const LONG = "abcdefghij".repeat(50);

async function until(what, ms = 3000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((done) => setTimeout(done, 10))) if (await what()) return true;
  return false;
}

async function open(hand, window) {
  assert.ok(await window.logged(/^ready/, 0, 15_000), "the window opened");
  const { ref } = (await hand.windows()).find(({ info }) => info.pid === window.child.pid);
  assert.ok(await until(async () => !(await hand.look(ref)).undescribed, 15_000), "the window describes its content");
  return ref;
}

const element = async (hand, ref, name) => /^(e\d+)/.exec((await hand.look(ref, { find: name })).view.lines[0])[1];

if (place === "hidden")
  test("on a desktop that the user is not at, nothing is done: Windows would send it to the one where they are", async () => {
    const window = new TestWindow("electron");
    const hand = newHand();
    try {
      const ref = await open(hand, window);
      const [record] = await hand.act([{ do: "set", element: await element(hand, ref, "Rich box"), value: "text", foreground: true }]);
      assert.deepEqual([record.outcome, /not on this desktop/.test(record.note)], ["refused", true]);
    } finally {
      hand.close();
      await window.close();
    }
  });
else
  describe("lent", () => {
    let hand;
    let user;
    let pointer;
    const windows = {};
    const refs = {};
    before(async () => {
      hand = newHand();
      // One after the other, all in the same place: Electron describes nothing if it is covered before it was in sight.
      for (const kind of ["electron", "winforms", "wpf"]) refs[kind] = await open(hand, (windows[kind] = new TestWindow(kind, 0)));
      user = new TestWindow("cover", 1);
      assert.ok(await user.logged(/^ready/, 0, 15_000));
    });
    after(async () => {
      hand.close();
      for (const window of [...Object.values(windows), user]) await window.close();
    });
    /** The user is in their own window. */
    beforeEach(async () => {
      if (!windows.electron) return;
      await windows.electron.order("reset");
      hands("front", user.child.pid);
      hands("click", `${px(700)},${px(400)}`);
      assert.ok(await until(() => front() === user.child.pid), "the user's window is in front");
      pointer = hands("where");
    });
    const givenBack = () => {
      assert.equal(front(), user.child.pid, "the user's window is in front again");
      assert.equal(hands("where"), pointer, "the pointer is back");
      assert.equal(hands("held"), "0", "no key is down");
    };
    const step = async (kind, name, rest) => ({ element: await element(hand, refs[kind], name), foreground: true, ...rest });

    test("a text for a rich text box reaches the page, and everything is given back", async (t) => {
      const from = windows.electron.log().length;
      const value = "Grüße, 你好 🙂";
      const [record] = await hand.act([await step("electron", "Rich box", { do: "set", value })]);
      t.diagnostic(`${record.ms} ms`);
      assert.deepEqual([record.outcome, record.evidence, record.method], ["confirmed", "read_back", "keyboard"], JSON.stringify(record));
      assert.ok(await windows.electron.logged(/^rich\|Grüße, 你好 🙂$/, from));
      givenBack();
    });

    for (const kind of ["electron", "winforms", "wpf"])
      test(`a click reaches ${kind}, and everything is given back`, async (t) => {
        const from = windows[kind].log().length;
        const [record] = await hand.act([await step(kind, "Press me", { do: "press" })]);
        t.diagnostic(`${record.ms} ms`);
        assert.deepEqual([record.outcome, record.method], ["confirmed", "mouse"], record.note);
        assert.ok(await windows[kind].logged(/^click/, from));
        givenBack();
      });

    test("a shortcut reaches the page with its keys held, and leaves none down", async () => {
      const from = windows.electron.log().length;
      const [record] = await hand.act([await step("electron", "Text field", { do: "key", value: "Ctrl+Shift+End" })]);
      assert.notEqual(record.outcome, "refused", record.note);
      assert.ok(await windows.electron.logged(/^key\|End ctrl on=field$/, from), JSON.stringify([record, windows.electron.log().slice(from)]));
      givenBack();
    });

    test("steps that follow each other do not wait for the user to rest from the step before", async (t) => {
      const press = await step("electron", "Press me", { do: "press" });
      const records = await hand.act([press, press, press]);
      t.diagnostic(records.map(({ ms }) => `${ms} ms`).join(", "));
      assert.equal(records.length, 3);
      assert.ok(records[2].ms < 700, "the last one did not wait");
      givenBack();
    });

    /** Types a long text, and lets something happen in the middle. Gives the record and how many letters arrived. */
    async function interrupted(happen) {
      const { electron: page } = windows;
      const from = page.log().length;
      const typing = hand.act([await step("electron", "Rich box", { do: "set", value: LONG })]);
      assert.ok(await page.logged(/^rich\|.{20}/, from, 5000), "it types");
      happen();
      const [record] = await typing;
      const typed = () =>
        page
          .log()
          .slice(from)
          .split("\n")
          .findLast((line) => line.includes("|rich|"))
          .split("|")[2].length;
      const letters = typed();
      await new Promise((done) => setTimeout(done, 300));
      assert.equal(typed(), letters, "nothing more arrives");
      return { record, letters };
    }

    for (const [name, move] of [
      ["moves the mouse", () => hands("move", "5,3")],
      ["presses a key", () => hands("key", 135)],
    ])
      test(`it ends at once when the user ${name}`, async (t) => {
        const { record, letters } = await interrupted(move);
        t.diagnostic(`${letters} of ${LONG.length} letters, ${record.ms} ms`);
        assert.ok(letters < LONG.length);
        assert.deepEqual([record.outcome, /The user moved the mouse or typed/.test(record.note)], ["not_confirmed", true], record.note);
        if (move.toString().includes("move")) pointer = hands("where"); // It is where the user has it now.
        givenBack();
      });

    test("nothing is sent any more when another window comes to the front, and that window stays there", async (t) => {
      const other = windows.winforms.child.pid;
      const text = () =>
        windows.winforms
          .log()
          .split("\n")
          .filter((line) => /\|(field|rich|key)\|/.test(line)).length;
      const before = text();
      const { record, letters } = await interrupted(() => hands("front", other));
      t.diagnostic(`${letters} of ${LONG.length} letters`);
      assert.ok(letters < LONG.length);
      assert.deepEqual([record.outcome, /Another window is in front/.test(record.note)], ["not_confirmed", true], record.note);
      assert.equal(front(), other);
      assert.equal(text(), before, "the other window got nothing");
    });

    test("nothing is sent any more when the window is minimised, and the user is in theirs again", async () => {
      const { record, letters } = await interrupted(() => windows.electron.place("min")).finally(() => windows.electron.place("top"));
      assert.ok(letters < LONG.length);
      assert.equal(record.outcome, "not_confirmed", record.note);
      givenBack();
    });

    test("a user who is busy is not interrupted", async () => {
      const from = windows.electron.log().length;
      const press = await step("electron", "Press me", { do: "press" });
      const busy = spawn(handsExe, ["busy", "6500"], { stdio: "ignore", windowsHide: true });
      const ended = new Promise((done) => busy.once("exit", done));
      const [record] = await hand.act([press]);
      assert.deepEqual([record.outcome, record.refusal], ["refused", "user_active"], record.note);
      assert.equal(front(), user.child.pid);
      await ended;
      assert.doesNotMatch(windows.electron.log().slice(from), /\|click/);
    });

    test("a stop ends it, and everything is given back", async () => {
      const { record, letters } = await interrupted(() => hand.stop());
      hand.resume();
      assert.ok(letters < LONG.length);
      assert.equal(record.outcome, "not_confirmed");
      givenBack();
    });

    // More than once: it may die between a key's way down and its way up, or not.
    for (const time of [1, 2, 3, 4])
      test(`when the helper dies in the middle, everything is given back all the same (${time})`, async () => {
        const find = `(Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid} and Name='pure-computer-helper.exe'").ProcessId`;
        const helper = Number(execFileSync("powershell.exe", ["-NoProfile", "-Command", find], { encoding: "utf8", windowsHide: true }));
        const { record, letters } = await interrupted(() => process.kill(helper));
        assert.ok(letters < LONG.length);
        assert.deepEqual([record.outcome, /ended unexpectedly/.test(record.note)], ["not_confirmed", true], record.note);
        assert.ok(await until(() => front() === user.child.pid), "the user's window is in front again");
        givenBack();
      });
  });
