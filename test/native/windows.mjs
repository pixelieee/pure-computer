// Starts the test windows, gives them orders and reads what they logged. Used by native.test.mjs and teach.test.mjs.
import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const root = resolve(import.meta.dirname, "..", "..");
const targets = join(root, "dist", "test-native", "targets.exe");
export const electron = process.env.PURE_COMPUTER_ELECTRON;
export const programs = [targets, ...(electron ? [electron] : [])];
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export const ask = (...args) => execFileSync(targets, args, { encoding: "utf8", windowsHide: true }).trim();

/** The mouse and the keyboard of the machine, as a process of its own. They work only on a machine that is thrown away. */
export const handsExe = join(root, "dist", "test-native", "hands.exe");
export const hands = (...args) => execFileSync(handsExe, args.map(String), { encoding: "utf8", windowsHide: true }).trim();

/** A text in the field and a press on the button right after it, as a user in a hurry does it. */
export const hurry = (window, text) =>
  window.kind === "winforms"
    ? promisify(execFile)(
        join(root, "dist", "test-native", "user.exe"),
        [String(window.child.pid), "type", "EDIT:0", text, "then", "click", "Press me"],
        { windowsHide: true },
      )
    : window.order(`user hurry ${text}`);

/** Everything here ends at once when it would run where the user could see it. Gives `hidden`, or `visible` on a machine of the checks. */
export function assertTestDesktop() {
  const place = ask("desktop");
  if (place !== "hidden" && place !== "visible") throw new Error("Run this with `npm run test:native`: it must not run on the user's desktop.");
  return place;
}

export class TestWindow {
  #orders = 0;
  /**
   * `column` keeps the windows of tests that run side by side from covering each other. `empty`, for Electron only: the
   * window has no page until it is ordered to `load` it.
   */
  constructor(kind, column = 0, empty = false) {
    this.kind = kind;
    this.dir = mkdtempSync(join(tmpdir(), "pure-computer-test-"));
    mkdirSync(this.dir, { recursive: true });
    const box = `${20 + column * 480},100,460,640`;
    const [file, args] =
      kind === "electron"
        ? [electron, [join(import.meta.dirname, "electron-app"), `--out=${this.dir}`, `--box=${box}`, ...(empty ? ["--empty"] : [])]]
        : [targets, [kind, this.dir, box]];
    this.child = spawn(file, args, { stdio: "ignore", windowsHide: false });
  }

  log() {
    const file = join(this.dir, `${this.kind}.log`);
    return existsSync(file) ? readFileSync(file, "utf8") : "";
  }

  /** Waits until a line after `from` matches. */
  async logged(pattern, from = 0, ms = 400) {
    for (const end = Date.now() + ms; ; await sleep(5)) {
      const lines = this.log().slice(from).split("\n");
      if (lines.some((line) => pattern.test(line.slice(line.indexOf("|") + 1)))) return true;
      if (Date.now() > end) return false;
    }
  }

  async order(text) {
    const from = this.log().length;
    writeFileSync(join(this.dir, `${this.kind}.cmd`), `${++this.#orders} ${text};`);
    return this.logged(new RegExp(`^ack\\|${this.#orders}$`), from, 4000);
  }

  place(where) {
    ask("place", String(this.child.pid), where);
  }

  /** Whether the window has asked to be the active one since it was started. */
  active() {
    return ask("active", String(this.child.pid)) === "yes";
  }

  async close() {
    const ended = new Promise((done) => this.child.once("exit", done));
    if (this.child.exitCode === null && this.child.kill()) await ended;
    for (let i = 0; i < 20; i++) {
      try {
        return rmSync(this.dir, { recursive: true, force: true });
      } catch {
        await sleep(50);
      }
    }
  }
}
