// Pictures: where controls are in them, parts of them, and the live picture beside the work.
import assert from "node:assert/strict";
import { test } from "node:test";
import { desk, node, win } from "./fixtures/fake.mjs";

const box = (x, y, width = 40, height = 20) => ({ x, y, width, height });
/** A window of 400 x 300 whose pictures come in half its size, and parts of it as they are. */
const drawn = (over) => {
  const made = desk(
    [
      node("button", "Save", { can: ["press"], box: box(100, 60) }),
      node("button", "Help", { can: ["press"], box: box(300, 200) }),
      node("text", "Ready", { box: box(110, 90) }),
    ],
    over,
  );
  made.asked = [];
  made.helper.onPicture = (input) => {
    made.asked.push(input);
    const whole = input.part?.width === 400;
    return { data: "cA==", stamp: "s1", width: whole ? 200 : input.part?.width, height: whole ? 150 : input.part?.height };
  };
  return made;
};

test("controls say where they are in the picture, in its own pixels", async () => {
  const { hand, asked } = drawn();
  await hand.windows();
  const look = await hand.look("w1", { picture: true });
  assert.deepEqual(look.picture, { ref: "p1", png: "cA==", width: 200, height: 150 });
  assert.deepEqual(look.view.lines, ['e1 button "Save" @60,35', 'e2 button "Help" @160,105', 'text "Ready"']);
  assert.equal(asked[0].maxSide, 1568);
  assert.doesNotMatch((await hand.look("w1")).view.lines.join(), /@/);
});

test("a part of a picture is as sharp as the window, and lists only what is in it", async () => {
  const { hand, asked } = drawn();
  await hand.windows();
  const { picture } = await hand.look("w1", { picture: true });
  const look = await hand.look("w1", { zoom: { picture: picture.ref, x: 45, y: 25, width: 50, height: 40 } });
  assert.deepEqual(asked[1].part, { x: 90, y: 50, width: 100, height: 80 });
  assert.deepEqual(look.view.lines, ['e1 button "Save" @30,20', 'text "Ready"']);
  assert.equal(look.picture.ref, "p2");
});

test("a part is refused once the window is not as it was in the picture", async () => {
  const { hand, helper } = drawn();
  helper.windows.push(win({ id: "b2", title: "Other" }));
  helper.trees.b2 = [node("window", "Other", { depth: 0 })];
  await hand.windows();
  await hand.look("w1", { picture: true });
  const zoom = (over, window = "w1") => hand.look(window, { zoom: { picture: "p1", x: 0, y: 0, width: 20, height: 20, ...over } });
  await assert.rejects(zoom({ picture: "p9" }), /no picture p9/);
  await assert.rejects(zoom({ x: 190 }), /outside of picture p1, which is 200 x 150/);
  await assert.rejects(zoom({}, "w2"), /shows another window/);
  helper.windows[0].box.x += 10;
  await assert.rejects(zoom({}), /moved or changed its size/);
  helper.windows[0].box.x -= 10;
  assert.ok((await zoom({})).picture);
  helper.windows[0].box.height -= 1;
  await assert.rejects(zoom({}), /moved or changed its size/);
});

test("the live picture does not wait for the steps, tells nothing, and is left out while it stays the same", async () => {
  const events = [];
  const { hand, helper, ref, asked, permissions } = drawn({ tell: ({ type }) => events.push(type) });
  const element = await ref("Save");
  events.length = 0;
  let go;
  helper.onAct = () => new Promise((done) => (go = () => done({})));
  const acting = hand.act([{ do: "press", element }]);
  while (!go) await new Promise((done) => setTimeout(done, 1));
  helper.looks = 0;
  const { width, stamp, jpeg } = await hand.picture("w1");
  assert.deepEqual([width, stamp, jpeg, asked[0].maxSide, asked[0].small], [undefined, "s1", "cA==", 360, true]);
  assert.deepEqual([helper.looks, events], [0, ["begins"]]);
  helper.onPicture = ({ since }) => ({ stamp: "s1", ...(since === "s1" ? {} : { data: "x" }) });
  assert.equal(await hand.picture("w1", { since: stamp }), undefined);
  go();
  await acting;
  hand.stop();
  assert.ok(await hand.picture("w1"), "the user may go on looking after a stop");
  permissions.clear();
  await assert.rejects(hand.picture("w1"), /Not allowed/);
});

test("a window is put in front only through show, also after a stop, and nothing works after close", async () => {
  const { hand, helper } = drawn();
  await hand.windows();
  hand.stop();
  assert.equal(await hand.show("w1"), true);
  assert.deepEqual(helper.shown, ["a1"]);
  hand.close();
  hand.resume();
  await assert.rejects(hand.show("w1"), /closed/);
});
