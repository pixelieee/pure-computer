// Teaching in our own windows: a user is played by posted messages, or by the window itself, while the recorder
// listens. The routine is then repeated in a new window, and in windows that differ from the one of the lesson. The
// window's own log says what was really done in it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, test } from "node:test";
import { Hand } from "../../dist/hand/hand.js";
import { HelperProcess } from "../../dist/helper.js";
import { lesson } from "../../dist/routines/lesson.js";
import { programKey } from "../../dist/safety/programs.js";
import { RoutineFiles } from "../../dist/routines/routine-file.js";
import { Routines } from "../../dist/routines/routines.js";
import { assertTestDesktop, electron, hurry, programs, TestWindow } from "./windows.mjs";

assertTestDesktop();
const root = resolve(import.meta.dirname, "..", "..");
const allowed = new Map(programs.map((path) => [programKey(path), "act"]));
const folder = mkdtempSync(join(tmpdir(), "pure-computer-teach-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const nap = (ms) => new Promise((done) => setTimeout(done, ms));

const posted = (window, ...act) =>
  execFileSync(join(root, "dist", "test-native", "user.exe"), [String(window.child.pid), ...act], { encoding: "utf8", windowsHide: true });
const KINDS = {
  winforms: {
    program: programs[0],
    acts: [
      (window) => posted(window, "type", "EDIT:0", "Ada"),
      (window) => posted(window, "click", "Check me"),
      (window) => posted(window, "click", "LISTBOX:0", "20,40"),
      (window) => posted(window, "menu", "tw"),
      (window) => posted(window, "click", "Press me"),
    ],
    steps: [
      /^1\. set \{text-field\} on field "Text field"$/,
      /^2\. check on checkbox "Check me"$/,
      /^3\. select on item "Row 3"$/,
      /^4\. press on menuitem "Wrap lines"$/,
      /^5\. press on button "Press me"$/,
    ],
    logs: [/^field\|Grace$/, /^check\|true/i, /^row\|Row 3$/, /^menu\|wrap$/, /^click/],
    secret: (window) => posted(window, "type", "EDIT:2", "let-me-in"),
  },
  wpf: {
    program: programs[0],
    acts: ["field Ada", "check", "pick", "row", "press"].map((act) => (window) => window.order(`user ${act}`)),
    steps: [
      /^1\. set \{text-field\} on field "Text field"$/,
      /^2\. check on checkbox "Check me"$/,
      /^3\. select "Beta" on combo "Pick one"$/,
      /^4\. select on item "Row 3"$/,
      /^5\. press on button "Press me"$/,
    ],
    logs: [/^field\|Grace$/, /^check\|true/i, /^pick\|Beta$/, /^click/],
    secret: (window) => window.order("user secret let-me-in"),
  },
  electron: {
    program: electron,
    acts: ["field Ada", "check", "btn"].map((act) => (window) => window.order(`user ${act}`)),
    steps: [/^1\. set \{text-field\} on field "Text field"$/, /^2\. check on checkbox "Check me"$/, /^3\. press on button "Press me"$/],
    logs: [/^field\|Grace$/, /^check\|true/i, /^click/],
    secret: (window) => window.order("user secret let-me-in"),
  },
};

/** A new window with a session of its own. */
async function withWindow(kind, use) {
  const window = new TestWindow(kind);
  const hand = new Hand({
    helper: new HelperProcess({ command: join(root, "dist", "helper", "pure-computer-helper.exe") }),
    permissions: () => allowed,
    patience: 1500,
  });
  try {
    assert.ok(await window.logged(/^ready/, 0, 15_000), "the window opened");
    for (let i = 0; i < 100 && !(await hand.windows()).some(({ info }) => info.pid === window.child.pid); i++) await nap(50);
    const { ref } = (await hand.windows()).find(({ info }) => info.pid === window.child.pid);
    for (let i = 0; i < 100 && (await hand.look(ref)).undescribed; i++);
    return await use(window, new Routines(hand, new RoutineFiles(folder)));
  } finally {
    hand.close();
    await window.close();
  }
}

/** Runs a lesson in which the acts are shown one after the other, and gives the lines that it printed. */
async function teach(window, routines, name, program, acts) {
  const lines = [];
  let finish;
  const end = new Promise((done) => {
    finish = done;
  });
  const done = lesson(routines, name, program, { print: (text) => lines.push(text), ended: () => end }, 100);
  const quiet = async () => {
    for (let calm = 0, seen = -1; calm < 8; calm = lines.length === seen ? calm + 1 : 0, seen = lines.length) await nap(100);
  };
  await Promise.race([done, quiet()]);
  for (const act of acts) {
    await act(window);
    await quiet();
  }
  finish(true);
  await done;
  return lines;
}

const kinds = Object.keys(KINDS).filter(
  (kind) => (kind !== "electron" || electron) && (!process.env.PURE_COMPUTER_KIND || kind === process.env.PURE_COMPUTER_KIND),
);
for (const kind of kinds) {
  const { program, acts, steps, logs, secret } = KINDS[kind];
  describe(kind, { concurrency: 1 }, () => {
    test("is shown once", async () => {
      const lines = await withWindow(kind, (window, routines) => teach(window, routines, kind, program, acts));
      const seen = lines.filter((line) => /^\d+\. /.test(line));
      assert.equal(seen.length, steps.length, lines.join("\n"));
      for (const [i, step] of steps.entries()) assert.match(seen[i], step);
      assert.ok(!JSON.stringify([lines, new RoutineFiles(folder).read(kind)]).includes("Ada"), "the text that was typed is nowhere");
    });

    test("a text and at once a press are both written down, also while a long window is read", async () => {
      await withWindow(kind, async (window, { hand }) => {
        await window.order("rows 400");
        const teacher = hand.teacher(program);
        await teacher.start();
        const seen = [];
        let on = true;
        const recording = (async () => {
          while (on) seen.push(...(await teacher.poll()).records.map(({ asked }) => asked.do));
        })();
        for (const [i, text] of ["Ada", "Bo", "Cy"].entries()) {
          await hurry(window, text);
          for (let wait = 0; wait < 100 && seen.length < 2 * (i + 1); wait++) await nap(100);
          await nap(1500); // Until a reading has shown that nothing more came.
        }
        on = false;
        await recording;
        assert.deepEqual(seen, ["set", "press", "set", "press", "set", "press"]);
      });
    });

    test("is repeated in a new window with another value, and where the window has moved", async () => {
      for (const moved of [false, true]) {
        await withWindow(kind, async (window, routines) => {
          if (moved) window.place("away");
          const { replay } = await routines.run(kind, { values: { "text-field": "Grace" }, irreversible: [] });
          assert.equal(replay.stop, undefined, JSON.stringify(replay.stop));
          for (const log of logs) assert.ok(await window.logged(log), `the window logged ${log}`);
        });
      }
    });

    test("stops where a control has another name, and presses nothing instead", { skip: kind === "electron" }, async () => {
      await withWindow(kind, async (window, routines) => {
        await window.order("relabel");
        const { replay } = await routines.run(kind, { values: { "text-field": "Grace" }, irreversible: [] });
        assert.equal(replay.stop?.why, "not_found");
        assert.equal(replay.stop.step, steps.length);
        assert.ok(!(await window.logged(/^click/)), "nothing was pressed");
      });
    });

    test("stops where a dialog comes in between, and touches nothing behind it", { skip: kind !== "winforms" }, async () => {
      await withWindow(kind, async (window, routines) => {
        await window.order("between");
        const { replay } = await routines.run(kind, { values: { "text-field": "Grace" }, irreversible: [] });
        assert.equal(replay.stop?.step, 3, JSON.stringify(replay.stop));
        assert.ok(replay.ms < 5000, `it took ${replay.ms} ms`);
        assert.ok(await window.logged(/^check\|true/i));
        for (const log of [/^row/, /^menu/, /^click/]) assert.ok(!(await window.logged(log, 0, 100)), `the window did not log ${log}`);
      });
    });

    test("gets shorter with use, is mended by doing a step once by hand, and can go back", async (t) => {
      const values = { "text-field": "Grace" };
      const run = (relabelled, then = () => {}) =>
        withWindow(kind, async (window, routines) => {
          if (relabelled) await window.order("relabel");
          const { replay } = await routines.run(kind, { values, irreversible: [] });
          await then(routines, replay);
          return { ...replay, pressed: await window.logged(/^click/) };
        });
      const runs = [];
      for (let i = 0; i < 5; i++) runs.push(await run(false));
      assert.ok(runs.every(({ stop, pressed }) => !stop && pressed));
      t.diagnostic(`looks ${runs.map(({ looks }) => looks).join(", ")}; ms ${runs.map(({ ms }) => ms).join(", ")}`);
      // Without what was learned each step looks before and after. The runs in the test before count as well.
      assert.ok(runs[4].looks < 2 * steps.length, "it looks less often");
      if (kind === "electron") return;

      const files = new RoutineFiles(folder);
      const learned = files.read(kind).current.number;
      const last = steps.length;
      const stopped = await run(true, async (routines, replay) => {
        const { hand } = routines;
        const { ref } = (await hand.windows()).find(({ info }) => info.pid && info.title.startsWith("pure-computer-test"));
        const { view } = await hand.look(ref, { find: "Bitte klicken" });
        assert.equal(replay.stop?.step, last);
        const [record] = await hand.act([{ do: "press", element: view.lines[0].split(" ")[0] }]);
        routines.mend(kind, last, record.number);
      });
      assert.equal(stopped.stop.why, "not_found");
      const mended = await run(true);
      assert.ok(!mended.stop && mended.pressed, JSON.stringify(mended.stop));
      assert.ok(files.read(kind).current.number > learned, "the mended version is kept, because a run confirmed it");
      new Routines(undefined, files).restore(kind);
      assert.equal(files.read(kind).current.number, learned);
      const back = await run(false);
      assert.ok(!back.stop && back.pressed, JSON.stringify(back.stop));
    });

    test("leaves a step with a comment alone, and goes on after somebody did it", async () => {
      await withWindow(kind, async (window, routines) => {
        const { hand } = routines;
        routines.comment(kind, 2, "check it only for {text-field}");
        const values = { "text-field": "Grace" };
        const { replay } = await routines.run(kind, { values, irreversible: [] });
        assert.deepEqual([replay.stop?.why, replay.stop?.step], ["comment", 2]);
        assert.match(replay.stop.note, /"check it only for Grace"/);
        assert.ok(!(await window.logged(/^check/, 0, 300)), "the run did not touch it");
        const { ref } = (await hand.windows()).find(({ info }) => info.pid === window.child.pid);
        const { view } = await hand.look(ref, { find: "Check me" });
        await hand.act([{ do: "check", element: view.lines[0].split(" ")[0] }]);
        const rest = await routines.run(kind, { values, irreversible: [], from: 3 });
        assert.equal(rest.replay.stop, undefined, JSON.stringify(rest.replay.stop));
        for (const log of logs) assert.ok(await window.logged(log), `the window logged ${log}`);
        assert.ok(routines.get(kind).runs.at(-1).done, "both parts are one run that got to the end");
      });
    });

    test("never records a password, and stops for the user there", async () => {
      await withWindow(kind, async (window, routines) => {
        const lines = await teach(window, routines, `${kind}-secret`, program, [secret, acts.at(-1)]);
        const said = JSON.stringify([lines, routines.get(`${kind}-secret`)]);
        assert.ok(!said.includes("let-me-in") && !said.includes("hunter2"));
        assert.equal(routines.get(`${kind}-secret`).current.plan.steps[0].kind, "user", lines.join("\n"));
        const { replay } = await routines.run(`${kind}-secret`, { values: {}, irreversible: [] });
        assert.equal(replay.stop?.why, "user");
      });
    });
  });
}
