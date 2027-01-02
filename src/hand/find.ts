// Finds an element again in another run, by what it is: role and name first, then id, the names around it, and its
// place among elements that are alike. It finds exactly one or none; a guess could press the wrong button.
import type { TreeNode } from "./protocol.js";
import type { Target } from "../routines/routine.js";
import { pathOf } from "./view.js";

export type Found = { kind: "one"; node: TreeNode } | { kind: "none" } | { kind: "several"; count: number };

/** Elements that are alike as far as role and name go. */
export const alike = (nodes: readonly TreeNode[], role: string, name: string): TreeNode[] =>
  nodes.filter((node) => node.role === role && node.name === name);

/** `name` is the target's name with the values of this run in it. */
export function find(nodes: readonly TreeNode[], target: Target, name: string): Found {
  const same = target.anyName ? nodes.filter((node) => node.role === target.role) : alike(nodes, target.role, name);
  const withId = target.id === undefined ? [] : same.filter((node) => node.id === target.id);
  // Without a name to go by, another id means another element.
  if ((target.anyName || !name) && target.id !== undefined && !withId.length) return { kind: "none" };
  let left = withId.length ? withId : same;
  if (left.length > 1) {
    const path = target.path.join("\n");
    const around = left.filter((node) => pathOf(nodes, node).join("\n") === path);
    if (around.length) left = around;
  }
  if (left.length > 1 && !target.anyName && same.length === target.place.of) left = left.filter((node) => node === same[target.place.nth - 1]);
  if (left.length === 1) return { kind: "one", node: left[0]! };
  return same.length ? { kind: "several", count: same.length } : { kind: "none" };
}
