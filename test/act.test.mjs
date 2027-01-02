// What an action reports, and that nothing is sent when it is refused.
import assert from "node:assert/strict";
import { test } from "node:test";
import { HelperError } from "../dist/hand/protocol.js";
import { desk, node, win } from "./fixtures/fake.mjs";

const field = () => node("field", "Title", { value: "old", can: ["set"] });

test("a value that is read back is confirmed, and what it replaced is kept", async () => {
  const title = field();
  const { act, helper } = desk([title]);
  helper.onAct = ({ value }) => {
    title.value = value;
    return { reached: true, before: "old", after: value };
  };
  const record = await act("Title", { do: "set", value: "new" });
  assert.deepEqual([record.outcome, record.evidence, record.before], ["confirmed", "read_back", "old"]);
  assert.match(record.effects.changes[0], /^~ e\d+ field "Title" = "new"$/);
});

test("a value that is not read back is sent but not confirmed, and is sent once", async () => {
  const { act, helper } = desk([field()]);
  helper.onAct = () => ({ before: "old", after: "old" });
  const record = await act("Title", { do: "set", value: "new" });
  assert.deepEqual([record.outcome, record.evidence], ["not_confirmed", "none"]);
  assert.match(record.note, /now reads "old"/);
  assert.equal(helper.sent.length, 1);
});

test("a press is confirmed only when the window changes after it", async () => {
  const button = node("button", "Next", { can: ["press"] });
  const status = node("text", "Page 1");
  const { act, helper } = desk([button, status]);
  assert.equal((await act("Next", { do: "press" })).outcome, "not_confirmed");
  helper.onAct = () => {
    status.name = "Page 2";
    return {};
  };
  const record = await act("Next", { do: "press" });
  assert.deepEqual([record.outcome, record.evidence, record.effects.changes], ["confirmed", "window_changed", ['~ text "Page 2"']]);
});

test("a window that opens after a press is reported, also when the first one cannot be read then", async () => {
  const { act, helper } = desk([node("button", "Options", { can: ["press"] })]);
  helper.onAct = () => {
    helper.windows.push(win({ id: "b2", title: "Options" }), win({ id: "c3", pid: 99, title: "Someone else" }));
    helper.trees.a1 = undefined;
    const request = helper.request.bind(helper);
    helper.request = async (op, input) => {
      if (op === "tree") throw new HelperError("internal", "busy", false);
      return request(op, input);
    };
    return {};
  };
  const record = await act("Options", { do: "press" });
  assert.equal(record.outcome, "confirmed");
  assert.deepEqual(
    record.effects.opened.map((item) => item.title),
    ["Options"],
  );
});

test("a failure after sending is not confirmed, one before it is refused", async () => {
  const { act, helper } = desk([field()]);
  helper.onAct = () => {
    throw new HelperError("timeout", "No answer within 15 s.", true);
  };
  assert.equal((await act("Title", { do: "set", value: "x" })).outcome, "not_confirmed");
  helper.onAct = () => {
    throw new HelperError("timeout", "No answer within 15 s.", false);
  };
  const record = await act("Title", { do: "set", value: "x" });
  assert.deepEqual([record.outcome, record.refusal], ["refused", "helper"]);
  assert.equal(helper.sent.length, 2);
});

test("a password field gets no ref, is refused, and the text meant for it is not kept", async () => {
  const secret = node("field", "Pin", { can: ["set"] });
  const { hand, helper, ref } = desk([secret]);
  const element = await ref("Pin");
  secret.password = true;
  secret.can = [];
  const [record] = await hand.act([{ do: "set", element, value: "hunter2" }]);
  assert.deepEqual([record.outcome, record.refusal], ["refused", "password"]);
  assert.doesNotMatch(JSON.stringify(hand.records.all()), /hunter2/);
  assert.equal(helper.sent.length, 0);
  const look = await hand.look((await hand.windows())[0].ref);
  assert.match(look.view.lines.join("\n"), /^field "Pin" \(password, never read or filled\)$/m);
});

