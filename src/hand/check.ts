// Everything that is known before an action is sent: whether its element is still there, whether it may be used, and
// whether the user has to be asked first. What does not pass ends here, with nothing sent.
import type { Tell } from "./events.js";
import { alike } from "./find.js";
import { unlendable } from "./lent.js";
import { NoSuchPlace, type Pictures, type Taken, unmoved } from "./pictures.js";
import { judge, mayAct, type Permissions, SETTINGS_FILE } from "../safety/programs.js";
import type { Ability, Helper, Tree, TreeNode, WindowInfo, WindowKey } from "./protocol.js";
import { type Ask, toQuestion } from "../safety/question.js";
import type { ActionRecord, ElementRecord, Refusal, Step, Verb } from "./record.js";
import { type ElementRef, type Refs, sameWindow } from "./refs.js";
import { risk } from "../safety/risk.js";
import { closest, pathOf, quote } from "./view.js";

export interface ActContext {
  helper: Helper;
  refs: Refs;
  pictures: Pictures;
  permissions(): Permissions;
  /** Boxes whose last change was not confirmed, by ref. */
  unsure: Set<string>;
  /** How long to wait for an effect to show, in ms. */
  settle: number;
  /** Set where a host asks the user. Then only its answer allows a risky step, whatever the step says of itself. */
  ask?: Ask;
  /** Asks the user to lend their mouse and keyboard for one step. Without it they are never used. */
  lend?: Ask;
  tell: Tell;
  signal: AbortSignal;
}

/** A record that is being written. */
export type Draft = Omit<ActionRecord, "number">;

/** The windows and the controls of one of them, read together. */
export interface Reading {
  windows: WindowInfo[];
  /** The one whose controls these are. */
  window: WindowKey;
  tree: Tree;
}

/** A step that can be sent. */
export interface Ready extends Reading {
  target: ElementRef;
  window: WindowInfo;
  /** The element that it goes to. For `scroll` that can be the list around the one that was named. */
  node: TreeNode;
  /** Why it may not be possible to undo. */
  danger?: string;
}

/** Ends an action before anything was sent. */
export class Refused extends Error {
  constructor(
    readonly refusal: Refusal,
    message: string,
  ) {
    super(message);
  }
}

/** What an element must offer for each verb. */
export const ABILITY: Record<Verb, Ability> = {
  press: "press",
  set: "set",
  check: "check",
  uncheck: "check",
  select: "select",
  expand: "expand",
  collapse: "expand",
  scroll: "scroll",
  show: "show",
  key: "key",
};

/** Whether what is read from the window can be old: engines such as Electron's stop working while nobody can see them. */
export const mayBeOld = (window: WindowInfo): boolean => window.pausesWhenHidden && (window.minimised || window.hidden);

/** Whether pure-computer's own settings show in a window, whatever program has it open. */
export const showsSettings = (tree: Tree): boolean =>
  tree.nodes.some((node) => `${node.name}\n${node.value ?? ""}`.toLowerCase().includes(SETTINGS_FILE));

/** Ends an action that was stopped. */
export function unlessStopped(signal: AbortSignal): void {
  if (signal.aborted) throw new Refused("cancelled", "It was stopped.");
}

/** What is kept about an element, so that it can be found again. */
export function elementRecord(tree: Tree, node: TreeNode, ref: string): ElementRecord {
  const same = alike(tree.nodes, node.role, node.name);
  const place = { nth: same.indexOf(node) + 1, of: same.length };
  return { ref, role: node.role, name: node.name, id: node.id, path: pathOf(tree.nodes, node), place };
}

/**
 * Checks a step, and has the user asked where that is needed. Fills in the record's window and element. A step at a point
 * of a picture holds only while the window is where it was in it.
 */
export async function check(context: ActContext, step: Step, draft: Draft, before?: Reading, picture?: Taken): Promise<Ready> {
  unlessStopped(context.signal);
  if (step.foreground && !context.lend) throw new Refused("needs_foreground", "Nobody here can lend the user's mouse and keyboard.");
  const ready = await prepare(context, step, draft, before);
  if (picture) stillAt(picture, ready.window);
  if (step.foreground) return approved(context, context.lend!, step, draft, ready); // One question for both.
  if (!ready.danger) return ready;
  if (context.ask) return approved(context, context.ask, step, draft, ready);
  if (!step.irreversible) throw new Refused("irreversible", `This may not be possible to undo: ${ready.danger}.`);
  return ready;
}

