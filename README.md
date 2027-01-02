<img src="docs/assets/logo.png" alt="" width="96" height="96">

# pure-computer

**Computer use for local agents. It works in the background and says what each action actually did.**

pure-computer lets an agent read and use ordinary Windows programs while you go on working. It does not move your
pointer, take the keyboard focus, bring windows to the front or open lists over what you are reading. What cannot be
done that way is refused, with a reason. An app can let you lend it your mouse and keyboard for one such step at a time.

```
> computer_act {"steps": [{"do": "set", "element": "e2", "value": "Ada"}, {"do": "press", "element": "e16"}]}
1. set "Ada" on e2 field "Name": confirmed, read back from the element
   replaced: "seed"
2. press on e16 button "Delete all": refused (irreversible), nothing was sent
   This may not be possible to undo: the word "Delete" on the button.
   next: if the user has asked for exactly this, repeat the step with `irreversible: true`; otherwise ask them first.
```

## Start

Windows 10 or 11 and Node 22.13 or later. The build uses the C# compiler that is part of Windows.

```sh
npm ci --ignore-scripts && npm run build
node dist/main.js windows                                  # which programs are open, by path
node dist/main.js allow "C:\Program Files\Notes\notes.exe" # asks you to type yes
```

Then tell your MCP client:

```json
{ "mcpServers": { "pure-computer": { "command": "node", "args": ["D:\\path\\to\\pure-computer\\dist\\main.js", "mcp"] } } }
```

## What you allow

Nothing is open to an agent until you allow the program, by its full path. `allow` gives look and act, `allow --look`
looking only, `deny` never, `forget` takes it off the list, `list` shows it. A change counts at once. The list is in
`~/.pure-computer/pure-computer-programs.json`.

No list opens these: terminals and shells, password managers, security and sign-in dialogs, programs with
administrator rights, Claude, Codex and other agent apps, and windows that show pure-computer's own list.
Browsers can only be looked at, and so can programs for trading, banking and wallets. In code editors, such as VS Code and
JetBrains', agents can click but not type. File Explorer and the settings of Windows can be allowed; `allow` and a host then
say how far they reach. These lists go by names, so a program that is not on them is treated like any other. Password fields are never read or filled. Names like Delete, Send or Pay, in English
and Chinese, need `irreversible: true` in the call.

This is a guard, not a wall: an agent that also has a shell can change files, this list too.

## The tools

| Tool | |
|---|---|
| `computer_windows` | Open windows and what is allowed in each. No titles of programs that are not allowed. |
| `computer_open` | The windows of an allowed program; it is started when it has none. |
| `computer_look` | The controls of a window as text with refs like `e12`; `find`, `all`. With `picture` also a picture of the window, and where each control is in it; `zoom` shows a part of it sharply. |
| `computer_act` | Up to 20 steps: `press`, `set`, `check`, `uncheck`, `select`, `expand`, `collapse`, `scroll`, `show`, `key`. |
| `computer_routine` | Saves what was done as a routine and repeats it in one call; also `history`, `list`, `show`, `mend`, `comment`, `restore`. |

An action ends in one of three ways: **confirmed** (its effect was seen), **sent, not confirmed** (look before you repeat
it), or **refused** (nothing was sent).

## In a host

An app that has agents of its own runs the hand in its own process. The host decides, not the agent:

```js
import { createHand, createTools } from "pure-computer"; // starts nothing

const hand = createHand({
  permissions: () => allowed,                       // Map: programKey(path) → "look" | "act" | "never"
  ask: async (question, signal) => showCard(question), // before a step that may be impossible to undo
  tell: (event) => showCursor(event),               // each window, each step and its point in the window
});
const [notes] = await hand.open("C:\\Windows\\notepad.exe");
const look = await hand.look(notes.ref);
await hand.act([{ do: "set", element: "e2", value: "Ada" }], abortSignal);
hand.stop();   // from now on nothing is sent, also in the middle of a list of steps; resume() ends that
hand.close();  // ends the helper
const tools = createTools(hand, "Name it in computer_open; the user is asked then."); // the same for a model
```

