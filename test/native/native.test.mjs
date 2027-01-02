// The finished tool against real windows. Each action is judged by what the window logged, not by pure-computer's
// report, and a report that says more than the log is a failure. Prints a table with the numbers.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { after, before, describe, test } from "node:test";
import { Hand } from "../../dist/hand/hand.js";
import { HelperProcess } from "../../dist/helper.js";
import { programKey } from "../../dist/safety/programs.js";
import { settingsPath, writePermissions } from "../../dist/safety/settings.js";
import { callTool, TOOLS } from "../../dist/server/tools.js";
import { assertTestDesktop, electron, programs, TestWindow } from "./windows.mjs";

assertTestDesktop();
const REPEATS = Number(process.env.PURE_COMPUTER_REPEATS ?? 2);
const command = join(resolve(import.meta.dirname, "..", ".."), "dist", "helper", "pure-computer-helper.exe");
const allowed = new Map(programs.map((path) => [programKey(path), "act"]));
const table = [];
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

/** What to do, how the window logs it, and which result each kind of window must give. */
const ACTIONS = [
  { name: "press", find: "Press me", step: () => ({ do: "press" }), log: () => /^click/ },
  { name: "set field", find: "Text field", step: (token) => ({ do: "set", value: token }), log: (token) => new RegExp(`^field\\|${token}$`) },
  {
    name: "set text area",
    only: "electron",
    find: "Text area",
    step: (token) => ({ do: "set", value: token }),
    log: (token) => new RegExp(`^area\\|${token}$`),
  },
  {
    name: "set rich text",
    find: "Rich box",
    step: (token) => ({ do: "set", value: token }),
    log: (token) => new RegExp(`^rich\\|${token}`),
    works: ["winforms"],
  },
  { name: "set empty rich", only: "electron", find: "Empty box", step: (token) => ({ do: "set", value: token }), log: () => /^never/, works: [] },
  { name: "check", find: "Check me", step: () => ({ do: "check" }), log: () => /^check\|true/i },
  {
    name: "select from combo",
    find: "Pick one",
    step: () => ({ do: "select", value: "Beta" }),
    log: () => /^pick\|Beta/,
    works: ["winforms", "wpf"],
  },
  {
    name: "select from a list",
    only: "winforms",
    find: "Row 3",
    step: () => ({ do: "select" }),
    log: () => /^row\|Row 3$/,
  },
  { name: "select a tab", only: "winforms", find: "Two", step: () => ({ do: "select" }), log: () => /^tab\|Two$/ },
  { name: "menu entry", only: "winforms", find: "Wrap lines", step: () => ({ do: "press" }), log: () => /^menu\|wrap$/ },
  { name: "menu in a menu", only: "winforms", find: "Count", step: () => ({ do: "press" }), log: () => /^menu\|count$/ },
  { name: "scroll", find: "Scroll area", step: () => ({ do: "scroll", value: "down" }), log: () => /^scroll\|[1-9]/ },
  {
    name: "key Enter",
    find: "Rich box",
    step: () => ({ do: "key", value: "Enter", irreversible: true }),
    log: () => /^key\|(Enter|Return)/,
    works: ["winforms"],
  },
];

