#!/usr/bin/env node
// The `pure-computer` command: joins the real helper, the user's settings and the terminal to the rest.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { runCli } from "./cli.js";
import { Hand } from "./hand.js";
import { HelperProcess } from "./helper.js";
import { serveMcp } from "./mcp.js";
import { RoutineFiles } from "./routine-file.js";
import { Routines } from "./routines.js";
import { readPermissions, routinesPath, settingsPath } from "./settings.js";
import { ask, ended } from "./terminal.js";

const VERSION = "0.1.0";

function hand(): Hand {
  if (process.platform !== "win32") throw new Error("pure-computer works on Windows only for now.");
  const command = join(import.meta.dirname, "helper", "pure-computer-helper.exe");
  if (!existsSync(command)) throw new Error("The native helper is not built. Run `npm run build` in pure-computer's folder.");
  return new Hand({ helper: new HelperProcess({ command }), permissions: () => readPermissions(settingsPath()) });
}

const routines = (hand: Hand) => new Routines(hand, new RoutineFiles(routinesPath()));
const terminal = process.stdin.isTTY && process.stdout.isTTY;

try {
  process.exitCode = await runCli(process.argv.slice(2), {
    file: settingsPath(),
    print: (text) => console.log(text),
    ask: terminal ? (question) => ask(question, process.stdin, process.stdout) : undefined,
    ended: terminal ? () => ended(process.stdin) : undefined,
    hand,
    routines,
    serve: (served) => serveMcp({ hand: served, routines: routines(served) }, VERSION, process.stdin, process.stdout),
  });
} catch (error) {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
  // A lesson that failed still waits for its key.
  if (terminal) process.stdin.setRawMode(false).destroy();
}
