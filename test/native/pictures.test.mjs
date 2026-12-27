// Pictures of real windows: a control is where the picture says it is, a part is sharp, and the live picture is quiet.
// WPF windows give no picture on a desktop that nobody sees, so they are not here.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { createHand, programKey } from "../../dist/index.js";
import { readPng } from "../fixtures/png.mjs";
import { assertTestDesktop, electron, programs, TestWindow } from "./windows.mjs";

assertTestDesktop();
const allowed = new Map(programs.map((path) => [programKey(path), "act"]));
const GREEN = "20c040";

for (const kind of ["winforms", ...(electron ? ["electron"] : [])]) {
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
      for (let i = 0; i < 40 && picture?.at(...button(look).map((side, axis) => side - axis * 40)) !== GREEN; i++) {
        look = await hand.look(ref, { picture: true });
        picture = readPng(look.picture.png);
      }
      const [x, y] = button(look);
      assert.equal(picture.at(x, y - 40), GREEN);
      assert.notEqual(picture.at(x, y), GREEN);
      if (kind === "winforms") assert.deepEqual([picture.at(x, y - 25), picture.at(x, y - 23) === GREEN], [GREEN, false], "to the pixel");

      const part = await hand.look(ref, { zoom: { picture: look.picture.ref, x: x - 30, y: y - 40, width: 60, height: 50 } });
      const sharp = readPng(part.picture.png);
      assert.deepEqual([sharp.width, sharp.height, button(part)], [60, 50, [30, 40]]);
      for (const [dx, dy] of [
        [0, 0],
        [30, 40],
        [59, 49],
      ])
        assert.equal(sharp.at(dx, dy), picture.at(x - 30 + dx, y - 40 + dy));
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
