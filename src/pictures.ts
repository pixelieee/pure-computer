// The pictures that the agent was given, by name (`p2`). A point in one of them means a place in its window for as long
// as the window stays where it was and as large as it was; after that it could mean something else, and is refused.
import type { Box, Drawn, TreeNode, WindowInfo, WindowKey } from "./protocol.js";
import { sameWindow } from "./refs.js";

/** The long edge of a picture for a model, in pixels. Larger ones are made smaller by the models themselves. */
export const FULL = 1568;
/** The long edge of a live view, in pixels. */
export const SMALL = 360;
/** So many can still be pointed into. Each keeps the controls of its window. */
const KEPT = 10;

/** A picture that was given out. */
export interface Taken {
  ref: string;
  window: WindowKey;
  /** Where the window was on the screen. */
  screen: Box;
  /** The part of the window that it shows, in the window's pixels. */
  part: Box;
  width: number;
  height: number;
  /** The controls that the agent was shown with it, and the helper process that numbered them. */
  nodes: readonly TreeNode[];
  generation: number;
}

/** A point, or a part, in a picture that was given out. The message is for the agent. */
export class NoSuchPlace extends Error {}

const same = (a: Box, b: Box) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export class Pictures {
  readonly #taken: Taken[] = [];
  #next = 1;

  add(window: WindowInfo, part: Box, { width, height }: Drawn, nodes: readonly TreeNode[], generation: number): Taken {
    const { id, pid, started, box } = window;
    const taken = { ref: `p${this.#next++}`, window: { id, pid, started }, screen: box, part, width, height, nodes, generation };
    this.#taken.push(taken);
    if (this.#taken.length > KEPT) this.#taken.shift();
    return taken;
  }

  find(ref: string): Taken | undefined {
    return this.#taken.find((taken) => taken.ref === ref);
  }
}

/** Throws when the picture shows another window, or when the window is no longer as it was in it. */
export function unmoved({ ref, window, screen }: Taken, now: WindowInfo): void {
  if (!sameWindow(window, now)) throw new NoSuchPlace(`Picture ${ref} shows another window.`);
  if (now.minimised) throw new NoSuchPlace("The window was minimised since that picture.");
  if (!same(now.box, screen)) throw new NoSuchPlace("The window moved or changed its size since that picture. Take a new one.");
}

/** A box of a picture in the window's pixels. */
export function toWindow({ part, width, height, ref }: Taken, box: Box): Box {
  if (box.x < 0 || box.y < 0 || box.x + box.width > width || box.y + box.height > height)
    throw new NoSuchPlace(`This is outside of picture ${ref}, which is ${width} x ${height}.`);
  const [across, down] = [part.width / width, part.height / height];
  return {
    x: Math.floor(part.x + box.x * across),
    y: Math.floor(part.y + box.y * down),
    width: Math.max(1, Math.round(box.width * across)),
    height: Math.max(1, Math.round(box.height * down)),
  };
}

/** The middle of a control in the picture's pixels; undefined when it is not in it. */
export function inPicture({ part, width, height }: Taken, box: Box): { x: number; y: number } | undefined {
  const x = Math.round(((box.x + box.width / 2 - part.x) * width) / part.width);
  const y = Math.round(((box.y + box.height / 2 - part.y) * height) / part.height);
  return x >= 0 && y >= 0 && x < width && y < height ? { x, y } : undefined;
}
