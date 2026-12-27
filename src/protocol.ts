// What goes over the pipe to the native helper: one JSON per line each way. Nothing here is specific to one system,
// so that a helper for another one can answer the same requests.

export const PROTOCOL = 4;

/** Names one window for as long as it lives. All three must match, because systems use ids again. */
export interface WindowKey {
  id: string;
  pid: number;
  started: string;
}

export interface WindowInfo extends WindowKey {
  /** Full path of the program, empty when the system does not tell. */
  program: string;
  /** The file name the maker gave the program; shows a renamed copy. */
  originalName: string;
  /** What the program calls itself in the user's language, empty when it does not say. */
  name?: string;
  title: string;
  kind: "normal" | "terminal" | "credentials";
  /** Runs with more rights than the user's ordinary programs. */
  elevated: boolean;
  minimised: boolean;
  /** Where it is on the screen, in pixels, without the invisible edge that some systems add. */
  box: Box;
  /** No part of it can be seen. */
  hidden: boolean;
  /** Its engine may stop updating while it is hidden, so that what is read can be old. */
  pausesWhenHidden: boolean;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What the helper found can be done with an element. */
export type Ability = "press" | "set" | "check" | "select" | "expand" | "scroll" | "show" | "key";

/** One control, in reading order. */
export interface TreeNode {
  /** Names the element for as long as it is in the window; never given out twice by one helper. */
  n: number;
  depth: number;
  role: string;
  name: string;
  id?: string;
  /** Never there for a password field. */
  value?: string;
  /** Where it is in the window, in pixels from the top left corner of what is drawn. Not known for everything. */
  box?: Box;
  password?: boolean;
  disabled?: boolean;
  offscreen?: boolean;
  /** An entry of a menu that is closed; it can be pressed without opening the menu. */
  inMenu?: boolean;
  checked?: "on" | "off" | "mixed";
  selected?: boolean;
  expanded?: boolean;
  /** A combo or a password field that has the keyboard. Not every program tells of what is chosen or typed there. */
  focused?: boolean;
  /** Text put in here would show, but the program would not learn of it. */
  richText?: boolean;
  /** Opening it would draw a list over the user's windows. */
  dropdown?: boolean;
  /** Its entries follow it here, so that nobody has to open it. */
  menu?: boolean;
  can: Ability[];
}

export interface Tree {
  nodes: TreeNode[];
  /** There was more than the helper gives out. */
  cut: boolean;
  /** The program has not described its content yet. An engine that pauses out of sight does so when it is first seen. */
  undescribed: boolean;
  minimised: boolean;
}

export interface ActRequest {
  window: WindowKey;
  node: number;
  /** The helper refuses when the element is no longer this. */
  expect: { role: string; name: string };
  do: "press" | "set" | "check" | "select" | "expand" | "collapse" | "scroll" | "show" | "key";
  value?: string;
  /** With the user's own mouse and keyboard, which they have lent for this. Everything is given back before the answer. */
  foreground?: boolean;
  /** How long to wait for the wanted state, in ms. */
  settle: number;
}

export interface ActResult {
  method: string;
  /** The wanted state was read back. Always false for `press` and `key`, which have none. */
  reached: boolean;
  /** It was so before, and nothing was sent. */
  already: boolean;
  /** The text shows, but the program was not told that it changed. */
  unheard: boolean;
  /** The window that was in front before could not be put back there. */
  notGivenBack?: boolean;
  cameToFront: boolean;
  before?: string;
  after?: string;
  ms: number;
}

export interface PictureRequest {
  window: WindowKey;
  /** In the window's pixels; all of it when missing. */
  part?: Box;
  /** The long edge at most, in pixels. A picture is never made larger than what it shows. */
  maxSide: number;
  /** For a person's quick look: a JPEG instead of a PNG, and made smaller in a simpler way. */
  small: boolean;
  /** The stamp of an earlier picture. When this one would be the same, it is left out. */
  since?: string;
}

/** A picture as the helper gives it. */
export interface Drawn {
  /** Base64. Missing when it is still the picture with the stamp `since`. */
  data?: string;
  width: number;
  height: number;
  stamp: string;
}

/** Something that the user did while they show a routine. */
export interface Signal {
  /** A press, a changed text, or anything else that may have changed the element's state. */
  kind: "press" | "text" | "state";
  /** The element's number, or 0 when it was gone too fast. */
  n: number;
  /** A text that changed where the keyboard was not, or not any more: the user may have typed it and gone on, or the program changed it. */
  away?: boolean;
}

/** The requests, with what each takes and gives. */
export interface Requests {
  hello: { in: Record<never, never>; out: { protocol: number; platform: string } };
  windows: { in: Record<never, never>; out: WindowInfo[] };
  tree: { in: { window: WindowKey }; out: Tree };
  /** Starts a program by its full path, and asks it not to come to the front. */
  start: { in: { program: string }; out: true };
  act: { in: ActRequest; out: ActResult };
  /** Puts the window in front, restored if minimised. Gives whether the system let it. */
  show: { in: { window: WindowKey }; out: boolean };
  /** Waits until the program of the last action has changed something, at most `within` ms, and then until it has changed
   * nothing for `quiet` ms. A program that says nothing of its changes is waited for in full. */
  calm: { in: { within: number; quiet: number }; out: true };
  /** Begins to listen to a window of the one program that a helper can watch. */
  watch: { in: { window: WindowKey }; out: true };
  /** What was heard in the watched windows since the last call. */
  taught: { in: Record<never, never>; out: { signals: Signal[] } };
  picture: { in: PictureRequest; out: Drawn };
}
export type Op = keyof Requests;

/** Why the helper did not do it. `timeout` and `lost` are given by this side of the pipe. */
export type HelperCode =
  | "gone"
  | "changed"
  | "disabled"
  | "password"
  | "unavailable"
  | "dropdown"
  | "no_option"
  | "elevated"
  | "stopped"
  | "interrupted"
  | "busy"
  | "bad_request"
  | "internal"
  | "timeout"
  | "lost";

/** A request that failed. `sent` is false only when the program certainly was not touched. */
export class HelperError extends Error {
  constructor(
    readonly code: HelperCode,
    message: string,
    readonly sent: boolean,
  ) {
    super(message);
  }
}

/** The helper as the rest of pure-computer sees it. Tests put a fake in its place. */
export interface Helper {
  request<K extends Op>(op: K, input: Requests[K]["in"]): Promise<Requests[K]["out"]>;
  /** Grows by one with every new helper process; element numbers count within one of them. */
  readonly generation: number;
  /** Nothing is sent to a program any more for the requests made so far. They still get their answers. */
  stop(): void;
  close(): void;
}
