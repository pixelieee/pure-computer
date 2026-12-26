// The four tools an agent gets: their descriptions, the check of their arguments, and what they answer.
import { type Hand, NotShown } from "./hand.js";
import { HelperError } from "./protocol.js";
import { type Step, VERBS } from "./record.js";
import { actionReport, lookReport, stepsReport, windowsReport } from "./report.js";

export interface ToolAnswer {
  text: string;
  /** A PNG in base64. */
  image?: string;
  isError?: boolean;
}

interface Tool {
  name: string;
  description: string;
  inputSchema: object;
  run(hand: Hand, input: Record<string, unknown>, signal?: AbortSignal): Promise<ToolAnswer>;
}

/** An argument that is missing or wrong. */
class BadInput extends Error {}

function text(input: Record<string, unknown>, key: string, required: true): string;
function text(input: Record<string, unknown>, key: string, required?: false): string | undefined;
function text(input: Record<string, unknown>, key: string, required = false): string | undefined {
  const value = input[key];
  if (value === undefined && !required) return undefined;
  if (typeof value !== "string" || (required && !value)) throw new BadInput(`\`${key}\` must be a text.`);
  return value;
}

function flag(input: Record<string, unknown>, key: string): boolean {
  const value = input[key];
  if (value !== undefined && typeof value !== "boolean") throw new BadInput(`\`${key}\` must be true or false.`);
  return value === true;
}

function only(input: Record<string, unknown>, allowed: readonly string[]): void {
  const extra = Object.keys(input).find((key) => !allowed.includes(key));
  if (extra !== undefined) throw new BadInput(`Unknown argument ${JSON.stringify(extra)}. There are: ${allowed.join(", ") || "none"}.`);
}

const KEYS = ["Enter", "Escape", "Up", "Down", "Left", "Right", "Home", "End", "PageUp", "PageDown", "Backspace", "Delete"];
const DIRECTIONS = ["up", "down", "left", "right"];

function toStep(value: unknown): Step {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new BadInput("Every step must be an object.");
  const input = value as Record<string, unknown>;
  only(input, ["do", "element", "value", "irreversible"]);
  const verb = VERBS.find((candidate) => candidate === input.do);
  if (!verb) throw new BadInput(`\`do\` must be one of ${VERBS.join(", ")}.`);
  const step: Step = { do: verb, element: text(input, "element", true), value: text(input, "value") };
  if (step.value === undefined) delete step.value;
  if (flag(input, "irreversible")) step.irreversible = true;
  if (verb === "set" && step.value === undefined) throw new BadInput("`set` needs the text in `value`.");
  if (verb === "scroll" && !DIRECTIONS.includes(step.value ?? ""))
    throw new BadInput(`\`scroll\` needs a direction in \`value\`: ${DIRECTIONS.join(", ")}.`);
  if (verb === "key" && !KEYS.includes(step.value ?? ""))
    throw new BadInput(`\`key\` needs one of these in \`value\`: ${KEYS.join(", ")}. Shortcuts do not work in the background.`);
  return step;
}

const MAX_STEPS = 20;

export const TOOLS: readonly Tool[] = [
  {
    name: "computer_windows",
    description: "List the open windows on the user's desktop, with what the user allows in each program: look, act or never.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: { query: { type: "string", description: "Only windows whose title or program contains this." } },
    },
    async run(hand, input) {
      only(input, ["query"]);
      return { text: windowsReport(await hand.windows(), text(input, "query")) };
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
        picture: { type: "boolean", description: "Add a picture of the window." },
      },
    },
    async run(hand, input) {
      only(input, ["window", "find", "all", "picture"]);
      const look = await hand.look(text(input, "window", true), {
        find: text(input, "find"),
        all: flag(input, "all"),
        picture: flag(input, "picture"),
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
              element: { type: "string", description: "A ref from computer_look, like e12." },
              value: {
                type: "string",
                description: `set: the text. select: the entry of a combo. scroll: ${DIRECTIONS.join(", ")}. key: ${KEYS.join(", ")}.`,
              },
              irreversible: {
                type: "boolean",
                description:
                  "Set to true only when the user has asked for exactly this step and it may not be possible to undo it: delete, send, pay, publish.",
              },
            },
          },
        },
      },
    },
    async run(hand, input, signal) {
      only(input, ["steps"]);
      if (!Array.isArray(input.steps) || input.steps.length < 1 || input.steps.length > MAX_STEPS)
        throw new BadInput(`\`steps\` must be a list of 1 to ${MAX_STEPS} steps.`);
      const steps = input.steps.map(toStep); // All are checked before the first is done.
      const records = await hand.act(steps, signal);
      return { text: stepsReport(records, steps.length), isError: records.at(-1)?.outcome === "refused" };
    },
  },
  {
    name: "computer_routine",
    description: "What was done on the desktop in this session, step by step. Saving and repeating steps will come here later.",
    inputSchema: { type: "object", additionalProperties: false, required: ["do"], properties: { do: { type: "string", enum: ["history"] } } },
    async run(hand, input) {
      only(input, ["do"]);
      if (input.do !== "history") throw new BadInput("`do` must be history.");
      const records = hand.records.all();
      return { text: records.length ? records.map(actionReport).join("\n") : "Nothing was done yet." };
    },
  },
];

/** Runs a tool. Expected failures become an answer that says what to do; undefined means there is no such tool. */
export async function callTool(hand: Hand, name: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<ToolAnswer | undefined> {
  const tool = TOOLS.find((candidate) => candidate.name === name);
  if (!tool) return undefined;
  try {
    return await tool.run(hand, input, signal);
  } catch (error) {
    if (error instanceof BadInput || error instanceof NotShown) return { text: error.message, isError: true };
    if (error instanceof HelperError) return { text: `The window could not be read: ${error.message}`, isError: true };
    return { text: `deskhand failed: ${error instanceof Error ? error.message : String(error)}`, isError: true };
  }
}
