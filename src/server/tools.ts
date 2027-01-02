// The tools an agent gets: their descriptions, the check of their arguments, and what they answer.
import { type LookOptions, NotShown } from "../hand/hand.js";
import { KEYS_HELP } from "../hand/lent.js";
import { HelperError } from "../hand/protocol.js";
import { type Step, VERBS } from "../hand/record.js";
import { lookReport, stepsReport, windowsReport } from "./report.js";
import { NotRoutine } from "../routines/routine.js";
import { ROUTINE_TOOL } from "../routines/routine-tool.js";
import { BadInput, type Desk, flag, type Input, only, text, type Tool, type ToolAnswer } from "./tool.js";

const KEYS = ["Enter", "Escape", "Up", "Down", "Left", "Right", "Home", "End", "PageUp", "PageDown", "Backspace", "Delete"];
const DIRECTIONS = ["up", "down", "left", "right"];

/** What the caller of the tools has a say in. */
interface Rights {
  /** The host asks the user before a risky step, so the agent cannot say that they want it. */
  hostAsks: boolean;
  /** The host can ask the user for their mouse and keyboard. */
  lends: boolean;
}

function toStep(value: unknown, { hostAsks, lends }: Rights): Step {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new BadInput("Every step must be an object.");
  const input = value as Input;
  only(input, ["do", "element", "value", ...(hostAsks ? [] : ["irreversible"]), ...(lends ? ["foreground"] : [])]);
  const verb = VERBS.find((candidate) => candidate === input.do);
  if (!verb) throw new BadInput(`\`do\` must be one of ${VERBS.join(", ")}.`);
  const step: Step = { do: verb, element: text(input, "element", true), value: text(input, "value") };
  if (step.value === undefined) delete step.value;
  if (flag(input, "irreversible")) step.irreversible = true;
  if (flag(input, "foreground")) step.foreground = true;
  if (verb === "set" && step.value === undefined) throw new BadInput("`set` needs the text in `value`.");
  if (verb === "scroll" && !DIRECTIONS.includes(step.value ?? ""))
    throw new BadInput(`\`scroll\` needs a direction in \`value\`: ${DIRECTIONS.join(", ")}.`);
  if (verb === "key" && !step.foreground && !KEYS.includes(step.value ?? ""))
    throw new BadInput(`\`key\` needs one of these in \`value\`: ${KEYS.join(", ")}. Shortcuts do not work in the background.`);
  return step;
}

function toZoom(value: unknown): LookOptions["zoom"] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new BadInput("`zoom` must be an object.");
  const input = value as Input;
  only(input, ["picture", "x", "y", "width", "height"]);
  const pixels = (key: string, least: number) => {
    const number = input[key];
    if (!Number.isInteger(number) || (number as number) < least) throw new BadInput(`\`${key}\` must be a whole number from ${least}.`);
    return number as number;
  };
  return { picture: text(input, "picture", true), x: pixels("x", 0), y: pixels("y", 0), width: pixels("width", 1), height: pixels("height", 1) };
}

const MAX_STEPS = 20;

const IRREVERSIBLE = {
  type: "boolean",
  description: "Set to true only when the user has asked for exactly this step and it may not be possible to undo it: delete, send, pay, publish.",
};

const FOREGROUND = {
  type: "boolean",
  description: `Use the user's own mouse and keyboard for this step, only after it was refused because it needs the foreground. The user is asked each time, and it stops as soon as they touch either. Works with press, set (one line) and key: ${KEYS_HELP}.`,
};

