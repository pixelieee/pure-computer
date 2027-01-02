// The hand in a host: only the host says yes to a risky step, a stop ends everything, and each step can be shown.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHand, createTools } from "../dist/index.js";
import { HelperError } from "../dist/hand/protocol.js";
import { desk, NOTES, node, win } from "./fixtures/fake.mjs";

const send = () => node("button", "Send", { can: ["press"], box: { x: 10, y: 20, width: 100, height: 30 } });
const message = () => [node("field", "To", { value: "ada@example.org", can: ["set"] }), node("document", "Message", { value: "Hello" }), send()];

test("a risky step waits for the host, which sees the program, the step, the receiver and the text", async () => {
  const questions = [];
  const { act, helper } = desk([...message(), node("field", "Key", { password: true })], { ask: async (question) => questions.push(question) > 1 });
  const denied = await act("Send", { do: "press", irreversible: true });
  assert.deepEqual([denied.outcome, denied.refusal, denied.asked.irreversible], ["refused", "denied", undefined]);
  assert.equal(helper.sent.length, 0);
  assert.deepEqual(questions[0], {
    program: NOTES,
    name: "Notes",
    window: "My notes",
    does: 'press button "Send"',
    irreversible: true,
    foreground: false,
    why: 'the word "Send" on the button',
    receiver: "ada@example.org",
    fields: [
      { name: "To", value: "ada@example.org" },
      { name: "Message", value: "Hello" },
    ],
  });
});

test("the receiver is known by the name of its field, in English and Chinese", async () => {
  for (const [name, known] of [
    ["To:", true],
    ["收件人", true],
    ["接收人：", true],
    ["Topic", false],
    ["Total", false],
  ]) {
    let receiver;
    const { act } = desk([node("field", name, { value: "Ada" }), send()], { ask: async (question) => ((receiver = question.receiver), false) });
    await act("Send", { do: "press" });
    assert.equal(receiver, known ? "Ada" : undefined, name);
  }
});

test("a yes counts for what was asked, and not for what the window holds by then", async () => {
  let change;
  const { act, helper } = desk(message(), { ask: async () => (change?.(), true) });
  assert.equal((await act("Send", { do: "press" })).asked.irreversible, true);
  assert.equal(helper.sent.length, 1);
  change = () => {
    helper.trees.a1[1].value = "someone@else.org";
  };
  assert.equal((await act("Send", { do: "press" })).refusal, "stale");
  assert.equal(helper.sent.length, 1);
});

test("a host that fails to answer has not said yes", async () => {
  const { act, helper } = desk(message(), { ask: () => Promise.reject(new Error("no window to ask in")) });
  await assert.rejects(act("Send", { do: "press" }), /no window to ask in/);
  assert.equal(helper.sent.length, 0);
});

test("stop ends a list of steps in the middle, what waits, and every call until resume", async () => {
  const { hand, helper, ref } = desk([node("field", "Title", { value: "", can: ["set"] })]);
  const element = await ref("Title");
  const steps = Array.from({ length: 5 }, (_, i) => ({ do: "set", element, value: `${i}` }));
  helper.onAct = () => {
    if (helper.sent.length === 2) hand.stop();
    return { reached: true };
  };
  const [first, second] = await Promise.all([hand.act(steps), hand.act(steps)]);
  assert.deepEqual([first.length, first[2].refusal, second.length, second[0].refusal], [3, "cancelled", 1, "cancelled"]);
  assert.equal(helper.sent.length, 2);
  assert.ok(helper.stopped >= 1); // The helper is told as well: it may be busy with a step that is not sent yet.
  await assert.rejects(hand.windows(), /stopped/);
  await assert.rejects(hand.open(NOTES), /stopped/);
  hand.resume();
  assert.equal((await hand.act([steps[0]]))[0].outcome, "confirmed");
});

test("a stop answers the question that is open, and what the helper had not sent is refused", async () => {
  const { hand, helper, ref } = desk([send(), node("button", "Next", { can: ["press"] })], { ask: () => new Promise(() => {}) });
  const [risky, next] = [await ref("Send"), await ref("Next")];
  const waiting = hand.act([{ do: "press", element: risky }]);
  setTimeout(() => hand.stop(), 5);
  assert.equal((await waiting)[0].refusal, "cancelled");
  hand.resume();
  helper.onAct = () => {
    throw new HelperError("stopped", "It was stopped.", false);
  };
  assert.equal((await hand.act([{ do: "press", element: next }]))[0].refusal, "cancelled");
});

test("the host hears which window is used, what is done and where", async () => {
  const events = [];
  const { act, hand } = desk([send()], { ask: async () => true, tell: (event) => events.push(event) });
  await act("Send", { do: "press" });
  hand.stop();
  const window = { ref: "w1", title: "My notes", program: NOTES, name: "Notes" };
  assert.deepEqual(events.slice(0, 2), [
    { type: "looked", window },
    { type: "begins", window, does: 'press button "Send"', at: { x: 60, y: 35, width: 400, height: 300 } },
  ]);
  assert.equal(events[2].record, hand.records.all()[0]);
  assert.deepEqual(events.at(-1), { type: "stopped" });
});

test("open gives the windows of an allowed program, and starts it only when there are none", async () => {
  const { hand, helper, permissions } = desk([]);
  const started = [];
  helper.onStart = async (program) => {
    started.push(program);
    setTimeout(() => helper.windows.push(win({ id: "b2" })), 20);
  };
  assert.equal((await hand.open(NOTES)).length, 1);
  assert.equal(started.length, 0);
  helper.windows.pop();
  assert.equal((await hand.open(NOTES))[0].info.id, "b2");
  assert.deepEqual(started, [NOTES]);
  permissions.set("c:\\windows\\system32\\cmd.exe", "act");
  for (const program of ["C:\\Windows\\System32\\cmd.exe", "C:\\Apps\\other.exe"]) await assert.rejects(hand.open(program), /Not allowed/);
  assert.equal(started.length, 1);
});

test("in a host the model's tool has no word for a risky step", async () => {
  const { hand, helper, ref } = desk([send()], { ask: async () => false });
  const element = await ref("Send");
  const tools = createTools(hand, "Open it; the user is asked then.");
  assert.doesNotMatch(JSON.stringify(tools.definitions), /irreversible/);
  const answer = await tools.call("computer_act", { steps: [{ do: "press", element, irreversible: true }] });
  assert.match(answer.text, /Unknown argument "irreversible"/);
  assert.match((await tools.call("computer_act", { steps: [{ do: "press", element }] })).text, /refused \(denied\), nothing was sent/);
  helper.windows.push(win({ id: "b2", program: "C:\\Apps\\mail.exe" }));
  assert.match((await tools.call("computer_windows", {})).text, /Open it; the user is asked then\./);
  assert.equal(await tools.call("computer_routine", { do: "list" }), undefined);
  assert.equal(helper.sent.length, 0);
});

test("a hand of the library starts nothing by itself", { skip: process.platform !== "win32" && "the helper is for Windows" }, () => {
  createHand({ permissions: () => new Map(), ask: async () => false }).close();
  assert.throws(() => createHand({ permissions: () => new Map(), ask: async () => false, helper: "C:\\nowhere\\helper.exe" }), /not at C:/);
});
