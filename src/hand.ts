// One session with the desktop: lists windows, looks into one, acts, and remembers what was done. Calls run one after
// the other, so that the reading before an action and the one after it belong together.
import { act } from "./act.js";
import { type ActContext, type Draft, mayBeOld, type Reading, showsSettings } from "./check.js";
import type { Tell, UsedWindow } from "./events.js";
import { type Helper, HelperError, type Picture, type WindowInfo } from "./protocol.js";
import { judge, judgeProgram, type Permissions, programKey, type Verdict } from "./programs.js";
import type { Ask } from "./question.js";
import { type ActionRecord, Records, type Step } from "./record.js";
import { Refs } from "./refs.js";
import { type Replay, type ReplayOptions, replay } from "./replay.js";
import type { Plan } from "./routine.js";
import { Teacher } from "./teach.js";
import { type View, type ViewOptions, view } from "./view.js";

/** A window as the agent may know it. */
export interface Listed {
  ref: string;
  info: WindowInfo;
  verdict: Verdict;
}

export interface Look extends Listed {
  view: View;
  /** The program has more controls than were read. */
  cut: boolean;
  /** The program has not described its content yet; it does so once its window is in sight. */
  undescribed: boolean;
  /** What is shown can be old, because the program stops updating while it is out of sight. */
  old: boolean;
  picture?: Picture;
  /** Why there is no picture although one was asked for. */
  noPicture?: string;
}

/** What was asked for cannot be shown. The message is for the agent. */
export class NotShown extends Error {}

export interface HandOptions {
  helper: Helper;
  /** Called before every use, so that the user's change counts at once. Throws when the list cannot be read. */
  permissions(): Permissions;
  /** Asks the user before a step that may be impossible to undo. Without it the caller's `irreversible` decides. */
  ask?: Ask;
  tell?: Tell;
  /** How long to wait for an effect, in ms. */
  settle?: number;
  /** How long a routine waits for a window or an element to appear, in ms. */
  patience?: number;
}

/** How long a program may take to show its first window, in ms. */
const START = 15_000;
const STOPPED = "The user has stopped this.";

const mayLook = ({ level }: Verdict): boolean => level === "look" || level === "act";

const used = ({ ref, info }: Listed): UsedWindow => ({ ref, title: info.title, program: info.program });

export class Hand {
  readonly records = new Records();
  readonly #refs = new Refs();
  readonly #context: ActContext;
  readonly #helper: Helper;
  readonly #patience: number;
  readonly #tell: Tell;
  #last: Promise<unknown> = Promise.resolve();
  /** Aborted by `stop`; `resume` puts a new one in its place. */
  #stop = new AbortController();

