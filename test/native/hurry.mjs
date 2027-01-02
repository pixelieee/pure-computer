// Measures whether a lesson loses something that the user does while a window with many rows is being read: a text and then
// at once a press, again and again at another moment of the lesson. Counted are what arrived in the window, and the steps
// that the lesson wrote down. `node scripts/test-native.mjs hurry` prints the table; PURE_COMPUTER_REPEATS sets the tries,
// PURE_COMPUTER_KIND leaves one kind of window.
import { startHelper } from "../../dist/helper.js";
import { Hand } from "../../dist/hand/hand.js";
import { programKey } from "../../dist/safety/programs.js";
import { assertTestDesktop, electron, hurry, programs, TestWindow } from "./windows.mjs";

assertTestDesktop();
const REPEATS = Number(process.env.PURE_COMPUTER_REPEATS ?? 30);
const allowed = new Map(programs.map((path) => [programKey(path), "act"]));
const nap = (ms) => new Promise((done) => setTimeout(done, ms));
const line = (...cells) => console.log(cells.map((cell) => String(cell).padEnd(12)).join(""));

line("window", "rows", "lesson", "tries", "text", "press", "both steps", "reading ms", "press after ms, median and longest");
const kinds = ["winforms", "wpf", ...(electron ? ["electron"] : [])].filter((kind) => (process.env.PURE_COMPUTER_KIND ?? kind) === kind);
for (const kind of kinds)
  for (const rows of [200, 400, 1000])
    for (const lesson of [false, true]) {
      const window = new TestWindow(kind);
      const hand = new Hand({ helper: startHelper(), permissions: () => allowed });
      try {
        await window.logged(/^ready/, 0, 15_000);
        await window.order(`rows ${rows}`);
        const teacher = hand.teacher(kind === "electron" ? electron : programs[0]);
        while (!(await hand.windows()).some(({ info }) => info.pid === window.child.pid)) await nap(50);
        if (lesson) await teacher.start();
        const shown = [];
        const said = [];
        let on = lesson;
        let reading = 0;
        let polls = 0;
        const recording = (async () => {
          while (on) {
            const start = performance.now();
            const { records, notes } = await teacher.poll();
            shown.push(...records);
            said.push(...notes);
            reading += performance.now() - start;
            polls++;
            await nap(250); // As in lesson.ts.
          }
        })();
        const count = { text: 0, press: 0, steps: 0 };
        const late = [];
        for (let i = 0; i < REPEATS; i++) {
          const from = window.log().length;
          const seen = shown.length;
          await nap((i * 37) % 400);
          const begun = Date.now();
          await hurry(window, `text${i}`);
          if (await window.logged(new RegExp(`^field\\|text${i}$`), from, 5000)) count.text++;
          if (await window.logged(/^click/, from, 5000)) count.press++;
          const pressed = /^(\d+)\|click/m.exec(window.log().slice(from));
          if (pressed) late.push(Number(pressed[1]) - begun);
          if (!lesson) continue;
          const steps = () =>
            shown
              .slice(seen)
              .map(({ asked }) => asked.do)
              .join();
          for (const end = Date.now() + 30_000; !/set.*press/.test(steps()) && Date.now() < end; ) await nap(50);
          if (steps() === "set,press") count.steps++;
          else console.log(`  try ${i + 1} was written down as "${steps()}" ${said.splice(0).join(" ")}`);
          for (const seen = polls; polls < seen + 2; ) await nap(20); // The next try begins when the lesson is at rest.
        }
        on = false;
        await recording;
        late.sort((a, b) => a - b);
        const time = `${late[late.length >> 1]}, ${late.at(-1)}`;
        line(
          kind,
          rows,
          lesson ? "yes" : "no",
          REPEATS,
          count.text,
          count.press,
          lesson ? count.steps : "",
          lesson ? Math.round(reading / polls) : "",
          time,
        );
      } finally {
        hand.close();
        await window.close();
      }
    }
