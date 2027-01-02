// Makes a routine shorter and surer from the records of its runs. A change is first a trial: the next run uses it, and
// only a run that gets to the end keeps it. The version before stays and can be brought back.
import type { ActionRecord } from "../hand/record.js";
import {
  type ActStep,
  type Change,
  NotRoutine,
  type Plan,
  type Routine,
  type RoutineStep,
  type Run,
  type StepRun,
  toTarget,
  type Version,
} from "./routine.js";
import { quote } from "../hand/view.js";

/** So many runs in a row must agree before something is changed. */
const RUNS = 2;
/** A run can stop for reasons of its own, so one failure does not rule a change out. */
const FAILURES = 2;
const KEPT_VERSIONS = 5;
const KEPT_RUNS = 10;

interface Rule {
  key: string;
  text: string;
  /** Whether a run speaks for the change. */
  shows(run: StepRun): boolean;
  /** Whether there is something to change. */
  applies(step: ActStep): boolean;
  change(step: ActStep): void;
}

const RULES: readonly Rule[] = [
  {
    key: "look",
    text: "not looked at the window again after it, because nothing else changed",
    shows: (run) => run.quiet,
    applies: (step) => !step.noLookAfter,
    change: (step) => {
      step.noLookAfter = true;
    },
  },
  {
    key: "skip",
    text: "left out when the next element is there without it",
    shows: (run) => run.early,
    applies: (step) => !step.onlyIfNeeded,
    change: (step) => {
      step.onlyIfNeeded = true;
    },
  },
  {
    key: "id",
    text: "found without its id, because the program gives a new one every time",
    shows: (run) => !run.sameId,
    applies: (step) => step.target.id !== undefined,
    change: (step) => {
      delete step.target.id;
    },
  },
];

const ruledOut = (routine: Routine, key: string) => routine.refuted.filter((other) => other === key).length >= FAILURES;

/** The next version, when the last runs agree on something that is not ruled out. */
function improved(routine: Routine): Version | undefined {
  const runs = routine.runs.slice(-RUNS);
  if (runs.length < RUNS || !runs.every((run) => run.done)) return undefined;
  const plan = structuredClone(routine.current.plan);
  const changes: Change[] = [];
  plan.steps.forEach((step, i) => {
    if (step.kind !== "act") return;
    const seen = runs.map((run) => run.steps.find((other) => other.step === i));
    for (const rule of RULES) {
      const key = `${rule.key}:${i + 1}`;
      if (ruledOut(routine, key) || !rule.applies(step) || !seen.every((run) => run && rule.shows(run))) continue;
      rule.change(step);
      changes.push({ key, text: `step ${i + 1}: ${rule.text}` });
    }
  });
  return changes.length ? { number: nextNumber(routine), changes, plan } : undefined;
}

const nextNumber = (routine: Routine) => Math.max(routine.current.number, ...routine.before.map((version) => version.number)) + 1;

/** The version that the next run uses. */
export const versionToRun = (routine: Routine): Version => routine.trial ?? routine.current;

/** What came of a run for the routine: which changes were kept, dropped, or are to be tried next. */
export interface Learned {
  kept?: Version;
  dropped?: Version;
  next?: Version;
}

/** Takes a finished run into the routine. Changes `routine`. */
export function learn(routine: Routine, run: Run): Learned {
  const learned: Learned = {};
  const { trial } = routine;
  routine.runs = [...routine.runs, run].slice(-KEPT_RUNS);
  if (trial && run.version === trial.number) {
    delete routine.trial;
    if (run.done) {
      learned.kept = trial;
      replace(routine, trial);
    } else {
      learned.dropped = trial;
      routine.refuted.push(...trial.changes.map((change) => change.key));
    }
  }
  const next = improved(routine);
  if (next) learned.next = routine.trial = next;
  return learned;
}

/** Puts a version in the place of the current one, which stays among the older ones. */
export function replace(routine: Routine, version: Version): void {
  routine.before = [...routine.before, routine.current].slice(-KEPT_VERSIONS);
  routine.current = version;
}

/** Makes a version of a plan that was saved under a name that exists. What was learned about the old one is void. */
export function overwrite(routine: Routine, plan: Plan, text: string): void {
  replace(routine, { number: nextNumber(routine), changes: [{ key: "saved", text }], plan });
  delete routine.trial;
  routine.refuted = [];
  routine.runs = [];
}

/** Brings the version before back. What the later one had changed is not tried again. */
export function restore(routine: Routine): Version {
  const version = routine.before.pop();
  if (!version) throw new NotRoutine("There is no older version of this routine.");
  const undone = [routine.current, routine.trial].flatMap((later) => later?.changes.map((change) => change.key) ?? []);
  for (let i = 0; i < FAILURES; i++) routine.refuted.push(...undone);
  routine.current = version;
  delete routine.trial;
  routine.runs = [];
  return version;
}

/**
 * Learns from an action that did by hand what step `number` could not: the step goes to that action's element from now
 * on. When only its name is another one, it goes by its id from now on; when only its id is, by its name.
 */
export function mend(routine: Routine, number: number, record: ActionRecord): Version {
  const plan = structuredClone(routine.current.plan);
  const step = plan.steps[number - 1];
  if (step?.kind !== "act") throw new NotRoutine(`Step ${number} is not one that pure-computer does.`);
  if (record.outcome !== "confirmed" || !record.element) throw new NotRoutine(`Action ${record.number} was not confirmed.`);
  if (record.asked.do !== step.do) throw new NotRoutine(`Step ${number} is "${step.do}", but action ${record.number} is "${record.asked.do}".`);
  const target = toTarget(record.element, (text) => ({ kind: "text", text }));
  const { name, id, role } = step.target;
  const sameName = name.kind === "parameter" || name.text === record.element.name;
  if (name.kind === "parameter") target.name = name;
  if (role === target.role && id !== undefined) {
    if (id === target.id && !sameName) target.anyName = true;
    if (id !== target.id && sameName) delete target.id;
  }
  step.target = target;
  const version: Version = {
    number: nextNumber(routine),
    changes: [{ key: `element:${number}`, text: `step ${number}: goes to the element of action ${record.number}` }],
    plan,
  };
  routine.trial = version;
  return version;
}

/** Puts a comment on step `number`, in the place of the one that it has; none takes it away. It counts from the next run on. */
export function comment(routine: Routine, number: number, text: string | undefined): void {
  const { current, trial } = routine;
  const old = current.plan.steps[number - 1];
  if (!old) throw new NotRoutine(`It has the steps 1 to ${current.plan.steps.length}.`);
  if (old.comment === text) throw new NotRoutine(`Step ${number} has ${text ? "that comment already" : "no comment"}.`);
  const put = (plan: Plan): Plan => {
    const changed = structuredClone(plan);
    const step = changed.steps[number - 1] as RoutineStep;
    if (text) step.comment = text;
    else delete step.comment;
    return changed;
  };
  const say = (comment?: string) => (comment ? quote(comment) : "none");
  const changes = [{ key: `comment:${number}`, text: `step ${number}: the comment is ${say(text)}, it was ${say(old.comment)}` }];
  replace(routine, { number: nextNumber(routine), changes, plan: put(current.plan) });
  if (trial) routine.trial = { ...trial, number: nextNumber(routine), plan: put(trial.plan) };
}
