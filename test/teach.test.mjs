// The lesson: what becomes a step, what is left to the user, what is only said, and what is never kept.
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { runCli } from "../dist/cli.js";
import { lesson } from "../dist/lesson.js";
import { HelperError } from "../dist/protocol.js";
import { ended } from "../dist/terminal.js";
import { desk, NOTES, node, win } from "./fixtures/fake.mjs";

/** A window with one of each control, and a user who is heard by the helper. */
function shown() {
  const parts = {
    title: node("field", "Title", { value: "", can: ["set"] }),
    bold: node("checkbox", "Bold", { checked: "off", can: ["check"] }),
    size: node("combo", "Size", { value: "Small", can: ["select"] }),
    list: node("list", "Notes", { can: ["scroll"] }),
    one: node("item", "One", { depth: 2, selected: true, can: ["select"] }),
    two: node("item", "Two", { depth: 2, can: ["select"] }),
    wrap: node("menuitem", "Wrap lines", { inMenu: true, checked: "on", can: ["press"] }),
    save: node("button", "Save", { can: ["press"] }),
    remove: node("button", "Delete all", { can: ["press"] }),
    secret: node("field", "Password", { password: true, can: [] }),
    page: node("field", "Page", { value: "", richText: true, can: [] }),
  };
  const book = desk(Object.values(parts));
  const heard = (kind, part, change = {}) => {
    Object.assign(parts[part], change);
    book.helper.signals.push({ kind, n: parts[part].n });
  };
  return { ...book, parts, heard };
}

async function begin(book) {
  const teacher = book.hand.teacher(NOTES);
  await teacher.start();
  const steps = async () =>
    (await teacher.poll()).records.map(({ asked, element }) => [asked.do, element.name, asked.value].filter(Boolean).join(" "));
  return { teacher, steps };
}

test("each kind of control becomes the step that does the same", async () => {
  const book = shown();
  const { heard, parts } = book;
  const { teacher, steps } = await begin(book);
  heard("text", "title", { value: "Gro" });
  heard("press", "bold", { checked: "on" });
  assert.deepEqual(await steps(), ["set Title {title}", "check Bold"]);
  heard("text", "size", { value: "Large" });
  assert.deepEqual(await steps(), ["select Size Large"]);
  parts.one.selected = undefined;
  parts.two.selected = true;
  heard("state", "list");
  heard("state", "two");
  assert.deepEqual(await steps(), ["select Two"], "told twice, done once");
  heard("press", "wrap", { checked: undefined });
  heard("press", "save");
  assert.deepEqual(await steps(), ["press Wrap lines", "press Save"]);
  heard("state", "save");
  heard("state", "title");
  assert.deepEqual(await steps(), [], "getting the focus is no step");
  assert.deepEqual(teacher.plan().parameters, ["title"]);
  assert.doesNotMatch(JSON.stringify(teacher.plan()), /Gro/);
});

test("one text is one step, however slowly it is typed and however late it is heard", async () => {
  const book = shown();
  const { teacher, steps } = await begin(book);
  await steps();
  book.parts.title.value = "G"; // The reading of this poll has it already, its signal comes with the next one.
  assert.deepEqual(await steps(), []);
  book.heard("text", "title");
  assert.deepEqual(await steps(), ["set Title {title}"]);
  book.heard("text", "title", { value: "Gr" });
  assert.deepEqual(await steps(), []);
  book.heard("press", "save");
  book.heard("text", "title", { value: "New" });
  assert.deepEqual(await steps(), ["press Save", "set Title {title-2}"]);
  assert.deepEqual(teacher.plan().parameters, ["title", "title-2"]);
});

test("a text that is heard only after the user went on is a step, before what they did next", async () => {
  const book = shown();
  const { steps } = await begin(book);
  const late = (value) => {
    book.parts.title.value = value;
    book.helper.signals.push({ kind: "text", n: book.parts.title.n, away: true });
  };
  late("Ada");
  book.heard("press", "save");
  assert.deepEqual(await steps(), ["set Title {title}", "press Save"]);
  await steps();
  await steps();
  late("Bo");
  assert.deepEqual(await steps(), [], "not known yet who did it");
  book.heard("press", "save");
  assert.deepEqual(await steps(), ["set Title {title-2}", "press Save"]);
});

