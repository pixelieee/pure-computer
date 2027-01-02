// Watches the user do something in one program, and writes each step down as a record like those of an agent's own
// actions. The helper says where something happened; two readings of the window say what it was. A text that the user
// types is not kept: it becomes a parameter that has the name of its field.
import { ABILITY, elementRecord } from "../hand/check.js";
import { toComment } from "./comment.js";
import { type Helper, HelperError, type Signal, type Tree, type TreeNode, type WindowInfo } from "../hand/protocol.js";
import { judge, type Permissions, programKey } from "../safety/programs.js";
import { type ActionRecord, Records, type Refusal, type Verb } from "../hand/record.js";
import { type Refs, sameWindow } from "../hand/refs.js";
import { risk } from "../safety/risk.js";
import { NotRoutine, type Plan, toPlan } from "./routine.js";
import { closest, quote } from "../hand/view.js";

export interface TeachContext {
  helper: Helper;
  refs: Refs;
  permissions(): Permissions;
}

/** A window with its last three readings: the state before a signal may be missing from the one right before it. */
interface Watched {
  info: WindowInfo;
  older?: Tree;
  last?: Tree;
  now?: Tree;
}

/** An element at a signal: what it was before, what it is now, and the reading that describes it best. */
interface Seen {
  window: Watched;
  tree: Tree;
  node: TreeNode;
  was?: TreeNode;
  now?: TreeNode;
}

/** What a poll found. */
export interface Shown {
  /** One for each step. */
  records: ActionRecord[];
  /** What was seen and cannot be repeated. */
  notes: string[];
  /** Titles of new windows. What the user does in them is heard from now on. */
  opened: string[];
}

/** How often a program that does not answer in time is asked. */
const TRIES = 4;

/** For how many polls after a press a window may open or close because of it. */
const PATIENCE = 12;

const at = (tree: Tree | undefined, n: number) => tree?.nodes.find((node) => node.n === n);

export class Teacher {
  readonly #program: string;
  readonly #records = new Records(Number.POSITIVE_INFINITY);
  readonly #parameters: Record<string, string> = {};
  /** What was typed for each parameter: only to keep it out of the comments. */
  readonly #texts: Record<string, string> = {};
  #windows: Watched[] = [];
  #pid?: number;
  #generation = 0;
  #sincePress = PATIENCE;
  /** Elements that got a step in this poll and in the one before. */
  #told = new Set<number>();
  #toldBefore = new Set<number>();
  readonly #passwords = new Set<number>();
  /** The element that the user was heard at last, in this poll or the one before. */
  #user?: number;
  /** Fields whose text changed while the user was not in them any more, until it is known who did that. */
  #early: number[] = [];
  /** Fields that change without the user, as far as could be seen. */
  readonly #doubted = new Set<number>();

  constructor(
    readonly context: TeachContext,
    program: string,
  ) {
    this.#program = programKey(program);
  }

