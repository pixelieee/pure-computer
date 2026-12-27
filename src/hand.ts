// One session with the desktop: lists windows, looks into one, acts, and remembers what was done. Calls run one after
// the other, so that the reading before an action and the one after it belong together.
import { type ActContext, act, mayBeOld, showsSettings } from "./act.js";
import { type Helper, HelperError, type Picture, type WindowInfo } from "./protocol.js";
import { judge, type Permissions, type Verdict } from "./programs.js";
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
  /** How long to wait for an effect, in ms. */
  settle?: number;
  /** How long a routine waits for a window or an element to appear, in ms. */
  patience?: number;
}

export class Hand {
  readonly records = new Records();
  readonly #refs = new Refs();
  readonly #context: ActContext;
  readonly #helper: Helper;
  readonly #patience: number;
  #last: Promise<unknown> = Promise.resolve();

  constructor(options: HandOptions) {
    this.#helper = options.helper;
    this.#patience = options.patience ?? 3000;
    this.#context = { helper: options.helper, refs: this.#refs, permissions: options.permissions, unsure: new Set(), settle: options.settle ?? 500 };
  }

  /** The open windows with what is allowed in each. The caller must not show the title of one that may not be looked at. */
  windows(): Promise<Listed[]> {
    return this.#inOrder(() => this.#list());
  }

  look(ref: string, options: ViewOptions & { picture?: boolean } = {}): Promise<Look> {
    return this.#inOrder(async () => {
      const windows = await this.#list();
      const info = this.#refs.findWindow(
        ref,
        windows.map((listed) => listed.info),
      );
      const listed = windows.find((candidate) => candidate.info === info);
      if (!listed) throw new NotShown(`There is no open window ${ref}. List the windows again.`);
      if (listed.verdict.level !== "look" && listed.verdict.level !== "act") throw new NotShown(`Not allowed: ${listed.verdict.why}.`);
      const window = { id: listed.info.id, pid: listed.info.pid, started: listed.info.started };
      const tree = await this.#helper.request("tree", { window });
      if (showsSettings(tree)) throw new NotShown("Not allowed: the window shows pure-computer's own settings.");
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
    return this.#inOrder(async () => {
      const done: ActionRecord[] = [];
      for (const step of steps) {
        const record = this.records.add(await act({ ...this.#context, signal }, step));
        done.push(record);
        if (record.outcome !== "confirmed") break;
      }
      return done;
    });
  }

  /** Repeats a plan. What it does goes into the records like any other action. */
  replay(plan: Plan, options: ReplayOptions, signal?: AbortSignal): Promise<Replay> {
    const context = { ...this.#context, signal, patience: this.#patience, keep: this.records.add.bind(this.records) };
    return this.#inOrder(() => replay(context, plan, options));
  }

  /** Begins a lesson: the user shows a routine in this program. */
  teacher(program: string): Teacher {
    return new Teacher({ helper: this.#helper, refs: this.#refs, permissions: this.#context.permissions }, program);
  }

  close(): void {
    this.#helper.close();
  }

  async #list(): Promise<Listed[]> {
    const permissions = this.#context.permissions();
    const windows = await this.#helper.request("windows", {});
    return windows.map((info) => ({ ref: this.#refs.window(info), info, verdict: judge(info, permissions) }));
  }

  #inOrder<T>(work: () => Promise<T>): Promise<T> {
    const result = this.#last.then(work);
    this.#last = result.catch(() => {});
    return result;
  }
}
