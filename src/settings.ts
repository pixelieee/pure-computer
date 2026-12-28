// The user's list of programs on disk. The MCP server only reads it, before every use, so that a change counts at once.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { LEVELS, type Level, type Permissions, programKey, SETTINGS_FILE } from "./programs.js";

/** The folder for everything that pure-computer keeps. `PURE_COMPUTER_HOME` moves it; tests use that. */
const home = (env: NodeJS.ProcessEnv) => env.PURE_COMPUTER_HOME || join(homedir(), ".pure-computer");

/** Where the list is kept. */
export const settingsPath = (env: NodeJS.ProcessEnv = process.env): string => join(home(env), SETTINGS_FILE);

/** Where the routines are kept. */
export const routinesPath = (env: NodeJS.ProcessEnv = process.env): string => join(home(env), "routines");

/** Reads the list. No file means an empty list; a file that cannot be understood throws, and then nothing is allowed. */
export function readPermissions(file: string): Map<string, Level> {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Map();
    throw error;
  }
  const wrong = () => new Error(`${file} cannot be understood, so nothing is allowed. Correct or delete it.`);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw wrong();
  }
  const programs = (data as { programs?: unknown } | null)?.programs;
  if (typeof programs !== "object" || programs === null || Array.isArray(programs)) throw wrong();
  const list = new Map<string, Level>();
  for (const [path, level] of Object.entries(programs)) {
    if (!LEVELS.includes(level as Level)) throw wrong();
    list.set(programKey(path), level as Level);
  }
  return list;
}

/** Writes the list. Only the commands that the user types call this. */
export function writePermissions(file: string, list: Permissions): void {
  mkdirSync(dirname(file), { recursive: true });
  const programs = Object.fromEntries([...list].sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(`${file}.new`, `${JSON.stringify({ programs }, null, 2)}\n`, { mode: 0o600 });
  renameSync(`${file}.new`, file);
}
