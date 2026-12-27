// What came of an action that was sent: reads the window again and says what differs from before.
import { type ActContext, type Draft, mayBeOld, type Reading } from "./check.js";
import { HelperError, type WindowInfo } from "./protocol.js";
import type { Effects, Evidence, Outcome, Step } from "./record.js";
import { sameWindow } from "./refs.js";
import { changes, quote } from "./view.js";

/** How long to wait for the first sign of a change before the window is read all the same: some programs give none. */
const NO_SIGN = 100;
/** How long a program must have changed nothing to count as done. The first change after a press is seldom the last one. */
const QUIET = { press: 30, readBack: 15 };

type Seen = Pick<Effects, "changes" | "opened" | "closed">;
const any = ({ changes, opened, closed }: Seen) => changes.length + opened.length + closed.length > 0;

export function settleOutcome(draft: Draft, outcome: Outcome, evidence: Evidence): void {
  draft.outcome = outcome;
  draft.evidence = evidence;
}

/**
 * Reads the window once the program has come to rest after an action, and again for a while when nothing has changed yet.
 * Gives that last reading, if the window could be read.
 */
export async function observe(context: ActContext, window: WindowInfo, before: Reading, draft: Draft): Promise<Reading | undefined> {
  const { helper, refs, signal } = context;
  const { id, pid, started } = window;
  // Three dots promise a dialog, and a large one takes its time.
  const patience = /(\.\.\.|…)$/.test(draft.element?.name ?? "") ? 8 : 2;
  const confirmed = draft.outcome === "confirmed";
  const deadline = Date.now() + (confirmed ? 0 : context.settle * patience);
  const waits = () => Date.now() < deadline && !signal.aborted;
  let last: Reading | undefined;

  const seen = async (): Promise<Seen> => {
    last = undefined;
    const windows = await helper.request("windows", {});
    const missing = (from: readonly WindowInfo[], others: readonly WindowInfo[]) =>
      from
        .filter((info) => info.pid === pid && !others.some((other) => sameWindow(info, other)))
        .map((info) => ({ ref: refs.window(info), title: info.title }));
    const closed = missing(before.windows, windows);
    const opened = missing(windows, before.windows);
    const current = windows.find((info) => sameWindow(info, window));
    if (!current) return { changes: [], opened, closed };
    const renamed = current.title === window.title ? [] : [`~ window title ${quote(current.title)}`];
    try {
      const tree = await helper.request("tree", { window: { id, pid, started } });
      last = { windows, window, tree };
      return { changes: [...renamed, ...changes(before.tree, tree, (node) => refs.element(window, helper.generation, node))], opened, closed };
    } catch (error) {
      // A program can be unable to answer for one window while another one of its windows waits for the user.
      if (!(error instanceof HelperError) || !opened.length) throw error;
      return { changes: renamed, opened, closed };
    }
  };

  try {
    let effects: Seen | undefined;
    do {
      const within = Math.max(0, Math.min(NO_SIGN, deadline - Date.now()));
      await helper.request("calm", { within, quiet: confirmed ? QUIET.readBack : QUIET.press });
      // A window that is about to close can fail to answer once.
      effects = await seen().catch((error) => (error instanceof HelperError && waits() ? undefined : Promise.reject(error)));
    } while (!(effects && any(effects)) && waits());
    Object.assign(draft.effects, effects ?? (await seen()));
  } catch (error) {
    if (!(error instanceof HelperError)) throw error;
    draft.note = [draft.note, `The window could not be read afterwards: ${error.message}`].filter(Boolean).join(" ");
  }
  const stateless = draft.asked.do === "press" || draft.asked.do === "key";
  if (stateless && !confirmed && any(draft.effects)) settleOutcome(draft, "confirmed", "window_changed");
  return last;
}

/** Why an action that was sent is not confirmed. */
export function doubt(step: Step, window: WindowInfo, draft: Draft): string {
  if (mayBeOld(window))
    return `The window is ${window.minimised ? "minimised" : "covered"}, and this kind of program may stop updating then: what is read can be old.`;
  if (step.do === "press" || step.do === "key") return "Nothing visible changed after it.";
  return draft.after === undefined || draft.after === step.value ? "" : `It now reads ${quote(draft.after)}.`;
}
