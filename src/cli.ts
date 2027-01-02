// The commands the user types: allow, deny or forget a program, see the list and the windows, or serve MCP.
import { existsSync, realpathSync } from "node:fs";
import { isAbsolute } from "node:path/win32";
import type { Hand } from "./hand/hand.js";
import { lesson, type Person } from "./routines/lesson.js";
import { judgeProgram, mayAct, programKey } from "./safety/programs.js";
import { windowsReport } from "./server/report.js";
import type { Routines } from "./routines/routines.js";
import { readPermissions, writePermissions } from "./safety/settings.js";

export interface CliContext {
  file: string;
  print(text: string): void;
  /** Asks the person at the terminal. Undefined when nobody is there: then nothing can be allowed. */
  ask?(question: string): Promise<string>;
  /** The person at the terminal, for a lesson. Undefined when nobody is there. */
  person?(): Person & { close(): void };
  hand(): Hand;
  routines(hand: Hand): Routines;
  serve(hand: Hand): Promise<void>;
}

/** How the user allows a program when there is no host but a terminal. */
export const HOW_TO_ALLOW = 'The user can allow one in their own terminal: pure-computer allow "<path>"';

const HELP = `pure-computer: background work in the user's desktop programs, for local agents

  pure-computer windows              open windows and what is allowed in them
  pure-computer allow <path>         let agents look at a program and act in it
  pure-computer allow <path> --look  let agents look at it only
  pure-computer deny <path>          never, even if something asks for it
  pure-computer forget <path>        take it off the list
  pure-computer list                 the list
  pure-computer teach <name> <path>  show a routine once: records what you do in this program until you press Enter here
  pure-computer mcp                  serve the tools to an MCP client on stdin and stdout

<path> is the full path of the program, as \`pure-computer windows\` shows it.`;

/** Runs one command and gives the exit code. */
export async function runCli(args: readonly string[], context: CliContext): Promise<number> {
  const [command = "help", ...rest] = args;
  const { file, print } = context;
  const fail = (message: string) => {
    print(`error: ${message}`);
    return 1;
  };
  switch (command) {
    case "help":
    case "--help":
      print(HELP);
      return 0;
    case "mcp":
    case "windows": {
      if (rest.length) return fail(`\`${command}\` takes no arguments.`);
      const hand = context.hand();
      try {
        if (command === "mcp") await context.serve(hand);
        else print(windowsReport(await hand.windows(), HOW_TO_ALLOW));
      } finally {
        hand.close();
      }
      return 0;
    }
    case "teach": {
      const [name, path] = rest;
      if (!name || !path || rest.length > 2) return fail('Give a name and one program: pure-computer teach <name> "<path>"');
      if (!context.person) return fail("Only a person at a terminal can teach.");
      const hand = context.hand();
      const person = context.person();
      try {
        await lesson(context.routines(hand), name, path, person);
      } finally {
        person.close();
        hand.close();
      }
      return 0;
    }
    case "list": {
      const list = readPermissions(file);
      print(list.size ? [...list].map(([path, level]) => `${level.padEnd(5)} ${path}`).join("\n") : "No program is allowed yet.");
      return 0;
    }
    case "allow":
    case "deny":
    case "forget": {
      const look = command === "allow" && rest.includes("--look");
      const paths = rest.filter((word) => !(look && word === "--look"));
      if (paths.length !== 1 || paths[0]!.startsWith("--")) return fail(`Give one program: pure-computer ${command} "<path>"`);
      let path = paths[0]!;
      if (!isAbsolute(path)) return fail("Give the full path of the program, not only its name.");
      if (command !== "forget" && !existsSync(path)) return fail("There is no such program.");
      if (existsSync(path)) path = realpathSync.native(path);
      const list = readPermissions(file);
      if (command === "allow") {
        const { level, why, warning } = judgeProgram({ program: path }, new Map([[programKey(path), look ? "look" : "act"]]));
        if (level === "never") return fail(`This cannot be allowed: ${why}.`);
        if (!context.ask) return fail("Only a person at a terminal can allow a program.");
        const what = level === "look" ? "read the windows of" : "read the windows of, and act in,";
        const limit = !look && why ? `${why}\n` : "";
        const answer = await context.ask(
          `Agents will be able to ${what}\n  ${path}\n${limit}${warning ? `Careful: ${warning}\n` : ""}Type yes to allow it: `,
        );
        if (answer.trim().toLowerCase() !== "yes") return fail("Not allowed. Nothing was changed.");
        list.set(programKey(path), mayAct({ level }) ? "act" : "look");
      } else if (command === "deny") list.set(programKey(path), "never");
      else if (!list.delete(programKey(path))) return fail("This program is not on the list.");
      writePermissions(file, list);
      print(`${command === "forget" ? "off the list" : list.get(programKey(path))}: ${path}`);
      return 0;
    }
    default:
      return fail(`Unknown command ${JSON.stringify(command)}. See \`pure-computer help\`.`);
  }
}
