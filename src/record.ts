// The record of one action: what was asked, on which element, by which method, with which result. Reports are written
// from it, and it is what teaching and improvement will read later. It holds no picture and no text of a password field.

/** Everything an agent can ask for. */
export const VERBS = ["press", "set", "check", "uncheck", "select", "expand", "collapse", "scroll", "show", "key"] as const;
export type Verb = (typeof VERBS)[number];

/**
 * What became of an action.
 * - `confirmed`: it was sent, and what was seen afterwards shows it (`evidence` says how).
 * - `not_confirmed`: it was sent, but nothing shows its effect. Look before doing it again.
 * - `refused`: nothing was sent. The program is as it was.
 */
export type Outcome = "confirmed" | "not_confirmed" | "refused";

/**
 * What a confirmation rests on: the wanted state was read back from the element, it was there before, or the window
 * changed right after the action (which does not prove that the action was the cause).
 */
export type Evidence = "read_back" | "already_so" | "window_changed" | "none";

/** Why nothing was sent. */
export type Refusal =
  | "not_allowed"
  | "invalid"
  | "stale"
  | "disabled"
  | "password"
  | "needs_foreground"
  | "irreversible"
  | "denied"
  | "state_unknown"
  | "cancelled"
  | "user_active"
  | "helper";

/** One step as the agent asked for it. */
export interface Step {
  do: Verb;
  /** The element, as named by the last look: `e12`. Or a point in a picture, `p2@120,45`: the control there is used, and
   * the record names it. `press` there does what a click does: it also checks a box and selects an entry. */
  element: string;
  /** The text for `set`, the entry for `select` on a combo, the direction for `scroll`, the key for `key`. */
  value?: string;
  /** The caller says that the user wants this although it may not be possible to undo it. Where a host asks the user, it
   * does not count, and is set only after the user's yes. */
  irreversible?: boolean;
  /** With the user's own mouse and keyboard, for what cannot be done in the background. They are asked before each one. */
  foreground?: boolean;
}

/** The element an action was meant for, described so that it can be found again in another run. */
export interface ElementRecord {
  ref: string;
  role: string;
  name: string;
  /** The program's own name for the control, when it has one. */
  id?: string;
  /** Names of the elements around it, outermost first, without the window's title. */
  path: string[];
  /** Which one it is among the elements with its role and name, from 1, and how many there are. */
  place: { nth: number; of: number };
}

/** One action, done or refused. */
export interface ActionRecord {
  /** Position in this session, from 1. */
  number: number;
  /** When it was asked for, ISO 8601. */
  at: string;
  asked: Step;
  /** The window's ref and title and the program's path; absent when the element was unknown. */
  window?: WindowMention & { program: string; name?: string };
  element?: ElementRecord;
  /** How it was sent: `accessibility`, `control message`, `mouse`, `keyboard`, or `none`. */
  method: string;
  outcome: Outcome;
  evidence: Evidence;
  refusal?: Refusal;
  /** One sentence for the agent: why it was refused, or what is odd about the result. */
  note?: string;
  before?: string;
  after?: string;
  effects: Effects;
  ms: number;
  /** What the user said about this step in a lesson. */
  comment?: string;
}

/** A window by its ref and title. */
export interface WindowMention {
  ref: string;
  title: string;
}

/** What was seen to change between right before and right after an action. */
export interface Effects {
  /** Lines of the window's view: `+` new, `-` gone, `~` changed. */
  changes: string[];
  /** Windows of the same program that appeared or went away. */
  opened: WindowMention[];
  closed: WindowMention[];
  /** The program is in front now and was not before. pure-computer never asks for that in the background. */
  cameToFront: boolean;
}

/** Keeps the records of a session, the newest `limit` of them, in memory only. */
export class Records {
  readonly #records: ActionRecord[] = [];
  #next = 1;
  constructor(readonly limit = 200) {}

  add(record: Omit<ActionRecord, "number">): ActionRecord {
    const numbered = { number: this.#next++, ...record };
    this.#records.push(numbered);
    if (this.#records.length > this.limit) this.#records.shift();
    return numbered;
  }

  all(): readonly ActionRecord[] {
    return this.#records;
  }
}