- `ask` gets the program, the window, what the step does, why it is taken for risky, the receiver, and what the fields hold.
  Only its `true` lets the step go. If the window has changed by then, the step is refused. In a host the agent's tool has
  no `irreversible`.
- `judgeProgram({ program }, permissions)` says what the fixed limits leave of a permission, in `level` and `why`: `click` is
  acting without typing and keys. `warning` is a sentence for the user before they allow the program.
- Every step has its record: what was asked, what was seen to change, and whether that is confirmed.
- `hand.look(ref, { picture: true })` gives a PNG with a name, and lines that say where a control is in it:
  `e2 button "Save" @120,45`. A step can name a point instead of an element, `element: "p1@120,45"`; it goes to the
  control there, or is refused. `{ zoom: { picture: "p1", x, y, width, height } }` gives a part of it at full resolution.
- `hand.picture(ref, { since })` is for a live view: a small JPEG, or `undefined` when nothing has changed since the one with
  that `stamp`. It works beside a running list of steps. Nothing is drawn unless you call it, so call it while somebody looks.
- `hand.show(ref)` puts a window in front. Call it only for a click of the user; it is not among the tools. It gives
  `false` when Windows does not allow it.
- `lend: async (question, signal) => …` is optional. With it, the agent can ask for a step with the user's own mouse and
  keyboard, `foreground: true`, for what does not work in the background: `press`, a `key` such as `Ctrl+B`, and `set` in a
  rich text box (one line, 500 letters). The user is asked for every such step; `question.foreground` is true, and
  `question.irreversible` says whether it is risky too. The window comes to the front for about a second. The step waits
  until the user rests, ends as soon as they touch the mouse or a key, and gives the window and the pointer back.
- `npm run build:host` makes `dist/host`: one folder with the library, its types and the helper, without dependencies. Copy
  it into the app and import its `index.js`.
- An app that packs its files names the helper itself: `helper: "…\\pure-computer-helper.exe"`, with `UIA.dll` beside it.

## Routines

What an agent has done once it can save under a name, with parameters for what changes, and repeat with one call:

```
> computer_routine {"do": "save", "name": "add-person", "parameters": {"who": "Ada"}}
> computer_routine {"do": "run", "name": "add-person", "parameters": {"who": "Grace"}}
```

- Elements are found again by what they are, never by their position on the screen. A run stops at the first step whose
  element is not there exactly once, or whose effect is not confirmed, and says which.
- A routine gives no permission. Programs you have not allowed stay closed to it. Steps that may be impossible to undo
  need your word in every run, asked for before the first step. Passwords are never saved: the run stops there for you.
- It gets shorter with use: what two runs in a row did not need, such as a look or a scroll, the next one tries without.
  If that run does not get to the end, the version before is back. `restore` goes back too.
- A dialog that nobody expected is not answered: the run stops and names it.
- After a program has changed, `mend` lets one step go to the element that was used by hand instead.

### Say how a step is done

Some steps are not the same each time, such as "take the newest letter". Such a step can have a comment. A run never does
a step with a comment itself: it stops there and hands the comment to the agent, which does the step and goes on with
`from`. Both parts count as one run, so the routine still gets shorter with use. `computer_routine` with `do: "comment"`,
`step` and `text` sets it, an empty text takes it away, and `restore` brings the version before back. `{title}` in a
comment stands for the parameter `title`. What looks like a card number, a key or a token is refused; that is a guess
from its looks, so do not write passwords there.

### Show it once

You can also show a routine yourself, in a program that you have allowed:

```
> node dist/main.js teach change-file "C:\Tools\notepad.exe"
RECORDING what you do in C:\Tools\notepad.exe
...
1. press on menuitem "Open..."
   the window "Open" is open: go on
2. set {file-name} on field "File name:"
3. press on button "Open"
4. set {text-editor} on document "Text Editor"
5. press on menuitem "Save"
```

