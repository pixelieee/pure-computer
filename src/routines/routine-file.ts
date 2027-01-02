// Routines on disk, one file each. They are read like anything else from outside: a file that is not a routine is an
// error, not a guess.
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VERBS } from "../hand/record.js";
import { NotRoutine, type Routine } from "./routine.js";

const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const PREFIX = "routine-";

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string";
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isList = (value: unknown, each: (item: unknown) => boolean) => Array.isArray(value) && value.every(each);
const isFlag = (value: unknown) => value === undefined || value === true;
const isSlot = (value: unknown) =>
  isFields(value) && (value.kind === "text" ? isText(value.text) : value.kind === "parameter" && isText(value.parameter));

const isTarget = (value: unknown) =>
  isFields(value) &&
  isText(value.role) &&
  isSlot(value.name) &&
  (value.id === undefined || isText(value.id)) &&
  isList(value.path, isText) &&
  isFields(value.place) &&
  isCount(value.place.nth) &&
  isCount(value.place.of) &&
  isFlag(value.anyName);

const isStep = (value: unknown, windows: number) =>
  isFields(value) &&
  (value.comment === undefined || isText(value.comment)) &&
  (value.kind === "user"
    ? isText(value.why)
    : value.kind === "act" &&
      VERBS.some((verb) => verb === value.do) &&
      isCount(value.window) &&
      value.window < windows &&
      isTarget(value.target) &&
      (value.value === undefined || isSlot(value.value)) &&
      isFlag(value.irreversible) &&
      isFlag(value.onlyIfNeeded) &&
      isFlag(value.noLookAfter));

const isVersion = (value: unknown): boolean => {
  if (!isFields(value) || !isCount(value.number) || !isFields(value.plan)) return false;
  const { program, windows, parameters, steps } = value.plan;
  return (
    isList(value.changes, (change) => isFields(change) && isText(change.key) && isText(change.text)) &&
    isText(program) &&
    isList(windows, isText) &&
    isList(parameters, isText) &&
    isList(steps, (step) => isStep(step, (windows as string[]).length))
  );
};

const isRun = (value: unknown) =>
  isFields(value) &&
  isText(value.at) &&
  isCount(value.version) &&
  typeof value.done === "boolean" &&
  isCount(value.looks) &&
  isCount(value.ms) &&
  isList(value.steps, (step) => isFields(step) && isCount(step.step));

const isRoutine = (value: unknown): value is Routine =>
  isFields(value) &&
  value.format === 1 &&
  isText(value.name) &&
  isVersion(value.current) &&
  (value.trial === undefined || isVersion(value.trial)) &&
  isList(value.before, isVersion) &&
  isList(value.refuted, isText) &&
  isList(value.runs, isRun);

/** The routines in one folder. */
export class RoutineFiles {
  constructor(readonly folder: string) {}

  names(): string[] {
    let files: string[];
    try {
      files = readdirSync(this.folder);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    return files
      .filter((file) => file.startsWith(PREFIX) && file.endsWith(".json"))
      .map((file) => file.slice(PREFIX.length, -".json".length))
      .filter((name) => NAME.test(name))
      .sort();
  }

  /** Undefined when there is no routine of this name. Throws when the name or the file is not one of a routine. */
  read(name: string): Routine | undefined {
    const file = this.#path(name);
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = undefined;
    }
    if (!isRoutine(data)) throw new NotRoutine(`${file} cannot be understood as a routine.`);
    return data;
  }

  write(routine: Routine): void {
    const file = this.#path(routine.name);
    mkdirSync(this.folder, { recursive: true });
    writeFileSync(`${file}.new`, `${JSON.stringify(routine, null, 1)}\n`, { mode: 0o600 });
    renameSync(`${file}.new`, file);
  }

  #path(name: string): string {
    if (!NAME.test(name)) throw new NotRoutine("A routine's name has 1 to 40 small letters, digits and hyphens, such as `add-person`.");
    return join(this.folder, `${PREFIX}${name}.json`);
  }
}
