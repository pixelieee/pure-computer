# Architecture

```
agent ──MCP──▶ mcp ─▶ tools ─▶ hand ─▶ act ─▶ helper ──one JSON per line──▶ deskhand-helper.exe ─▶ the program
                                │       ├ programs, settings   may it?        Main     the pipe
                                │       ├ risk                 can it be undone?  Win  windows
                                ├ refs  └ view                 what changed?  Tree     controls
                                └ record ─▶ report ─▶ agent                   Menu     closed menus
user ──terminal──▶ main ─▶ cli ─▶ settings                                    Act      one action
                                                                              Picture  one picture
```

| Module | Its one job |
|---|---|
| `record` | The types of an action and its result, and the session's records in memory. |
| `protocol`, `helper` | The words on the pipe; the process behind it, with time limits. |
| `programs`, `settings`, `risk` | What is never allowed; the user's list on disk; names that warn. |
| `refs`, `view` | Names that are never used twice; controls as lines, and the difference of two readings. |
| `act`, `hand` | One action from request to record; a session, one call after the other. |
| `report`, `tools`, `mcp`, `cli`, `main` | Text for the agent; the four tools; the two ways in. |

TypeScript decides, the helper does. The helper refuses password fields, elevated windows, disabled controls, drop-downs
and changed elements once more by itself, right before it acts. It is C# for the compiler that ships with Windows, so
nothing is installed. The protocol names no Windows idea: a helper for another system answers the same five requests.

## The outcome contract

The helper writes `sending` right before the first thing that can change a program. What fails before that is `refused`;
what fails after it is `not_confirmed`. Every request is written once and never repeated. A helper that gives no answer in
15 s is ended, and all refs with it.

| Confirmed because | |
|---|---|
| `read_back` | The element holds the wanted state. |
| `already_so` | It did before; nothing was sent. |
| `window_changed` | For `press` and `key`: something changed right after it. That does not prove the cause, and the report says which it was. |

Chrome's engine, and so Electron, may stop updating a window that is minimised or covered. There an old reading proves
nothing: only a value that changed to the wanted one confirms, and a box whose last change was not seen is not touched.

## How an action is sent

1. **UI Automation**, with its habit of giving the focus switched off (`AutoSetFocus = 0`).
2. **A notice to a classic control**: the one a press or a choice sends to its program. Buttons take this way first,
   because a UI Automation call lasts as long as the dialog it opens and blocks reading the program until then. So do
   text fields, tabs and lists: UI Automation changes what they show, but the program does not learn of it. Notepad
   would close without asking to save, and a dialog would keep showing the page of the tab before.
   An entry of a classic menu is chosen by its notice too, so the menu never opens. Its state is asked for first, as
   when it opens.
3. **A plain key to a classic control**, without a click before it.
4. Otherwise refused. Posted clicks, setting the focus and Ctrl as a plain key are not in the code, and a test keeps them
   out: they activate the window or type stray letters. `docs/probe` has the measurements.

Text goes into an Electron rich text box, but the page is not told, so that is refused too.

## What a program writes is data

Names, titles and values are quoted, or stand between marks with a random id. They never decide a permission, except to
take one away.

## Later, on purpose not here

- **Foreground mode**, with the user's consent for each use.
- **Teaching**: a recorder that fills the same `ActionRecord` from what the user shows. The record already has the
  element's role, name, id and path, and never the text for a password field.
- **Improvement**: routines made from records, so that a second run needs fewer looks.
- **DevTools for Electron programs**: it would allow rich text and drop-downs, quietly. Open security question: the port
  gives every local program full control over the app, and nothing on it asks who is calling.
