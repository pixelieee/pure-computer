// Programs that come with Windows, used ten times each on the desktop that nobody sees. An action counts only when
// something else shows it: a file on the disk, or another part of the program that reacts to it. Prints a table.
//   npm run test:everyday -- <notepad|files|charmap|iexpress|region|msinfo32> [min]
// Left out on purpose: explorer.exe and Store apps, because they open on the user's own desktop, and programs that ask
// for administrator rights. The file view of the Explorer is used through the Open dialog of Notepad. Nothing here may
// lead to a message box: it would make a sound.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanUp, Driven, dist, file, folder, nap, notepad, system } from "./driven.mjs";

const REPEATS = Number(process.env.PURE_COMPUTER_REPEATS ?? 10);

/** Each action: the step for try `i`, where its element is, and what in the program shows that it worked. */
const PROGRAMS = {
  notepad: {
    start: notepad,
    actions: [
      ["set the text", (i) => ({ do: "set", find: /document "Text Editor"/, value: `line ${i}\nend` }), (p) => p.titled(/^\*note1/)],
      [
        "menu: Save",
        () => ({ do: "press", find: /menuitem "Save"/ }),
        async (_, i) => readFileSync(file, "utf8") === `saved ${i}`,
        (p, i) => p.act({ do: "set", find: /document/, value: `saved ${i}` }),
      ],
      ["menu: Status Bar", () => ({ do: "press", find: /menuitem "Status Bar"/ }), (p, i) => p.has(/statusbar/, i % 2 === 1)],
      ["menu: Go To... and Cancel", () => ({ do: "press", find: /menuitem "Go To\.\.\."/ }), (p) => p.dismiss("Go To Line")],
      [
        "scroll",
        (i) => ({ do: "scroll", find: /document "Text Editor"/, value: i % 2 ? "down" : "up" }),
        undefined,
        (p, i) => i === 0 && p.act({ do: "set", find: /document/, value: "row\n".repeat(300) }),
      ],
    ],
  },
  files: {
    start: notepad,
    async prepare(p) {
      await p.openDialog();
      await p.act({ do: "set", find: /field "File name:"/, value: folder });
      await p.act({ do: "press", find: /button "Open"/ });
      for (let i = 0; i < 40 && !(await p.has(/item "note2(\.txt)?"/)); i++) await nap(100);
    },
    actions: [
      [
        "select a file",
        (i) => ({ do: "select", find: new RegExp(`item "note${2 + (i % 9)}(\\.txt)?"`) }),
        (p, i) => p.has(new RegExp(`field "File name:" = "note${2 + (i % 9)}`)),
      ],
      [
        "open a file by its name",
        () => ({ do: "press", find: /button "Open"/ }),
        async (p, i) => {
          p.window = p.main;
          for (let tries = 0; tries < 20 && !(await p.titled(new RegExp(`^note${i}\\b`))); tries++) await nap(100);
          return p.has(new RegExp(`document "Text Editor" = "file ${i}\\b`));
        },
        async (p, i) => {
          if (i === 0) await p.dismiss("Open");
          await p.openDialog();
          await p.act({ do: "set", find: /field "File name:"/, value: join(folder, `note${i}.txt`) });
        },
      ],
    ],
  },
  charmap: {
    start: () => [join(system, "charmap.exe")],
    actions: [
      [
        "check a box",
        (i) => ({ do: i % 2 ? "uncheck" : "check", find: /checkbox "Advanced view"/ }),
        (p, i) => p.has(/combo "Character set/, i % 2 === 0),
      ],
      ["select from a combo", (i) => ({ do: "select", find: /combo "Font/, value: ["Consolas", "Georgia"][i % 2] }), undefined],
      [
        "set a field",
        (i) => ({ do: "set", find: /field "Characters to copy/, value: i % 2 ? "" : "abc" }),
        (p, i) => p.has(/button "Copy" \(disabled\)/, i % 2 === 1),
      ],
      [
        "press a button",
        () => ({ do: "press", find: /button "Select"/ }),
        (p) => p.has(/button "Copy"$/m),
        (p) => p.act({ do: "set", find: /field "Characters to copy/, value: "" }),
      ],
    ],
  },
  iexpress: {
    start: () => [join(system, "iexpress.exe")],
    actions: [
      [
        "select a radio",
        (i) => ({ do: "select", find: i % 2 ? /radio "Create new/ : /radio "Open existing/ }),
        (p, i) => p.has(/button "Browse" \(disabled\)/, i % 2 === 1),
      ],
      [
        "press Next and Back",
        (i) => ({ do: "press", find: i % 2 ? /button "< Back"/ : /button "Next >"/ }),
        (p, i) => p.has(/text "Package title"/, i % 2 === 0),
        (p, i) => i === 0 && p.act({ do: "press", find: /button "Next >"/ }),
      ],
    ],
  },
  region: {
    start: () => [join(system, "rundll32.exe"), "shell32.dll,Control_RunDLL", "intl.cpl"],
    actions: [
      [
        "select from a combo",
        (i) => ({ do: "select", find: /combo "Short date/, value: ["yyyy-MM-dd", "M/d/yyyy"][i % 2] }),
        (p, i) => p.has(i % 2 ? /text ".?\d+\/.?\d+\/.?\d{4}/ : /text ".?\d{4}-/),
      ],
      [
        "select a tab",
        (i) => ({ do: "select", find: i % 2 ? /tab "Formats"/ : /tab "Administrative"/ }),
        (p, i) => p.has(i % 2 ? /combo "Short date/ : /button "Copy settings/),
      ],
    ],
  },
  msinfo32: {
    start: () => [join(system, "msinfo32.exe")],
    prepare: () => nap(3000),
    actions: [
      [
        "set a field",
        (i) => ({ do: "set", find: /field "Find what/, value: i % 2 ? "" : "BIOS" }),
        (p, i) => p.has(/button "Find" \(disabled\)/, i % 2 === 1),
      ],
      [
        "key End and Home",
        (i) => ({ do: "key", find: /list "System Summary"/, value: i % 2 ? "Home" : "End" }),
        (p, i) => p.has(/item "OS Name" \(selected\)/, i % 2 === 1),
      ],
      [
        "expand and collapse",
        (i) => ({ do: i % 2 ? "collapse" : "expand", find: /treeitem "Components"/ }),
        (p, i) => p.has(/treeitem "Multimedia"/, i % 2 === 0),
      ],
      [
        "select in the tree",
        (i) => ({ do: "select", find: i % 2 ? /treeitem "System Summary"/ : /treeitem "Hardware Resources"/ }),
        (p, i) => p.has(/item "OS Name"/, i % 2 === 1),
      ],
      [
        "scroll a list",
        (i) => ({ do: "scroll", find: /list "Environment Variables"/, value: i % 2 ? "up" : "down" }),
        undefined,
        (p, i) => i === 0 && p.showVariables(),
      ],
    ],
  },
};

const name = process.argv[2];
const program = PROGRAMS[name];
if (!program) throw new Error(`Name one of ${Object.keys(PROGRAMS).join(", ")}.`);
const [path, ...args] = program.start();
const driven = new Driven(path, args);
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
let failed = false;
try {
  await driven.open();
  await program.prepare?.(driven);
  if (process.argv[3] === "min") {
    execFileSync(join(dist, "test-native", "targets.exe"), ["place", String(driven.child.pid), "min"], { windowsHide: true });
    await nap(300);
  }
  const reads = [];
  let count = 0;
  for (let i = 0; i < REPEATS; i++) {
    const start = performance.now();
    count = (await driven.lines()).length;
    reads.push(performance.now() - start);
  }
  console.log(`${name}: look ${REPEATS}/${REPEATS}, ${Math.round(median(reads))} ms, ${count} lines`);
  for (const [title, step, shows, before] of program.actions) {
    const outcomes = {};
    const times = [];
    let worked = 0;
    let note = "";
    for (let i = 0; i < REPEATS; i++) {
      await before?.(driven, i);
      const record = await driven.act(step(i));
      if (record.effects.opened.length && !title.includes("...")) throw new Error(`${title} opened a window that nobody expected`);
      outcomes[record.outcome] = (outcomes[record.outcome] ?? 0) + 1;
      times.push(record.ms);
      if (record.outcome !== "confirmed") note = record.note ?? "";
      if (shows ? await shows(driven, i) : record.evidence === "read_back") worked++;
      else if (record.outcome === "confirmed") note = "said confirmed, but nothing else shows it";
    }
    if (worked < REPEATS) failed = true;
    const report = Object.entries(outcomes).map(([outcome, times]) => `${outcome} ${times}`);
    console.log(`  ${title.padEnd(26)} ${worked}/${REPEATS}${shows ? "" : " (read back only)"}  ${report.join(", ")}  ${median(times)} ms  ${note}`);
  }
} catch (error) {
  failed = true;
  console.log(`${name}: ${error.stack}`);
} finally {
  await driven.close();
  await cleanUp();
}
process.exit(failed ? 1 : 0);