  /** Begins to listen. Throws when the program is not open, open twice, or not one that the user has allowed to act in. */
  async start(): Promise<void> {
    const windows = (await this.context.helper.request("windows", {})).filter((info) => programKey(info.program) === this.#program);
    if (!windows.length) throw new NotRoutine("The program has no open window. Start it first.");
    const verdict = judge(windows[0]!, this.context.permissions());
    if (verdict.level !== "act") throw new NotRoutine(`Not allowed in this program: ${verdict.why || "looking only"}.`);
    if (new Set(windows.map((info) => info.pid)).size > 1) throw new NotRoutine("The program is open more than once. Leave only one open.");
    this.#pid = windows[0]!.pid;
    this.#generation = this.context.helper.generation;
    await this.poll();
  }

  /** What the user did since the last call. */
  async poll(): Promise<Shown> {
    const notes: string[] = [];
    const first = !this.#windows.length;
    const { opened, closed } = await this.#follow();
    const { signals } = await this.#patiently(() => this.context.helper.request("taught", {}));
    if (this.context.helper.generation !== this.#generation) throw new NotRoutine("The helper stopped, so steps were missed. Show it again.");
    for (const window of this.#windows) window.now = await this.#read(window.info);

    const from = this.#records.all().length;
    this.#inUse((window) => window.last);
    const waited = this.#early.splice(0);
    let heard = false;
    for (const signal of signals) {
      if (signal.away) {
        const { n } = signal;
        if (!this.#changed(n)) continue;
        if (this.#user === undefined || this.#user === n) this.#early.push(n);
        else notes.push(...this.#doubt(n));
        continue;
      }
      // Who types and goes on comes here after the text; what a program changes by itself comes after the user.
      for (const n of [...waited.splice(0), ...this.#early.splice(0)]) this.#before(n);
      this.#user = signal.n;
      heard = true;
      const seen = this.#seen(signal.n);
      if (signal.kind === "press") this.#sincePress = 0;
      if (seen) this.#understand(signal, seen);
      else if (signal.kind === "press") notes.push("Something was pressed that could not be named, so it is not part of the routine.");
    }
    this.#inUse((window) => window.now);
    if (!heard) this.#user = undefined;
    for (const n of waited) if (!this.#early.includes(n) && !this.#toldBefore.has(n)) notes.push(...this.#doubt(n));
    if (this.#sincePress++ >= PATIENCE && !first)
      for (const [what, infos] of [
        ["opened", opened],
        ["closed", closed],
      ] as const)
        for (const info of infos)
          notes.push(
            `The window ${quote(info.title)} ${what}, and it was not seen how. Keys and double clicks are not heard: show it with a button or a menu.`,
          );

    this.#windows = this.#windows.filter((window) => window.now);
    for (const window of this.#windows) Object.assign(window, { older: window.last, last: window.now });
    this.#toldBefore = this.#told;
    this.#told = new Set();
    return { records: this.#records.all().slice(from), notes, opened: first ? [] : opened.map((info) => info.title) };
  }

  /** How many steps were seen; the last one has this number. */
  get count(): number {
    return this.#records.all().length;
  }

  /**
   * Puts a comment on a step, by its number, in the place of the one that it has; an empty text takes it away. Throws
   * `NotRoutine` when there is no such step or the text looks like a secret.
   */
  comment(step: number, text: string): void {
    const record = this.#records.all()[step - 1];
    if (!record) throw new NotRoutine(`There is no step ${step}.`);
    const comment = toComment(text, this.#texts);
    if (comment) record.comment = comment;
    else delete record.comment;
  }

  /** What was shown as a plan. Throws when there is nothing that can be repeated. */
  plan(): Plan {
    return toPlan(this.#records.all(), this.#parameters);
  }

  /** Brings the list of windows up to date, and listens to the new ones. */
  async #follow(): Promise<{ opened: WindowInfo[]; closed: WindowInfo[] }> {
    const permissions = this.context.permissions();
    const infos = (await this.context.helper.request("windows", {})).filter(
      (info) => info.pid === this.#pid && programKey(info.program) === this.#program,
    );
    const open = infos.filter((info) => judge(info, permissions).level === "act");
    if (infos.length && !open.length) throw new NotRoutine("The program is no longer allowed.");
    const closed = this.#windows.map(({ info }) => info).filter((info) => !open.some((other) => sameWindow(info, other)));
    const opened: WindowInfo[] = [];
    for (const info of open) {
      const known = this.#windows.find((window) => sameWindow(window.info, info));
      if (known) {
        known.info = info;
        continue;
      }
      try {
        await this.context.helper.request("watch", { window: { id: info.id, pid: info.pid, started: info.started } });
      } catch (error) {
        if (error instanceof HelperError && error.code === "gone") continue;
        throw error;
      }
      opened.push(info);
      this.#windows.push({ info, last: await this.#read(info) });
    }
    return { opened, closed };
  }

  /** A text that was typed before the user went on. */
  #before(n: number): void {
    const seen = this.#seen(n);
    if (seen && !this.#doubted.has(n) && seen.node.can.includes("set")) this.#understand({ kind: "text", n }, seen);
  }

  /** Whether a text is another one now. Browser engines tell of every field when they begin to describe a page. */
  #changed(n: number): boolean {
    const { was, now } = this.#seen(n) ?? {};
    return Boolean(was && now && was.value !== now.value);
  }

  /** What to say of a text when nobody knows who changed it: nothing when it was only cleared, or was said already. */
  #doubt(n: number): string[] {
    const { node, now } = this.#seen(n) ?? {};
    if (!node?.can.includes("set") || !now?.value || this.#doubted.has(n)) return [];
    this.#doubted.add(n);
    return [`The text of ${node.role} ${quote(node.name)} changed, and it was not seen by whom. If you typed it, begin again and go more slowly.`];
  }

  /** A program with a long list can be busy for some seconds. That must not end the lesson. */
  async #patiently<T>(request: () => Promise<T>): Promise<T> {
    for (let left = TRIES - 1; ; left--) {
      try {
        return await request();
      } catch (error) {
        if (!(error instanceof HelperError && error.code === "busy" && left)) throw error;
      }
    }
  }

  /** Undefined when the window is gone. */
  async #read({ id, pid, started }: WindowInfo): Promise<Tree | undefined> {
    try {
      return await this.#patiently(() => this.context.helper.request("tree", { window: { id, pid, started } }));
    } catch (error) {
      if (error instanceof HelperError && error.code === "gone") return undefined;
      throw error;
    }
  }

  /**
   * Some programs tell nobody that the entry of a closed combo was changed with the keyboard, so the one in use is
   * compared. Nor do all tell that a password is typed: that such a field got the keyboard is enough for a step.
   */
  #inUse(reading: (window: Watched) => Tree | undefined): void {
    for (const window of this.#windows)
      for (const { n, password } of reading(window)?.nodes.filter((node) => node.focused) ?? []) {
        const seen = this.#seen(n);
        if (seen && !(password && this.#passwords.has(n))) this.#understand({ kind: "state", n }, seen);
      }
  }

  #seen(n: number): Seen | undefined {
    for (const window of this.#windows) {
      // A signal can be older than the last reading, which then shows the change already. After a step it cannot.
      const before = this.#toldBefore.has(n) ? [window.last] : [window.older, window.last];
      const tree = [...before, window.now].find((candidate) => at(candidate, n));
      if (tree) return { window, tree, node: at(tree, n)!, was: before.map((candidate) => at(candidate, n)).find(Boolean), now: at(window.now, n) };
    }
    return undefined;
  }

  /** Turns a signal into the step that it stands for, if it stands for one. */
  #understand(signal: Signal, seen: Seen): void {
    const { node, tree, was, now, window } = seen;
    if (node.password) {
      this.#passwords.add(node.n);
      return this.#write(seen, "set", { refusal: "password" });
    }
    if (signal.kind === "press" && !node.can.includes("check") && !node.can.includes("select")) return this.#write(seen, "press");
    if (was && signal.kind === "text" && !now) return this.#typed(seen);
    if (this.#told.has(node.n) || !now) return;

    // A list to choose from says so itself; the field in a combo that can be typed into speaks for the combo.
    const combo = closest(tree.nodes, node, (other) => other.role === "combo");
    if (combo && combo !== node && !node.can.includes("set")) {
      const outer = this.#seen(combo.n);
      if (outer) this.#understand({ kind: "state", n: combo.n }, outer);
      return;
    }
    if (was && now.value !== was.value) {
      if (node.role !== "combo") return this.#typed(seen);
      const field = this.#inside(tree, node).find((other) => other.can.includes("set"));
      const inner = field && this.#seen(field.n);
      return inner ? this.#understand({ kind: "text", n: field.n }, inner) : this.#write(seen, "select", { value: now.value });
    }
    if (was && now.checked !== was.checked) return this.#write(seen, now.checked === "on" ? "check" : "uncheck");
    if (now.selected && !was?.selected) return this.#write(seen, "select");
    if (was && now.expanded !== was.expanded && !now.dropdown) return this.#write(seen, now.expanded ? "expand" : "collapse");
    for (const item of this.#inside(window.now!, now)) {
      const entry = item.selected && !this.#told.has(item.n) ? this.#seen(item.n) : undefined;
      if (entry?.was && !entry.was.selected) this.#write(entry, "select");
    }
  }

  #inside(tree: Tree, node: TreeNode): TreeNode[] {
    const from = tree.nodes.indexOf(node) + 1;
    const end = tree.nodes.findIndex((other, i) => i >= from && other.depth <= node.depth);
    return tree.nodes.slice(from, end === -1 ? undefined : end);
  }

  #typed(seen: Seen): void {
    const last = this.#records.all().at(-1);
    this.#told.add(seen.node.n);
    const text = (seen.now ?? seen.node).value ?? "";
    // Still the same text, letter by letter.
    if (last?.asked.do === "set" && last.element?.ref === this.#ref(seen)) {
      const same = Object.keys(this.#parameters).find((name) => this.#parameters[name] === last.asked.value);
      if (same !== undefined) this.#texts[same] = text;
      return;
    }
    if (!seen.node.can.includes("set")) return this.#write(seen, "set");
    const plain =
      seen.node.name
        .normalize("NFKC")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 30) || "text";
    let name = plain;
    for (let i = 2; this.#parameters[name] !== undefined; i++) name = `${plain}-${i}`;
    this.#parameters[name] = `{${name}}`;
    this.#texts[name] = text;
    this.#write(seen, "set", { value: this.#parameters[name] });
  }

  #ref({ window, node }: Seen): string {
    const { id, pid, started } = window.info;
    return this.context.refs.element({ id, pid, started }, this.context.helper.generation, node);
  }

  #write(seen: Seen, verb: Verb, { value, refusal }: { value?: string; refusal?: Refusal } = {}): void {
    const { window, tree, node } = seen;
    const { info } = window;
    this.#told.add(node.n);
    const why = refusal ?? (node.can.includes(ABILITY[verb]) ? undefined : "needs_foreground");
    const last = this.#records.all().at(-1);
    const ref = this.#ref(seen);
    if (why && last?.refusal === why && last.element?.ref === ref) return; // One step for the user, not one for each letter.
    const danger = risk(verb, value, node, info.title, tree.nodes);
    this.#records.add({
      at: new Date().toISOString(),
      asked: { do: verb, element: ref, ...(value === undefined ? {} : { value }), ...(danger ? { irreversible: true } : {}) },
      window: { ref: this.context.refs.window(info), title: info.title, program: info.program },
      element: elementRecord(tree, node, ref),
      method: "the user",
      outcome: why ? "refused" : "confirmed",
      evidence: why || verb === "press" ? "none" : "read_back",
      ...(why ? { refusal: why } : {}),
      effects: { changes: [], opened: [], closed: [], cameToFront: false },
      ms: 0,
    });
  }
}
