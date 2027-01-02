// Routines in programs that come with Windows. Each is done once by hand, step by step as an agent does, then saved, and
// repeated with other values in a program that is started anew every time. Judged by files on the disk and by the page
// that the program shows in the end.   npm run test:everyday-routines
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { RoutineFiles } from "../../dist/routines/routine-file.js";
import { Routines } from "../../dist/routines/routines.js";
import { callTool, TOOLS } from "../../dist/server/tools.js";
import { cleanUp, Driven, file, folder, notepad, system } from "./driven.mjs";

const RUNS = Number(process.env.PURE_COMPUTER_REPEATS ?? 5);
const files = new RoutineFiles(join(folder, "routines"));

const ROUTINES = {
  "change-file": {
    start: notepad,
    values: (i) => ({ file: join(folder, `note${i}.txt`), text: `written in run ${i}` }),
    async byHand(p, { file, text }) {
      await p.openDialog();
      await p.act({ do: "set", find: /field "File name:"/, value: file });
      await p.act({ do: "press", find: /button "Open"/ });
      p.window = p.main;
      await p.act({ do: "set", find: /document "Text Editor"/, value: text });
      await p.act({ do: "press", find: /menuitem "Save"/ });
    },
    worked: async (_, { file, text }) => readFileSync(file, "utf8") === text,
  },
  "name-package": {
    start: () => [join(system, "iexpress.exe")],
    values: (i) => ({ title: `Package ${i}` }),
    async byHand(p, { title }) {
      await p.act({ do: "press", find: /button "Next >"/ });
      await p.act({ do: "select", find: /radio "Extract files only"/ });
      await p.act({ do: "press", find: /button "Next >"/ });
      await p.act({ do: "set", find: /field "Type the title/, value: title });
      await p.act({ do: "press", find: /button "Next >"/ });
    },
    worked: (p) => p.has(/text "Confirmation prompt"/),
  },
  "choose-letters": {
    start: () => [join(system, "charmap.exe")],
    values: (i) => ({ font: ["Consolas", "Georgia", "Verdana"][i % 3], letters: `abc${i}` }),
    async byHand(p, { font, letters }) {
      await p.act({ do: "select", find: /combo "Font/, value: font });
      await p.act({ do: "check", find: /checkbox "Advanced view"/ });
      await p.act({ do: "select", find: /combo "Character set/, value: "Unicode" });
      await p.act({ do: "set", find: /field "Characters to copy/, value: letters });
    },
    worked: (p) => p.has(/button "Copy"$/),
  },
};

let failed = false;
const seconds = (ms) => `${(ms / 1000).toFixed(2)} s`;
for (const [name, routine] of Object.entries(ROUTINES)) {
  const session = async (use) => {
    const [path, ...args] = routine.start();
    const driven = new Driven(path, path.endsWith("notepad.exe") ? [file] : args);
    try {
      await driven.open();
      return await use(driven, new Routines(driven.hand, files));
    } finally {
      await driven.close();
    }
  };
  try {
    await session(async (driven, routines) => {
      const start = performance.now();
      await routine.byHand(driven, routine.values(0));
      const steps = driven.hand.records.all().length;
      console.log(
        `${name}: by hand ${steps} steps, ${steps} looks and ${steps} acts by the agent, ${seconds(performance.now() - start)} without its thinking`,
      );
      routines.save(name, undefined, routine.values(0));
    });
    for (let i = 1; i <= RUNS; i++) {
      await session(async (driven, routines) => {
        const values = routine.values(i);
        const { text, isError } = await callTool(TOOLS, { hand: driven.hand, routines }, "computer_routine", { do: "run", name, parameters: values });
        const worked = !isError && (await routine.worked(driven, values));
        if (!worked) failed = true;
        const { runs, current } = files.read(name);
        console.log(
          `  run ${i}: ${worked ? "worked" : `FAILED\n${text}`}, ${runs.at(-1).looks} looks inside one call, ${seconds(runs.at(-1).ms)}, version ${current.number}`,
        );
      });
    }
  } catch (error) {
    failed = true;
    console.log(`${name}: ${error.stack}`);
  }
}
await cleanUp();
process.exit(failed ? 1 : 0);
