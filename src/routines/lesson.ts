// The lesson at the terminal: says plainly that it is recording, prints each step as it is seen, takes comments on them,
// and ends when the user presses a key in this terminal.
import type { ActionRecord } from "../hand/record.js";
import { NotRoutine } from "./routine.js";
import { routineReport } from "./routine-report.js";
import type { Routines } from "./routines.js";
import { quote } from "../hand/view.js";

/** Who shows the steps. */
export interface Person {
  print(text: string): void;
  /** Settles when the user ends the lesson: true to save it, false to throw it away. Until then `hear` gets each comment. */
  ended(hear: (comment: string) => void): Promise<boolean>;
}

/** The time between two questions to the helper, in ms. */
const PAUSE = 250;

function shownLine({ asked, element, refusal }: ActionRecord, number: number): string {
  const what = `${element!.role} ${quote(element!.name)}`;
  if (refusal === "password") return `${number}. a password in ${what}: not recorded, you will be asked to type it at every run`;
  if (refusal) return `${number}. ${asked.do} on ${what}: only you can do this, so every run stops here for you`;
  // What a user types has no value here, only the name of its parameter in braces.
  const value = asked.value === undefined ? "" : ` ${asked.do === "set" ? asked.value : quote(asked.value)}`;
  return `${number}. ${asked.do}${value} on ${what}${asked.irreversible ? " (may not be possible to undo: asks you at every run)" : ""}`;
}

/** Runs one lesson and saves it under the name. Gives false when the user threw it away. */
export async function lesson(routines: Routines, name: string, program: string, person: Person, pause = PAUSE): Promise<boolean> {
  const { print } = person;
  const known = routines.files.read(name); // Also refuses a name that cannot be one, before anything is shown.
  const teacher = routines.hand.teacher(program);
  await teacher.start();
  print(`RECORDING what you do in ${program}
Only this program is watched. Your keys are not: a text that you type is not kept, only that there is one.
Go slowly: wait for the line of each step, and for the line of each window that opens.
If a step is to be done in another way each time, say how: type it here after its line, such as "take the newest one", and
press Enter. Your agent then does that step. Do not write a password.
With nothing typed, press Enter here to save it as ${quote(name)}${known ? ", as a new version of the routine that exists" : ""}, or Esc to throw it away.
`);
  let save: boolean | undefined;
  const comments: string[] = [];
  const ended = person
    .ended((comment) => comments.push(comment))
    .then((answer) => {
      save = answer;
    });
  let number = 0;
  // One more look after the key, for what was done right before it.
  for (let last = false; !last; ) {
    last = save !== undefined;
    // A comment belongs to the last step that was done before it.
    const heard = comments.splice(0);
    const { records, notes, opened } = await teacher.poll();
    for (const record of records) print(shownLine(record, ++number));
    for (const note of notes) print(`   ! ${note}`);
    for (const title of opened) print(`   the window ${quote(title)} is open: go on`);
    for (const comment of heard) {
      try {
        teacher.comment(teacher.count, comment);
        print(`   comment on step ${teacher.count}: ${quote(comment)}`);
      } catch (error) {
        if (!(error instanceof NotRoutine)) throw error;
        print(`   ! ${error.message}`);
      }
    }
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
