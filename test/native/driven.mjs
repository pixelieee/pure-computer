// Starts a program that comes with Windows on the test desktop, with a session of its own, and finds things in it by the
// lines that an agent would read. Used by everyday.mjs and everyday-routines.mjs.
import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Hand } from "../../dist/hand/hand.js";
import { HelperProcess } from "../../dist/helper.js";
import { programKey } from "../../dist/safety/programs.js";
import { assertTestDesktop } from "./windows.mjs";

assertTestDesktop();
export const dist = resolve(import.meta.dirname, "..", "..", "dist");
export const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
/** A scratch folder with some small files. */
export const folder = mkdtempSync(join(tmpdir(), "pure-computer-everyday-"));
export const file = join(folder, "note1.txt");
export const nap = (ms) => new Promise((done) => setTimeout(done, ms));
for (let i = 0; i < 12; i++) writeFileSync(join(folder, `note${i}.txt`), `file ${i}\n`);

export async function cleanUp() {
  await nap(300);
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

/** Windows sends notepad.exe on to the Store app; a copy of the classic program stays what it is. */
export function notepad() {
  mkdirSync(join(folder, "bin", "en-US"), { recursive: true });
  copyFileSync(join(system, "notepad.exe"), join(folder, "bin", "notepad.exe"));
  copyFileSync(join(system, "en-US", "notepad.exe.mui"), join(folder, "bin", "en-US", "notepad.exe.mui"));
  return [join(folder, "bin", "notepad.exe"), file];
}

export class Driven {
  constructor(path, args) {
    this.path = path;
    this.child = spawn(path, args, { stdio: "ignore", windowsHide: false, cwd: folder });
    this.hand = new Hand({
      helper: new HelperProcess({ command: join(dist, "helper", "pure-computer-helper.exe") }),
      permissions: () => new Map([[programKey(path), "act"]]),
    });
  }
  async close() {
    const ended = new Promise((done) => this.child.once("exit", done));
    this.hand.close();
    if (this.child.exitCode === null && this.child.kill()) await ended;
  }
  async open() {
    for (let i = 0; i < 100 && !this.window; i++) {
      this.window = this.main = (await this.others())[0]?.ref;
      await nap(100);
    }
    if (!this.window) throw new Error("no window opened");
  }
  async others() {
    return (await this.hand.windows()).filter(({ info, ref }) => info.pid === this.child.pid && ref !== this.main);
  }
  async lines() {
    return (await this.hand.look(this.window, { all: true, limit: 3000 })).view.lines.map((line) => line.trim());
  }
  async act({ find, ...step }) {
    const line = (await this.lines()).find((candidate) => find.test(candidate) && /^e\d+ /.test(candidate));
    if (!line) throw new Error(`nothing to act on matches ${find}`);
    return (await this.hand.act([{ element: line.split(" ")[0], ...step }]))[0];
  }
  /** Waits up to a second until a line of the window matches, or until none does when `wanted` is false. */
  async has(pattern, wanted = true) {
    for (let i = 0; i < 10; i++) {
      if ((await this.lines()).some((line) => pattern.test(line)) === wanted) return true;
      await nap(100);
    }
    return false;
  }
  /** In System Information: goes to a list that is longer than the window. */
  async showVariables() {
    await this.act({ do: "expand", find: /treeitem "Software Environment"/ });
    await this.act({ do: "select", find: /treeitem "Environment Variables"/ });
    await this.has(/list "Environment Variables"/);
    await nap(3000);
  }
  async titled(pattern) {
    return pattern.test((await this.hand.look(this.window)).info.title);
  }
  async openDialog() {
    await this.act({ do: "press", find: /menuitem "Open\.\.\."/ });
    this.window = (await this.others())[0].ref;
  }
  async dismiss(title) {
    const dialog = (await this.others()).find(({ info }) => info.title === title);
    if (!dialog) return false;
    this.window = dialog.ref;
    await this.act({ do: "press", find: /button "Cancel"/ });
    this.window = this.main;
    return true;
  }
}
