// One action from request to record: check everything, send once, look at what came of it. Whatever fails before the
// helper sends is `refused`; whatever fails after it is `not_confirmed`, never a guess in either direction.
import { ABILITY, type ActContext, check, type Draft, mayBeOld, type Reading, Refused, unlessStopped } from "./check.js";
import type { Spot } from "./events.js";
import { doubt, observe, settleOutcome } from "./observe.js";
import { place } from "./point.js";
import { type ActRequest, HelperError, type TreeNode, type WindowInfo } from "./protocol.js";
import { deed } from "../safety/question.js";
import type { Refusal, Step } from "./record.js";
import type { ElementRef } from "./refs.js";

export interface ActOptions {
  /** A reading of the element's window from right before; without it, or with one of another window, it is read first. */
  before?: Reading;
  /** Does not read the window again when the effect was read back from the element. */
  noLookAfter?: boolean;
}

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
  stopped: "cancelled",
  interrupted: "user_active",
};

export interface Acted {
  draft: Draft;
  /** The window as it was read last, for a next step that follows at once. */
  after?: Reading;
}

/** Does one step. Every end is a record; only a host that fails to answer makes it throw, with nothing sent. */
export async function act(context: ActContext, step: Step, options: ActOptions = {}): Promise<Acted> {
  const start = Date.now();
  const { irreversible, ...asked } = step;
  const draft: Draft = {
    at: new Date(start).toISOString(),
    asked: irreversible && !context.ask ? { ...step } : asked,
    method: "none",
    outcome: "refused",
    evidence: "none",
    effects: { changes: [], opened: [], closed: [], cameToFront: false },
    ms: 0,
  };
  let after: Reading | undefined;
  try {
    after = await run(context, step, draft, options);
  } catch (error) {
    if (!(error instanceof Refused) && !(error instanceof HelperError)) throw error;
    draft.outcome = "refused";
    draft.refusal = error instanceof Refused ? error.refusal : (REFUSALS[error.code] ?? "helper");
    draft.note = error.message;
  }
  // What was meant for a password field is not kept, wherever it would have gone.
  if (draft.refusal === "password" && draft.asked.value !== undefined) draft.asked.value = "(left out)";
  draft.ms = Date.now() - start;
  return { draft, after };
}

async function run(context: ActContext, asked: Step, draft: Draft, options: ActOptions): Promise<Reading | undefined> {
  const { step, picture } = place(context, asked);
  if (picture) Object.assign(draft.asked, { do: step.do, element: step.element });
  const ready = await check(context, step, draft, options.before, picture);
  const { target, window, node } = ready;
  unlessStopped(context.signal);
  context.tell({ type: "begins", window: draft.window!, does: deed(step, node), at: spot(node, window) });

  try {
    const result = await context.helper.request("act", toRequest(step, target, node, context.settle));
    draft.method = result.method;
    draft.before = result.before;
    draft.after = result.after;
    draft.effects.cameToFront = result.cameToFront;
    const old = !step.foreground && mayBeOld(window); // With the user's hands it was in front.
    if (result.already && old)
      throw new Refused("state_unknown", "It seems to be so already, but the window is out of sight and may show an old state.");
    // Out of sight, reading the wanted state proves something only if it was different before.
    const reached = result.reached && !(old && result.before === result.after);
    if (reached) settleOutcome(draft, "confirmed", result.already ? "already_so" : "read_back");
    else draft.outcome = "not_confirmed";
    if (result.notGivenBack) draft.note = "Windows did not let the window that was in front before come back. Tell the user.";
    if (result.unheard) draft.note = "The text shows in the box, but the program was probably not told of it. Ask the user to type it.";
  } catch (error) {
    if (!(error instanceof HelperError) || !error.sent) throw error;
    draft.outcome = "not_confirmed";
    draft.note = error.message;
  }
  let after: Reading | undefined = ready;
  if (draft.evidence !== "already_so")
    after = options.noLookAfter && draft.evidence === "read_back" ? undefined : await observe(context, window, ready, draft);
  if (ABILITY[step.do] === "check") context.unsure[draft.outcome === "confirmed" ? "delete" : "add"](step.element);
  if (draft.outcome === "not_confirmed") draft.note = [draft.note, doubt(step, window, draft)].filter(Boolean).join(" ");
  return after;
}

/** The middle of an element in its window. */
const spot = ({ box }: TreeNode, { box: { width, height } }: WindowInfo): Spot | undefined =>
  box && { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2), width, height };

function toRequest(step: Step, target: ElementRef, node: TreeNode, settle: number): ActRequest {
  const request: ActRequest = { window: target.window, node: node.n, expect: { role: node.role, name: node.name }, do: "press", settle };
  if (step.foreground) request.foreground = true;
  if (step.do === "check" || step.do === "uncheck") return { ...request, do: "check", value: step.do === "check" ? "on" : "off" };
  return { ...request, do: step.do, value: step.value };
}