test("what may be irreversible needs the caller's word", async () => {
  const { act, helper } = desk([node("button", "Delete note", { can: ["press"] })]);
  const refused = await act("Delete note", { do: "press" });
  assert.deepEqual([refused.outcome, refused.refusal], ["refused", "irreversible"]);
  assert.match(refused.note, /"Delete"/);
  assert.equal(helper.sent.length, 0);
  assert.equal((await act("Delete note", { do: "press", irreversible: true })).outcome, "not_confirmed");
  assert.equal(helper.sent.length, 1);
});

test("stale refs: an unknown one, a renamed element, a gone element, a closed window, a new helper", async () => {
  const button = node("button", "Play", { can: ["press"] });
  const { hand, helper, ref } = desk([button]);
  const refusal = async (element) => (await hand.act([{ do: "press", element }]))[0].refusal;
  assert.equal(await refusal("e999"), "stale");
  const element = await ref("Play");
  button.name = "Pause";
  assert.equal(await refusal(element), "stale");
  button.name = "Play";
  helper.generation++;
  assert.equal(await refusal(element), "stale");
  helper.generation--;
  helper.trees.a1.pop();
  assert.equal(await refusal(element), "stale");
  helper.windows = [win({ started: "200" })]; // The same id and pid, used again by the system.
  assert.equal(await refusal(element), "stale");
  assert.equal(helper.sent.length, 0);
});

test("what would open a list or is not offered is refused for want of the foreground", async () => {
  const { act, helper, hand, ref } = desk([
    node("menuitem", "File", { dropdown: true, can: ["show"], offscreen: true }),
    node("field", "Body", { richText: true, can: ["scroll"] }),
  ]);
  assert.equal((await act("File", { do: "expand" })).refusal, "needs_foreground");
  const [body] = await hand.act([{ do: "set", element: await ref("Body"), value: "x" }]);
  assert.match(body.note, /would not learn of it/);
  assert.equal(helper.sent.length, 0);
});

test("out of sight, old readings prove nothing and a box is not changed blindly", async () => {
  const box = node("checkbox", "Agree", { checked: "off", can: ["check"] });
  const { act, helper } = desk([box], { info: { pausesWhenHidden: true, minimised: true, hidden: true } });
  helper.onAct = () => ({ before: "off", after: "off" });
  assert.equal((await act("Agree", { do: "check" })).outcome, "not_confirmed");
  assert.equal((await act("Agree", { do: "check" })).refusal, "state_unknown"); // It may be on by now.
  assert.equal((await act("Agree", { do: "uncheck" })).refusal, "state_unknown");
  assert.equal(helper.sent.length, 1);
  helper.windows = [win({ pausesWhenHidden: true })]; // Back in sight.
  helper.onAct = () => ({ reached: true, before: "off", after: "on" });
  assert.equal((await act("Agree", { do: "check" })).outcome, "confirmed");
});

test("what is so already is confirmed without sending; out of sight it is refused", async () => {
  const item = node("item", "Row 1", { selected: true, can: ["select"] });
  const { act, helper } = desk([item], { info: { pausesWhenHidden: true } });
  helper.onAct = () => ({ reached: true, already: true, method: "none" });
  assert.equal((await act("Row 1", { do: "select" })).evidence, "already_so");
  helper.windows = [win({ pausesWhenHidden: true, hidden: true })];
  assert.equal((await act("Row 1", { do: "select" })).refusal, "state_unknown");
});

test("scrolling an item scrolls the area around it", async () => {
  const area = node("list", "Files", { can: ["scroll"] });
  const { act, helper } = desk([area, node("item", "a.txt", { depth: 2, can: ["select"] })]);
  helper.onAct = () => ({ reached: true });
  assert.equal((await act("a.txt", { do: "scroll", value: "down" })).outcome, "confirmed");
  assert.equal(helper.sent[0].node, area.n);
});

