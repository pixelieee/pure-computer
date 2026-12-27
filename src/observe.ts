// What came of an action that was sent: reads the window again and says what differs from before.
import { type ActContext, type Draft, mayBeOld, type Reading } from "./check.js";
import { HelperError, type WindowInfo } from "./protocol.js";
import type { Effects, Evidence, Outcome, Step } from "./record.js";
import { sameWindow } from "./refs.js";
import { changes, quote } from "./view.js";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function settleOutcome(draft: Draft, outcome: Outcome, evidence: Evidence): void {
  draft.outcome = outcome;
  draft.evidence = evidence;
}

/** Looks at the window after an action that was sent: at once, and for a while when nothing has shown yet. */
export async function observe(context: ActContext, window: WindowInfo, before: Reading, draft: Draft): Promise<void> {
  const { helper, refs, signal } = context;
  // Three dots promise a dialog, and a large one takes its time.
  const patience = /(\.\.\.|…)$/.test(draft.element?.name ?? "") ? 8 : 2;
  const deadline = Date.now() + (draft.outcome === "confirmed" ? 0 : context.settle * patience);
  const waits = () => Date.now() < deadline && !signal.aborted;
  const seen = async (): Promise<Pick<Effects, "changes" | "opened" | "closed">> => {
    const now = await helper.request("windows", {});
    const mention = (info: WindowInfo) => ({ ref: refs.window(info), title: info.title });
    const missing = (from: readonly WindowInfo[], others: readonly WindowInfo[]) =>
      from.filter((info) => info.pid === window.pid && !others.some((other) => sameWindow(info, other))).map(mention);
    const closed = missing(before.windows, now);
    const opened = missing(now, before.windows);
    const current = now.find((info) => sameWindow(info, window));
    if (!current) return { changes: [], opened, closed };
    const renamed = current.title === window.title ? [] : [`~ window title ${quote(current.title)}`];
    try {
      const after = await helper.request("tree", { window: { id: window.id, pid: window.pid, started: window.started } });
      return { changes: [...renamed, ...changes(before.tree, after, (node) => refs.element(window, helper.generation, node))], opened, closed };
    } catch (error) {
      // A program can be unable to answer for one window while another one of its windows waits for the user.
      if (!(error instanceof HelperError) || !opened.length) throw error;
      return { changes: renamed, opened, closed };
    }
  };
  const any = (effects: Pick<Effects, "changes" | "opened" | "closed">) => effects.changes.length + effects.opened.length + effects.closed.length > 0;
  try {
    // A window that is about to close can fail to answer once.
    const tried = () => seen().catch((error) => (error instanceof HelperError && waits() ? undefined : Promise.reject(error)));
    let effects = await tried();
    while ((!effects || !any(effects)) && waits()) {
      await sleep(60);
      effects = await tried();
    }
    effects ??= await seen();
    if (draft.outcome !== "confirmed" && any(effects) && !signal.aborted) {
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
export function doubt(step: Step, window: WindowInfo, draft: Draft): string {
  if (mayBeOld(window))
    return `The window is ${window.minimised ? "minimised" : "covered"}, and this kind of program may stop updating then: what is read can be old.`;
  if (step.do === "press" || step.do === "key") return "Nothing visible changed after it.";
  return draft.after === undefined || draft.after === step.value ? "" : `It now reads ${quote(draft.after)}.`;
}
