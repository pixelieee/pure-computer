// What a host can show while the hand works: which window it uses, what it does there, and at which point of the
// window, for a cursor of the host's own.
import type { ActionRecord, WindowMention } from "./record.js";

/** A window that is being used, with its program's path and the program's name for the user. */
export type UsedWindow = WindowMention & { program: string; name?: string };

/** A point in a window and the window's size, in the window's own pixels. The size places the point in any picture of it. */
export interface Spot {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * One thing that the hand does.
 * - `started`: a program that was not open.
 * - `looked`: a window was read, or a picture of it was taken.
 * - `begins`: a step is sent now. `at` is missing when the program does not say where the element is.
 * - `ended`: a step is over, also one that was refused.
 * - `stopped`: `stop()` was called.
 */
export type HandEvent =
  | { type: "started"; program: string }
  | { type: "looked"; window: UsedWindow }
  | { type: "begins"; window: UsedWindow; does: string; at?: Spot }
  | { type: "ended"; record: ActionRecord }
  | { type: "stopped" };

/** Gets each event at once. It must not throw. */
export type Tell = (event: HandEvent) => void;
