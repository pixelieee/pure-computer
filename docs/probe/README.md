# Background action probe (Windows)

Measures which actions work on a window without using the mouse, the foreground or the z-order. It acts only on
windows that it starts itself. An action counts as "worked" when the test window logs the effect, or, for Electron,
when the page reports the new state on request.

## Build (Windows PowerShell 5.1, nothing to install)

    powershell -NoProfile -ExecutionPolicy Bypass -File make-uia.ps1
    powershell -NoProfile -ExecutionPolicy Bypass -File build.ps1

`CU_ELECTRON` names the electron.exe to test with.

## Run

    probe.exe <outDir> <electron,wpf,winforms> <covered,min,front> <reps> <label> <x,y> <level>
    desk.exe <full path of probe.exe> <same arguments>      runs it on a separate, invisible desktop

| Level | What it runs |
|---|---|
| `plain` | reads, pictures, UI Automation; posted input too, on the hidden desktop only |
| `popup` | `plain` plus choosing from a list with posted input |
| `activation`, `activation+noact`, `activation+caret` | a fresh window per try: did the action ask for activation? Hidden desktop only |
| `check`, `fresh` | control run without actions; does the tree follow a page that is hidden? |

Use absolute Windows paths. `CU_FLAGS` adds switches to the Electron start. Results: `probe-<label>.txt` and
`results-<label>.csv` (tab separated) in `outDir`. `node med.js <csv>` prints medians. `cdp.js` drives the Electron
test page through a DevTools port.

## Safety

On the user's desktop posted input is refused in code (`N.OnlyHidden`), because a posted click made the Electron
window take the foreground. If a test window still comes to the front there, all test windows are closed and the run
ends. The WPF list test opens a visible drop-down on the user's desktop.

## Results kept here

`results/real.csv` is the full run on a user's desktop, `results/hidden.csv` the one on the invisible desktop. Both hold
only what the test windows logged. In `real.csv` the state `front` was still covered by other windows.

pure-computer's own tests later corrected one reading: setting the text of an Electron rich text box (`type`,
`uia-value`) counts as failed here because the page logged no input event. The text does change; the page is not told.
