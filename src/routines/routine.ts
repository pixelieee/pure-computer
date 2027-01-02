// What a routine is: steps that were done or shown once, with what is needed to find their elements again. This file
// makes one from the records of a session; it holds no position on the screen and nothing about password fields.
import { programKey } from "../safety/programs.js";
import type { ActionRecord, ElementRecord, Verb } from "../hand/record.js";

/** A text that is always the same, or one that the caller gives at every run. */
export type Slot = { kind: "text"; text: string } | { kind: "parameter"; parameter: string };

/** An element, described by what it is. `find.ts` says how it is found again. */
export interface Target {
  role: string;
  name: Slot;
  id?: string;
  /** Names of the elements around it, outermost first, without the window's title. */
  path: string[];
  /** Which one it was among the elements with this role and name, from 1, and how many there were. */
  place: { nth: number; of: number };
  /** Its name was seen to change from run to run, so it goes by its id. */
  anyName?: true;
}

/** Every step can have a comment. */
interface Commented {
  /** How the step is to be done, such as "take the newest one". A run leaves such a step to the agent. */
  comment?: string;
}

/** One step. A `user` step is one that only the user can do, such as filling in a password. */
export type RoutineStep = ActStep | ({ kind: "user"; why: string } & Commented);

export interface ActStep extends Commented {
  kind: "act";
  do: Verb;
  /** Position in the plan's `windows`. */
  window: number;
  target: Target;
  value?: Slot;
  /** It was marked, or judged, as impossible to undo. It needs the user's word again in every run. */
  irreversible?: true;
  /** Learned: what follows was found without this step, so it is done only when it is not. */
  onlyIfNeeded?: true;
  /** Learned: nothing else changed after this step, so the window is not read again after it. */
  noLookAfter?: true;
}

export interface Plan {
  /** The program's path, as the user's list has it. That the plan names it gives no permission. */
  program: string;
  /** Titles of the windows it was done in, in the order of their first use. */
  windows: string[];
  parameters: string[];
  steps: RoutineStep[];
}

/** One change to a plan. The key names it, so that a change that did not hold is not tried again. */
export interface Change {
  key: string;
  text: string;
}

export interface Version {
  number: number;
  changes: Change[];
  plan: Plan;
}

/** What one step was like in a run, as far as something can be learned from it. */
export interface StepRun {
  /** Position in the plan, from 0. */
  step: number;
  /** The element had the id that the plan knows. */
  sameId: boolean;
  /** The step's effect was read back from the element, and no window opened or closed. */
  quiet: boolean;
  /** For `scroll` and `show`: the element of the next step was there already. */
  early: boolean;
}

export interface Run {
  at: string;
  version: number;
  done: boolean;
  /** How often a window was read. */
  looks: number;
  ms: number;
  steps: StepRun[];
}

/** A routine with its history. */
export interface Routine {
  format: 1;
  name: string;
  current: Version;
  /** A change that the next run tries. It takes the place of `current` when that run gets to the end. */
  trial?: Version;
  /** Older versions, the newest last. */
  before: Version[];
  /** Keys of changes that did not hold or were taken back, one entry for each time. */
  refuted: string[];
  runs: Run[];
}

/** The records cannot become a routine. The message is for the agent. */
export class NotRoutine extends Error {}

/** How an element is found again; `fill` turns texts that change into parameters. */
export const toTarget = (element: ElementRecord, fill: (text: string) => Slot): Target => ({
  role: element.role,
  name: fill(element.name),
  ...(element.id ? { id: element.id } : {}),
  path: element.path,
  place: element.place,
});

/** The parameters that a run cannot do without. A step with a comment is not done by the run, so only its comment counts. */
export function needed({ parameters, steps }: Plan): string[] {
  const used = new Set(
    steps.flatMap((step) => {
      const { comment } = step;
      if (comment !== undefined) return parameters.filter((name) => comment.includes(`{${name}}`));
      return step.kind === "act" ? [step.target.name, step.value].flatMap((slot) => (slot?.kind === "parameter" ? [slot.parameter] : [])) : [];
    }),
  );
  return parameters.filter((parameter) => used.has(parameter));
}

/**
 * Makes a plan from records. `parameters` names texts that were used and that will differ from run to run: a value or
 * an element's name that is exactly such a text becomes a parameter.
 */
export function toPlan(records: readonly ActionRecord[], parameters: Readonly<Record<string, string>>): Plan {
  const used = new Set<string>();
  const fill = (text: string): Slot => {
    const parameter = Object.keys(parameters).find((name) => parameters[name] === text);
    if (parameter === undefined) return { kind: "text", text };
    used.add(parameter);
    return { kind: "parameter", parameter };
  };
  const windows = new Map<string, number>();
  const titles: string[] = [];
  const steps: RoutineStep[] = [];
  let program: string | undefined;
  records.forEach((record, i) => {
    const { asked, element, window } = record;
    const comment = record.comment === undefined ? {} : { comment: record.comment };
    if (record.refusal === "password") {
      steps.push({ kind: "user", why: `fill in the password field ${JSON.stringify(element?.name ?? "")}`, ...comment });
      return;
    }
    if (record.refusal === "needs_foreground" && element) {
      steps.push({ kind: "user", why: `${asked.do} on ${element.role} ${JSON.stringify(element.name)}`, ...comment });
      return;
    }
    if (record.outcome !== "confirmed") throw new NotRoutine(`Action ${record.number} was not confirmed. A routine can only hold what worked.`);
    if (!element || !window) throw new NotRoutine(`Action ${record.number} has no element.`);
    if (program !== undefined && program !== programKey(window.program)) throw new NotRoutine("A routine works in one program. Save one for each.");
    program = programKey(window.program);
    const next = records[i + 1];
    // Of several texts for the same field only the last one stayed.
    if (asked.do === "set" && next?.asked.do === "set" && next.element?.ref === element.ref && next.outcome === "confirmed") return;
    if (!windows.has(window.ref)) windows.set(window.ref, titles.push(window.title) - 1);
    steps.push({
      kind: "act",
      do: asked.do,
      window: windows.get(window.ref)!,
      target: toTarget(element, fill),
      ...(asked.value === undefined ? {} : { value: fill(asked.value) }),
      ...(asked.irreversible ? { irreversible: true as const } : {}),
      ...comment,
    });
  });
  if (program === undefined) throw new NotRoutine("There is no confirmed action to save.");
  const unused = Object.keys(parameters).find((name) => !used.has(name));
  if (unused !== undefined) throw new NotRoutine(`No step used exactly the text of the parameter ${JSON.stringify(unused)}.`);
  return { program, windows: titles, parameters: Object.keys(parameters), steps };
}
