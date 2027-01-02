// One session with the desktop: lists windows, looks into one, acts, and remembers what was done. Calls run one after
// the other, so that the reading before an action and the one after it belong together.
import { act } from "./act.js";
import { type ActContext, type Draft, mayBeOld, type Reading, showsSettings } from "./check.js";
import type { Tell, UsedWindow } from "./events.js";
import { FULL, inPicture, NoSuchPlace, Pictures, SMALL, toWindow, unmoved } from "./pictures.js";
import { type Box, type Drawn, type Helper, HelperError, type WindowInfo } from "./protocol.js";
import { judge, judgeProgram, mayLook, type Permissions, programKey, type Verdict } from "../safety/programs.js";
import type { Ask } from "../safety/question.js";
import { type ActionRecord, Records, type Step } from "./record.js";
import { Refs } from "./refs.js";
import { type Replay, type ReplayOptions, replay } from "../routines/replay.js";
import type { Plan } from "../routines/routine.js";
import { Teacher } from "../routines/teach.js";
import { type View, type ViewOptions, view } from "./view.js";

/** A window as the agent may know it. */
export interface Listed {
  ref: string;
  info: WindowInfo;
  verdict: Verdict;
}

/** A picture of a part of a window, or why there is none. */
interface Drawing {
  part: Box;
  drawn?: Drawn;
  why?: string;
}

/** A picture that goes with a look. */
export interface Picture {
  /** Its name, for a step at a point of it and for a part of it: `p2`. */
  ref: string;
  /** Base64. */
  png: string;
  width: number;
  height: number;
}

/** A small picture for a person to follow the work. */
export interface LivePicture {
  /** Base64. */
  jpeg: string;
  width: number;
  height: number;
  /** For `since` in the next call. */
  stamp: string;
}

export interface LookOptions extends Pick<ViewOptions, "find" | "all" | "limit"> {
  /** Also a picture of the window; its controls then say where they are in it: `@120,45`. */
  picture?: boolean;
  /** A picture of this part of an earlier one, in the pixels of that one, as sharp as the window itself. Only what is in it is listed. */
  zoom?: Box & { picture: string };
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
  /** Asks the user to lend their mouse and keyboard for one step. Without it they are never used. */
  lend?: Ask;
  tell?: Tell;
  /** How long to wait for an effect, in ms. */
  settle?: number;
  /** How long a routine waits for a window or an element to appear, in ms. */
  patience?: number;
}

/** How long a program may take to show its first window, in ms. */
const START = 15_000;
const STOPPED = "The user has stopped this.";

const used = ({ ref, info }: Listed): UsedWindow => ({ ref, title: info.title, program: info.program, name: info.name });

export class Hand {
  readonly records = new Records();
  readonly #refs = new Refs();
  readonly #pictures = new Pictures();
  readonly #context: ActContext;
  readonly #helper: Helper;
  readonly #patience: number;
  readonly #tell: Tell;
  #last: Promise<unknown> = Promise.resolve();
  /** Aborted by `stop`; `resume` puts a new one in its place. */
  #stop = new AbortController();
  #closed = false;

  constructor(options: HandOptions) {
    this.#helper = options.helper;
    this.#patience = options.patience ?? 3000;
    this.#tell = options.tell ?? (() => {});
    this.#context = {
      helper: options.helper,
      refs: this.#refs,
      pictures: this.#pictures,
      permissions: options.permissions,
      unsure: new Set(),
      settle: options.settle ?? 500,
      ask: options.ask,
      lend: options.lend,
      tell: this.#tell,
      signal: this.#stop.signal,
    };
  }

  /** Whether a step may ask for the user's own mouse and keyboard. */
  get lends(): boolean {
    return this.#context.lend !== undefined;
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

  look(ref: string, options: LookOptions = {}): Promise<Look> {
    return this.#inOrder(async () => {
      this.#unlessStopped();
      const listed = await this.#find(ref);
      const { info } = listed;
      const window = { id: info.id, pid: info.pid, started: info.started };
      const picture = options.picture || options.zoom ? await this.#draw(info, options.zoom) : undefined;
      const tree = await this.#helper.request("tree", { window });
      if (showsSettings(tree)) throw new NotShown("Not allowed: the window shows pure-computer's own settings.");
      this.#tell({ type: "looked", window: used(listed) });
      const taken = picture?.drawn && this.#pictures.add(info, picture.part, picture.drawn, tree.nodes, this.#helper.generation);
      const place = taken && ((box: Box) => inPicture(taken, box));
      return {
        ...listed,
        view: view(tree, (node) => this.#refs.element(window, this.#helper.generation, node), {
          ...options,
          place,
          placed: !!(taken && options.zoom),
        }),
        cut: tree.cut,
        undescribed: tree.undescribed,
        old: mayBeOld(info),
        picture: taken && { ref: taken.ref, png: picture?.drawn?.data ?? "", width: taken.width, height: taken.height },
        noPicture: picture?.why,
      };
    });
  }

  /**
   * A small picture of a window for a person to follow the work, or undefined when it is still the one with the stamp
   * `since`. It is drawn when this is called and at no other time, and it does not wait for the steps that are running.
   */
  async picture(ref: string, { since, maxSide = SMALL }: { since?: string; maxSide?: number } = {}): Promise<LivePicture | undefined> {
    const { id, pid, started } = (await this.#find(ref)).info;
    try {
      const { data, width, height, stamp } = await this.#helper.request("picture", { window: { id, pid, started }, maxSide, small: true, since });
      return data === undefined ? undefined : { jpeg: data, width, height, stamp };
    } catch (error) {
      if (error instanceof HelperError) throw new NotShown(error.message);
      throw error;
    }
  }

  /**
   * Puts a window in front of the others, restored if it was minimised. Only for a click of the user on something that says
   * so, never for the agent. Gives whether the system let it: Windows does while the user is in the host's own window.
   */
  async show(ref: string): Promise<boolean> {
    const { id, pid, started } = (await this.#find(ref)).info;
    return this.#helper.request("show", { window: { id, pid, started } });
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
    this.#closed = true;
    this.#stop.abort();
    this.#helper.close();
  }

  /** Takes a picture of a window, or of a part of an earlier picture of it. */
  async #draw(info: WindowInfo, zoom?: LookOptions["zoom"]): Promise<Drawing> {
    const { id, pid, started, box } = info;
    let part: Box = { x: 0, y: 0, width: box.width, height: box.height };
    try {
      if (zoom) {
        const from = this.#pictures.find(zoom.picture);
        if (!from) throw new NoSuchPlace(`There is no picture ${zoom.picture} any more. Take a new one.`);
        unmoved(from, info);
        part = toWindow(from, zoom);
      }
      const drawn = await this.#helper.request("picture", { window: { id, pid, started }, part, maxSide: FULL, small: false });
      return { part, drawn };
    } catch (error) {
      if (error instanceof NoSuchPlace) throw new NotShown(error.message);
      if (error instanceof HelperError) return { part, why: error.message };
      throw error;
    }
  }

  /** An open window that may be looked at. */
  async #find(ref: string): Promise<Listed> {
    const windows = await this.#list();
    const info = this.#refs.findWindow(
      ref,
      windows.map((listed) => listed.info),
    );
    const listed = windows.find((candidate) => candidate.info === info);
    if (!listed) throw new NotShown(`There is no open window ${ref}. List the windows again.`);
    if (!mayLook(listed.verdict)) throw new NotShown(`Not allowed: ${listed.verdict.why}.`);
    return listed;
  }

  async #list(): Promise<Listed[]> {
    if (this.#closed) throw new NotShown("The hand was closed.");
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