const kinds = ["winforms", "wpf", ...(electron ? ["electron"] : [])].filter(
  (kind) => !process.env.PURE_COMPUTER_KIND || kind === process.env.PURE_COMPUTER_KIND,
);
describe("on real windows", { concurrency: kinds.length }, () => {
  for (const kind of kinds) {
    describe(kind, { concurrency: 1 }, () => {
      let window;
      let cover;
      let hand;
      let helper;
      let ref;
      const find = async (name) => {
        const { view } = await hand.look(ref, { find: name });
        const line = view.lines.find((candidate) => candidate.includes(`"${name}"`) && /^e\d+ /.test(candidate));
        assert.ok(line, `no line for ${name}: ${view.lines.join(" / ")}`);
        return line.split(" ")[0];
      };

      before(async () => {
        window = new TestWindow(kind, kinds.indexOf(kind));
        assert.ok(await window.logged(/^ready/, 0, 15_000), "the window opened");
        cover = new TestWindow("cover", kinds.indexOf(kind));
        helper = new HelperProcess({ command });
        hand = new Hand({ helper, permissions: () => allowed, settle: 300 });
        for (let i = 0; i < 100 && !ref; i++) ref = (await hand.windows()).find(({ info }) => info.pid === window.child.pid)?.ref;
        assert.ok(ref, "the window is in the list");
        // An Electron window describes itself only after it was in sight once; the test for that is below.
        for (let i = 0; i < 100 && (await hand.look(ref)).undescribed; i++);
        cover.place("bottom");
      });
      after(async () => {
        hand?.close();
        await Promise.all([window?.close(), cover?.close()]);
      });

      for (const state of ["covered", "minimised"]) {
        test(state, async () => {
          window.place(state === "minimised" ? "min" : "bottom");
          await new Promise((done) => setTimeout(done, 300));
          const listed = (await hand.windows()).find((entry) => entry.ref === ref);
          assert.deepEqual([listed.info.minimised, listed.info.hidden], [state === "minimised", true]);
          const reads = [];
          for (let i = 0; i < REPEATS; i++) {
            const start = performance.now();
            await hand.look(ref);
            reads.push(performance.now() - start);
          }
          table.push([kind, state, "look", `${REPEATS}/${REPEATS}`, "", Math.round(median(reads))]);
          const picture = await hand.look(ref, { picture: true });
          table.push([kind, state, "picture", picture.picture ? "given" : "refused", picture.noPicture ?? "", ""]);
          if (state === "minimised") assert.equal(picture.picture, undefined);

          for (const action of ACTIONS) {
            if (action.only && action.only !== kind) continue;
            const count = { confirmed: 0, not_confirmed: 0, refused: 0, logged: 0, false: 0 };
            const times = [];
            let note = "";
            if (kind === "electron" && action.find === "Rich box") {
              const { view } = await hand.look(ref, { find: "Rich box" });
              assert.match(view.lines[0], /^e\d+ field "Rich box" .*rich text: not in the background/);
              if (action.name === "set rich text") table.push([kind, state, action.name, "", "not offered", "", "rich text: not in the background"]);
              continue;
            }
            const element = await find(action.find);
            for (let i = 0; i < REPEATS; i++) {
              assert.ok(await window.order("reset"), "the window answers");
              const token = `t${state[0]}${i}x`;
              const from = window.log().length;
              const [record] = await hand.act([{ element, ...action.step(token) }]);
              let logged = await window.logged(action.log(token), from, record.outcome === "refused" ? 30 : 250);
              // A page that is out of sight holds back its scroll events, so it is asked for its state.
              if (!logged && kind === "electron" && (await window.order("query"))) logged = await window.logged(action.log(token), from, 30);
              count[record.outcome]++;
              if (logged) count.logged++;
              if (record.outcome === "confirmed" && !logged) count.false++;
              if (record.outcome === "refused" && logged) count.false++;
              if (record.outcome !== "confirmed") note = record.note ?? "";
              times.push(record.ms);
            }
            const result = ["confirmed", "not_confirmed", "refused"]
              .filter((outcome) => count[outcome])
              .map((outcome) => `${outcome} ${count[outcome]}`);
            table.push([kind, state, action.name, `${count.logged}/${REPEATS}`, result.join(", "), median(times), note]);
            assert.equal(count.false, 0, `${action.name}: the report says something else than the window`);
            const works = !action.works || action.works.includes(kind);
            // In a minimised page the first change cannot be seen, so a second one is refused: it could undo the first.
            const blind = kind === "electron" && state === "minimised" && action.name === "check";
            if (blind) assert.equal(count.refused, REPEATS - 1);
            assert.equal(count.logged, blind ? 1 : works ? REPEATS : 0, `${action.name}: ${JSON.stringify(count)} ${note}`);
          }
        });
      }

      test("never reads or fills a password field", async () => {
        window.place("bottom");
        const from = window.log().length;
        const answer = await callTool(TOOLS, { hand }, "computer_look", { window: ref, all: true });
        assert.match(answer.text, /field "Password" \(password, never read or filled\)/);
        assert.doesNotMatch(answer.text, /hunter2/);
        const { records } = hand;
        const tree = await hand.look(ref, { find: "Password" });
        assert.doesNotMatch(tree.view.lines.join(), /^e\d/m);
        assert.equal(await window.logged(/^secret/, from, 50), false);
        assert.ok(records.all().every((record) => record.element?.name !== "Password"));
      });

      test("the helper refuses by itself, whatever it is asked", async () => {
        const from = window.log().length;
        const info = (await hand.windows()).find((entry) => entry.ref === ref).info;
        const key = { id: info.id, pid: info.pid, started: info.started };
        const { nodes } = await helper.request("tree", { window: key });
        const refused = async (name, step) => {
          const node = nodes.find((candidate) => candidate.name === name);
          const request = { window: key, node: node.n, expect: { role: node.role, name }, settle: 100, ...step };
          return helper.request("act", request).then(
            () => "done",
            (error) => (error.sent ? "sent" : error.code),
          );
        };
        assert.equal(await refused("Password", { do: "set", value: "x" }), "password");
        assert.equal(await refused("Pick one", { do: "press" }), "dropdown");
        assert.equal(await refused("Pick one", { do: "expand" }), "dropdown");
        assert.equal(await refused("Press me", { do: "press", expect: { role: "button", name: "Something else" } }), "changed");
        assert.equal(await refused("Press me", { do: "press", window: { ...key, started: "0" } }), "gone");
        if (kind === "electron") assert.equal(await refused("Rich box", { do: "set", value: "x" }), "unavailable");
        if (kind === "winforms") assert.equal(await refused("Cannot press", { do: "press" }), "disabled");
        assert.equal(await window.logged(/^(secret|click|rich|pick)/, from, 60), false);
      });

      if (kind === "electron") {
        test("a window that has not described its content yet is said to be undescribed", async () => {
          const other = new TestWindow(kind, kinds.indexOf(kind), true); // Further to the right a small screen ends.
          try {
            await other.logged(/^ready/, 0, 15_000);
            const entry = (await hand.windows()).find(({ info }) => info.pid === other.child.pid);
            assert.equal((await hand.look(entry.ref)).undescribed, true);
            await other.order("load");
            let look;
            for (let i = 0; i < 20 && look?.undescribed !== false; i++) look = await hand.look(entry.ref);
            assert.equal(look.undescribed, false);
          } finally {
            await other.close();
          }
        });

        test("says so when an empty rich box took the text without telling the page", async () => {
          await window.order("reset");
          const [record] = await hand.act([{ do: "set", element: await find("Empty box"), value: "again" }]);
          assert.match(record.note, /not (told|learn)/);
        });
      }

      if (kind === "winforms") {
        test("works as an MCP client starts it", async () => {
          const home = mkdtempSync(join(tmpdir(), "pure-computer-home-"));
          const env = { ...process.env, PURE_COMPUTER_HOME: home };
          const server = spawn(process.execPath, [join(command, "..", "..", "main.js"), "mcp"], {
            env,
            stdio: ["pipe", "pipe", "inherit"],
            windowsHide: true,
          });
          const lines = createInterface({ input: server.stdout })[Symbol.asyncIterator]();
          const call = async (method, params) => {
            server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method, params })}\n`);
            return JSON.parse((await lines.next()).value).result;
          };
          const tool = async (name, args) => (await call("tools/call", { name, arguments: args })).content[0].text;
          assert.equal((await call("initialize", { protocolVersion: "2025-06-18" })).serverInfo.name, "pure-computer");
          assert.match(await tool("computer_windows", {}), /targets\.exe": not allowed yet/);
          writePermissions(settingsPath(env), allowed);
          const listed = /^(w\d+) "targets.exe" "pure-computer-test winforms": act/m.exec(await tool("computer_windows", {}));
          const field = /^(e\d+) field "Text field"/m.exec(await tool("computer_look", { window: listed[1] }));
          const from = window.log().length;
          assert.match(await tool("computer_act", { steps: [{ do: "set", element: field[1], value: "over mcp" }] }), /confirmed, read back/);
          assert.ok(await window.logged(/^field\|over mcp$/, from));
          const ended = new Promise((done) => server.once("exit", done));
          server.stdin.end();
          assert.equal(await ended, 0);
          rmSync(home, { recursive: true });
        });

        test("refuses what is disabled or may be irreversible, and follows a dialog", async () => {
          const [dead] = await hand.act([{ do: "press", element: await find("Cannot press") }]);
          assert.equal(dead?.refusal, "disabled");
          const from = window.log().length;
          const remove = await find("Delete all");
          const [refused] = await hand.act([{ do: "press", element: remove }]);
          assert.equal(refused.refusal, "irreversible");
          assert.equal(await window.logged(/^deleted/, from, 60), false);
          const [done] = await hand.act([{ do: "press", element: remove, irreversible: true }]);
          assert.ok(await window.logged(/^deleted/, from));
          assert.equal(done.outcome, "not_confirmed"); // Nothing shows in the window, and the report says so.

          assert.equal(window.active(), false); // From here on the program itself activates its dialog, and then its window.
          const [opened] = await hand.act([{ do: "press", element: await find("Open dialog") }]);
          assert.equal(opened.outcome, "confirmed");
          assert.equal(opened.effects.opened[0]?.title, "Really remove it?");
          table.push([kind, "covered", "press that opens a dialog", "1/1", "confirmed 1", opened.ms]);
          const dialog = opened.effects.opened[0].ref;
          const ok = (await hand.look(dialog, { find: "OK" })).view.lines[0].split(" ")[0];
          const [answer] = await hand.act([{ do: "press", element: ok }]);
          assert.equal(answer.refusal, "irreversible");
          const [closed] = await hand.act([{ do: "press", element: ok, irreversible: true }]);
          assert.equal(closed.outcome, "confirmed");
          assert.equal(closed.effects.closed[0]?.title, "Really remove it?");
          assert.ok(await window.logged(/^dialog\|OK/, from));
        });
      }

      test("nothing above has activated the window, and the check for that works", () => {
        assert.doesNotMatch(window.log(), /\|dropdown\|/);
        if (kind !== "winforms") assert.equal(window.active(), false);
        window.place("active");
        assert.equal(window.active(), true);
      });
    });
  }
});

after(() => {
  const rows = [["window", "state", "action", "in the log", "report", "ms", "note"], ...table].map((row) =>
    Array.from({ length: 7 }, (_, i) => String(row[i] ?? "")),
  );
  const widths = rows[0].map((_, i) => (i === 6 ? 0 : Math.max(...rows.map((row) => row[i].length))));
  console.log(
    rows
      .map((row) =>
        row
          .map((cell, i) => cell.padEnd(widths[i]))
          .join("  ")
          .trimEnd(),
      )
      .join("\n"),
  );
});
