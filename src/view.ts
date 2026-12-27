// Turns the controls of a window into lines for the agent, and compares two readings of the same window.
import type { Box, Tree, TreeNode } from "./protocol.js";

const MAX_NAME = 200;
const MAX_VALUE = 600;
const MAX_CHANGES = 20;
/** Elements that only hold others; shown when they have a name or can be acted on. */
const CONTAINERS = new Set([
  "pane",
  "group",
  "custom",
  "document",
  "window",
  "list",
  "tree",
  "table",
  "tabs",
  "toolbar",
  "menubar",
  "statusbar",
  "header",
  "image",
]);
/** Parts of the window frame; nothing in them concerns the task. */
const FRAME = new Set(["scrollbar", "titlebar", "thumb", "separator"]);

/** Text from a program on one line, in quotes, cut to `max`. */
export const quote = (text: string, max = MAX_NAME): string => JSON.stringify(text.length > max ? `${text.slice(0, max)}…` : text);

/** One element without its ref: role, name, value and state. */
export function describe(node: TreeNode): string {
  const parts = [node.role];
  if (node.name) parts.push(quote(node.name));
  if (node.value !== undefined && node.value !== node.name) parts.push(`= ${quote(node.value, MAX_VALUE)}`);
  const state = [
    node.password && "password, never read or filled",
    node.disabled && "disabled",
    node.richText && "rich text: not in the background",
    node.checked,
    node.selected && "selected",
    node.expanded !== undefined && !node.dropdown && (node.expanded ? "open" : "closed"),
    node.dropdown && !node.can.includes("select") && !node.menu && "opens a list: not in the background",
  ].filter(Boolean);
  if (state.length) parts.push(`(${state.join(", ")})`);
  return parts.join(" ");
}

/** Whether an agent could name the element in an action, in the background or not. Being scrolled into view alone does not count. */
const actionable = (node: TreeNode) =>
  node.can.some((ability) => ability !== "show") ||
  (node.offscreen === true && node.can.includes("show")) ||
  ((node.richText || (node.dropdown && !node.menu)) === true && !node.disabled);

/** The nodes worth a line, each with its depth among the others. */
function* shown(nodes: readonly TreeNode[]): Generator<{ node: TreeNode; depth: number }> {
  const above: { depth: number; name: string; kept: boolean }[] = [];
  let frame = Number.POSITIVE_INFINITY;
  for (const node of nodes) {
    if (node.depth > frame) continue;
    frame = FRAME.has(node.role) ? node.depth : Number.POSITIVE_INFINITY;
    if (frame === node.depth) continue;
    while (above.length && above.at(-1)!.depth >= node.depth) above.pop();
    const parent = above.at(-1)?.name;
    const repeats = (node.role === "text" || node.role === "image") && (!node.name || node.name === parent);
    const empty = CONTAINERS.has(node.role) && !node.name && !actionable(node);
    // The arrow of a combo; the combo's own line says what can be done with it.
    const arrow = node.dropdown === true && node.role === "button" && !node.can.length;
    const kept = !repeats && !empty && !arrow && node.depth > 0;
    if (kept) yield { node, depth: above.filter((entry) => entry.kept).length };
    above.push({ depth: node.depth, name: node.name || (parent ?? ""), kept });
  }
}

export interface ViewOptions {
  /** Only lines that contain this, in or out of view. */
  find?: string;
  /** Also what is scrolled out of view. */
  all?: boolean;
  limit?: number;
  /** Where a control is in the picture that goes with the lines; undefined when it is not in it. */
  place?(box: Box): { x: number; y: number } | undefined;
  /** Only what is in the picture. */
  placed?: boolean;
}

export interface View {
  lines: string[];
  /** Elements left out because they are out of view, and because there were too many lines. */
  outOfView: number;
  /** Entries of closed menus that were left out. */
  inMenus: number;
  tooMany: number;
}