function stillAt(picture: Taken, window: WindowInfo): void {
  try {
    unmoved(picture, window);
  } catch (error) {
    throw error instanceof NoSuchPlace ? new Refused("stale", error.message) : error;
  }
}

async function prepare(context: ActContext, step: Step, draft: Draft, reading?: Reading): Promise<Ready> {
  const { helper, refs } = context;
  const target = refs.find(step.element);
  if (!target) throw new Refused("stale", `No element was ever called ${step.element}.`);
  const before = reading && sameWindow(reading.window, target.window) ? reading : undefined;
  const windows = before?.windows ?? (await helper.request("windows", {}));
  const window = windows.find((info) => sameWindow(info, target.window));
  if (!window) throw new Refused("stale", "Its window is closed.");
  if (target.generation !== helper.generation) throw new Refused("stale", "The helper was started anew since that look.");
  const verdict = judge(window, context.permissions());
  const typing = step.do === "set" || step.do === "key";
  if (!mayAct(verdict) || (typing && verdict.level === "click")) throw new Refused("not_allowed", `Not allowed in this program: ${verdict.why}.`);

  const tree = before?.tree ?? (await helper.request("tree", { window: target.window }));
  if (showsSettings(tree)) throw new Refused("not_allowed", "The window shows pure-computer's own settings.");
  draft.window = { ref: refs.window(window), title: window.title, program: window.program, name: window.name };
  const named = tree.nodes.find((candidate) => candidate.n === target.node);
  if (!named) throw new Refused("stale", "The element is no longer in the window.");
  draft.element = elementRecord(tree, named, target.ref);
  const node = usable(context, step, target, window, tree, named);
  return { windows, tree, target, window, node, danger: risk(step.do, step.value, node, window.title, tree.nodes) };
}

/** The element that the step goes to. Throws `Refused` when it cannot be used now. */
function usable(context: ActContext, step: Step, target: ElementRef, window: WindowInfo, tree: Tree, node: TreeNode): TreeNode {
  if (node.role !== target.role || node.name !== target.name)
    throw new Refused("stale", `The element changed since you saw it: it was ${target.role} ${quote(target.name)}.`);
  if (node.password) throw new Refused("password", "This is a password field.");
  if (node.disabled) throw new Refused("disabled", "The element is disabled.");
  if (step.value?.toLowerCase().includes(SETTINGS_FILE)) throw new Refused("not_allowed", "The text names pure-computer's own settings file.");

  if (step.foreground) {
    const why = unlendable(step, node, window);
    if (why) throw new Refused("invalid", why);
    return node;
  }

  // Asked to scroll an item, scroll the list around it.
  const ability = ABILITY[step.do];
  const acted =
    step.do === "scroll" ? closest(tree.nodes, node, (other) => other.can.includes("scroll")) : node.can.includes(ability) ? node : undefined;
  if (!acted) {
    if (node.dropdown) throw new Refused("needs_foreground", "This opens a list over whatever the user is looking at.");
    if (step.do === "set" && node.richText)
      throw new Refused("needs_foreground", "In this rich text box the text would show, but the program would not learn of it.");
    const offers = node.can.length ? `It offers: ${node.can.join(", ")}.` : "It offers nothing that works in the background.";
    throw new Refused("needs_foreground", `The program does not offer \`${step.do}\` on this element in the background. ${offers}`);
  }
  if (step.do === "select" && node.role === "combo" && step.value === undefined)
    throw new Refused("invalid", "Say in `value` which entry to select.");
  if (ability === "check" && mayBeOld(window) && (context.unsure.has(target.ref) || node.checked === (step.do === "check" ? "on" : "off")))
    throw new Refused("state_unknown", "The window is out of sight and may show an old state, so changing the box could set it the wrong way.");
  return acted;
}

/** Asks the user, and then makes sure that what they said yes to is still what would be done. */
async function approved(context: ActContext, ask: Ask, step: Step, draft: Draft, ready: Ready): Promise<Ready> {
  const { signal } = context;
  const question = (of: Ready) => toQuestion(step, of.node, of.window, of.tree, of.danger);
  const asked = question(ready);
  const stopped = new Promise<false>((resolve) => signal.addEventListener("abort", () => resolve(false), { once: true }));
  const yes = await Promise.race([ask(asked, signal), stopped]);
  unlessStopped(signal);
  if (yes !== true) throw new Refused("denied", "The user did not allow this step.");
  const now = await prepare(context, step, draft);
  if (JSON.stringify(question(now)) !== JSON.stringify(asked)) throw new Refused("stale", "The window changed while the user was asked.");
  if (now.danger) draft.asked.irreversible = true;
  return now;
}
