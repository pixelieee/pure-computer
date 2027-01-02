// Writes what the agent reads about routines. Names of elements and windows come from programs, so they are in quotes.
import { basename } from "node:path/win32";
import type { Learned } from "./improve.js";
import type { ReplayOptions } from "./replay.js";
import { actionReport } from "../server/report.js";
import type { Change, Plan, Routine, RoutineStep, Slot } from "./routine.js";
import type { RunReport } from "./routines.js";
import { quote } from "../hand/view.js";

const slot = (value: Slot) => (value.kind === "text" ? quote(value.text) : `{${value.parameter}}`);

function stepLine(step: RoutineStep, i: number, plan: Plan): string {
  if (step.kind === "user") return `${i + 1}. the user: ${step.why}`;
  const notes = [
    step.irreversible && "may not be possible to undo: needs the user's word in every run",
    step.onlyIfNeeded && "only if needed",
    step.window > 0 && `in the window ${quote(plan.windows[step.window]!)}`,
  ].filter(Boolean);
  const value = step.value ? ` ${slot(step.value)}` : "";
  return `${i + 1}. ${step.do}${value} on ${step.target.role} ${slot(step.target.name)}${notes.length ? ` (${notes.join("; ")})` : ""}`;
}

const head = ({ name, current }: Routine) => {
  const { program, parameters, steps } = current.plan;
  const needs = parameters.length ? `, needs ${parameters.join(", ")}` : "";
  return `${name}: ${steps.length} steps in ${quote(basename(program))}${needs}, version ${current.number}`;
};

export const routineList = (routines: readonly Routine[]): string => (routines.length ? routines.map(head).join("\n") : "No routine was saved yet.");

const indented = (changes: readonly Change[]) => changes.map((change) => `   ${change.text}`);

export function routineReport(routine: Routine): string {
  const { current, trial, before, runs } = routine;
  const done = runs.filter((run) => run.done).length;
  return [
    head(routine),
    ...current.plan.steps.flatMap((step, i) => [
      stepLine(step, i, current.plan),
      ...(step.comment ? [`   comment: ${quote(step.comment, 1000)}`] : []),
    ]),
    ...(runs.length ? [`Of the last ${runs.length} runs ${done} got to the end.`] : []),
    ...(current.changes.length ? ["This version differs from the one before:", ...indented(current.changes)] : []),
    ...(trial ? ["The next run tries:", ...indented(trial.changes)] : []),
    ...(before.length ? [`Older versions: ${before.map((version) => version.number).join(", ")}. \`restore\` goes back one.`] : []),
  ].join("\n");
}

function learnedLines({ kept, dropped, next }: Learned): string[] {
  return [
    ...(kept ? [`This run confirmed version ${kept.number}, which is kept:`, ...indented(kept.changes)] : []),
    ...(dropped ? [`This run did not confirm version ${dropped.number}, so the one before is back.`] : []),
    ...(next ? ["The next run tries:", ...indented(next.changes)] : []),
  ];
}

/** The report of a run: a line for each step, and everything about the one that it stopped at. */
export function runReport({ routine, version, replay, learned }: RunReport, options: ReplayOptions): string {
  const { steps } = version.plan;
  const { stop, done } = replay;
  const lines = [
    stop
      ? `${routine.name}: stopped at step ${stop.step} of ${steps.length}`
      : `${routine.name}: done, ${done.length} step${done.length === 1 ? "" : "s"}, ${replay.looks} looks, ${(replay.ms / 1000).toFixed(1)} s`,
  ];
  for (const { step, record } of done) {
    if (stop?.why === "action" && stop.step === step) continue;
    const { effects } = record ?? {};
    const opened = effects?.opened.length ? `, opened ${effects.opened.map(({ ref, title }) => `${ref} ${quote(title)}`).join(", ")}` : "";
    lines.push(`${stepLine(steps[step - 1]!, step - 1, version.plan)}: ${record ? "done" : "not needed"}${opened}`);
  }
  if (stop) {
    // The report of an action begins with its number in the session.
    const what =
      stop.why === "action" ? `Action ${actionReport(stop.record)}` : `${stepLine(steps[stop.step - 1]!, stop.step - 1, version.plan)}: ${stop.note}`;
    lines.push(what, ...after(stop.why, stop.step, routine.name, options, steps));
  }
  return [...lines, ...learnedLines(learned)].join("\n");
}

/** What to do after a stop. */
function after(why: string, step: number, name: string, options: ReplayOptions, steps: readonly RoutineStep[]): string[] {
  const next = step === steps.length ? ". That was the last step." : `, then run it again with \`from: ${step + 1}\`.`;
  const saved = steps[step - 1];
  const goOn = `run it again with \`from: ${step}\``;
  switch (why) {
    case "irreversible":
      return [
        `next: if the user has asked for exactly this, ${options.from ? goOn : "run it again"} with \`irreversible: [${step}]\`; otherwise ask them first.`,
      ];
    case "user":
      return [`next: ask the user to do it${next}`];
    case "comment": {
      const undo = saved?.kind === "act" && saved.irreversible;
      return [
        `next: do this step by hand as the comment says${next} The line above is what the step was when it was saved.${undo ? " It may not be possible to undo, so ask the user first unless they have asked for exactly this." : ""}`,
      ];
    }
    case "not_found":
      return [
        `next: look at the window. If another element does this step now, use it with computer_act, teach the routine with \`mend\` (name ${name}, step ${step}, action: its number), and ${goOn.replace(`${step}`, `${step + 1}`)}.`,
      ];
    default:
      return ["The steps after it were not tried. `from` goes on at the one you name."];
  }
}
