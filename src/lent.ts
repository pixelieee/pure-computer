// Steps with the user's own mouse and keyboard: what can be done that way, and what is refused before the user is asked.
import type { TreeNode, WindowInfo } from "./protocol.js";
import type { Step } from "./record.js";

/** Typing takes the keyboard from the user for as long as it lasts, so that is kept to some seconds. */
export const MAX_TYPED = 500;

const KEY = "Enter|Escape|Tab|Space|Backspace|Delete|Up|Down|Left|Right|Home|End|PageUp|PageDown|F[1-9]|F1[0-2]|[A-Z0-9]";
const KEYS = new RegExp(`^(Ctrl\\+)?(Alt\\+)?(Shift\\+)?(${KEY})$`);
/** They belong to Windows and lead out of the window. Ctrl with Alt also writes letters on many keyboards. */
const SYSTEM = /^(Alt\+(Shift\+)?(Tab|Escape|Space)|Ctrl\+(Shift\+)?Escape|Ctrl\+Alt\+.*)$/;

/** How to write keys that are held together, for the agent. */
export const KEYS_HELP = "one key, or a shortcut such as Ctrl+B or Ctrl+Shift+End";

export const isKeys = (value: string | undefined): boolean => value !== undefined && KEYS.test(value) && !SYSTEM.test(value);

/** Why a step cannot be done with the mouse or the keyboard, or undefined. */
export function unlendable(step: Step, node: TreeNode, window: WindowInfo): string | undefined {
  if (step.do !== "press" && step.do !== "set" && step.do !== "key") return "Only `press`, `set` and `key` can use the mouse and the keyboard.";
  if (window.minimised) return "The window is minimised. Ask the user to open it.";
  if (!node.box || node.offscreen || node.inMenu) return "The element is not in view. Use `show` or `scroll` first.";
  if (step.do === "key" && !isKeys(step.value)) return `\`key\` needs ${KEYS_HELP}, and none that belongs to Windows.`;
  if (step.do !== "set") return undefined;
  if (!["field", "document", "combo"].includes(node.role) && !node.richText) return "This is not a field for text.";
  // Enter sends the message in many programs.
  if (/[\r\n\t]/.test(step.value ?? "")) return "A line break or a tab cannot be typed: the key could send a message or leave the field.";
  return (step.value ?? "").length > MAX_TYPED ? `At most ${MAX_TYPED} letters can be typed.` : undefined;
}