/** The tools for windows. `computer_act` has `irreversible` and `foreground` only where they mean something. */
export const windowTools = (rights: Rights): readonly Tool<Desk>[] => [
  {
    name: "computer_windows",
    description: "List the open windows on the user's desktop, with what is allowed in each program: look, act, act without typing, or never.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: { query: { type: "string", description: "Only windows whose title or program contains this." } },
    },
    async run({ hand, allow }, input) {
      only(input, ["query"]);
      return { text: windowsReport(await hand.windows(), allow, text(input, "query")) };
    },
  },
  {
    name: "computer_open",
    description: "Give the windows of a program that the user allows, and start it, without arguments, when it is not open.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["program"],
      properties: { program: { type: "string", description: "The full path of the program." } },
    },
    async run({ hand, allow }, input, signal) {
      only(input, ["program"]);
      return { text: windowsReport(await hand.open(text(input, "program", true), signal), allow) };
    },
  },
  {
    name: "computer_look",
    description:
      "Read the controls of one window as text, with a ref like e12 for each that can be acted on. Works on covered and minimised windows. Ask for a picture only when the text does not tell enough.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["window"],
      properties: {
        window: { type: "string", description: "A window from computer_windows, like w3." },
        find: { type: "string", description: "Only elements whose line contains this, also those scrolled out of view." },
        all: { type: "boolean", description: "Also everything scrolled out of view." },
        picture: { type: "boolean", description: "Add a picture of the window. Controls then say where they are in it: @120,45." },
        zoom: {
          type: "object",
          additionalProperties: false,
          required: ["picture", "x", "y", "width", "height"],
          properties: {
            picture: { type: "string", description: "A picture from an earlier look, like p2." },
            ...Object.fromEntries(["x", "y", "width", "height"].map((side) => [side, { type: "integer" }])),
          },
          description: "Add a picture of only this part of an earlier one, in full sharpness. The numbers are pixels of the earlier one.",
        },
      },
    },
    async run({ hand }, input) {
      only(input, ["window", "find", "all", "picture", "zoom"]);
      const look = await hand.look(text(input, "window", true), {
        find: text(input, "find"),
        all: flag(input, "all"),
        picture: flag(input, "picture"),
        zoom: input.zoom === undefined ? undefined : toZoom(input.zoom),
      });
      return { text: lookReport(look), image: look.picture?.png };
    },
  },
  {
    name: "computer_act",
    description:
      "Act on elements in the background, without the pointer, the keyboard focus or the foreground. Steps run in order and stop after the first that is not confirmed. Each reports: confirmed, sent but not confirmed, or refused (nothing was sent).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["steps"],
      properties: {
        steps: {
          type: "array",
          minItems: 1,
          maxItems: MAX_STEPS,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["do", "element"],
            properties: {
              do: {
                type: "string",
                enum: VERBS,
                description:
                  "set replaces the whole text of a field. show scrolls an element into view. key sends one plain key to a classic control.",
              },
              element: {
                type: "string",
                description:
                  "A ref from computer_look, like e12. Or a point in a picture of the window, like p2@120,45: the control there is used, and press does what a click does.",
              },
              value: {
                type: "string",
                description: `set: the text. select: the entry of a combo. scroll: ${DIRECTIONS.join(", ")}. key: ${KEYS.join(", ")}.`,
              },
              ...(rights.hostAsks ? {} : { irreversible: IRREVERSIBLE }),
              ...(rights.lends ? { foreground: FOREGROUND } : {}),
            },
          },
        },
      },
    },
    async run({ hand }, input, signal) {
      only(input, ["steps"]);
      if (!Array.isArray(input.steps) || input.steps.length < 1 || input.steps.length > MAX_STEPS)
        throw new BadInput(`\`steps\` must be a list of 1 to ${MAX_STEPS} steps.`);
      const steps = input.steps.map((step) => toStep(step, rights)); // All are checked before the first is done.
      const records = await hand.act(steps, signal);
      return { text: stepsReport(records, steps.length), isError: records.at(-1)?.outcome === "refused" };
    },
  },
];

/** What the MCP server offers: the tools for windows, and routines. */
export const TOOLS: readonly Tool[] = [...windowTools({ hostAsks: false, lends: false }), ROUTINE_TOOL];

/** Runs a tool. Expected failures become an answer that says what to do; undefined means there is no such tool. */
export async function callTool<S>(
  tools: readonly Tool<S>[],
  session: S,
  name: string,
  input: Input,
  signal?: AbortSignal,
): Promise<ToolAnswer | undefined> {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return undefined;
  try {
    return await tool.run(session, input, signal);
  } catch (error) {
    if (error instanceof BadInput || error instanceof NotShown || error instanceof NotRoutine) return { text: error.message, isError: true };
    if (error instanceof HelperError) return { text: `The window could not be read: ${error.message}`, isError: true };
    return { text: `pure-computer failed: ${error instanceof Error ? error.message : String(error)}`, isError: true };
  }
}
