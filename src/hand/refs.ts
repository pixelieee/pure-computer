// Short names for windows (`w3`) and elements (`e12`). A number is given out once per session: an old ref can go
// stale, but it can never come to mean something else.
import type { TreeNode, WindowInfo, WindowKey } from "./protocol.js";

/** An element as the agent last saw it. */
export interface ElementRef {
  ref: string;
  window: WindowKey;
  node: number;
  /** The helper process that counted `node`. */
  generation: number;
  role: string;
  name: string;
}

const keyOf = (window: WindowKey) => `${window.id}/${window.pid}/${window.started}`;

/** All refs of one session. */
export class Refs {
  readonly #windows = new Map<string, { ref: string; key: WindowKey }>();
  readonly #elements = new Map<string, ElementRef>();
  readonly #byRef = new Map<string, ElementRef>();
  #nextWindow = 1;
  #nextElement = 1;

  window(info: WindowInfo): string {
    const key = keyOf(info);
    let entry = this.#windows.get(key);
    if (!entry) {
      entry = { ref: `w${this.#nextWindow++}`, key: { id: info.id, pid: info.pid, started: info.started } };
      this.#windows.set(key, entry);
    }
    return entry.ref;
  }

  /** The ref of an element, remembered with the role and name that the agent is about to see. */
  element(window: WindowKey, generation: number, node: TreeNode): string {
    const key = `${generation}/${keyOf(window)}/${node.n}`;
    let entry = this.#elements.get(key);
    if (!entry) {
      const { id, pid, started } = window;
      entry = { ref: `e${this.#nextElement++}`, window: { id, pid, started }, node: node.n, generation, role: node.role, name: node.name };
      this.#elements.set(key, entry);
      this.#byRef.set(entry.ref, entry);
    }
    entry.role = node.role;
    entry.name = node.name;
    return entry.ref;
  }

  find(ref: string): ElementRef | undefined {
    return this.#byRef.get(ref);
  }

  /** The window behind a ref, if it is among the open ones. */
  findWindow(ref: string, open: readonly WindowInfo[]): WindowInfo | undefined {
    const entry = [...this.#windows.values()].find((candidate) => candidate.ref === ref);
    return entry && open.find((info) => sameWindow(info, entry.key));
  }
}

/** Whether both are the same window, not only the same id. */
export const sameWindow = (a: WindowKey, b: WindowKey): boolean => keyOf(a) === keyOf(b);
