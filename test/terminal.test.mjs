// The terminal of a lesson: what is typed is a comment, and with nothing typed a key ends the lesson.
import assert from "node:assert/strict";
import { once } from "node:events";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { setImmediate as turn } from "node:timers/promises";
import { person } from "../dist/server/terminal.js";

/** What the terminal does with these keys. A function among them gets the person. Undefined closes the terminal. */
async function press(...keys) {
  const modes = [];
  const input = Object.assign(new PassThrough(), { setRawMode: (on) => modes.push(on) });
  const output = new PassThrough().setEncoding("utf8");
  let text = "";
  output.on("data", (chunk) => {
    text += chunk;
  });
  const comments = [];
  const someone = person(input, output);
  const ended = someone.ended((comment) => comments.push(comment));
  for (const key of keys) {
    // An Esc alone is told from the keys that begin with one by the time that passes, so its event is awaited.
    const known = key === "\u001b" && once(input, "keypress");
    if (key === undefined) input.end();
    else if (typeof key === "function") key(someone);
    else input.write(key);
    await known;
    await turn();
  }
  const save = await ended;
  someone.close();
  await turn();
  return { save, comments, modes, text };
}

test("with nothing typed, Enter saves; Esc, Ctrl+C and a closed terminal do not", async () => {
  for (const [key, save] of [
    ["\r", true],
    ["\u001b", false],
    ["\u0003", false],
    [undefined, false],
  ]) {
    const pressed = await press("\u001b[A", key);
    assert.deepEqual([pressed.save, pressed.comments, pressed.modes], [save, [], [true, false]]);
  }
});

test("a line that is typed is a comment, in any script and with corrections", async () => {
  const bytes = Buffer.from("打开最新的\r");
  const { save, comments } = await press("take the oldd", "\u007f", " one\r", bytes.subarray(0, 4), bytes.subarray(4), "   \r");
  assert.deepEqual([save, comments], [true, ["take the old one", "打开最新的"]]);
});

test("Esc throws away what is typed first, and the lesson only then", async () => {
  const { save, comments } = await press("take the", "\u001b", "newest\r", "x", "\u001b", "\u001b");
  assert.deepEqual([save, comments], [false, ["newest"]]);
});

test("a step that is printed while something is typed does not break it", async () => {
  const { comments, text } = await press("take", (someone) => someone.print("2. press"), " it\r", "\r");
  assert.deepEqual(comments, ["take it"]);
  assert.match(text, /2\. press\n[^\n]*take/);
});
