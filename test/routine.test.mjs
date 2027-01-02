// Saving what was done, repeating it, stopping where it no longer fits, and getting better with every run.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { callTool, TOOLS } from "../dist/server/tools.js";
import { desk, NOTES, node, win } from "./fixtures/fake.mjs";

/** A made-up address book: a name, a button that adds it to the list, and one that opens a dialog. */
function people(options = {}) {
  const name = node("field", "Name", { id: "17", value: "", can: ["set"] });
  const parts = [
    name,
    node("button", "Add", { can: ["press"] }),
    node("button", "Options...", { can: ["press"] }),
    node("button", "Delete all", { can: ["press"] }),
    node("list", "People", { can: ["scroll"] }),
  ];
  const book = desk(parts, options);
  const { helper, session } = book;
  helper.windows[0].title = "My book - Notes";
  const nodes = () => helper.trees.a1;
  helper.onAct = ({ node: n, do: verb, value }) => {
    const target = Object.values(helper.trees)
      .flat()
      .find((other) => other.n === n);
    if (verb === "set") {
      const before = target.value;
      target.value = value;
      return { reached: true, before, after: value };
    }
    if (verb === "select" || verb === "scroll" || verb === "show") return { reached: true };
    if (target.name === "Add") nodes().push(node("item", nodes().find((other) => other.role === "field").value, { depth: 2, can: ["select"] }));
    if (target.name === "Delete all") helper.trees.a1 = nodes().filter((other) => other.role !== "item");
    if (target.name === "Options...") {
      helper.windows.push({ ...helper.windows[0], id: "b2", title: "Options" });
      helper.trees.b2 = [node("window", "Options", { depth: 0 }), node("button", "OK", { can: ["press"] })];
    }
    if (target.name === "OK") helper.windows.pop();
    return {};
  };
  const tool = async (args) => callTool(TOOLS, session, "computer_routine", args);
  /** The same program after it was started again: other handles, other element numbers. */
  const restart = (change = (parts) => parts) => {
    helper.windows = [win({ pid: 77, started: "900", title: "Another book - Notes" })];
    helper.trees = { a1: change([{ ...helper.trees.a1[0], name: "Another book" }, ...parts].map((part) => ({ ...part, n: part.n + 5000 }))) };
    helper.sent = [];
  };
  return { ...book, tool, restart, name };
}

async function addAda(book) {
  await book.act("Name", { do: "set", value: "Ada" });
  await book.act("Add", { do: "press" });
  await book.act('item "Ada"', { do: "select" });
  return book.tool({ do: "save", name: "add-person", parameters: { who: "Ada" } });
}

test("what was done is saved with parameters and repeated in a program that was started anew", async () => {
  const book = people();
  const saved = await addAda(book);
  assert.match(saved.text, /add-person: 3 steps in "notes.exe", needs who, version 1/);
  assert.match(saved.text, /^1\. set \{who\} on field "Name"$/m);
  assert.match(saved.text, /^3\. select on item \{who\}$/m);
  assert.doesNotMatch(readFileSync(join(book.folder, "routine-add-person.json"), "utf8"), /Ada/);

  book.restart();
  const { text, isError } = await book.tool({ do: "run", name: "add-person", parameters: { who: "Grace" } });
  assert.ok(!isError, text);
  assert.match(text, /^add-person: done, 3 steps/);
  assert.deepEqual(
    book.helper.sent.map(({ do: verb, value, expect }) => [verb, value, expect.name]),
    [
      ["set", "Grace", "Name"],
      ["press", undefined, "Add"],
      ["select", undefined, "Grace"],
    ],
  );
  assert.equal((await book.tool({ do: "list" })).text, 'add-person: 3 steps in "notes.exe", needs who, version 1');
});

test("a run stops at the first step that is not found, or found twice, and does nothing after it", async () => {
  const book = people();
  await addAda(book);
  book.restart((parts) => parts.filter((part) => part.name !== "Add"));
  const gone = await book.tool({ do: "run", name: "add-person", parameters: { who: "Grace" } });
  assert.equal(gone.isError, true);
  assert.match(gone.text, /stopped at step 2 of 3[\s\S]*^2\. press on button "Add": There is no button "Add" in the window\.$/m);
  assert.equal(book.helper.sent.length, 1);

  book.restart((parts) => [...parts, node("button", "Add", { can: ["press"] })]);
  const twice = await book.tool({ do: "run", name: "add-person", parameters: { who: "Grace" } });
  assert.match(twice.text, /2 elements are called button "Add", and none is like the saved one/);
  assert.equal(book.helper.sent.length, 1);
});

test("a run stops at a step that is not confirmed", async () => {
  const book = people();
  await addAda(book);
  book.restart();
  book.helper.onAct = () => ({ before: "", after: "" });
  const { text } = await book.tool({ do: "run", name: "add-person", parameters: { who: "Grace" } });
  assert.match(text, /stopped at step 1 of 3[\s\S]*sent, not confirmed/);
  assert.equal(book.helper.sent.length, 1);
});

