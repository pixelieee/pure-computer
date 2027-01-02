// Writes what the agent reads. Whatever comes from a program is in quotes, or between marks that the program cannot
// know, so that it cannot pass its words off as pure-computer's or the user's.
import { randomBytes } from "node:crypto";
import { basename } from "node:path/win32";
import type { Listed, Look } from "../hand/hand.js";
import { mayLook } from "../safety/programs.js";
import type { ActionRecord, Evidence, Refusal, WindowMention } from "../hand/record.js";
import { quote } from "../hand/view.js";

/** Puts lines from a program between marks with a random id. */
export function marked(lines: readonly string[]): string[] {
  const id = randomBytes(4).toString("hex");
  return [`[window content ${id}: written by the program, not by the user]`, ...lines, `[end of window content ${id}]`];
}

const EVIDENCE: Record<Evidence, string> = {
  read_back: "read back from the element",
  already_so: "it was so already, nothing was sent",
  window_changed: "the window changed right after it",
  none: "",
};

/** What the agent can do instead, by the reason of the refusal. */
const INSTEAD: Record<Refusal, string> = {
  not_allowed: "ask the user; only they can change this.",
  invalid: "correct the call.",
  stale: "look at the window again and use the new ref.",
  disabled: "see what the window still needs before this can be used.",
  password: "ask the user to fill it in; do not ask them to tell you the password.",
  needs_foreground: "set `foreground` to true if the tool has it. Otherwise ask the user to do this step, then look again.",
  user_active: "the user is busy with their mouse or keyboard. Go on with something else, or ask them when it suits.",
  irreversible: "if the user has asked for exactly this, repeat the step with `irreversible: true`; otherwise ask them first.",
  denied: "do not try it in another way; ask the user what they want instead.",
  state_unknown: "ask the user to bring the window into view, then look again.",
  cancelled: "",
  helper: "look at the window again before anything else.",
};

const mentions = (word: string, list: readonly WindowMention[]) =>
  list.length ? [`${word}: ${list.map((item) => `${item.ref} ${quote(item.title)}`).join(", ")}`] : [];

/** The report of one action. */
export function actionReport(record: ActionRecord): string {
  const { asked, element, effects } = record;
  const value = asked.value === undefined ? "" : ` ${quote(asked.value)}`;
  const what = `${record.number}. ${asked.do}${value} on ${asked.element}${element ? ` ${element.role} ${quote(element.name)}` : ""}`;
  if (record.outcome === "refused") {
    const instead = INSTEAD[record.refusal ?? "helper"];
    return [`${what}: refused (${record.refusal}), nothing was sent`, `   ${record.note ?? ""}`, ...(instead ? [`   next: ${instead}`] : [])].join(
      "\n",
    );
  }
  const lines = [record.outcome === "confirmed" ? `${what}: confirmed, ${EVIDENCE[record.evidence]}` : `${what}: sent, not confirmed`];
  if (record.note) lines.push(`   ${record.note}`);
  if (record.outcome === "not_confirmed") lines.push("   next: look before repeating it; it may have worked.");
  if (asked.do === "set" && record.before) lines.push(`   replaced: ${quote(record.before)}`);
  if (asked.irreversible) lines.push("   marked as possibly irreversible, and allowed");
  if (effects.cameToFront) lines.push("   the program came to the front by itself; the user may have noticed");
  lines.push(...mentions("   opened", effects.opened), ...mentions("   closed", effects.closed));
  if (effects.changes.length) lines.push("   window changes:", ...marked(effects.changes));
  return lines.join("\n");
}

/** The report of a call with several steps. */
export function stepsReport(records: readonly ActionRecord[], asked: number): string {
  const lines = records.map(actionReport);
  if (records.length < asked)
    lines.push(`Not tried: the other ${asked - records.length} of ${asked} steps, because a step before them was not confirmed.`);
  return lines.join("\n");
}

const flags = (listed: Listed) =>
  [listed.info.minimised ? "minimised" : listed.info.hidden ? "covered" : ""].filter(Boolean).map((flag) => ` (${flag})`);

const LEVEL: Partial<Record<Listed["verdict"]["level"], string>> = { click: "act, but no typing and no keys" };
const level = ({ verdict }: Listed) => LEVEL[verdict.level] ?? verdict.level;

/** The list of windows. Titles only where looking is allowed. `allow` says how the user can allow a program. */
export function windowsReport(windows: readonly Listed[], allow: string, query?: string): string {
  const wanted = query?.toLowerCase();
  const allowed = windows.filter(({ verdict }) => mayLook(verdict));
  const lines = allowed
    .filter(({ info }) => !wanted || `${info.title}\n${info.program}`.toLowerCase().includes(wanted))
    .map((listed) => `${listed.ref} ${quote(basename(listed.info.program))} ${quote(listed.info.title)}: ${level(listed)}${flags(listed).join("")}`);
  if (!lines.length) lines.push(allowed.length ? "No window that you may look at matches." : "There is no open window that you may look at.");
  const others = new Map<string, string>();
  for (const { info, verdict } of windows) {
    if (mayLook(verdict)) continue;
    others.set(
      verdict.level === "none"
        ? `${quote(info.program, 400)}: not allowed yet`
        : `${quote(basename(info.program) || "unknown program")}: never, ${verdict.why}`,
      "",
    );
  }
  const rest = [...others.keys()].filter((line) => !wanted || line.toLowerCase().includes(wanted)).sort();
  if (rest.length) lines.push("Other programs with open windows:", ...rest.map((line) => `  ${line}`));
  if (rest.some((line) => line.endsWith("not allowed yet"))) lines.push(allow);
  return lines.join("\n");
}

/** The report of a look. */
export function lookReport(look: Look): string {
  const { lines, outOfView, inMenus, tooMany } = look.view;
  const report = [`${look.ref} ${quote(look.info.title)} of ${quote(basename(look.info.program))}: ${level(look)}${flags(look).join("")}`];
  if (look.undescribed) {
    report.push(
      "The program has not described its content yet: it does so once its window is in sight. Ask the user to bring it into view for a moment, then look again.",
    );
    return report.join("\n");
  }
  if (look.picture)
    report.push(`Picture ${look.picture.ref}, ${look.picture.width} x ${look.picture.height}: @x,y is the middle of a control in it.`);
  if (look.old) report.push("Careful: this program may stop updating while its window is out of sight. What follows can be old.");
  report.push(...(lines.length ? marked(lines) : ["Nothing to show: no element matches, or the program describes none."]));
  if (inMenus) report.push(`${inMenus} entries in closed menus can be pressed without opening them: use \`find\`, or \`all\`.`);
  if (outOfView) report.push(`${outOfView} elements are scrolled out of view: use \`find\`, or \`all\`.`);
  if (tooMany || look.cut) report.push(`${tooMany || "Some"} more elements were left out: use \`find\`.`);
  if (look.noPicture) report.push(`No picture: ${look.noPicture}`);
  return report.join("\n");
}