A line that you type in the terminal is a comment on the step above it, for example `take the newest one`. With nothing typed,
Enter saves the routine and Esc throws it away. pure-computer hears the accessibility events of that one program:
which button, entry or field you used. It does not listen to keys or to the pointer. What you type is not kept; each
text becomes a parameter with the name of its field. An agent cannot start a lesson. Go slowly, and wait for each
line: what you do in a new window before its line has appeared is missed. A run puts the whole text into a field, not
only the letters that you added.

Routines are files in `~/.pure-computer/routines`. A text that you do not name as a parameter is stored in them as it
is.

## What works

Measured with this tool on our own test windows on an invisible desktop, 10 tries each. Judged by what the windows
themselves logged; no report claimed more than they did. Times are medians of 100 single steps with their checks, one
program at a time (`node scripts/test-native.mjs speed`). In a list of ten each step took 0.14 s, 0.07 s and 0.06 s.

| | WinForms | WPF | Electron |
|---|---|---|---|
| Read the controls | 0.09 s, 234 of them | 0.03 s | 0.03 s |
| Press | 10/10, 0.22 s | 10/10, 0.11 s | 10/10, 0.10 s |
| Set a field | 10/10, 0.20 s | 10/10, 0.10 s | 10/10, 0.08 s |
| Set rich text | 10/10 | refused | refused |
| Check a box | 10/10 | 10/10 | 10/10 |
| Select from a combo | 10/10 | 10/10 | refused |
| Scroll | 10/10 | 10/10 | 10/10, but 9 not confirmed |
| Key Enter | 10/10 | refused | refused |
| Picture | yes | on a visible desktop only | yes |

All windows were covered completely. Minimised, WinForms and WPF do the same, without pictures. Electron does the same too,
but most of it is not confirmed, and changing a box a second time is refused because its state cannot be seen.

Programs that come with Windows 11 26300, on the same invisible desktop, 10 tries each. A try counts when something else
in the program, or a file on the disk, shows it. No report claimed more than that.

