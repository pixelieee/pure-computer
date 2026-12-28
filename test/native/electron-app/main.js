// Test window. Logs what the page itself received.
const { app, BrowserWindow, ipcMain } = require("electron");
const { pathToFileURL } = require("url");
const fs = require("fs"),
  path = require("path");
const arg = (n) => (process.argv.find((a) => a.startsWith("--" + n + "=")) || "").split("=")[1];
const dir = arg("out"),
  [x, y, w, h] = arg("box").split(",").map(Number);
const log = path.join(dir, "electron.log"),
  cmd = path.join(dir, "electron.cmd");
app.setPath("userData", path.join(dir, "electron-profile"));
/** Real input for the page, as if it came from a mouse and a keyboard. */
async function user(win, id, text) {
  win.focus();
  const at = await win.webContents.executeJavaScript(
    `(() => { const r = document.getElementById("${id}").getBoundingClientRect(); return { x: Math.round(r.x + 8), y: Math.round(r.y + 8) }; })()`,
  );
  // Three clicks select what is in a field. A command to select would not wait in line with the letters.
  for (const clickCount of text ? [1, 2, 3] : [1])
    for (const type of ["mouseDown", "mouseUp"]) win.webContents.sendInputEvent({ type, ...at, button: "left", clickCount });
  for (const keyCode of text) win.webContents.sendInputEvent({ type: "char", keyCode });
}
/** What a host does with the library when its user wants to see a window. */
async function show(pid) {
  const { createHand, programKey } = await import(pathToFileURL(path.join(__dirname, "../../../dist/index.js")).href);
  const allowed = new Map();
  const hand = createHand({ permissions: () => allowed, ask: async () => false });
  const { ref, info } = (await hand.windows()).find((listed) => listed.info.pid === pid);
  allowed.set(programKey(info.program), "look");
  write("shown", await hand.show(ref));
  hand.close();
}
const write = (n, d) => fs.appendFileSync(log, Date.now() + "|" + n + "|" + String(d).replace(/[\r\n|]+/g, "~") + "\n");
ipcMain.on("log", (_e, n, d) => write(n, d));
const empty = process.argv.includes("--empty");
app.whenReady().then(() => {
  const win = new BrowserWindow({
    x,
    y,
    width: w,
    height: h,
    show: false,
    title: "pure-computer-test electron",
    skipTaskbar: true,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js") },
  });
  win.on("focus", () => write("winfocus", 1));
  win.on("blur", () => write("winblur", 1));
  const load = () => win.loadFile(path.join(__dirname, "index.html"));
  const ready = () => {
    win.showInactive();
    write("ready", process.pid);
  };
  if (empty) ready();
  else {
    load();
    win.once("ready-to-show", ready);
  }
  let last = "";
  setInterval(() => {
    let c;
    try {
      c = fs.readFileSync(cmd, "utf8");
    } catch {
      return;
    }
    if (c === last || !c.endsWith(";")) return;
    last = c;
    const [n, who, id, text = ""] = c.slice(0, -1).split(" ");
    if (who === "show") return void show(Number(id)).then(() => write("ack", n), (error) => write("shown", error.message));
    if (who === "user" && id === "hurry") return void Promise.all([user(win, "field", text), user(win, "btn", "")]).then(() => write("ack", n));
    if (who === "user") return void user(win, id, text).then(() => write("ack", n));
    if (who === "load") return void load().then(() => write("ack", n));
    win.webContents.send("cmd", c.slice(0, -1));
  }, 15);
});
app.on("window-all-closed", () => app.quit());
