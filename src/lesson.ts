// The lesson at the terminal: says plainly that it is recording, prints each step as it is seen, and ends when the
// user presses a key in this terminal.
import type { ActionRecord } from "./record.js";
import { NotRoutine } from "./routine.js";
import { routineReport } from "./routine-report.js";
import type { Routines } from "./routines.js";
import { quote } from "./view.js";

export interface LessonContext {
  print(text: string): void;
  /** Settles when the user ends the lesson: true to save it, false to throw it away. */
  ended(): Promise<boolean>;
  /** Time between two questions to the helper, in ms. */
  pause?: number;
}

function shownLine({ asked, element, refusal }: ActionRecord, number: number): string {
  const what = `${element!.role} ${quote(element!.name)}`;
  if (refusal === "password") return `${number}. a password in ${what}: not recorded, you will be asked to type it at every run`;
  if (refusal) return `${number}. ${asked.do} on ${what}: only you can do this, so every run stops here for you`;
  // What a user types has no value here, only the name of its parameter in braces.
  const value = asked.value === undefined ? "" : ` ${asked.do === "set" ? asked.value : quote(asked.value)}`;
  return `${number}. ${asked.do}${value} on ${what}${asked.irreversible ? " (may not be possible to undo: asks you at every run)" : ""}`;
}

/** Runs one lesson and saves it under the name. Gives false when the user threw it away. */
export async function lesson(routines: Routines, name: string, program: string, context: LessonContext): Promise<boolean> {
  const { print, pause = 250 } = context;
  const known = routines.files.read(name); // Also refuses a name that cannot be one, before anything is shown.
  const teacher = routines.hand.teacher(program);
  await teacher.start();
  print(`RECORDING what you do in ${program}
Only this program is watched. Your keys are not: a text that you type is not kept, only that there is one.
Go slowly: wait for the line of each step, and for the line of each window that opens.
Press Enter here to save it as ${quote(name)}${known ? ", as a new version of the routine that exists" : ""}, or Esc to throw it away.
`);
  let save: boolean | undefined;
  const ended = context.ended().then((answer) => {
    save = answer;
  });
  let number = 0;
  // One more look after the key, for what was done right before it.
  for (let last = false; !last; ) {
    last = save !== undefined;
    const { records, notes, opened } = await teacher.poll();
    for (const record of records) print(shownLine(record, ++number));
    for (const note of notes) print(`   ! ${note}`);
    for (const title of opened) print(`   the window ${quote(title)} is open: go on`);
    if (!last) await Promise.race([ended, new Promise((done) => setTimeout(done, pause))]);
  }
  print("Recording has ended.");
  if (!save) {
    print("Nothing was saved.");
    return false;
  }
  if (!number) throw new NotRoutine("No step was seen, so nothing was saved.");
  print(`Saved.\n${routineReport(routines.keep(name, teacher.plan(), "shown by the user"))}`);
  return true;
}
