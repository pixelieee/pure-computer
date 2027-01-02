// A helper that serves a small made-up desktop from memory, so that the tests need neither Windows nor a window.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { Hand } from "../../dist/hand/hand.js";
import { HelperError } from "../../dist/hand/protocol.js";
import { RoutineFiles } from "../../dist/routines/routine-file.js";
import { Routines } from "../../dist/routines/routines.js";

export const NOTES = "C:\\Apps\\Notes\\notes.exe";

export const win = (over = {}) => ({
  id: "a1",
  pid: 10,
  started: "100",
  program: NOTES,
  originalName: "notes.exe",
  name: "Notes",
  title: "My notes",
  kind: "normal",
  elevated: false,
  minimised: false,
  box: { x: 50, y: 40, width: 400, height: 300 },
  hidden: false,
  pausesWhenHidden: false,
  ...over,
});

let count = 1000;
export const node = (role, name, over = {}) => ({ n: ++count, depth: 1, role, name, can: [], ...over });

export class FakeHelper {
  generation = 1;
  /** Every `act` that arrived, in order. */
  sent = [];
  closed = false;
  stopped = 0;
  /** How often a window was read. */
  looks = 0;
  /** Windows that were put in front. */
  shown = [];
  /** Windows that are listened to, and what will be heard from them. */
  watched = [];
  signals = [];
  constructor(windows, trees) {
    this.windows = windows;
    this.trees = trees;
    /** What an action does. Gives a part of the result, or throws a HelperError. */
    this.onAct = () => ({});
    /** The program comes to rest. */
    this.onCalm = () => new Promise((done) => setTimeout(done, 1));
    this.onPicture = () => ({ data: "cGljdHVyZQ==", width: 10, height: 10, stamp: "1" });
  }

  async request(op, input) {
    const known = () => {
      if (!this.windows.some((info) => info.id === input.window.id)) throw new HelperError("gone", "The window is closed.", false);
    };
    switch (op) {
      case "windows":
        return structuredClone(this.windows);
      case "tree":
        known();
        this.looks++;
        return structuredClone({
          nodes: this.trees[input.window.id],
          cut: false,
          undescribed: this.undescribed === true,
          minimised: this.windows.find((info) => info.id === input.window.id).minimised,
        });
      case "start":
        await this.onStart(input.program);
        return true;
      case "act":
        known();
        this.sent.push(input);
        return { method: "accessibility", reached: false, already: false, unheard: false, cameToFront: false, ms: 1, ...(await this.onAct(input)) };
      case "calm":
        await this.onCalm(input);
        return true;
      case "watch":
        known();
        this.watched.push(input.window.id);
        return true;
      case "taught":
        return { signals: this.signals.splice(0) };
      case "picture":
        known();
        return this.onPicture(input);
      case "show":
        this.shown.push(input.window.id);
        return true;
      default:
        throw new Error(op);
    }
  }

  stop() {
    this.stopped++;
  }

  close() {
    this.closed = true;
  }
}

/** A desktop with one window of a program that may be acted on. `ask`, `lend` and `tell` are what a host would give. */
export function desk(nodes, { info = {}, level = "act", ask, lend, tell } = {}) {
  const helper = new FakeHelper([win(info)], { a1: [node("window", "My notes", { depth: 0 }), ...nodes] });
  const permissions = new Map(level ? [[NOTES.toLowerCase(), level]] : []);
  const hand = new Hand({ helper, permissions: () => permissions, settle: 5, patience: 20, ask, lend, tell });
  const folder = mkdtempSync(join(tmpdir(), "pure-computer-routines-"));
  after(() => rmSync(folder, { recursive: true, force: true }));
  const session = { hand, routines: new Routines(hand, new RoutineFiles(folder)), allow: "Ask the user." };
  /** Looks, and gives the ref of the element with this name. */
  const ref = async (name) => {
    const listed = await hand.windows();
    const { view } = await hand.look(listed[0].ref, { find: name });
    return view.lines[0].split(" ")[0];
  };
  const act = async (name, step) => (await hand.act([{ element: await ref(name), ...step }]))[0];
  return { helper, hand, session, folder, permissions, ref, act };
}
