// The library: a hand for the user's desktop programs that a host runs in its own process.
// Importing it does nothing. The host decides about programs and risky steps, and shows what is done; the agent cannot.
import type { Tell } from "./hand/events.js";
import { Hand } from "./hand/hand.js";
import { startHelper } from "./helper.js";
import type { Permissions } from "./safety/programs.js";
import type { Ask } from "./safety/question.js";
import type { Desk, Input, ToolAnswer } from "./server/tool.js";
import { callTool, windowTools } from "./server/tools.js";

export type { HandEvent, Spot, Tell, UsedWindow } from "./hand/events.js";
export { type Hand, type Listed, type LivePicture, type Look, type LookOptions, NotShown, type Picture } from "./hand/hand.js";
export { judgeProgram, type Level, type Permissions, programKey, type Verdict } from "./safety/programs.js";
export { type Box, HelperError, type WindowInfo } from "./hand/protocol.js";
export type { Ask, Question } from "./safety/question.js";
export type { ActionRecord, Effects, Outcome, Refusal, Step, Verb } from "./hand/record.js";
export type { ToolAnswer } from "./server/tool.js";

export interface HostOptions {
  /** What the user allows, by `programKey` of the program's path. Asked for before every use, so a change counts at once. */
  permissions(): Permissions;
  /** Asks the user before a step that may be impossible to undo. Nothing else can allow one. */
  ask: Ask;
  /**
   * Asks the user to lend their own mouse and keyboard for this one step, such as a shortcut or a text in a rich text box.
   * Without it, that is never done. Everything is given back after the step, and the first touch of the user ends it.
   */
  lend?: Ask;
  /** Gets each thing that the hand does, as it happens. */
  tell?: Tell;
  /** Where the native helper is, when the host does not keep it beside this file. It needs its `UIA.dll` there too. */
  helper?: string;
}

/** Makes a hand for one task. Nothing is started before its first call. End it with `close`. */
export function createHand({ permissions, ask, lend, tell, helper }: HostOptions): Hand {
  // Wrapped, so that a host without types that forgets `ask` gets an error at a risky step, and not a yes from the model.
  return new Hand({ helper: startHelper(helper), permissions, ask: (question, signal) => ask(question, signal), lend, tell });
}

/** The same hand as tools for a model: text answers in which a program's words are marked as data. */
export interface HandTools {
  definitions: { name: string; description: string; inputSchema: object }[];
  /** Runs one. Undefined when there is no such tool. */
  call(name: string, input: Input, signal?: AbortSignal): Promise<ToolAnswer | undefined>;
}

/** `allow` tells the model how a program gets allowed, such as "Name it in computer_open; the user is asked then." */
export function createTools(hand: Hand, allow: string): HandTools {
  const tools = windowTools({ hostAsks: true, lends: hand.lends });
  const desk: Desk = { hand, allow };
  return {
    definitions: tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
    call: (name, input, signal) => callTool(tools, desk, name, input, signal),
  };
}
