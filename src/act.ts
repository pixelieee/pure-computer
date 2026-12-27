// One action from request to record: check everything, send once, look at what came of it. Whatever fails before the
// helper sends is `refused`; whatever fails after it is `not_confirmed`, never a guess in either direction.
import { type ActRequest, type Ability, type Helper, HelperError, type Tree, type TreeNode, type WindowInfo } from "./protocol.js";
import { alike } from "./find.js";
import { judge, type Permissions, SETTINGS_FILE } from "./programs.js";
import type { ActionRecord, Effects, ElementRecord, Evidence, Outcome, Refusal, Step, Verb } from "./record.js";
import { type ElementRef, type Refs, sameWindow } from "./refs.js";
import { risk } from "./risk.js";
import { changes, closest, pathOf, quote } from "./view.js";

export interface ActContext {
  helper: Helper;
  refs: Refs;
  permissions(): Permissions;
  /** Boxes whose last change was not confirmed, by ref. */
  unsure: Set<string>;
  /** How long to wait for an effect to show, in ms. */
  settle: number;
  signal?: AbortSignal;
}

type Draft = Omit<ActionRecord, "number">;

/** The windows and the controls of one of them, read together. */
export interface Reading {
  windows: WindowInfo[];
  tree: Tree;
}

export interface ActOptions {
  /** A reading from right before; without it the window is read first. */
  before?: Reading;
  /** Does not read the window again when the effect was read back from the element. */
  noLookAfter?: boolean;
}