  constructor(options: HandOptions) {
    this.#helper = options.helper;
    this.#patience = options.patience ?? 3000;
    this.#tell = options.tell ?? (() => {});
    this.#context = {
      helper: options.helper,
      refs: this.#refs,
      permissions: options.permissions,
      unsure: new Set(),
      settle: options.settle ?? 500,
      ask: options.ask,
      tell: this.#tell,
      signal: this.#stop.signal,
    };
  }

  /** The open windows with what is allowed in each. The caller must not show the title of one that may not be looked at. */
  windows(): Promise<Listed[]> {
    return this.#inOrder(async () => {
      this.#unlessStopped();
      return this.#list();
    });
  }

  /** The windows of a program that the user allows. It is started, without arguments, when it has none. */
  open(program: string, signal?: AbortSignal): Promise<Listed[]> {
    return this.#sending(signal, async (until) => {
      this.#unlessStopped();
      const verdict = judgeProgram({ program }, this.#context.permissions());
      if (!mayLook(verdict)) throw new NotShown(`Not allowed: ${verdict.why}.`);
      const its = async () => (await this.#list()).filter(({ info }) => programKey(info.program) === programKey(program));
      let found = await its();
      if (found.length) return found;
      if (until.aborted) throw new NotShown(STOPPED);
      await this.#helper.request("start", { program });
      this.#tell({ type: "started", program });
      for (const end = Date.now() + START; !found.length && Date.now() < end && !until.aborted; found = await its())
        await new Promise((resolve) => setTimeout(resolve, 50));
      if (!found.length)
        throw new NotShown(until.aborted ? STOPPED : "It was started, but no window of it has appeared yet. List the windows later.");
      return found;
    });
  }

  look(ref: string, options: ViewOptions & { picture?: boolean } = {}): Promise<Look> {
    return this.#inOrder(async () => {
      this.#unlessStopped();
      const windows = await this.#list();
      const info = this.#refs.findWindow(
        ref,
        windows.map((listed) => listed.info),
      );
      const listed = windows.find((candidate) => candidate.info === info);
      if (!listed) throw new NotShown(`There is no open window ${ref}. List the windows again.`);
      if (!mayLook(listed.verdict)) throw new NotShown(`Not allowed: ${listed.verdict.why}.`);
      const window = { id: listed.info.id, pid: listed.info.pid, started: listed.info.started };
      const tree = await this.#helper.request("tree", { window });
      if (showsSettings(tree)) throw new NotShown("Not allowed: the window shows pure-computer's own settings.");
      this.#tell({ type: "looked", window: used(listed) });
      const look: Look = {
        ...listed,
        view: view(tree, (node) => this.#refs.element(window, this.#helper.generation, node), options),
        cut: tree.cut,
        undescribed: tree.undescribed,
        old: mayBeOld(listed.info),
      };
      if (options.picture) {
        try {
          look.picture = await this.#helper.request("picture", { window, maxSide: 1280 });
        } catch (error) {
          if (!(error instanceof HelperError)) throw error;
          look.noPicture = error.message;
        }
      }
      return look;
    });
  }

  /** Does the steps in order and stops after the first one that is not confirmed. Gives a record for each step tried. */
  act(steps: readonly Step[], signal?: AbortSignal): Promise<ActionRecord[]> {
    return this.#sending(signal, async (until) => {
      const done: ActionRecord[] = [];
      let before: Reading | undefined;
      for (const step of steps) {
        const { draft, after } = await act({ ...this.#context, signal: until }, step, { before });
        before = after;
        const record = this.#keep(draft);
        done.push(record);
        if (record.outcome !== "confirmed") break;
      }
      return done;
    });
  }

  /** Repeats a plan. What it does goes into the records like any other action. */
  replay(plan: Plan, options: ReplayOptions, signal?: AbortSignal): Promise<Replay> {
    return this.#sending(signal, (until) =>
      replay({ ...this.#context, signal: until, patience: this.#patience, keep: (draft) => this.#keep(draft) }, plan, options),
    );
  }

  /**
   * Ends what is running and what waits, also in the middle of a list of steps: from now on nothing is sent to any
   * program. Every later call is refused until `resume`.
   */
  stop(): void {
    if (this.#stop.signal.aborted) return;
    this.#stop.abort();
    this.#tell({ type: "stopped" });
  }

  /** Lets the next calls work again after `stop`. */
  resume(): void {
    if (this.#stop.signal.aborted) this.#stop = new AbortController();
  }

  /** Begins a lesson: the user shows a routine in this program. */
  teacher(program: string): Teacher {
    return new Teacher({ helper: this.#helper, refs: this.#refs, permissions: this.#context.permissions }, program);
  }

  /** Ends the helper process. Refs that were given out mean nothing after it. */
  close(): void {
    this.#stop.abort();
    this.#helper.close();
  }

  async #list(): Promise<Listed[]> {
    const permissions = this.#context.permissions();
    const windows = await this.#helper.request("windows", {});
    return windows.map((info) => ({ ref: this.#refs.window(info), info, verdict: judge(info, permissions) }));
  }

  #unlessStopped(): void {
    if (this.#stop.signal.aborted) throw new NotShown(STOPPED);
  }

  #keep(draft: Draft): ActionRecord {
    const record = this.records.add(draft);
    this.#tell({ type: "ended", record });
    return record;
  }

  /** Runs what may send something, in order, with a signal for the caller's end of it and for `stop`. */
  #sending<T>(signal: AbortSignal | undefined, work: (until: AbortSignal) => Promise<T>): Promise<T> {
    // Taken now, not when its turn comes: a call that waits is stopped too, also when `resume` follows at once.
    const until = signal ? AbortSignal.any([signal, this.#stop.signal]) : this.#stop.signal;
    return this.#inOrder(async () => {
      const stop = () => this.#helper.stop();
      until.addEventListener("abort", stop);
      try {
        return await work(until);
      } finally {
        until.removeEventListener("abort", stop);
      }
    });
  }

  #inOrder<T>(work: () => Promise<T>): Promise<T> {
    const result = this.#last.then(work);
    this.#last = result.catch(() => {});
    return result;
  }
}