test("a text that the program changes by itself is no step, and is said once", async () => {
  const book = shown();
  const { teacher } = await begin(book);
  const itself = (value) => {
    book.parts.title.value = value;
    book.helper.signals.push({ kind: "text", n: book.parts.title.n, away: true });
  };
  book.heard("press", "save");
  itself("1");
  const { records, notes } = await teacher.poll();
  assert.deepEqual(
    records.map(({ asked }) => asked.do),
    ["press"],
  );
  assert.match(notes.join(), /^The text of field "Title" changed, and it was not seen by whom/);
  await teacher.poll();
  itself("2");
  book.heard("press", "save");
  const again = await teacher.poll();
  assert.deepEqual([again.records.map(({ asked }) => asked.do), again.notes], [["press"], []]);
});

test("a second text in the same reading is not lost without a word, and a field that is only cleared is no matter", async () => {
  const book = shown();
  const { teacher } = await begin(book);
  const away = () => book.helper.signals.push({ kind: "text", n: book.parts.title.n, away: true });
  away();
  book.heard("press", "save");
  away();
  book.parts.title.value = "";
  book.heard("press", "save");
  assert.deepEqual((await teacher.poll()).notes, []);
  await teacher.poll();
  away();
  book.heard("press", "save");
  away();
  book.parts.title.value = "Bo";
  book.heard("press", "save");
  const { records, notes } = await teacher.poll();
  assert.deepEqual(
    records.map(({ asked }) => asked.do),
    ["set", "press", "press"],
  );
  assert.match(notes.join(), /not seen by whom/);
});

test("a field that is told of without a change is no matter, and is heard when it does change", async () => {
  const book = shown();
  const { teacher, steps } = await begin(book);
  book.parts.title.value = "seed";
  await steps();
  await steps();
  const away = () => book.helper.signals.push({ kind: "text", n: book.parts.title.n, away: true });
  away();
  assert.deepEqual(await teacher.poll(), { records: [], notes: [], opened: [] });
  book.parts.title.value = "Ada"; // At once, before the next poll.
  away();
  book.heard("press", "save");
  assert.deepEqual(await steps(), ["set Title {title}", "press Save"]);
});

test("a program that is too busy to answer is asked again, and nothing is missed", async () => {
  const book = shown();
  const { teacher, steps } = await begin(book);
  const { helper } = book;
  const request = helper.request.bind(helper);
  let busy = 0;
  helper.request = async (op, input) => {
    if (op === "tree" && busy-- > 0) throw new HelperError("busy", "The program did not answer in time.", false);
    return request(op, input);
  };
  busy = 3;
  book.heard("press", "save");
  assert.deepEqual(await steps(), ["press Save"]);
  busy = 4;
  await assert.rejects(teacher.poll(), /did not answer in time/);
});

test("a closed combo that is changed with the keyboard is noticed although nothing is heard", async () => {
  const book = shown();
  book.parts.size.focused = true;
  const { steps } = await begin(book);
  await steps();
  book.parts.size.value = "Large";
  assert.deepEqual(await steps(), ["select Size Large"]);
  assert.deepEqual(await steps(), []);
  assert.deepEqual(await steps(), []);
});

test("a password is a step for the user, and so is what cannot be done in the background", async () => {
  const book = shown();
  const { teacher, steps } = await begin(book);
  book.parts.secret.focused = true; // Some programs say nothing else about it.
  await steps();
  await steps();
  book.heard("text", "secret");
  await steps();
  book.parts.secret.focused = undefined;
  book.heard("press", "save");
  book.heard("text", "page", { value: "Hello there" });
  await steps();
  const plan = teacher.plan();
  assert.deepEqual(
    plan.steps.map((step) => step.why ?? step.do),
    ['fill in the password field "Password"', "press", 'set on field "Page"'],
  );
  assert.doesNotMatch(JSON.stringify(plan), /Hello/);
});

