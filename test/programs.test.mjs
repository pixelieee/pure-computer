// What may be touched: the user's list, and the limits that no list lifts.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { runCli } from "../dist/cli.js";
import { judge, programKey } from "../dist/safety/programs.js";
import { readPermissions, settingsPath, writePermissions } from "../dist/safety/settings.js";
import { desk, NOTES, node, win } from "./fixtures/fake.mjs";

const folder = mkdtempSync(join(tmpdir(), "pure-computer-unit-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const all = (window, level = "act") => judge(window, new Map([[programKey(window.program), level]]));

test("nothing is allowed until the user allowed that path; the title does not count", () => {
  assert.equal(judge(win(), new Map()).level, "none");
  assert.equal(judge(win({ title: "notes.exe" }), new Map([["c:\\other\\notes.exe", "act"]])).level, "none");
  assert.equal(all(win({ program: NOTES.toUpperCase() })).level, "act");
  assert.equal(all(win(), "look").level, "look");
  assert.equal(all(win(), "never").level, "never");
});

test("no list lifts the fixed limits", () => {
  const never = [
    { program: "C:\\Windows\\System32\\cmd.exe" },
    { program: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" },
    { program: "C:\\Program Files\\WindowsApps\\Microsoft.WindowsTerminal_1\\WindowsTerminal.exe" },
    { program: "C:\\x\\harmless.exe", originalName: "Cmd.Exe" },
    { program: "C:\\x\\python.exe", kind: "terminal" },
    { program: "C:\\x\\KeePassXC.exe" },
    { program: "C:\\x\\1Password.exe" },
    { program: "C:\\Windows\\System32\\consent.exe" },
    { program: "C:\\x\\any.exe", kind: "credentials" },
    { program: "C:\\x\\Pure Studio.exe" },
    { program: "D:\\code\\pure-studio\\node_modules\\electron\\dist\\electron.exe" },
    { program: "C:\\x\\claude.exe" },
    { program: "C:\\x\\Codex.exe" },
    { program: "C:\\x\\any.exe", elevated: true },
    { program: "" },
    { title: "pure-computer-programs.json - Notepad" },
  ];
  for (const over of never) assert.equal(all(win({ originalName: "", ...over })).level, "never", JSON.stringify(over));
});

test("some programs are open only in part, whatever the user's list says", () => {
  const of = (name, level, originalName = "") => all(win({ program: `C:\\x\\${name}.exe`, originalName }), level);
  for (const name of ["chrome", "terminal64", "TradingView", "Ledger Live", "xiadan"]) assert.equal(of(name).level, "look", name);
  assert.equal(of("renamed", "act", "msedge.exe").level, "look");
  for (const name of ["Code", "Code - Insiders", "VSCodium", "idea64", "devenv"]) assert.equal(of(name).level, "click", name);
  assert.equal(of("Code", "look").level, "look");
  assert.equal(of("Code", "never").level, "never");
});

test("File Explorer and the settings of Windows carry a warning, also before the user has decided", () => {
  const files = { program: "C:\\Windows\\explorer.exe" };
  assert.match(judge(win(files), new Map()).warning, /delete all your files/);
  assert.equal(all(win(files)).level, "act");
  assert.match(all(win({ program: "C:\\Windows\\ImmersiveControlPanel\\SystemSettings.exe" })).warning, /Windows itself/);
  assert.equal(all(win()).warning, undefined);
});

test("in a code editor a click works, but typing and keys do not", async () => {
  const program = "C:\\x\\Code.exe";
  const { act, helper, permissions } = desk(
    [node("button", "Next", { can: ["press"] }), node("field", "Terminal", { value: "", can: ["set", "key"] })],
    { info: { program, originalName: "" } },
  );
  permissions.set(programKey(program), "act");
  for (const step of [
    { do: "set", value: "dir" },
    { do: "key", value: "Up" },
  ]) {
    const record = await act("Terminal", step);
    assert.deepEqual([record.refusal, /its terminal runs/.test(record.note)], ["not_allowed", true]);
  }
  assert.equal(helper.sent.length, 0);
  await act("Next", { do: "press" });
  assert.equal(helper.sent.length, 1);
});

test("a window that shows pure-computer's settings is closed to agents, and they cannot be named in a field", async () => {
  const { hand, act, helper } = desk([node("field", "File name", { value: "", can: ["set"] })]);
  const record = await act("File name", { do: "set", value: "C:\\Users\\me\\.pure-computer\\pure-computer-programs.json" });
  assert.equal(record.refusal, "not_allowed");
  helper.trees.a1.push(node("tab", "pure-computer-programs.json"));
  await assert.rejects(hand.look("w1"), /own settings/);
  assert.equal(helper.sent.length, 0);
});

test("looking is refused without permission, acting when only looking is allowed; a change counts at once", async () => {
  const { hand, act, permissions, helper } = desk([node("button", "Next", { can: ["press"] })], { level: "look" });
  assert.equal((await act("Next", { do: "press" })).refusal, "not_allowed");
  permissions.clear();
  await assert.rejects(hand.look("w1"), /has not allowed/);
  assert.equal(helper.sent.length, 0);
});

test("the list survives writing and reading; a broken file allows nothing", () => {
  const file = settingsPath({ PURE_COMPUTER_HOME: join(folder, "home") });
  assert.equal(readPermissions(file).size, 0);
  writePermissions(file, new Map([[programKey(NOTES), "look"]]));
  assert.deepEqual([...readPermissions(file)], [[NOTES.toLowerCase(), "look"]]);
  for (const text of ["{", "[]", '{"programs":{"c:\\\\a.exe":"everything"}}', '{"programs":[]}']) {
    writeFileSync(file, text);
    assert.throws(() => readPermissions(file), /nothing is allowed/);
  }
});

test("only a person at a terminal can allow a program", { skip: process.platform !== "win32" && "paths of Windows" }, async () => {
  const file = join(folder, "cli.json");
  const program = join(folder, "Notes.exe");
  const shell = join(folder, "cmd.exe");
  for (const path of [program, shell]) writeFileSync(path, "");
  const run = async (args, answer) => {
    const printed = [];
    const code = await runCli(args, { file, print: (text) => printed.push(text), ask: answer === undefined ? undefined : async () => answer });
    return [code, printed.join("\n")];
  };
  assert.match((await run(["allow", program]))[1], /Only a person at a terminal/);
  assert.equal((await run(["allow", program], "no"))[0], 1);
  assert.match((await run(["allow", shell], "yes"))[1], /cannot be allowed: a terminal/);
  assert.match((await run(["allow", "Notes.exe"], "yes"))[1], /full path/);
  assert.equal(readPermissions(file).size, 0);
  assert.equal((await run(["allow", program, "--look"], "yes"))[0], 0);
  assert.deepEqual([...readPermissions(file).values()], ["look"]);
  assert.equal((await run(["deny", program]))[0], 0);
  assert.deepEqual([...readPermissions(file).values()], ["never"]);
  assert.equal((await run(["forget", program]))[0], 0);
  assert.match((await run(["list"]))[1], /No program/);
});
