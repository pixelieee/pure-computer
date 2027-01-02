// Comments on steps: said in a lesson or afterwards, and what a run makes of them.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { lesson } from "../dist/routines/lesson.js";
import { callTool, TOOLS } from "../dist/server/tools.js";
import { desk, NOTES, node } from "./fixtures/fake.mjs";

/** A window with a title, a list whose newest entry is another one each time, and a button. */
function letters() {
  const title = node("field", "Title", { value: "", can: ["set"] });
  const old = node("item", "Day 3", { can: ["select"] });
  const newest = node("item", "Day 9", { can: ["select"] });
  const keep = node("button", "Keep", { can: ["press"] });
  const remove = node("button", "Delete all", { can: ["press"] });
  const book = desk([title, old, newest, keep, remove]);
  book.helper.onAct = ({ node: n, do: verb, value }) => {
    if (verb !== "set") return { reached: true };
    title.value = value;
    book.helper.trees.a1.find((other) => other.n === n).value = value;
    return { reached: true, before: "", after: value };
  };
  const tool = (args) => callTool(TOOLS, book.session, "computer_routine", { name: "letters", ...args });
  const file = () => readFileSync(join(book.folder, "routine-letters.json"), "utf8");
  return { ...book, title, old, newest, keep, tool, file };
}

/** The routine that was shown: a title, the entry of that day, the button. The comments are said after their step. */
async function teach(book, said = {}) {
  const lines = [];
  let hear;
  let end;
  const person = {
    print: (text) => lines.push(text),
    ended: (listener) => {
      hear = listener;
      return new Promise((resolve) => {
        end = resolve;
      });
    },
  };
  const done = lesson(book.session.routines, "letters", NOTES, person, 1);
  const until = async (test) => {
    for (let i = 0; !test(); i++) {
      assert.ok(i < 2000, lines.join("\n"));
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  };
  await until(() => hear);
  for (const [i, act] of [
    () => {
      book.title.value = "Ada";
      book.helper.signals.push({ kind: "text", n: book.title.n });
    },
    () => {
      book.old.selected = true;
      book.helper.signals.push({ kind: "state", n: book.old.n });
    },
    () => book.helper.signals.push({ kind: "press", n: book.keep.n }),
  ].entries()) {
    act();
    await until(() => lines.some((line) => line.startsWith(`${i + 1}. `)));
    for (const comment of said[i + 1] ?? []) {
      const from = lines.length;
      hear(comment);
      await until(() => lines.length > from);
    }
  }
  end(true);
  await done;
  book.helper.sent.length = 0;
  return lines;
}

test("a comment is kept with the step that was done last; a secret is not, and a typed text only by its name", async () => {
  const book = letters();
  const lines = await teach(book, {
    1: ["for Ada only", "in capitals: Ada, not Adam"],
    2: ["my key is sk-abcdefghijklmnop1234", "pay with 4111 1111 1111 1111", "take the newest one"],
  });
  assert.ok(lines.includes('   comment on step 2: "take the newest one"'));
  assert.equal(lines.filter((line) => /! The comment has something that looks like/.test(line)).length, 2);
  assert.match(lines.at(-1), /^1\. set .*\n {3}comment: "in capitals: \{title\}, not Adam"\n2\. .*\n {3}comment: "take the newest one"\n3\. press/m);
  assert.doesNotMatch(book.file(), /Ada\b|sk-|4111/);
});

test("a run leaves the step to the agent and goes on after it, and both parts count as one run", async () => {
  const book = letters();
  await teach(book, { 2: ["take the newest one"] });
  for (let i = 0; i < 3; i++) {
    const stopped = await book.tool({ do: "run", parameters: { title: "Bo" } });
    assert.equal(stopped.isError, true);
    assert.match(
      stopped.text,
      /^2\. select on item "Day 3": Not done, because its comment says how: "take the newest one"\nnext: do this step by hand as the comment says, then run it again with `from: 3`\./m,
    );
    assert.deepEqual(
      book.helper.sent.map(({ expect }) => expect.name),
      ["Title"],
    );
    await book.act("Day 9", { do: "select" });
    const rest = await book.tool({ do: "run", parameters: { title: "Bo" }, from: 3 });
    assert.ok(!rest.isError, rest.text);
    assert.deepEqual(
      book.helper.sent.splice(0).map(({ expect }) => expect.name),
      ["Title", "Day 9", "Keep"],
    );
  }
  const { runs, before } = JSON.parse(book.file());
  assert.deepEqual(
    runs.map(({ done, steps }) => [done, steps.map(({ step }) => step)]),
    Array(3).fill([true, [0, 2]]),
  );
  assert.ok(before.length, "it got better although every run stops once");
});

test("a comment can be changed afterwards, taken away and brought back", async () => {
  const book = letters();
  await teach(book);
  const change = (text) => book.tool({ do: "comment", step: 2, text });
  assert.match((await change("take the newest one for {title}")).text, /step 2: the comment is "take the newest one for \{title\}", it was none/);
  assert.match((await book.tool({ do: "run", parameters: { title: "Bo" } })).text, /says how: "take the newest one for Bo"/);
  assert.match((await change("use 4111 1111 1111 1111")).text, /looks like a card number/);
  assert.match((await change("take the newest one for {title}")).text, /has that comment already/);
  assert.match((await book.tool({ do: "comment", step: 9, text: "x" })).text, /It has the steps 1 to 3/);
  assert.equal((await book.tool({ do: "comment", step: 2 })).isError, true);
  await change("");
  assert.ok(!(await book.tool({ do: "run", parameters: { title: "Bo" } })).isError);
  assert.match((await book.tool({ do: "restore" })).text, /comment: "take the newest one for \{title\}"/);
});

test("what only a step with a comment would enter need not be given", async () => {
  const book = letters();
  await teach(book, { 1: ["write today's date"] });
  assert.match((await book.tool({ do: "run" })).text, /stopped at step 1 of 3/);
  await book.tool({ do: "comment", step: 1, text: "write {title} in capitals" });
  assert.match((await book.tool({ do: "run" })).text, /Say in `parameters` what this is now: title/);
});

test("a step that may not be possible to undo is not asked for before the first one when it has a comment", async () => {
  const book = letters();
  await book.act("Title", { do: "set", value: "Ada" });
  await book.act("Delete all", { do: "press", irreversible: true });
  await book.tool({ do: "save" });
  assert.match((await book.tool({ do: "run" })).text, /Nothing was done in this run/);
  await book.tool({ do: "comment", step: 2, text: "only those of last year" });
  const { text } = await book.tool({ do: "run" });
  assert.match(
    text,
    /says how: "only those of last year"\nnext: do this step by hand as the comment says\. That was the last step\..*ask the user first/,
  );
});
