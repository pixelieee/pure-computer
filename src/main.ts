#!/usr/bin/env node
// The `pure-computer` command: joins the real helper, the user's settings and the terminal to the rest.
import { HOW_TO_ALLOW, runCli } from "./cli.js";
import { Hand } from "./hand/hand.js";
import { startHelper } from "./helper.js";
import { serveMcp } from "./server/mcp.js";
import { RoutineFiles } from "./routines/routine-file.js";
import { Routines } from "./routines/routines.js";
import { readPermissions, routinesPath, settingsPath } from "./safety/settings.js";
import { ask, person } from "./server/terminal.js";

const VERSION = "0.1.0";

const hand = () => new Hand({ helper: startHelper(), permissions: () => readPermissions(settingsPath()) });

const routines = (hand: Hand) => new Routines(hand, new RoutineFiles(routinesPath()));
const terminal = process.stdin.isTTY && process.stdout.isTTY;

try {
  process.exitCode = await runCli(process.argv.slice(2), {
    file: settingsPath(),
    print: (text) => console.log(text),
    ask: terminal ? (question) => ask(question, process.stdin, process.stdout) : undefined,
    person: terminal ? () => person(process.stdin, process.stdout) : undefined,
    hand,
    routines,
    serve: (served) => serveMcp({ hand: served, routines: routines(served), allow: HOW_TO_ALLOW }, VERSION, process.stdin, process.stdout),
  });
} catch (error) {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