test("a press that may not be possible to undo is marked, so that every run asks", async () => {
  const book = shown();
  const { teacher } = await begin(book);
  book.heard("press", "remove");
  await teacher.poll();
  assert.equal(teacher.plan().steps[0].irreversible, true);
});

test("a window that comes from a button is followed; one that comes from nowhere is said", async () => {
  const book = shown();
  const { helper } = book;
  const { teacher } = await begin(book);
  const open = (id, title) => {
    helper.windows.push(win({ id, title }));
    helper.trees[id] = [node("window", title, { depth: 0 }), node("button", "OK", { can: ["press"] })];
  };
  open("b2", "By a key");
  const first = await teacher.poll();
  assert.match(first.notes[0], /"By a key" opened, and it was not seen how/);
  assert.deepEqual(helper.watched, ["a1", "b2"]);

  book.heard("press", "save");
  await teacher.poll();
  open("c3", "By a button");
  const second = await teacher.poll();
  assert.deepEqual([second.notes, second.opened], [[], ["By a button"]]);
  helper.signals.push({ kind: "press", n: helper.trees.c3[1].n });
  helper.windows.pop(); // Its button closed it before it could be read again.
  assert.equal((await teacher.poll()).records[0].element.name, "OK");
  assert.deepEqual(teacher.plan().windows, ["My notes", "By a button"]);
  helper.signals.push({ kind: "press", n: 0 });
  assert.match((await teacher.poll()).notes[0], /could not be named/);
});

test("only a program that the user allows to act in is watched, and only one of it", async () => {
  for (const level of [null, "look", "never"]) {
    const { hand, helper } = desk([], { level });
    await assert.rejects(hand.teacher(NOTES).start(), /Not allowed in this program/);
    assert.deepEqual(helper.watched, []);
  }
  const { hand, helper, permissions } = desk([]);
  const teacher = hand.teacher(NOTES);
  await teacher.start();
  permissions.clear();
  await assert.rejects(teacher.poll(), /no longer allowed/);
  permissions.set(NOTES.toLowerCase(), "act");
  helper.windows.push(win({ id: "b2", pid: 11 }));
  await assert.rejects(hand.teacher(NOTES).start(), /open more than once/);
  helper.windows = [];
  await assert.rejects(hand.teacher(NOTES).start(), /Start it first/);
});

test("a lesson says that it records, prints each step, and saves only when it is told to", async () => {
  for (const save of [true, false]) {
    const book = shown();
    const lines = [];
    let end;
    const done = lesson(book.session.routines, "note", NOTES, {
      print: (text) => lines.push(text),
      ended: () => new Promise((resolve) => (end = resolve)),
      pause: 1,
    });
    while (!end) await new Promise(setImmediate);
    book.heard("text", "title", { value: "Groceries" }); // Right before the key: it still counts.
    end(save);
    assert.equal(await done, save);
    assert.match(lines[0], /^RECORDING what you do in C:\\Apps/);
    assert.ok(lines.includes('1. set {title} on field "Title"'));
    assert.doesNotMatch(lines.join("\n"), /Groceries/);
    assert.deepEqual(book.session.routines.files.names(), save ? ["note"] : []);
  }
});

test("nobody can start a lesson without a terminal", async () => {
  const printed = [];
  const hand = () => assert.fail("the desktop is not touched");
  assert.equal(await runCli(["teach", "note", NOTES], { print: (text) => printed.push(text), hand }), 1);
  assert.match(printed[0], /Only a person at a terminal/);
});

test("Enter ends a lesson with saving; Esc, Ctrl+C and the end of the terminal without", async () => {
  for (const [keys, save] of [
    ["x\r", undefined],
    ["\r", true],
    ["\u001b", false],
    ["\u001b[A", undefined],
    ["\u0003", false],
    [null, false],
  ]) {
    const input = new PassThrough();
    const raw = [];
    input.setRawMode = (on) => raw.push(on);
    const end = ended(input);
    keys === null ? input.end() : input.write(keys);
    const answer = await Promise.race([end, new Promise((done) => setImmediate(() => setImmediate(done)))]);
    assert.equal(answer, save, JSON.stringify(keys));
    assert.deepEqual(raw, save === undefined ? [true] : [true, false]);
  }
});
