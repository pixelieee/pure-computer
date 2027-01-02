// The fourth tool: what was done in this session, and routines made of it. Its description, the check of its arguments,
// and what it answers.
import { actionReport } from "../server/report.js";
import { routineList, routineReport, runReport } from "./routine-report.js";
import { BadInput, type Input, number, numbers, only, type Session, text, texts, type Tool, type ToolAnswer } from "../server/tool.js";

const say = (text: string): ToolAnswer => ({ text });

/** What the tool can do, each with the arguments that it takes. */
const DEEDS: Record<
  string,
  { takes: readonly string[]; run(session: Session, input: Input, signal?: AbortSignal): Promise<ToolAnswer> | ToolAnswer }
> = {
  history: {
    takes: [],
    run({ hand }) {
      const records = hand.records.all();
      return say(records.length ? records.map(actionReport).join("\n") : "Nothing was done yet.");
    },
  },
  list: { takes: [], run: ({ routines }) => say(routineList(routines.all())) },
  show: { takes: ["name"], run: ({ routines }, input) => say(routineReport(routines.get(text(input, "name", true)))) },
  save: {
    takes: ["name", "steps", "parameters"],
    run({ routines }, input) {
      const routine = routines.save(text(input, "name", true), numbers(input, "steps"), texts(input, "parameters"));
      return say(`Saved. ${routineReport(routine)}`);
    },
  },
  run: {
    takes: ["name", "parameters", "window", "from", "irreversible"],
    async run({ routines }, input, signal) {
      const options = {
        values: texts(input, "parameters"),
        window: text(input, "window"),
        from: number(input, "from"),
        irreversible: numbers(input, "irreversible") ?? [],
      };
      const report = await routines.run(text(input, "name", true), options, signal);
      return { text: runReport(report, options), isError: report.replay.stop !== undefined };
    },
  },
  mend: {
    takes: ["name", "step", "action"],
    run({ routines }, input) {
      const { version } = routines.mend(text(input, "name", true), number(input, "step", true), number(input, "action", true));
      return say(`The next run from the beginning tries it: ${version.changes.map((change) => change.text).join("; ")}.`);
    },
  },
  comment: {
    takes: ["name", "step", "text"],
    run({ routines }, input) {
      const { text: said } = input;
      if (typeof said !== "string") throw new BadInput("`text` must be a text; an empty one takes the comment away.");
      return say(`Changed. ${routineReport(routines.comment(text(input, "name", true), number(input, "step", true), said))}`);
    },
  },
  restore: {
    takes: ["name"],
    run: ({ routines }, input) => say(`Back to the version before. ${routineReport(routines.restore(text(input, "name", true)).routine)}`),
  },
};

export const ROUTINE_TOOL: Tool = {
  name: "computer_routine",
  description:
    "Save what was done in this session as a routine, and repeat it with one call instead of looking and acting step by step. Elements are found again by what they are. A run stops at the first step that is not found or not confirmed, and at a step with a comment, which you do as it says. See `list` before doing a task by hand: the user may have taught it.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["do"],
    properties: {
      do: {
        type: "string",
        enum: Object.keys(DEEDS),
        description:
          "history: the actions of this session with their numbers. save: make a routine of them. list, show: the routines. run: repeat one. mend: let a step go to the element of an action that you did by hand. comment: say how a step is to be done; every run then leaves that step to you. restore: go back one version.",
      },
      name: { type: "string", description: "The routine: small letters, digits and hyphens." },
      steps: {
        type: "array",
        items: { type: "integer" },
        description: "save: the numbers of the actions, in order. Without it, all that were confirmed.",
      },
      parameters: {
        type: "object",
        additionalProperties: { type: "string" },
        description: 'save: names for the texts that change from run to run, with the text used now: {"who": "Ada"}. run: what they are this time.',
      },
      window: { type: "string", description: "run: the window to begin in, like w3, when the program has several." },
      from: { type: "integer", description: "run: the step to go on from after a stop." },
      irreversible: {
        type: "array",
        items: { type: "integer" },
        description: "run: steps that may not be possible to undo and that the user wants done in this run.",
      },
      step: { type: "integer", description: "mend, comment: the step of the routine." },
      action: { type: "integer", description: "mend: the number of the action in this session." },
      text: { type: "string", description: "comment: the text, such as `take the newest one`. An empty one takes the comment away." },
    },
  },
  async run(session, input, signal) {
    const name = text(input, "do", true);
    const deed = Object.hasOwn(DEEDS, name) ? DEEDS[name] : undefined;
    if (!deed) throw new BadInput(`\`do\` must be one of ${Object.keys(DEEDS).join(", ")}.`);
    only(input, ["do", ...deed.takes]);
    return deed.run(session, input, signal);
  },
};