test("steps stop after the first that is not confirmed, and a cancelled call sends nothing", async () => {
  const { hand, helper, ref } = desk([field(), node("button", "Next", { can: ["press"] })]);
  const [title, next] = [await ref("Title"), await ref("Next")];
  const steps = [
    { do: "press", element: next },
    { do: "set", element: title, value: "x" },
  ];
  assert.equal((await hand.act(steps)).length, 1);
  assert.equal(helper.sent.length, 1);
  const [record] = await hand.act(steps, AbortSignal.abort());
  assert.equal(record.refusal, "cancelled");
  assert.equal(helper.sent.length, 1);
  assert.deepEqual(
    hand.records.all().map((entry) => entry.number),
    [1, 2],
  );
});

test("the window is read once the program is at rest, and once for each step of a list", async () => {
  const status = node("text", "Page 1");
  const { hand, helper, ref } = desk([node("button", "Next", { can: ["press"] }), status]);
  const element = await ref("Next");
  let page = 1;
  helper.onCalm = async () => {
    status.name = `Page ${++page}`; // What a press leads to shows only after a while.
  };
  helper.looks = 0;
  const records = await hand.act(Array(3).fill({ do: "press", element }));
  assert.deepEqual(
    records.map(({ effects }) => effects.changes),
    [['~ text "Page 2"'], ['~ text "Page 3"'], ['~ text "Page 4"']],
  );
  assert.equal(helper.looks, 4); // Before the first step, and after each.
});

test("a reading of one window is not taken for another one in a list of steps", async () => {
  const { hand, helper, ref } = desk([node("button", "Next", { can: ["press"] }), node("text", "Ready")]);
  helper.windows.push(win({ id: "b2", title: "Tools" }));
  helper.trees.b2 = [node("window", "Tools", { depth: 0 }), node("button", "Brush", { can: ["press"] })];
  helper.onAct = ({ window }) => {
    helper.trees[window.id].push(node("text", `Line ${helper.sent.length}`));
    return {};
  };
  const next = await ref("Next");
  const brush = (await hand.look("w2", { find: "Brush" })).view.lines[0].split(" ")[0];
  const records = await hand.act([next, brush, next].map((element) => ({ do: "press", element })));
  assert.deepEqual(
    records.map(({ outcome }) => outcome),
    ["confirmed", "confirmed", "confirmed"],
  );
});

test("a program that comes to the front by itself is reported", async () => {
  const { act, helper } = desk([node("button", "Next", { can: ["press"] })]);
  helper.onAct = () => ({ cameToFront: true });
  assert.equal((await act("Next", { do: "press" })).effects.cameToFront, true);
});

test("a change of the title is an effect, and parts that a program only makes anew are not", async () => {
  const status = node("text", "Ready");
  const { act, helper } = desk([node("button", "Save", { can: ["press"] }), status]);
  helper.onAct = () => {
    helper.trees.a1 = helper.trees.a1.map((old) => (old === status ? node("text", "Ready") : old));
    return {};
  };
  assert.equal((await act("Save", { do: "press" })).outcome, "not_confirmed");
  helper.onAct = () => {
    helper.windows[0].title = "saved";
    return {};
  };
  assert.deepEqual((await act("Save", { do: "press" })).effects.changes, ['~ window title "saved"']);
});

test("a dialog that blocks its window is one change, and greyed entries of closed menus are none", async () => {
  const entry = (name, over) => node("menuitem", name, { inMenu: true, can: ["press"], ...over });
  const [undo, wrap] = [entry("Undo"), entry("Wrap")];
  const { act, helper } = desk([node("button", "Options...", { can: ["press"] }), node("text", "Ready"), undo, wrap]);
  helper.onAct = () => {
    for (const each of [helper.trees.a1[0], helper.trees.a1[1], helper.trees.a1[2], undo]) each.disabled = true;
    helper.windows.push(win({ id: "b2", title: "Options" }));
    return {};
  };
  const { effects } = await act("Options...", { do: "press" });
  assert.deepEqual([effects.changes, effects.opened.map(({ title }) => title)], [[], ["Options"]]);
  helper.windows.pop();
  helper.onAct = () => {
    wrap.checked = "on";
    return {};
  };
  assert.match((await act("Wrap", { do: "press" })).effects.changes.join(), /^~ e\d+ menuitem "Wrap" \(on\)$/);
});
