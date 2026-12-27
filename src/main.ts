#!/usr/bin/env node
// The `deskhand` command: joins the real helper, the user's settings and the terminal to the rest.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { runCli } from "./cli.js";
import { Hand } from "./hand.js";
import { HelperProcess } from "./helper.js";
import { serveMcp } from "./mcp.js";
import { RoutineFiles } from "./routine-file.js";
import { Routines } from "./routines.js";
import { readPermissions, routinesPath, settingsPath } from "./settings.js";

const VERSION = "0.1.0";

function hand(): Hand {
  if (process.platform !== "win32") throw new Error("deskhand works on Windows only for now.");
  const command = join(import.meta.dirname, "helper", "deskhand-helper.exe");
  if (!existsSync(command)) throw new Error("The native helper is not built. Run `npm run build` in deskhand's folder.");
  return new Hand({ helper: new HelperProcess({ command }), permissions: () => readPermissions(settingsPath()) });
}

async function ask(question: string): Promise<string> {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await terminal.question(question);
  } finally {
    terminal.close();
  }
}

try {
  process.exitCode = await runCli(process.argv.slice(2), {
    file: settingsPath(),
    print: (text) => console.log(text),
    ask: process.stdin.isTTY && process.stdout.isTTY ? ask : undefined,
    hand,
    serve: (served) =>
      serveMcp({ hand: served, routines: new Routines(served, new RoutineFiles(routinesPath())) }, VERSION, process.stdin, process.stdout),
  });
} catch (error) {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