| Program | Look | Used 10/10, with the median for a step |
|---|---|---|
| Notepad, the classic one | 0.02 s | set the text 0.05 s, menu Save 0.24 s, other menu entries 0.14 s, a dialog from a menu 0.26 s, scroll |
| Open dialog (the Explorer's file view) | 0.10 s | select a file 0.20 s, open a file by its name 0.33 s |
| Character Map | 0.03 s | box 0.09 s, combo 0.08 s, field 0.07 s, button 0.23 s; not its grid of characters |
| IExpress wizard | 0.04 s | radio 0.08 s, Next and Back 0.20 s |
| Region settings | 0.04 s | combo 0.09 s, tab 0.08 s; nothing was applied |
| System Information | 0.11 s | field 0.21 s, tree 0.17 s and 0.28 s, keys 0.46 s, scroll 0.41 s |

Only the scrolling and the combo in Character Map were judged by reading the element itself. `npm run test:everyday --
notepad` repeats a row; the other names are files, charmap, iexpress, region and msinfo32.

Routines, five runs each with other values, each in a program that was started anew. All 15 worked, judged by the file on
the disk or by the page that the program showed in the end. By hand an agent needs a look and an act for each step.

| Routine | Steps | By hand | First run | After learning |
|---|---|---|---|---|
| Notepad: open a file by name, replace its text, save | 5 | 10 calls | 1 call, 14 looks inside, 2.0 s | 12 looks, 1.8 s |
| IExpress: four pages of its wizard | 5 | 10 calls | 1 call, 13 looks inside, 0.9 s | 11 looks, 0.8 s |
| Character Map: font, box, combo, text | 4 | 8 calls | 1 call, 7 looks inside, 0.5 s | 4 looks, 0.4 s |

Lessons, shown once on a desktop that nobody sees, by a stand-in for the user that posts the messages of a mouse and a
keyboard. Then repeated with other values in programs that were started anew:

| Lesson | Repeats | Judged by |
|---|---|---|
| Notepad: menu, file name in the Open dialog, text, menu | 5/5 | the file on the disk |
| The same, window moved and made smaller | 1/1 | the file on the disk |
| The same, another dialog of Notepad in the way | stopped at step 1 | no file changed |
| IExpress: four pages of its wizard | 5/5 | the page it ends on |
| Test windows in WinForms, WPF and Electron | 2/2 each | the window's own log |
| WinForms, WPF: the button has another name | stopped at that step; done after `mend` | nothing was pressed; then the log |
| WinForms: a dialog opens in the middle | stopped at the next step | nothing behind it was touched |

A lesson that reads a long window does not hold up the user in it. Measured with a text and at once a press, 20 tries each in windows
with 200, 400 and 1000 rows: all 180 pairs arrived in the program, and the lesson wrote down all 180 pairs
(`node scripts/test-native.mjs hurry`). A line can come late: reading 1000 rows took WPF 2.8 s.

With use the lessons in the test windows went from 12 to 9 looks in WinForms, 11 to 7 in WPF and 6 to 5 in Electron.

An Electron window that was out of sight since it started describes nothing until it has been in sight once.

## Limits

- No dragging, right click, hover or typing at the caret. Shortcuts and rich text only in a host whose user lends mouse and
  keyboard for it. That was tried on the machines of the checks, with a process that plays the user, not yet with a person.
- Programs that draw everything themselves describe no controls; a picture is all there is. The same goes for single
  controls, such as the grid in Character Map.
- A window that is all of one colour, or that keeps itself out of screenshots, has no picture. The answer says so.
- Menus work without opening them only in classic windows. In WinForms' newer menus, WPF and Electron only the user can.
- A list with some hundred rows takes about 2 s to read, and each step reads it after itself; the first one of a list also before.
- Programs that ask for administrator rights stay closed, such as the ODBC settings, Registry Editor and Computer
  Management.
- A routine works in one program, and in the language that the program had when it was saved.
- A routine in which only the user can do a step does not get shorter: no single run goes from the beginning to the end.
- A window that opens during a run needs the title from before; only the document in front of ` - Program` may differ. Two
  dialogs with the same title and the same button cannot be told apart.
- A lesson does not see: keys such as Enter or Ctrl+S, double clicks, dragging, right clicks, and the menus of WPF
  programs. pure-computer says so when a window opens or closes without a cause it knows. The rest is simply missing,
  so read the steps before you use them. When you type a text and go on before a reading is done, twice in a row, the
  second text is not written down; pure-computer says that a text changed and that it did not see by whom. An entry that
  you pick from a list is kept by its name, not as a parameter.
- Lessons were tested with that stand-in only, not yet with a person at a real mouse, keyboard and terminal.
- "Irreversible" is a guess from names. A harmless name can hide anything.
- An update can move a program to a new path; then you allow it again.
- Not tried yet: Office, Store apps and WinUI, the Explorer's own window, the old Media Player (it was never set up on
  the test computer), several screens at once, minimised everyday programs. A scaled display (125, 150 and
  175 %) is tried with our own test windows only.

`npm test` runs everywhere, without a window. `npm run test:native` needs Windows and shows nothing on your screen; set
`PURE_COMPUTER_ELECTRON` to an electron.exe for its Electron part. [ARCHITECTURE.md](ARCHITECTURE.md) says how it is built.

Changed on 2026-12-27: deskhand is called pure-computer now, and nothing looks for the old names. To do once, if it was
used here: rename `~/.deskhand` to `~/.pure-computer` and in it `deskhand-programs.json` to `pure-computer-programs.json`,
and rename the MCP entry and the `DESKHAND_*` variables.

## License

[MIT](LICENSE).