/** Ends an action before anything was sent. */
class Refused extends Error {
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

/** What the helper's reasons mean here. The rest is a fault of the helper. */
const REFUSALS: Partial<Record<string, Refusal>> = {
  gone: "stale",
  changed: "stale",
  disabled: "disabled",
  password: "password",
  unavailable: "needs_foreground",
  dropdown: "needs_foreground",
  no_option: "invalid",
  bad_request: "invalid",
  elevated: "not_allowed",
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether what is read from the window can be old: engines such as Electron's stop working while nobody can see them. */
export const mayBeOld = (window: WindowInfo): boolean => window.pausesWhenHidden && (window.minimised || window.hidden);

/** Whether pure-computer's own settings show in a window, whatever program has it open. */
export const showsSettings = (tree: Tree): boolean =>
  tree.nodes.some((node) => `${node.name}\n${node.value ?? ""}`.toLowerCase().includes(SETTINGS_FILE));

/** Does one step. Never throws: every end is a record. */
export async function act(context: ActContext, step: Step, options: ActOptions = {}): Promise<Draft> {
  const start = Date.now();
  const draft: Draft = {
    at: new Date(start).toISOString(),
    asked: { ...step },
    method: "none",
    outcome: "refused",
    evidence: "none",
    effects: { changes: [], opened: [], closed: [], cameToFront: false },
    ms: 0,
  };
  try {
    await run(context, step, draft, options);
  } catch (error) {
    if (!(error instanceof Refused) && !(error instanceof HelperError)) throw error;
    draft.outcome = "refused";
    draft.refusal = error instanceof Refused ? error.refusal : (REFUSALS[error.code] ?? "helper");
    draft.note = error.message;
  }
  // What was meant for a password field is not kept, wherever it would have gone.
  if (draft.refusal === "password" && draft.asked.value !== undefined) draft.asked.value = "(left out)";
  draft.ms = Date.now() - start;
  return draft;
}

async function run(context: ActContext, step: Step, draft: Draft, options: ActOptions): Promise<void> {
  const { helper, refs } = context;
  const target = refs.find(step.element);
  if (!target) throw new Refused("stale", `No element was ever called ${step.element}.`);
  const windows = options.before?.windows ?? (await helper.request("windows", {}));
  const window = windows.find((info) => sameWindow(info, target.window));
  if (!window) throw new Refused("stale", "Its window is closed.");
  if (target.generation !== helper.generation) throw new Refused("stale", "The helper was started anew since that look.");
  const verdict = judge(window, context.permissions());
  if (verdict.level !== "act") throw new Refused("not_allowed", `Not allowed in this program: ${verdict.why}.`);

  const before = options.before?.tree ?? (await helper.request("tree", { window: target.window }));
  const node = check(context, step, target, window, before, draft);
  const request = toRequest(step, target, node, context.settle);
  if (context.signal?.aborted) throw new Refused("cancelled", "The call was cancelled.");

  try {
    const result = await helper.request("act", request);
    draft.method = result.method;
    draft.before = result.before;
    draft.after = result.after;
    draft.effects.cameToFront = result.cameToFront;
    const old = mayBeOld(window);
    if (result.already && old)
      throw new Refused("state_unknown", "It seems to be so already, but the window is out of sight and may show an old state.");
    // Out of sight, reading the wanted state proves something only if it was different before.
    const reached = result.reached && !(old && result.before === result.after);
    if (reached) settleOutcome(draft, "confirmed", result.already ? "already_so" : "read_back");
    else draft.outcome = "not_confirmed";
    if (result.unheard) draft.note = "The text shows in the box, but the program was probably not told of it. Ask the user to type it.";
  } catch (error) {
    if (!(error instanceof HelperError) || !error.sent) throw error;
    draft.outcome = "not_confirmed";
    draft.note = error.message;
  }
  if (draft.evidence !== "already_so" && !(options.noLookAfter && draft.evidence === "read_back"))
    await observe(context, window, before, windows, draft);
  if (ABILITY[step.do] === "check") context.unsure[draft.outcome === "confirmed" ? "delete" : "add"](step.element);
  if (draft.outcome === "not_confirmed") draft.note = [draft.note, doubt(step, window, draft)].filter(Boolean).join(" ");
}

/** What is kept about an element, so that it can be found again. */
export function elementRecord(tree: Tree, node: TreeNode, ref: string): ElementRecord {
  const same = alike(tree.nodes, node.role, node.name);
  const place = { nth: same.indexOf(node) + 1, of: same.length };
  return { ref, role: node.role, name: node.name, id: node.id, path: pathOf(tree.nodes, node), place };
}

function settleOutcome(draft: Draft, outcome: Outcome, evidence: Evidence): void {
  draft.outcome = outcome;
  draft.evidence = evidence;
}

/** Everything that can be known before sending. Fills in the record's window and element; throws `Refused`. */
function check(context: ActContext, step: Step, target: ElementRef, window: WindowInfo, tree: Tree, draft: Draft): TreeNode {
  if (showsSettings(tree)) throw new Refused("not_allowed", "The window shows pure-computer's own settings.");
  draft.window = { ref: context.refs.window(window), title: window.title, program: window.program };
  const node = tree.nodes.find((candidate) => candidate.n === target.node);
  if (!node) throw new Refused("stale", "The element is no longer in the window.");
  draft.element = elementRecord(tree, node, target.ref);
  if (node.role !== target.role || node.name !== target.name)
    throw new Refused("stale", `The element changed since you saw it: it was ${target.role} ${quote(target.name)}.`);
  if (node.password) throw new Refused("password", "This is a password field.");
  if (node.disabled) throw new Refused("disabled", "The element is disabled.");
  if (step.value?.toLowerCase().includes(SETTINGS_FILE)) throw new Refused("not_allowed", "The text names pure-computer's own settings file.");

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
  const danger = step.irreversible ? undefined : risk(step.do, step.value, node, window.title, tree.nodes);
  if (danger) throw new Refused("irreversible", `This may not be possible to undo: ${danger}.`);
  if (ability === "check" && mayBeOld(window) && (context.unsure.has(target.ref) || node.checked === (step.do === "check" ? "on" : "off")))
    throw new Refused("state_unknown", "The window is out of sight and may show an old state, so changing the box could set it the wrong way.");
  return acted;
}

function toRequest(step: Step, target: ElementRef, node: TreeNode, settle: number): ActRequest {
  const request: ActRequest = { window: target.window, node: node.n, expect: { role: node.role, name: node.name }, do: "press", settle };
  if (step.do === "check" || step.do === "uncheck") return { ...request, do: "check", value: step.do === "check" ? "on" : "off" };
  return { ...request, do: step.do, value: step.value };
}

/** Looks at the window after an action that was sent: at once, and for a while when nothing has shown yet. */
async function observe(context: ActContext, window: WindowInfo, before: Tree, windows: readonly WindowInfo[], draft: Draft): Promise<void> {
  const { helper, refs } = context;
  // Three dots promise a dialog, and a large one takes its time.
  const patience = /(\.\.\.|…)$/.test(draft.element?.name ?? "") ? 8 : 2;
  const deadline = Date.now() + (draft.outcome === "confirmed" ? 0 : context.settle * patience);
  const seen = async (): Promise<Pick<Effects, "changes" | "opened" | "closed">> => {
    const now = await helper.request("windows", {});
    const mention = (info: WindowInfo) => ({ ref: refs.window(info), title: info.title });
    const missing = (from: readonly WindowInfo[], others: readonly WindowInfo[]) =>
      from.filter((info) => info.pid === window.pid && !others.some((other) => sameWindow(info, other))).map(mention);
    const closed = missing(windows, now);
    if (!now.some((info) => sameWindow(info, window))) return { changes: [], opened: missing(now, windows), closed };
    const opened = missing(now, windows);
    const title = now.find((info) => sameWindow(info, window))?.title ?? window.title;
    const renamed = title === window.title ? [] : [`~ window title ${quote(title)}`];
    try {
      const after = await helper.request("tree", { window: { id: window.id, pid: window.pid, started: window.started } });
      return { changes: [...renamed, ...changes(before, after, (node) => refs.element(window, helper.generation, node))], opened, closed };
    } catch (error) {
      // A program can be unable to answer for one window while another one of its windows waits for the user.
      if (!(error instanceof HelperError) || !opened.length) throw error;
      return { changes: renamed, opened, closed };
    }
  };
  const any = (effects: Pick<Effects, "changes" | "opened" | "closed">) => effects.changes.length + effects.opened.length + effects.closed.length > 0;
  try {
    // A window that is about to close can fail to answer once.
    const tried = () => seen().catch((error) => (error instanceof HelperError && Date.now() < deadline ? undefined : Promise.reject(error)));
    let effects = await tried();
    while ((!effects || !any(effects)) && Date.now() < deadline) {
      await sleep(60);
      effects = await tried();
    }
    effects ??= await seen();
    if (draft.outcome !== "confirmed" && any(effects)) {
      await sleep(80); // The first change is seldom the last one.
      effects = await seen();
    }
    Object.assign(draft.effects, effects);
  } catch (error) {
    if (!(error instanceof HelperError)) throw error;
    draft.note = [draft.note, `The window could not be read afterwards: ${error.message}`].filter(Boolean).join(" ");
  }
  const stateless = draft.asked.do === "press" || draft.asked.do === "key";
  if (stateless && draft.outcome === "not_confirmed" && any(draft.effects)) settleOutcome(draft, "confirmed", "window_changed");
}

/** Why an action that was sent is not confirmed. */
function doubt(step: Step, window: WindowInfo, draft: Draft): string {
  if (mayBeOld(window))
    return `The window is ${window.minimised ? "minimised" : "covered"}, and this kind of program may stop updating then: what is read can be old.`;
  if (step.do === "press" || step.do === "key") return "Nothing visible changed after it.";
  return draft.after === undefined || draft.after === step.value ? "" : `It now reads ${quote(draft.after)}.`;
}
