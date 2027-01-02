// Repeats a plan: finds each window and each element again, does the step like any other action, and stops at the first
// one that is not found or not confirmed. A plan is no permission: every step goes through the same checks as before.
import { type ActOptions, act } from "../hand/act.js";
import type { ActContext, Reading } from "../hand/check.js";
import { fillComment } from "./comment.js";
import { type Found, find } from "../hand/find.js";
import { judge, mayAct, programKey } from "../safety/programs.js";
import type { Helper, TreeNode, WindowInfo } from "../hand/protocol.js";
import type { ActionRecord, Step } from "../hand/record.js";
import { sameWindow } from "../hand/refs.js";
import type { ActStep, Plan, Slot, StepRun } from "./routine.js";
import { quote } from "../hand/view.js";

export interface ReplayOptions {
  /** What the parameters are this time. */
  values: Readonly<Record<string, string>>;
  /** The window to begin in, by its ref, when the program has several. */
  window?: string;
  /** The step to begin with, from 1. */
  from?: number;
  /** Numbers of steps that cannot be undone and that the user wants done in this run. */
  irreversible: readonly number[];
}

/** Why a run ended before its last step, and at which one, from 1. */
export type Stop =
  | { why: "not_found" | "window" | "user" | "comment" | "irreversible" | "cancelled"; step: number; note: string }
  | { why: "action"; step: number; record: ActionRecord };

export interface Replay {
  /** What was done, with the step's number. A step that was not needed has no record. */
  done: { step: number; record?: ActionRecord }[];
  stop?: Stop;
  learned: StepRun[];
  looks: number;
  ms: number;
}

export interface ReplayContext extends ActContext {
  /** How long to wait for a window or an element to appear, in ms. */
  patience: number;
  keep(draft: Omit<ActionRecord, "number">): ActionRecord;
}

const fill = (slot: Slot, values: ReplayOptions["values"]) => (slot.kind === "text" ? slot.text : (values[slot.parameter] ?? ""));

class Stopped extends Error {
  constructor(readonly stop: Stop) {
    super(stop.why);
  }
}

/** Whether only the document differs, as in `a.txt - Notepad` and `*b.txt - Notepad`. */
function sameKind(one: string, other: string): boolean {
  const [a, b] = [one, other].map((title) => title.split(/ [-–—] /));
  return a!.length > 1 && b!.length > 1 && a!.at(-1) === b!.at(-1);
}

/** Runs the plan once. Every end is a result; only faults of pure-computer itself are thrown. */
export async function replay(context: ReplayContext, plan: Plan, options: ReplayOptions): Promise<Replay> {
  const start = Date.now();
  const result: Replay = { done: [], learned: [], looks: 0, ms: 0 };
  try {
    await new Player(context, plan, options, result).play();
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;
    result.stop = error.stop;
  }
  result.ms = Date.now() - start;
  return result;
}

class Player {
  readonly #context: ReplayContext;
  readonly #bound = new Map<number, WindowInfo>();
  #atStart: WindowInfo[] = [];

  constructor(
    context: ReplayContext,
    readonly plan: Plan,
    readonly options: ReplayOptions,
    readonly result: Replay,
  ) {
    const { helper } = context;
    const counting: Helper = {
      request: (op, input) => {
        if (op === "tree") result.looks++;
        return helper.request(op, input);
      },
      get generation() {
        return helper.generation;
      },
      stop: () => helper.stop(),
      close: () => helper.close(),
    };
    this.#context = { ...context, helper: counting };
  }

