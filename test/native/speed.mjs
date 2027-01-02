// How long a step takes in our own test windows, and where the time goes. Not a test: it judges only that each action
// arrived. `node scripts/test-native.mjs speed` prints the table; PURE_COMPUTER_REPEATS sets the runs of each row.
import { join, resolve } from "node:path";
import { Hand } from "../../dist/hand/hand.js";
import { HelperProcess } from "../../dist/helper.js";
import { programKey } from "../../dist/safety/programs.js";
import { assertTestDesktop, electron, programs, TestWindow } from "./windows.mjs";

assertTestDesktop();
const REPEATS = Number(process.env.PURE_COMPUTER_REPEATS ?? 100);
const command = join(resolve(import.meta.dirname, "..", ".."), "dist", "helper", "pure-computer-helper.exe");
const allowed = new Map(programs.map((path) => [programKey(path), "act"]));
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1] ?? 0;
const LIST = 10;
const slow = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length * 0.9)] ?? 0;

/** Each step, and the line that the window logs for it. */
const STEPS = [
  ["press", "Press me", () => ({ do: "press" }), () => "|click|"],
  ["set", "Text field", (i) => ({ do: "set", value: `run${i}` }), (i) => `|field|run${i}\n`],
  ["check", "Check me", (i) => ({ do: i % 2 ? "uncheck" : "check" }), (i) => new RegExp(`\\|check\\|${i % 2 ? "false" : "true"}`, "i")],
];

/** The helper, with the time of each request added up by its kind. */
class Timed extends HelperProcess {
  spent = {};
  calls = {};
  async request(op, input) {
    const start = performance.now();
    try {
      return await super.request(op, input);
    } finally {
      this.spent[op] = (this.spent[op] ?? 0) + performance.now() - start;
      this.calls[op] = (this.calls[op] ?? 0) + 1;
    }
  }
}

// "program" is the time from sending to the line in the window's log; the rest of a step is looking before and after.
const rows = [["window", "step", "arrived", "confirmed", "median", "90%", "program", "in the helper, each request with its number per step"]];
for (const [column, kind] of ["winforms", "wpf", ...(electron ? ["electron"] : [])].entries()) {
  const window = new TestWindow(kind, column);
  const helper = new Timed({ command });
  let sent = 0;
  const hand = new Hand({ helper, permissions: () => allowed, tell: ({ type }) => type === "begins" && (sent = Date.now()) });
  try {
    if (!(await window.logged(/^ready/, 0, 15_000))) throw new Error(`${kind} did not open`);
    let ref;
    while (!ref) ref = (await hand.windows()).find(({ info }) => info.pid === window.child.pid)?.ref;
    while ((await hand.look(ref)).undescribed);
    const named = async (find) => (await hand.look(ref, { find })).view.lines.map((line) => line.split(" ")[0]).find((word) => /^e\d+$/.test(word));
    for (const [name, find, step, log] of STEPS) {
      const element = await named(find);
      const [times, own] = [[], []];
      let [arrived, confirmed] = [0, 0];
      helper.spent = {};
      helper.calls = {};
      for (let i = 0; i < REPEATS; i++) {
        const from = window.log().length;
        const start = performance.now();
        const [record] = await hand.act([{ element, ...step(i) }]);
        times.push(performance.now() - start);
        const line = window
          .log()
          .slice(from)
          .split(/(?<=\n)/)
          .find((text) => (log(i) instanceof RegExp ? log(i).test(text) : text.includes(log(i))));
        if (line) arrived++;
        if (line) own.push(Number(line.split("|")[0]) - sent);
        if (record.outcome === "confirmed") confirmed++;
      }
      const parts = Object.keys(helper.spent).map(
        (op) => `${op} ${Math.round(helper.spent[op] / REPEATS)} ms/${(helper.calls[op] / REPEATS).toFixed(1)}`,
      );
      rows.push([kind, name, `${arrived}/${REPEATS}`, `${confirmed}/${REPEATS}`, median(times), slow(times), median(own), parts.join(", ")]);
    }
    const element = await named("Text field");
    const times = [];
    let confirmed = 0;
    for (let i = 0; i < REPEATS / LIST; i++) {
      const start = performance.now();
      const records = await hand.act(Array.from({ length: LIST }, (_, k) => ({ do: "set", element, value: `list${i}-${k}` })));
      times.push((performance.now() - start) / LIST);
      confirmed += records.filter(({ outcome }) => outcome === "confirmed").length;
    }
    rows.push([kind, "set, 10 at once", "", `${confirmed}/${times.length * LIST}`, median(times), slow(times), "", "for each of the ten"]);
    const pictures = async (name, take) => {
      const spent = [];
      for (let i = 0; i < REPEATS; i++) {
        const start = performance.now();
        await take();
        spent.push(performance.now() - start);
      }
      rows.push([kind, name, "", "", median(spent), slow(spent), "", ""]);
    };
    if (await hand.picture(ref).catch(() => undefined)) {
      await pictures("look with picture", () => hand.look(ref, { picture: true }));
      await pictures("live picture", () => hand.picture(ref));
      const { stamp } = await hand.picture(ref);
      await pictures("the same again", () => hand.picture(ref, { since: stamp }));
    }
  } finally {
    hand.close();
    await window.close();
  }
}
console.log(
  rows
    .map((row) => row.map((cell, i) => String(typeof cell === "number" ? Math.round(cell) : cell).padEnd(i === 1 ? 18 : i < 7 ? 10 : 0)).join(" "))
    .join("\n"),
);
