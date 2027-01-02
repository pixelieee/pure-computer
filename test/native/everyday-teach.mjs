// Teaching in programs that come with Windows. Somebody else (user.exe) uses the program with posted mouse and key
// messages while the recorder listens. What it saved is then repeated with other values in a program that is started
// anew, judged by a file on the disk or by the page that the program shows in the end. Then the program differs from the lesson, and the run has to stop.
//   npm run test:everyday-teach
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { lesson } from "../../dist/routines/lesson.js";
import { RoutineFiles } from "../../dist/routines/routine-file.js";
import { Routines } from "../../dist/routines/routines.js";
import { callTool, TOOLS } from "../../dist/server/tools.js";
import { ask } from "./windows.mjs";
import { cleanUp, Driven, dist, folder, nap, notepad, system } from "./driven.mjs";

const RUNS = Number(process.env.PURE_COMPUTER_REPEATS ?? 5);
const files = new RoutineFiles(join(folder, "routines"));
let failed = false;
const check = (what, good, more = "") => {
  if (!good) failed = true;
  console.log(`${good ? "ok    " : "FAILED"} ${what}${good ? "" : `\n${more}`}`);
};

/** Shows the acts to the recorder and gives what it printed. */
async function show(name, [path, ...args], acts) {
  const driven = new Driven(path, args);
  const printed = [];
  try {
    await driven.open();
    let finish;
    const end = new Promise((done) => {
      finish = done;
    });
    const saved = lesson(new Routines(driven.hand, files), name, path, { print: (text) => printed.push(text), ended: () => end });
    saved.catch(() => {});
    /** Waits, as the recorder asks for, until its lines have come to an end. */
    const said = async () => {
      for (let quiet = 0, seen = -1; quiet < 9; quiet = printed.length === seen ? quiet + 1 : 0, seen = printed.length) await nap(100);
    };
    for (let i = 0; i < 50 && !printed.length; i++) await nap(100);
    for (const act of acts) {
      console.log(
        execFileSync(join(dist, "test-native", "user.exe"), [String(driven.child.pid), ...act], { encoding: "utf8", windowsHide: true }).trim(),
      );
      await said();
    }
    finish(true);
    await saved;
  } finally {
    await driven.close();
  }
  return printed.join("\n");
}

async function repeat(name, [path, ...args], parameters, { before = async () => {}, worked = () => true } = {}) {
  const driven = new Driven(path, args);
  try {
    await driven.open();
    await before(driven);
    const session = { hand: driven.hand, routines: new Routines(driven.hand, files) };
    const answer = await callTool(TOOLS, session, "computer_routine", { do: "run", name, parameters });
    return { ...answer, worked: !answer.isError && (await worked(driven)) };
  } finally {
    await driven.close();
  }
}

try {
  const start = notepad();
  const printed = await show("change-file", start, [
    ["menu", "fo"],
    ["type", "Edit:0", join(folder, "note0.txt")],
    ["click", "Open"],
    ["type", "Edit:0", "shown by the user"],
    ["menu", "fs"],
  ]);
  console.log(printed);
  check("the lesson itself changed the file", readFileSync(join(folder, "note0.txt"), "utf8") === "shown by the user");
  const saved = JSON.stringify(files.read("change-file"));
  check(
    "no text that was typed is in what was saved or printed",
    !/shown by the user"?[^,]*text/.test(saved) && !/note0/.test(saved + printed),
    saved,
  );
  for (let i = 1; i <= RUNS; i++) {
    const target = join(folder, `note${i}.txt`);
    const { text } = await repeat("change-file", start, { "file-name": target, "text-editor": `written in run ${i}` });
    check(`run ${i} in a program started anew`, readFileSync(target, "utf8") === `written in run ${i}`, text);
  }

  const values = (i) => ({ "file-name": join(folder, `note${i}.txt`), "text-editor": "not wanted" });
  const moved = await repeat(
    "change-file",
    start,
    { ...values(10), "text-editor": "moved" },
    { before: async ({ child }) => ask("place", String(child.pid), "away") },
  );
  check("it also works in a window that was moved and made smaller", readFileSync(join(folder, "note10.txt"), "utf8") === "moved", moved.text);
  const blocked = await repeat("change-file", start, values(11), { before: (driven) => driven.act({ do: "press", find: /menuitem "Go To/ }) });
  console.log(`${blocked.text}\n`);
  const untouched =
    readFileSync(join(folder, "note11.txt"), "utf8") === "file 11\n" && readFileSync(join(folder, "note1.txt"), "utf8") === "written in run 1";
  check("a dialog that is in the way stops the run, and no file is changed", blocked.isError && untouched, blocked.text);

  const wizard = [join(system, "iexpress.exe")];
  const pages = await show("name-package", wizard, [
    ["click", "Next >"],
    ["click", "Extract files only"],
    ["click", "Next >"],
    ["type", "Edit:0", "shown"],
    ["click", "Next >"],
  ]);
  console.log(`\n${pages.slice(pages.indexOf("Saved."))}`);
  const [parameter] = files.read("name-package").current.plan.parameters;
  for (let i = 1; i <= RUNS; i++) {
    const worked = (driven) => driven.has(/text "Confirmation prompt"/);
    const run = await repeat("name-package", wizard, { [parameter]: `Package ${i}` }, { worked });
    check(`run ${i} reaches the page behind the title`, run.worked, run.text);
  }
} catch (error) {
  check("the script", false, error.stack);
}
await cleanUp();
process.exit(failed ? 1 : 0);
