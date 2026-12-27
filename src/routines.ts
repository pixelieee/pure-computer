// What can be done with routines: make one from what was done, repeat it, mend a step, go back a version. Joins the
// session, the files and what is learned from runs.
import type { Hand } from "./hand.js";
import { type Learned, learn, mend, overwrite, restore, versionToRun } from "./improve.js";
import type { ActionRecord } from "./record.js";
import type { Replay, ReplayOptions } from "./replay.js";
import { NotRoutine, type Plan, type Routine, toPlan, type Version } from "./routine.js";
import type { RoutineFiles } from "./routine-file.js";

export interface RunReport {
  routine: Routine;
  version: Version;
  replay: Replay;
  learned: Learned;
}

export class Routines {
  constructor(
    readonly hand: Hand,
    readonly files: RoutineFiles,
  ) {}

  all(): Routine[] {
    return this.files.names().map((name) => this.get(name));
  }

  get(name: string): Routine {
    const routine = this.files.read(name);
    if (!routine) throw new NotRoutine(`There is no routine called ${JSON.stringify(name)}. There are: ${this.files.names().join(", ") || "none"}.`);
    return routine;
  }

  /** Saves actions of this session, all that were confirmed when no numbers are given. */
  save(name: string, numbers: readonly number[] | undefined, parameters: Readonly<Record<string, string>>): Routine {
    const all = this.hand.records.all();
    const records = numbers ? numbers.map((number) => this.#record(number)) : all.filter((record) => record.outcome === "confirmed");
    return this.keep(name, toPlan(records, parameters), "saved anew from a session");
  }

  /** Writes a plan under a name. One that exists gets it as its next version, so that nothing is lost. */
  keep(name: string, plan: Plan, text: string): Routine {
    const old = this.files.read(name);
    if (old) overwrite(old, plan, text);
    const routine: Routine = old ?? { format: 1, name, current: { number: 1, changes: [], plan }, before: [], refuted: [], runs: [] };
    this.files.write(routine);
    return routine;
  }

  async run(name: string, options: ReplayOptions, signal?: AbortSignal): Promise<RunReport> {
    const routine = this.get(name);
    const partial = (options.from ?? 1) > 1;
    // Only a run from the beginning can show that a change holds.
    const version = partial ? routine.current : versionToRun(routine);
    const { parameters, steps } = version.plan;
    const missing = parameters.filter((parameter) => options.values[parameter] === undefined);
    if (missing.length) throw new NotRoutine(`Say in \`parameters\` what this is now: ${missing.join(", ")}.`);
    const unknown = Object.keys(options.values).find((parameter) => !parameters.includes(parameter));
    if (unknown !== undefined) throw new NotRoutine(`It has no parameter ${JSON.stringify(unknown)}. It has: ${parameters.join(", ") || "none"}.`);
    if ((options.from ?? 1) > steps.length) throw new NotRoutine(`It has only ${steps.length} steps.`);

    const replay = await this.hand.replay(version.plan, options, signal);
    let learned: Learned = {};
    if (!partial && tells(replay)) {
      const { looks, ms } = replay;
      learned = learn(routine, { at: new Date().toISOString(), version: version.number, done: !replay.stop, looks, ms, steps: replay.learned });
      this.files.write(routine);
    }
    return { routine, version, replay, learned };
  }

  /** Lets a step go to the element of an action that was done by hand. The next run tries it. */
  mend(name: string, step: number, record: number): { routine: Routine; version: Version } {
    const routine = this.get(name);
    const version = mend(routine, step, this.#record(record));
    this.files.write(routine);
    return { routine, version };
  }

  restore(name: string): { routine: Routine; version: Version } {
    const routine = this.get(name);
    const version = restore(routine);
    this.files.write(routine);
    return { routine, version };
  }

  #record(number: number): ActionRecord {
    const record = this.hand.records.all().find((candidate) => candidate.number === number);
    if (!record) throw new NotRoutine(`There is no action ${number} in this session. See \`history\`.`);
    return record;
  }
}

/** Whether a run says something about the routine, and not only about what the user allows or wants. */
function tells({ stop }: Replay): boolean {
  if (!stop || stop.why === "not_found") return true;
  return stop.why === "action" && !["not_allowed", "irreversible", "cancelled", "password"].includes(stop.record.refusal ?? "");
}