  async play(): Promise<void> {
    const { plan, options, result } = this;
    const from = options.from ?? 1;
    // Asked before the first step, so that nothing is left half done.
    const unasked = plan.steps.findIndex(
      (step, i) => i + 1 >= from && step.kind === "act" && !step.comment && step.irreversible && !options.irreversible.includes(i + 1),
    );
    if (unasked >= 0)
      throw new Stopped({ why: "irreversible", step: unasked + 1, note: "This step may not be possible to undo. Nothing was done in this run." });
    this.#atStart = await this.#open();
    if (!this.#atStart.length) throw new Stopped({ why: "window", step: from, note: await this.#whyNone() });
    for (let i = from - 1; i < plan.steps.length; i++) {
      const step = plan.steps[i]!;
      if (step.comment) {
        const note = `Not done, because its comment says how: ${quote(fillComment(step.comment, options.values), 1000)}`;
        throw new Stopped({ why: "comment", step: i + 1, note });
      }
      if (step.kind === "user") throw new Stopped({ why: "user", step: i + 1, note: `Only the user can do this step: ${step.why}.` });
      if (step.onlyIfNeeded && (await this.#nextIsThere(i))) result.done.push({ step: i + 1 });
      else await this.#do(i, step);
    }
  }

  async #do(i: number, step: ActStep): Promise<void> {
    const { reading, window, node } = await this.#locate(i, step);
    const { refs, helper } = this.#context;
    const asked: Step = { do: step.do, element: refs.element(window, helper.generation, node) };
    if (step.value) asked.value = fill(step.value, this.options.values);
    if (this.options.irreversible.includes(i + 1)) asked.irreversible = true;
    const next = this.plan.steps[i + 1];
    const early =
      (step.do === "scroll" || step.do === "show") &&
      next?.kind === "act" &&
      !next.comment &&
      next.window === step.window &&
      this.#find(reading, next).kind === "one";
    const options: ActOptions = { before: reading, noLookAfter: step.noLookAfter };
    const record = this.#context.keep((await act(this.#context, asked, options)).draft);
    this.result.done.push({ step: i + 1, record });
    if (record.outcome !== "confirmed") throw new Stopped({ why: "action", step: i + 1, record });
    const { opened, closed } = record.effects;
    const quiet = record.evidence !== "window_changed" && !opened.length && !closed.length;
    this.result.learned.push({ step: i, sameId: node.id === step.target.id, quiet, early });
  }

  /** Waits until the step's element is there, exactly once. */
  async #locate(i: number, step: ActStep): Promise<{ reading: Reading; window: WindowInfo; node: TreeNode }> {
    for (const deadline = Date.now() + this.#context.patience; ; await new Promise((resolve) => setTimeout(resolve, 100))) {
      if (this.#context.signal.aborted) throw new Stopped({ why: "cancelled", step: i + 1, note: "The call was cancelled." });
      const windows = await this.#open();
      const window = this.#bind(step.window, windows);
      let missing: Stop;
      if (typeof window === "string") missing = { why: "window", step: i + 1, note: window };
      else {
        const reading: Reading = { windows, window, tree: await this.#read(window) };
        const found = this.#find(reading, step);
        if (found.kind === "one") {
          this.#bound.set(step.window, window);
          return { reading, window, node: found.node };
        }
        const what = `${step.target.role} ${quote(fill(step.target.name, this.options.values))}`;
        const note =
          found.kind === "none"
            ? `There is no ${what} in the window.`
            : `${found.count} elements are called ${what}, and none is like the saved one.`;
        missing = { why: "not_found", step: i + 1, note };
      }
      if (Date.now() >= deadline) throw new Stopped(missing);
    }
  }

  /** Whether the step after `i` finds its element already, so that this one need not bring it into view. */
  async #nextIsThere(i: number): Promise<boolean> {
    const next = this.plan.steps[i + 1];
    if (next?.kind !== "act" || next.comment) return false;
    const windows = await this.#open();
    const window = this.#bind(next.window, windows);
    return typeof window !== "string" && this.#find({ windows, window, tree: await this.#read(window) }, next).kind === "one";
  }

  #find(reading: Reading, step: ActStep): Found {
    return find(reading.tree.nodes, step.target, fill(step.target.name, this.options.values));
  }

  #read({ id, pid, started }: WindowInfo) {
    return this.#context.helper.request("tree", { window: { id, pid, started } });
  }

  /** The program's open windows, if the user allows acting in it. */
  async #open(): Promise<WindowInfo[]> {
    const permissions = this.#context.permissions();
    const windows = await this.#context.helper.request("windows", {});
    return windows.filter((info) => programKey(info.program) === this.plan.program && mayAct(judge(info, permissions)));
  }

  async #whyNone(): Promise<string> {
    const windows = await this.#context.helper.request("windows", {});
    const closed = windows.find((info) => programKey(info.program) === this.plan.program);
    if (!closed) return `${this.plan.program} has no open window. Ask the user to start it.`;
    return `Not allowed in this program: ${judge(closed, this.#context.permissions()).why}.`;
  }

  /** The open window that stands for one of the plan, or why there is none. */
  #bind(index: number, open: readonly WindowInfo[]): WindowInfo | string {
    const title = this.plan.windows[index]!;
    const known = this.#bound.get(index);
    if (known) return open.find((info) => sameWindow(info, known)) ?? `The window ${quote(known.title)} is closed.`;
    const first = this.#bound.size === 0;
    if (first && this.options.window !== undefined)
      return (
        open.find((info) => this.#context.refs.window(info) === this.options.window) ?? `There is no window ${this.options.window} of this program.`
      );
    const free = open.filter((info) => ![...this.#bound.values()].some((other) => sameWindow(info, other)));
    const titled = free.filter((info) => info.title === title);
    if (titled.length === 1) return titled[0]!;
    // Another document in the same kind of window. Any other title may be a question that nobody expected, and its OK
    // must not be taken for the one of the plan.
    const candidates = first ? free : free.filter((info) => !this.#atStart.some((old) => sameWindow(info, old)));
    const others = candidates.filter((info) => sameKind(info.title, title));
    if (others.length === 1 && !titled.length) return others[0]!;
    if (first && free.length > 1) return "The program has several windows. Name one in `window`.";
    const instead = candidates.length ? ` There is ${candidates.map((info) => quote(info.title)).join(", ")} instead.` : "";
    const next = first ? " If that is the right one, name it in `window`." : "";
    return `No window like ${quote(title)} is open.${instead}${next}`;
  }
}
