# deskhand

**A hand on the desktop for local agents. It works in the background and says what each action actually did.**

deskhand lets an agent read and use ordinary Windows programs while you go on working. It does not move your pointer,
take the keyboard focus, bring windows to the front or open lists over what you are reading. What cannot be done that way
is refused, with a reason. It is the sibling of webhand, which does the same for web pages.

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
{ "mcpServers": { "deskhand": { "command": "node", "args": ["D:\\path\\to\\deskhand\\dist\\main.js", "mcp"] } } }
```

## What you allow

Nothing is open to an agent until you allow the program, by its full path. `allow` gives look and act, `allow --look`
looking only, `deny` never, `forget` takes it off the list, `list` shows it. A change counts at once. The list is in
`~/.deskhand/deskhand-programs.json`.

No list opens these: terminals and shells, password managers, security and sign-in dialogs, programs with administrator
rights, Pure Studio, Claude, Codex and other agent apps, and windows that show deskhand's own list. Browsers can only be
looked at. Password fields are never read or filled. Names like Delete, Send or Pay, in English and Chinese, need
`irreversible: true` in the call.

This is a guard, not a wall: an agent that also has a shell can change files, this list too.

## The four tools

| Tool | |
|---|---|
| `computer_windows` | Open windows and what is allowed in each. No titles of programs that are not allowed. |
| `computer_look` | The controls of a window as text with refs like `e12`; `find`, `all`, `picture`. |
| `computer_act` | Up to 20 steps: `press`, `set`, `check`, `uncheck`, `select`, `expand`, `collapse`, `scroll`, `show`, `key`. |
| `computer_routine` | What was done in this session. Saving and repeating comes later. |

An action ends in one of three ways: **confirmed** (its effect was seen), **sent, not confirmed** (look before you repeat
it), or **refused** (nothing was sent).

## What works

Measured with this tool on our own test windows on an invisible desktop, 10 tries each. Judged by what the windows
themselves logged; no report claimed more than they did. Times are medians for the whole step with its check.

| | WinForms | WPF | Electron |
|---|---|---|---|
| Look | 0.12 s, 219 controls | 0.16 s | 0.10 s |
| Press | 10/10, 0.48 s | 10/10, 0.67 s | 10/10, 0.28 s |
| Set a field | 10/10, 0.27 s | 10/10, 0.41 s | 10/10, 0.13 s |
| Set rich text | 10/10 | refused | refused |
| Check a box | 10/10 | 10/10 | 10/10 |
| Select from a combo | 10/10 | 10/10 | refused |
| Scroll | 10/10 | 10/10 | 10/10, but 9 not confirmed |
| Key Enter | 10/10, not confirmed | refused | refused |
| Picture | yes | not on the invisible desktop | yes |

All windows were covered completely. Minimised, WinForms and WPF do the same, without pictures. Electron does the same too,
but most of it is not confirmed, and changing a box a second time is refused because its state cannot be seen.

An Electron window that was out of sight since it started describes nothing until it has been in sight once.

## Limits

- No shortcuts, dragging, right click, hover or typing at the caret: they need the foreground.
- Programs that draw everything themselves describe no controls; a picture is all there is.
- "Irreversible" is a guess from names. A harmless name can hide anything.
- An update can move a program to a new path; then you allow it again.
- Not tried yet: Office, WinUI, real everyday programs, several screens, other display scaling.

`npm test` runs everywhere, without a window. `npm run test:native` needs Windows and shows nothing on your screen; set
`DESKHAND_ELECTRON` to an electron.exe for its Electron part. [ARCHITECTURE.md](ARCHITECTURE.md) says how it is built.
