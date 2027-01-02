// Starts the native helper and speaks to it. Every request is written once and has a time limit. A helper that does
// not answer in time is ended, because it hangs in a program; the next request starts a new one.
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { type Helper, type HelperCode, HelperError, type Op, PROTOCOL, type Requests } from "./hand/protocol.js";

interface Waiting {
  resolve(result: unknown): void;
  reject(error: HelperError): void;
  sent: boolean;
  timer: NodeJS.Timeout;
}

interface Answer {
  id?: number;
  event?: string;
  ok?: boolean;
  result?: unknown;
  error?: { code: HelperCode; message: string; sent: boolean };
}

export interface HelperOptions {
  command: string;
  args?: string[];
  /** Time limit of a request in ms. */
  timeout?: number;
}

/** The helper of this system; its process starts when it is first needed. `command` is where it is, if not beside this file. */
export function startHelper(command: string = join(import.meta.dirname, "helper", "pure-computer-helper.exe")): HelperProcess {
  if (process.platform !== "win32") throw new Error("pure-computer works on Windows only for now.");
  if (!existsSync(command)) throw new Error(`The native helper is not at ${command}. Run \`npm run build\` in pure-computer's folder.`);
  return new HelperProcess({ command });
}

/** A helper process, started when it is first needed. */
export class HelperProcess implements Helper {
  generation = 0;
  #child: ChildProcess | undefined;
  readonly #waiting = new Map<number, Waiting>();
  #lastId = 0;
  constructor(readonly options: HelperOptions) {}

  async request<K extends Op>(op: K, input: Requests[K]["in"]): Promise<Requests[K]["out"]> {
    if (!this.#child) {
      this.#start();
      const hello = (await this.#send("hello", {})) as Requests["hello"]["out"];
      if (hello.protocol !== PROTOCOL) {
        this.close();
        throw new HelperError("internal", "The helper is from another version of pure-computer. Run `npm run build`.", false);
      }
    }
    return (await this.#send(op, input)) as Requests[K]["out"];
  }

  stop(): void {
    this.#child?.stdin?.write(`${JSON.stringify({ op: "stop", id: this.#lastId })}\n`);
  }

  close(): void {
    this.#drop(this.#child, "lost", "The helper was closed.");
  }

  #start(): void {
    const child = spawn(this.options.command, this.options.args ?? [], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
    this.#child = child;
    this.generation++;
    child.on("error", () => this.#drop(child, "lost", "The helper could not be started. Run `npm run build`."));
    child.on("exit", () => this.#drop(child, "lost", "The helper ended unexpectedly."));
    child.stdin?.on("error", () => {}); // The exit event reports it.
    createInterface({ input: child.stdout! }).on("line", (line) => this.#receive(child, line));
  }

  #send(op: Op, input: object): Promise<unknown> {
    const id = ++this.#lastId;
    const child = this.#child;
    return new Promise((resolve, reject) => {
      if (!child?.stdin) return reject(new HelperError("lost", "The helper is not running.", false));
      const limit = this.options.timeout ?? 15_000;
      const timer = setTimeout(() => this.#drop(child, "timeout", `No answer within ${limit / 1000} s.`), limit);
      this.#waiting.set(id, { resolve, reject, sent: false, timer });
      child.stdin.write(`${JSON.stringify({ id, op, ...input })}\n`);
    });
  }

  #receive(child: ChildProcess, line: string): void {
    if (child !== this.#child) return;
    let answer: Answer;
    try {
      answer = JSON.parse(line) as Answer;
    } catch {
      return this.#drop(child, "lost", "The helper gave an answer that cannot be read.");
    }
    const waiting = this.#waiting.get(answer.id ?? -1);
    if (!waiting) return;
    if (answer.event === "sending") {
      waiting.sent = true;
      return;
    }
    this.#waiting.delete(answer.id!);
    clearTimeout(waiting.timer);
    if (answer.ok) waiting.resolve(answer.result);
    else
      waiting.reject(
        new HelperError(answer.error?.code ?? "internal", answer.error?.message ?? "No reason given.", answer.error?.sent ?? waiting.sent),
      );
  }

  /** Ends `child` and fails what waits for it, each with whether its action had gone out. */
  #drop(child: ChildProcess | undefined, code: HelperCode, message: string): void {
    if (!child || child !== this.#child) return;
    this.#child = undefined;
    child.kill();
    for (const waiting of this.#waiting.values()) {
      clearTimeout(waiting.timer);
      waiting.reject(new HelperError(code, message, waiting.sent));
    }
    this.#waiting.clear();
  }
}