/** The lines of a window. `ref` gives an element its name; only elements that an action can use get one. */
export function view(tree: Tree, ref: (node: TreeNode) => string, options: ViewOptions = {}): View {
  const find = options.find?.toLowerCase();
  const result: View = { lines: [], outOfView: 0, inMenus: 0, tooMany: 0 };
  for (const { node, depth } of shown(tree.nodes)) {
    const text = describe(node);
    const at = node.box && options.place?.(node.box);
    if (options.placed && !at) continue;
    if (find !== undefined && !text.toLowerCase().includes(find)) continue;
    if (node.inMenu && !options.all && find === undefined) result.inMenus++;
    // In a minimised window everything counts as out of view, so it says nothing there.
    else if (node.offscreen && !tree.minimised && !options.all && find === undefined) result.outOfView++;
    else if (result.lines.length >= (options.limit ?? 250)) result.tooMany++;
    else {
      const known = actionable(node);
      const place = known && at ? ` @${at.x},${at.y}` : "";
      result.lines.push(`${find === undefined ? "  ".repeat(Math.min(depth, 12)) : ""}${known ? `${ref(node)} ` : ""}${text}${place}`);
    }
  }
  return result;
}

/**
 * What differs between two readings: `+` new, `-` gone, `~` changed. Scrolling in and out of view is no change, and of
 * the entries in closed menus only a tick counts: programs turn them grey and back all the time.
 */
export function changes(before: Tree, after: Tree, ref: (node: TreeNode) => string): string[] {
  const index = (tree: Tree) => new Map([...shown(tree.nodes)].map(({ node }) => [node.n, node]));
  // A dialog blocks its window, and with it every element in the window: that is one change, not hundreds.
  const blocked = before.nodes[0]?.disabled !== after.nodes[0]?.disabled;
  const same = (was: TreeNode, node: TreeNode) => describe(blocked ? { ...was, disabled: node.disabled } : was) === describe(node);
  const quiet = (node: TreeNode, was?: TreeNode) => node.inMenu === true && (!was || was.checked === node.checked);
  const old = index(before);
  const now = index(after);
  // Programs make parts of a window anew all the time. One that only says something is the same if it says the same.
  const sayings = (nodes: Map<number, TreeNode>) => {
    const left = [...nodes.values()].filter((node) => !actionable(node)).map(describe);
    return (node: TreeNode) => !actionable(node) && left.includes(describe(node)) && left.splice(left.indexOf(describe(node)), 1).length > 0;
  };
  const saidBefore = sayings(old);
  const saidAfter = sayings(now);
  const lines: string[] = [];
  for (const [n, node] of now) {
    const was = old.get(n);
    const text = describe(node);
    if (saidBefore(node) || (was && same(was, node)) || quiet(node, was)) continue;
    lines.push(`${was ? "~" : "+"} ${actionable(node) ? `${ref(node)} ` : ""}${text}`);
  }
  for (const [n, node] of old) if (!saidAfter(node) && !now.has(n) && !quiet(node)) lines.push(`- ${describe(node)}`);
  return lines.length > MAX_CHANGES ? [...lines.slice(0, MAX_CHANGES), `… ${lines.length - MAX_CHANGES} more changes`] : lines;
}

/** The names of the elements around a node, outermost first, without the window's title. */
export function pathOf(nodes: readonly TreeNode[], node: TreeNode): string[] {
  const path: string[] = [];
  let depth = node.depth;
  for (let i = nodes.indexOf(node) - 1; i >= 0 && depth > 0; i--) {
    const other = nodes[i]!;
    if (other.depth >= depth) continue;
    depth = other.depth;
    if (other.name && other.depth > 0) path.unshift(other.name);
  }
  return path;
}

/** The node itself or the nearest one around it that `test` accepts. */
export function closest(nodes: readonly TreeNode[], node: TreeNode, test: (node: TreeNode) => boolean): TreeNode | undefined {
  if (test(node)) return node;
  let depth = node.depth;
  for (let i = nodes.indexOf(node) - 1; i >= 0 && depth > 0; i--) {
    const other = nodes[i]!;
    if (other.depth >= depth) continue;
    depth = other.depth;
    if (test(other)) return other;
  }
  return undefined;
}
