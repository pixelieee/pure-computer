// A click at a point of a picture, turned into a step on the control that is there. The control has a name, so the check
// for risky steps holds, and it is used like any other. No click is sent, since one brings the window to the front.
import { ABILITY, type ActContext, Refused } from "./check.js";
import { NoSuchPlace, type Taken, toWindow } from "./pictures.js";
import type { Box, TreeNode } from "./protocol.js";
import type { Step, Verb } from "./record.js";
import { closest, describe } from "./view.js";

/** A step with a point resolved: on which control, and in which picture the point was. */
export interface Placed {
  step: Step;
  picture?: Taken;
}

/** Puts the control at a point (`p2@120,45`) in the place of the point. Other steps stay as they are. */
export function place(context: ActContext, step: Step): Placed {
  const [, ref, x, y] = /^(p\d+)@(\d+),(\d+)$/.exec(step.element) ?? [];
  if (!ref) return { step };
  const picture = context.pictures.find(ref);
  if (!picture) throw new Refused("stale", `There is no picture ${ref} any more. Take a new one.`);
  let at: Box;
  try {
    at = toWindow(picture, { x: Number(x), y: Number(y), width: 1, height: 1 });
  } catch (error) {
    throw error instanceof NoSuchPlace ? new Refused("invalid", error.message) : error;
  }
  const { node, verb } = controlAt(picture.nodes, at.x, at.y, step.do);
  return { step: { ...step, do: verb, element: context.refs.element(picture.window, picture.generation, node) }, picture };
}

const holds = (box: Box | undefined, x: number, y: number) =>
  box !== undefined && x >= box.x && y >= box.y && x < box.x + box.width && y < box.y + box.height;
const inside = (inner: Box, outer: Box) =>
  holds(outer, inner.x, inner.y) && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

/** What a click does on a control; undefined when it does nothing that is known. */
function click(node: TreeNode): Verb | undefined {
  if (node.can.includes("press")) return "press";
  if (node.can.includes("check")) return node.checked === "on" ? "uncheck" : "check";
  return node.can.includes("select") && node.role !== "combo" ? "select" : undefined;
}

/**
 * The control at a point of the window. It is told from the controls as the agent saw them with the picture, so it is
 * the one that the agent means also when the window shows something else there by now.
 */
function controlAt(nodes: readonly TreeNode[], x: number, y: number, asked: Verb): { node: TreeNode; verb: Verb } {
  const here = nodes.filter((node) => node.depth > 0 && !node.offscreen && !node.inMenu && holds(node.box, x, y));
  const around = (inner: TreeNode, outer: TreeNode) => inner !== outer && closest(nodes, inner, (node) => node === outer) !== undefined;
  const can = (node: TreeNode) => (asked === "press" ? click(node) !== undefined : asked !== "show" && node.can.includes(ABILITY[asked]));
  // For each branch of the window that ends here, the nearest control that can do it, or what is there instead.
  const found = new Set(
    here
      .filter((node) => !here.some((other) => around(other, node)))
      .map((node) => (node.password ? node : (closest(nodes, node, (other) => can(other) && holds(other.box, x, y)) ?? node))),
  );
  // What lies around the control, such as a frame with a title, is not in its way.
  const [first, ...others] = [...found].sort((a, b) => a.box!.width * a.box!.height - b.box!.width * b.box!.height);
  if (!first) throw new Refused("needs_foreground", "pure-computer knows of no control at this point.");
  const second = others.find((node) => can(node) || !inside(first.box!, node.box!));
  if (second) throw new Refused("stale", `Two things are at this point: ${describe(first)} and ${describe(second)}. Name one by its ref.`);
  return { node: first, verb: (asked === "press" && click(first)) || asked };
}
