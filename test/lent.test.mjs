// The user's own mouse and keyboard: never without a yes to exactly this step, and never for what cannot be done well.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createTools } from "../dist/index.js";
import { HelperError } from "../dist/hand/protocol.js";
import { desk, node } from "./fixtures/fake.mjs";

const box = { x: 10, y: 20, width: 100, height: 30 };
const rich = (over = {}) => node("document", "Message", { value: "Hello", richText: true, box, ...over });
const real = { do: "set", value: "Good day", foreground: true };

test("a step gets the mouse and the keyboard only after the user's yes, which is asked for each one", async () => {
  const questions = [];
  const { act, helper } = desk([rich()], { ask: async () => assert.fail("asked twice"), lend: async (question) => questions.push(question) !== 2 });
  helper.onAct = () => ({ method: "keyboard", reached: true, before: "Hello", after: "Good day" });
  const record = await act("Message", real);
  assert.deepEqual([record.outcome, record.method, helper.sent[0].foreground], ["confirmed", "keyboard", true]);
  const { does, foreground, irreversible, why } = questions[0];
  assert.deepEqual(
    [does, foreground, irreversible, why],
    ['set "Good day" on document "Message"', true, false, "it cannot be done in the background"],
  );
  assert.equal((await act("Message", real)).refusal, "denied");
  assert.equal(questions.length, 2);
  assert.equal(helper.sent.length, 1);
});

test("one question also tells of what may be impossible to undo", async () => {
  const questions = [];
  const nodes = [node("button", "Send", { can: ["press"], box }), rich()];
  const { act } = desk(nodes, { ask: async () => assert.fail("asked twice"), lend: async (question) => questions.push(question) > 0 });
  await act("Send", { do: "press", foreground: true });
  await act("Message", { do: "key", value: "Ctrl+Enter", foreground: true });
  await act("Message", { do: "key", value: "Shift+End", foreground: true });
  assert.deepEqual(
    questions.map(({ irreversible, why }) => [irreversible, why]),
    [
      [true, 'the word "Send" on the button'],
      [true, "nobody can tell from its name what the key Ctrl+Enter does here"],
      [false, "it cannot be done in the background"],
    ],
  );
});

test("where nobody can lend them, they are not used, and the tool does not offer it", async () => {
  const { act, hand, helper } = desk([rich()], { ask: async () => true });
  assert.equal((await act("Message", real)).refusal, "needs_foreground");
  assert.equal(helper.sent.length, 0);
  const offered = (of) =>
    "foreground" in createTools(of, "").definitions.find(({ name }) => name === "computer_act").inputSchema.properties.steps.items.properties;
  assert.equal(offered(hand), false);
  assert.equal(offered(desk([], { lend: async () => true }).hand), true);
});

test("what cannot be done that way is refused before the user is asked", async () => {
  const nodes = [
    rich(),
    node("document", "Below", { richText: true, box, offscreen: true, can: ["show"] }),
    node("button", "Go", { can: ["press"], box }),
    node("field", "Off", { disabled: true, can: ["set"], box }),
  ];
  const { act, helper } = desk(nodes, { lend: async () => assert.fail("asked") });
  for (const [name, step, refusal] of [
    ["Message", { value: "two\nlines" }, "invalid"],
    ["Message", { value: "x".repeat(501) }, "invalid"],
    ["Below", {}, "invalid"],
    ["Go", {}, "invalid"],
    ["Off", {}, "disabled"],
    ["Message", { do: "scroll", value: "down" }, "invalid"],
    ...["Alt+Tab", "Ctrl+Escape", "Ctrl+Alt+Delete", "Win+R", "Ctrl+", "Shift+Ctrl+A", "F13", "a"].map((value) => [
      "Message",
      { do: "key", value },
      "invalid",
    ]),
  ])
    assert.equal((await act(name, { ...real, ...step })).refusal, refusal, `${name} ${JSON.stringify(step)}`);
  assert.equal(helper.sent.length, 0);
});

test("a touch of the user's ends the step, and says whether something was sent", async () => {
  const { act, helper } = desk([rich()], { lend: async () => true });
  for (const [sent, outcome, refusal] of [
    [false, "refused", "user_active"],
    [true, "not_confirmed", undefined],
  ]) {
    helper.onAct = () => {
      throw new HelperError("interrupted", "The user moved the mouse or typed, so it was stopped at once.", sent);
    };
    const record = await act("Message", real);
    assert.deepEqual([record.outcome, record.refusal], [outcome, refusal]);
    assert.match(record.note, /The user moved the mouse/);
  }
});

test("the agent hears when the former window could not be put back", async () => {
  const { act, helper } = desk([rich()], { lend: async () => true });
  helper.onAct = () => ({ method: "keyboard", reached: true, notGivenBack: true });
  assert.match((await act("Message", real)).note, /did not let the window that was in front before come back/);
});

test("what is read during such a step counts also for a window that was covered: it is in front then", async () => {
  const { act, helper } = desk([rich()], { lend: async () => true, info: { hidden: true, pausesWhenHidden: true } });
  helper.onAct = () => ({ method: "keyboard", reached: true, before: "Good day", after: "Good day" });
  assert.equal((await act("Message", real)).outcome, "confirmed");
});