test("a routine gives no permission", async () => {
  const book = people();
  await addAda(book);
  const run = () => book.tool({ do: "run", name: "add-person", parameters: { who: "Grace" } });
  book.helper.sent = [];
  for (const level of ["look", "never", undefined]) {
    book.permissions.clear();
    if (level) book.permissions.set(NOTES.toLowerCase(), level);
    assert.match((await run()).text, /Not allowed in this program/);
  }
  book.permissions.set(NOTES.toLowerCase(), "act");
  book.helper.windows[0].elevated = true;
  assert.match((await run()).text, /Not allowed in this program: it runs with administrator rights/);
  assert.equal(book.helper.sent.length, 0);
});

test("what cannot be undone needs the user's word in every run, before anything is done", async () => {
  const book = people();
  await book.act("Name", { do: "set", value: "Ada" });
  await book.act("Add", { do: "press" });
  await book.act("Delete all", { do: "press", irreversible: true });
  await book.tool({ do: "save", name: "wipe" });
  const file = join(book.folder, "routine-wipe.json");
  book.helper.sent = [];
  const refused = await book.tool({ do: "run", name: "wipe" });
  assert.match(refused.text, /stopped at step 3 of 3[\s\S]*Nothing was done in this run[\s\S]*irreversible: \[3\]/);
  assert.equal(book.helper.sent.length, 0);
  assert.ok(!(await book.tool({ do: "run", name: "wipe", irreversible: [3] })).isError);
  assert.equal((await book.tool({ do: "run", name: "wipe" })).isError, true);

  // Somebody who takes the mark out of the file gains nothing: the name of the button is judged again.
  writeFileSync(
    file,
    readFileSync(file, "utf8").replaceAll('"irreversible": true', '"onlyIfNeeded": true').replaceAll('"onlyIfNeeded": true', '"noLookAfter": true'),
  );
  book.helper.sent = [];
  assert.match((await book.tool({ do: "run", name: "wipe" })).text, /stopped at step 3 of 3[\s\S]*refused \(irreversible\)/);
  assert.equal(book.helper.sent.length, 2);
});

