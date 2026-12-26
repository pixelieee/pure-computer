// Test window. Logs what the page itself received.
const { app, BrowserWindow, ipcMain } = require("electron");
const fs = require("fs"),
  path = require("path");
const arg = (n) => (process.argv.find((a) => a.startsWith("--" + n + "=")) || "").split("=")[1];
const dir = arg("out"),
  [x, y, w, h] = arg("box").split(",").map(Number);
const log = path.join(dir, "electron.log"),
  cmd = path.join(dir, "electron.cmd");
app.setPath("userData", path.join(dir, "electron-profile"));
const write = (n, d) => fs.appendFileSync(log, Date.now() + "|" + n + "|" + String(d).replace(/[\r\n|]+/g, "~") + "\n");
ipcMain.on("log", (_e, n, d) => write(n, d));
app.whenReady().then(() => {
  const win = new BrowserWindow({
    x,
    y,
    width: w,
    height: h,
    show: false,
    title: "deskhand-test electron",
    skipTaskbar: true,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js") },
  });
  win.on("focus", () => write("winfocus", 1));
  win.on("blur", () => write("winblur", 1));
  win.loadFile(path.join(__dirname, "index.html"));
  win.once("ready-to-show", () => {
    win.showInactive();
    write("ready", process.pid);
  });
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
    win.webContents.send("cmd", c.slice(0, -1));
  }, 15);
});
app.on("window-all-closed", () => app.quit());
