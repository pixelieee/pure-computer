// What a host shows its user before a step that needs their word: which program, what the step does, and the text and
// the receiver that are in the window by then. All of it but the verb was written by the program.
import type { Tree, TreeNode, WindowInfo } from "../hand/protocol.js";
import type { Step } from "../hand/record.js";
import { quote } from "../hand/view.js";

/** A step that waits for the user's word. */
export interface Question {
  /** Full path of the program. */
  program: string;
  /** What the program calls itself in the user's language, such as "Notepad". */
  name?: string;
  /** The window's title. */
  window: string;
  /** What the step does, such as `press button "Send"`. */
  does: string;
  /** It may be impossible to undo. */
  irreversible: boolean;
  /** It uses the user's own mouse and keyboard for a moment. */
  foreground: boolean;
  /** Why the user is asked, such as `the word "Send" on the button`. */
  why: string;
  /** The field that seems to name who gets it. */
  receiver?: string;
  /** What the window's fields hold, in reading order. Never a password. */
  fields: { name: string; value: string }[];
}

/** The host's answer: true only when the user has said yes to exactly this. A rejection ends the call; nothing is sent. */
export type Ask = (question: Question, signal: AbortSignal) => Promise<boolean>;

const MAX_FIELDS = 12;
const MAX_VALUE = 2000;
const RECEIVER = /^(to|cc|bcc|recipients?|receiver|send to|email|e-mail|phone)\b|^(收件人|收信人|接收人|收款人|抄送|密送|发送给|發送給|联系人)/i;

/** A step in words: `set "Ada" on field "Name"`. */
export const deed = (step: Pick<Step, "do" | "value">, element: Pick<TreeNode, "role" | "name">): string =>
  step.value === undefined
    ? `${step.do} ${element.role} ${quote(element.name)}`
    : `${step.do} ${quote(step.value)} on ${element.role} ${quote(element.name)}`;

/** The question for a step on `node`. `danger` says why it may be impossible to undo. */
export function toQuestion(step: Step, node: TreeNode, window: WindowInfo, tree: Tree, danger: string | undefined): Question {
  const filled = tree.nodes.filter((other) => !other.password && other.value && ["field", "combo", "document"].includes(other.role));
  const receiver = filled.find((other) => RECEIVER.test(other.name.trim()))?.value;
  return {
    program: window.program,
    ...(window.name ? { name: window.name } : {}),
    window: window.title,
    does: deed(step, node),
    irreversible: danger !== undefined,
    foreground: step.foreground === true,
    why: danger ?? "it cannot be done in the background",
    ...(receiver === undefined ? {} : { receiver }),
    fields: filled.slice(0, MAX_FIELDS).map(({ name, value }) => ({ name, value: value!.slice(0, MAX_VALUE) })),
  };
}