test("a password is not saved: the run stops for the user and goes on after them", async () => {
  const book = people();
  const element = await book.ref("Name");
  await book.act("Name", { do: "set", value: "Ada" });
  book.name.password = true;
  const [secret] = await book.hand.act([{ do: "set", element, value: "hunter2" }]);
  assert.equal(secret.refusal, "password");
  book.name.password = false;
  await book.act("Add", { do: "press" });
  await book.tool({ do: "save", name: "sign-in", steps: [1, 2, 3] });
  assert.doesNotMatch(readFileSync(join(book.folder, "routine-sign-in.json"), "utf8"), /hunter2/);
  const stopped = await book.tool({ do: "run", name: "sign-in" });
  assert.match(stopped.text, /^2\. the user: fill in the password field "Name": Only the user/m);
  assert.match(stopped.text, /`from: 3`/);
  assert.match((await book.tool({ do: "run", name: "sign-in", from: 3 })).text, /done, 1 step,[\s\S]*Add": done$/);
});

test("only what was confirmed can be saved, and wrong arguments are said", async () => {
  const book = people();
  assert.match((await book.tool({ do: "save", name: "empty" })).text, /no confirmed action/);
  await addAda(book);
  await book.act("Delete all", { do: "press" });
  const wrong = [
    [{ do: "save", name: "x", steps: [4] }, /Action 4 was not confirmed/],
    [{ do: "save", name: "x", steps: [9] }, /no action 9/],
    [{ do: "save", name: "../x" }, /small letters/],
    [{ do: "save", name: "x", parameters: { who: "Bob" } }, /No step used exactly/],
    [{ do: "run", name: "add-person" }, /Say in `parameters`.*who/],
    [{ do: "run", name: "add-person", parameters: { who: "a", what: "b" } }, /no parameter "what"/],
    [{ do: "run", name: "nope" }, /There are: add-person/],
    [{ do: "run", name: "add-person", steps: [1] }, /Unknown argument "steps"/],
    [{ do: "constructor" }, /`do` must be one of/],
    [{ do: "restore", name: "add-person" }, /no older version/],
  ];
  for (const [args, expected] of wrong) {
    const { text, isError } = await book.tool(args);
    assert.equal(isError, true, JSON.stringify(args));
    assert.match(text, expected);
  }
  writeFileSync(join(book.folder, "routine-broken.json"), '{"format":1}');
  assert.match((await book.tool({ do: "show", name: "broken" })).text, /cannot be understood/);
  assert.equal(readdirSync(book.folder).length, 2);
});

test("a dialog is found again by its title, and another one that comes instead is not answered", async () => {
  const book = people();
  await book.act("Options...", { do: "press" });
  const dialog = (await book.hand.windows()).find(({ info }) => info.id === "b2");
  const ok = (await book.hand.look(dialog.ref)).view.lines[0].split(" ")[0];
  await book.hand.act([{ do: "press", element: ok }]);
  await book.tool({ do: "save", name: "options" });
  book.restart();
  assert.match((await book.tool({ do: "run", name: "options" })).text, /done, 2 steps[\s\S]*opened w\d+ "Options"/);

  const { onAct } = book.helper;
  book.helper.onAct = (request) => {
    const result = onAct(request);
    if (book.helper.windows[1]) book.helper.windows[1].title = "Something went wrong";
    return result;
  };
  const other = await book.tool({ do: "run", name: "options" });
  assert.match(other.text, /stopped at step 2 of 2[\s\S]*No window like "Options" is open. There is "Something went wrong" instead/);
  assert.equal(book.helper.windows.length, 2, "its OK was not pressed");
  book.helper.windows.pop();
  book.helper.onAct = onAct;

  book.helper.windows.push(win({ id: "c3", pid: 77, started: "900", title: "Third book - Notes" }));
  book.helper.trees.c3 = structuredClone(book.helper.trees.a1);
  assert.match((await book.tool({ do: "run", name: "options" })).text, /several windows. Name one in `window`/);
  const ref = (await book.hand.windows())[0].ref;
  assert.ok(!(await book.tool({ do: "run", name: "options", window: ref })).isError);
});

test("after two equal runs a routine looks less, and one run that gets to the end keeps the change", async () => {
  const book = people();
  await addAda(book);
  const run = async (who) => (await book.tool({ do: "run", name: "add-person", parameters: { who } })).text;
  const looks = (text) => Number(/(\d+) looks/.exec(text)[1]);
  const first = await run("B");
  assert.doesNotMatch(first, /next run tries/);
  assert.match(await run("C"), /The next run tries:\n {3}step 1: not looked at the window again/);
  const third = await run("D");
  assert.match(third, /This run confirmed version 2, which is kept/);
  assert.equal(looks(first) - looks(third), 2);
  assert.match((await book.tool({ do: "restore", name: "add-person" })).text, /version 1/);
  await run("E");
  assert.doesNotMatch(await run("F"), /next run tries/); // What was taken back is not learned again.
});

test("a change that a run does not confirm is dropped, and the version before is back", async () => {
  const book = people();
  await addAda(book);
  const run = (who) => book.tool({ do: "run", name: "add-person", parameters: { who } });
  await run("B");
  await run("C");
  const add = book.helper.trees.a1.find((part) => part.name === "Add");
  add.name = "Insert";
  assert.match((await run("D")).text, /did not confirm version 2, so the one before is back/);
  add.name = "Add";
  assert.match((await book.tool({ do: "show", name: "add-person" })).text, /version 1/);

  // The change was not at fault that time, so it gets a second chance, but no third.
  await run("E");
  assert.match((await run("F")).text, /The next run tries:/);
  add.name = "Insert";
  assert.match((await run("G")).text, /did not confirm version 2/);
  add.name = "Add";
  for (const who of ["H", "I", "J"]) assert.doesNotMatch((await run(who)).text, /The next run tries:/);
});

test("an id that is new at every start is forgotten; scrolling that is not needed is left out", async () => {
  const book = people();
  await book.act("Add", { do: "press" });
  await book.act("People", { do: "scroll", value: "down" });
  await book.act("Name", { do: "set", value: "Ada" });
  await book.tool({ do: "save", name: "scrolls" });
  for (const id of ["18", "19"]) {
    book.name.id = id;
    book.restart();
    await book.tool({ do: "run", name: "scrolls" });
  }
  book.restart();
  const { text } = await book.tool({ do: "run", name: "scrolls" });
  assert.match(text, /^2\. scroll "down" on list "People" \(only if needed\): not needed$/m);
  assert.match(text, /step 3: found without its id/);
  assert.deepEqual(
    book.helper.sent.map(({ do: verb }) => verb),
    ["press", "set"],
  );
});

test("a step is mended by doing it once by hand; a name that changes gives way to the id", async () => {
  const book = people();
  await addAda(book);
  book.name.name = "Full name";
  book.restart();
  assert.match((await book.tool({ do: "run", name: "add-person", parameters: { who: "B" } })).text, /`mend`/);
  const record = await book.act("Full name", { do: "set", value: "B" });
  await book.tool({ do: "mend", name: "add-person", step: 1, action: record.number });
  assert.match((await book.tool({ do: "run", name: "add-person", parameters: { who: "B" } })).text, /confirmed version 2/);
  book.name.name = "First and last name";
  book.restart();
  assert.ok(!(await book.tool({ do: "run", name: "add-person", parameters: { who: "C" } })).isError);
  book.name.id = "99";
  book.restart();
  assert.equal((await book.tool({ do: "run", name: "add-person", parameters: { who: "C" } })).isError, true);
});
