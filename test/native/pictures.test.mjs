// Pictures of real windows: a control is where the picture says it is, a part is sharp, and the live picture is quiet.
// WPF windows give no picture on a desktop that nobody sees, so they are here only where the desktop is visible.
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { createHand, programKey } from "../../dist/index.js";
import { readPng } from "../fixtures/png.mjs";
import { ask, assertTestDesktop, electron, programs, TestWindow } from "./windows.mjs";

const visible = assertTestDesktop() === "visible";
const allowed = new Map(programs.map((path) => [programKey(path), "act"]));
const GREEN = "20c040";
const helper = join(import.meta.dirname, "..", "..", "dist", "helper", "pure-computer-helper.exe");
/** How much the screen enlarges what the windows of the tests count in their own pixels. */
const scale = Number(ask("scale"));
const px = (own) => Math.round(own * scale);
/** Equal to the eye. Two pictures of a window that is enlarged can differ a little in rounding. */
const alike = (one, other) =>
  [0, 2, 4].every((i) => Math.abs(Number.parseInt(one.slice(i, i + 2), 16) - Number.parseInt(other.slice(i, i + 2), 16)) <= 2);

/** Opens one of the plain windows for a test. */
async function withPlain(kind, use) {
  const window = new TestWindow(kind);
  const hand = createHand({ permissions: () => allowed, ask: async () => false });
  try {
    assert.ok(await window.logged(/^ready\|True/, 0, 15_000));
    await use(hand, (await hand.windows()).find(({ info }) => info.pid === window.child.pid).ref, window);
  } finally {
    hand.close();
    await window.close();
  }
}

for (const kind of ["black", ...(visible ? ["excluded"] : [])])
  test(`a window that ${kind === "black" ? "is all black" : "keeps itself out of pictures"} has none`, () =>
    withPlain(kind, async (hand, ref) => {
      assert.match((await hand.look(ref, { picture: true })).noPicture, /empty picture/);
      await assert.rejects(hand.picture(ref), /empty picture/);
    }));

// Windows we can open all draw themselves when they are asked to, so the system's own picture is asked for directly.
if (visible)
  test("the system's own picture shows what is in the window", () =>
    withPlain("shown", async (_hand, _ref, window) => assert.equal(ask("captured", String(window.child.pid), helper), GREEN)));

for (const kind of ["winforms", ...(visible ? ["wpf"] : []), ...(electron ? ["electron"] : [])]) {
  describe(kind, () => {
    let window;
    let hand;
    let ref;
    before(async () => {
      window = new TestWindow(kind);
      assert.ok(await window.logged(/^ready/, 0, 15_000), "the window opened");
      hand = createHand({ permissions: () => allowed, ask: async () => false });
      while (!ref) ref = (await hand.windows()).find(({ info }) => info.pid === window.child.pid)?.ref;
      while ((await hand.look(ref)).undescribed);
      await window.order(`color ${GREEN}`);
    });
    after(async () => {
      hand.close();
      await window.close();
    });

    /** The middle of the button in the picture that a look gave. The window's coloured strip ends some pixels above it. */
    const button = ({ view }) =>
      /@(\d+),(\d+)/
        .exec(view.lines.find((line) => line.includes('"Press me"')))
        .slice(1)
        .map(Number);

    test("a control is where the picture says", async () => {
      let look;
      let picture;
      for (let i = 0; i < 40 && picture?.at(...button(look).map((side, axis) => side - axis * px(40))) !== GREEN; i++) {
        look = await hand.look(ref, { picture: true });
        picture = readPng(look.picture.png);
      }
      const [x, y] = button(look);
      assert.equal(picture.at(x, y - px(40)), GREEN);
      assert.notEqual(picture.at(x, y), GREEN);
      if (kind === "winforms" && scale === 1)
        assert.deepEqual([picture.at(x, y - 25), picture.at(x, y - 23) === GREEN], [GREEN, false], "to the pixel");

      const part = await hand.look(ref, { zoom: { picture: look.picture.ref, x: x - px(30), y: y - px(40), width: px(60), height: px(50) } });
      const sharp = readPng(part.picture.png);
      assert.deepEqual([sharp.width, sharp.height, button(part)], [px(60), px(50), [px(30), px(40)]]);
      for (const [dx, dy] of [
        [0, 0],
        [px(30), px(40)],
        [px(59), px(49)],
      ])
        assert.ok(alike(sharp.at(dx, dy), picture.at(x - px(30) + dx, y - px(40) + dy)), `${sharp.at(dx, dy)} at ${dx},${dy}`);
    });

    test("a step at a point presses the button that is there", async () => {
      const look = await hand.look(ref, { picture: true });
      const [x, y] = button(look);
      const from = window.log().length;
      const [record] = await hand.act([{ do: "press", element: `${look.picture.ref}@${x},${y}` }]);
      assert.deepEqual([record.outcome, record.element.name], ["confirmed", "Press me"]);
      assert.ok(await window.logged(/^click/, from));
      window.place("away");
      const [moved] = await hand.act([{ do: "press", element: `${look.picture.ref}@${x},${y}` }]);
      assert.deepEqual([moved.refusal, /moved/.test(moved.note)], ["stale", true]);
    });

    test("the live picture is small, and comes again only when something changed", async () => {
      const first = await hand.picture(ref);
      assert.equal(Math.max(first.width, first.height), 360);
      assert.equal(Buffer.from(first.jpeg, "base64").readUInt16BE(0), 0xffd8);
      let { stamp } = first;
      for (let next = first, i = 0; next && i < 20; i++) if ((next = await hand.picture(ref, { since: stamp }))) stamp = next.stamp; // It may still draw.
      assert.equal(await hand.picture(ref, { since: stamp }), undefined);
      await window.order("color c02020");
      let changed;
      for (let i = 0; i < 40 && !changed; i++) changed = await hand.picture(ref, { since: stamp });
      assert.ok(changed && changed.stamp !== stamp);
    });

    test("show brings a minimised window back", async () => {
      window.place("min");
      const minimised = async () => (await hand.windows()).find((listed) => listed.ref === ref).info.minimised;
      assert.equal(await minimised(), true);
      await hand.show(ref);
      for (let i = 0; i < 100 && (await minimised()); i++);
      assert.equal(await minimised(), false);
    });
  });
}
