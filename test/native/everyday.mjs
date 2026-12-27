// Programs that come with Windows, used ten times each on the desktop that nobody sees. An action counts only when
// something else shows it: a file on the disk, or another part of the program that reacts to it. Prints a table.
//   npm run test:everyday -- <notepad|files|charmap|iexpress|region|msinfo32> [min]
// Left out on purpose: explorer.exe and Store apps, because they open on the user's own desktop, and programs that ask
// for administrator rights. The file view of the Explorer is used through the Open dialog of Notepad. Nothing here may
// lead to a message box: it would make a sound.
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Hand } from "../../dist/hand.js";
import { HelperProcess } from "../../dist/helper.js";
import { programKey } from "../../dist/programs.js";
import { assertTestDesktop } from "./windows.mjs";

assertTestDesktop();
const REPEATS = Number(process.env.DESKHAND_REPEATS ?? 10);
const dist = resolve(import.meta.dirname, "..", "..", "dist");
const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
const folder = mkdtempSync(join(tmpdir(), "deskhand-everyday-"));
const nap = (ms) => new Promise((done) => setTimeout(done, ms));
const file = join(folder, "note1.txt");
for (let i = 0; i < 12; i++) writeFileSync(join(folder, `note${i}.txt`), `file ${i}\n`);

/** Windows sends notepad.exe on to the Store app; a copy of the classic program stays what it is. */
function notepad() {
  mkdirSync(join(folder, "bin", "en-US"), { recursive: true });
  copyFileSync(join(system, "notepad.exe"), join(folder, "bin", "notepad.exe"));
  copyFileSync(join(system, "en-US", "notepad.exe.mui"), join(folder, "bin", "en-US", "notepad.exe.mui"));
  return [join(folder, "bin", "notepad.exe"), file];
}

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

class Driven {
  constructor(path, args) {
    this.path = path;
    this.child = spawn(path, args, { stdio: "ignore", windowsHide: false, cwd: folder });
    this.hand = new Hand({
      helper: new HelperProcess({ command: join(dist, "helper", "deskhand-helper.exe") }),
      permissions: () => new Map([[programKey(path), "act"]]),
    });
  }
  async open() {
    for (let i = 0; i < 100 && !this.window; i++) {
      this.window = this.main = (await this.others())[0]?.ref;
      await nap(100);
    }
    if (!this.window) throw new Error("no window opened");
  }
  async others() {
    return (await this.hand.windows()).filter(({ info, ref }) => info.pid === this.child.pid && ref !== this.main);
  }
  async lines() {
    return (await this.hand.look(this.window, { all: true, limit: 3000 })).view.lines.map((line) => line.trim());
  }
  async act({ find, ...step }) {
    const line = (await this.lines()).find((candidate) => find.test(candidate) && /^e\d+ /.test(candidate));
    if (!line) throw new Error(`nothing to act on matches ${find}`);
    return (await this.hand.act([{ element: line.split(" ")[0], ...step }]))[0];
  }
  /** Waits up to a second until a line of the window matches, or until none does when `wanted` is false. */
  async has(pattern, wanted = true) {
    for (let i = 0; i < 10; i++) {
      if ((await this.lines()).some((line) => pattern.test(line)) === wanted) return true;
      await nap(100);
    }
    return false;
  }
  /** In System Information: goes to a list that is longer than the window. */
  async showVariables() {
    await this.act({ do: "expand", find: /treeitem "Software Environment"/ });
    await this.act({ do: "select", find: /treeitem "Environment Variables"/ });
    await this.has(/list "Environment Variables"/);
    await nap(3000);
  }
  async titled(pattern) {
    return pattern.test((await this.hand.look(this.window)).info.title);
  }
  async openDialog() {
    await this.act({ do: "press", find: /menuitem "Open\.\.\."/ });
    this.window = (await this.others())[0].ref;
  }
  async dismiss(title) {
    const dialog = (await this.others()).find(({ info }) => info.title === title);
    if (!dialog) return false;
    this.window = dialog.ref;
    await this.act({ do: "press", find: /button "Cancel"/ });
    this.window = this.main;
    return true;
  }
}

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
  driven.hand.close();
  driven.child.kill();
  await nap(300);
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
process.exit(failed ? 1 : 0);
