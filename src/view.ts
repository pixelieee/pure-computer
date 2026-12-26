// Turns the controls of a window into lines for the agent, and compares two readings of the same window.
import type { Tree, TreeNode } from "./protocol.js";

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
    node.richText && "rich text: only the user can type here",
    node.checked,
    node.selected && "selected",
    node.expanded !== undefined && !node.dropdown && (node.expanded ? "open" : "closed"),
    node.dropdown && !node.can.includes("select") && "opens a list: only the user can",
  ].filter(Boolean);
  if (state.length) parts.push(`(${state.join(", ")})`);
  return parts.join(" ");
}

/** Whether an agent could name the element in an action. Being scrolled into view alone does not count. */
const actionable = (node: TreeNode) => node.can.some((ability) => ability !== "show") || (node.offscreen === true && node.can.includes("show"));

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
    const kept = !repeats && !empty && node.depth > 0;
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
}

export interface View {
  lines: string[];
  /** Elements left out because they are out of view, and because there were too many lines. */
  outOfView: number;
  tooMany: number;
}

/** The lines of a window. `ref` gives an element its name; only elements that an action can use get one. */
export function view(tree: Tree, ref: (node: TreeNode) => string, options: ViewOptions = {}): View {
  const find = options.find?.toLowerCase();
  const result: View = { lines: [], outOfView: 0, tooMany: 0 };
  for (const { node, depth } of shown(tree.nodes)) {
    const text = describe(node);
    if (find !== undefined && !text.toLowerCase().includes(find)) continue;
    // In a minimised window everything counts as out of view, so it says nothing there.
    if (node.offscreen && !tree.minimised && !options.all && find === undefined) result.outOfView++;
    else if (result.lines.length >= (options.limit ?? 250)) result.tooMany++;
    else result.lines.push(`${find === undefined ? "  ".repeat(Math.min(depth, 12)) : ""}${actionable(node) ? `${ref(node)} ` : ""}${text}`);
  }
  return result;
}

/** What differs between two readings: `+` new, `-` gone, `~` changed. Scrolling in and out of view is no change. */
export function changes(before: Tree, after: Tree, ref: (node: TreeNode) => string): string[] {
  const index = (tree: Tree) => new Map([...shown(tree.nodes)].map(({ node }) => [node.n, node]));
  const old = index(before);
  const now = index(after);
  const lines: string[] = [];
  for (const [n, node] of now) {
    const was = old.get(n);
    const text = describe(node);
    if (was && describe(was) === text) continue;
    lines.push(`${was ? "~" : "+"} ${actionable(node) ? `${ref(node)} ` : ""}${text}`);
  }
  for (const [n, node] of old) if (!now.has(n)) lines.push(`- ${describe(node)}`);
  return lines.length > MAX_CHANGES ? [...lines.slice(0, MAX_CHANGES), `… ${lines.length - MAX_CHANGES} more changes`] : lines;
}

/** The names of the elements around a node, outermost first. */
export function pathOf(nodes: readonly TreeNode[], node: TreeNode): string[] {
  const path: string[] = [];
  let depth = node.depth;
  for (let i = nodes.indexOf(node) - 1; i >= 0 && depth > 0; i--) {
    const other = nodes[i]!;
    if (other.depth >= depth) continue;
    depth = other.depth;
    if (other.name) path.unshift(other.name);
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
