# Architecture

```
agent ──MCP──▶ mcp ─▶ tools ─▶ hand ─▶ act ─▶ helper ──one JSON per line──▶ pure-computer-helper.exe ─▶ the program
                                │       ├ check ─▶ programs    may it?        Main     the pipe
                                │       │  └ risk, question    can it be undone?  Win  windows
                                ├ refs  └ observe ─▶ view      what changed?  Tree     controls
                                ├ replay ◀ routines    find it, do it again
                                └ record ─▶ report ─▶ agent                   Menu     closed menus
host ──import──▶ index ─▶ hand, tools                                         Launch   start a program
user ──terminal──▶ main ─▶ cli ─▶ settings                                    Act      one action
                            └ lesson ─▶ teach ─▶ record, routines             Picture  one picture
                                                                              Stir     changed? at rest?
                                                                              Capture  the system's picture
                                                                              Front    in front: show, and Lent
                                                                              Lent     a step with the user's hands
                                                                              Strokes  mouse and keyboard
                                                                              Lookout  has the user touched them?
                                                                              Guard    gives everything back
                                                                              Watch    what the user does
                                                                              Notices  heard by Stir and Watch
```

The names stand for the files in `src`:

| Folder | What is in it |
|---|---|
| `src` | The ways in (`index`, `main`, `cli`), and `helper`, which finds the program built beside it. |
| `src/hand` | A session with the desktop: finding, acting, and saying what came of it. |
| `src/safety` | What may be done at all, and what the user is asked. |
| `src/server` | The tools and the text for the agent, MCP, the person at the terminal. |
| `src/routines` | Routines and teaching. |

| Module | Its one job |
|---|---|
| `record` | The types of an action and its result, and the session's records in memory. |
| `protocol`, `helper` | The words on the pipe; the process behind it, with time limits. |
| `programs`, `settings`, `risk` | What is never allowed; the user's list on disk; names that warn. |
| `refs`, `view` | Names that are never used twice; controls as lines, and the difference of two readings. |
| `check`, `act`, `observe` | All that is known before sending; one action from request to record; what came of it. |
| `pictures` | The pictures that were given out: what a point in one of them means, and until when. |
| `point` | Which control is at a point of a picture, and what a click does on it. |
| `lent` | What the user's own mouse and keyboard can be used for. |
| `question`, `events` | What a host's user is asked before a risky step; what a host can show while the hand works. |
| `hand` | A session: one call after the other, and the stop. |
| `report`, `tools` | Text for the agent; the tools. |
| `index`, `mcp`, `cli`, `main` | The ways in: a host, an MCP client, the user at a terminal. |

The files for routines and teaching have a table of their own below.

TypeScript decides, the helper does. The helper refuses password fields, elevated windows, disabled controls, drop-downs
and changed elements once more by itself, right before it acts. It is C# for the compiler that ships with Windows, so
nothing is installed. The protocol names no Windows idea: a helper for another system answers the same requests.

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

## When a window is read

Reading a window is most of what a step costs, so it is read as seldom as the contract allows and as soon as it makes
sense. `helper/Stir` listens to the program from the first action on (`SetWinEventHook` for that process only; WPF sends
its notices only to one who also listens through UI Automation). The request `calm` answers when something has changed and
then nothing more for 15 ms, or 30 ms after a press. A program that gives no sign is read after 100 ms, one that never
rests after 250 ms. A notice only says when to look. What counts is still what is read afterwards.

That reading is always of the whole window, although a WinForms window with 234 controls takes 200 ms for it. Reading only
what sent a notice would miss true changes. Measured with WinForms: a label's new text, a replaced row of a list, a new
value in a table, the chosen entry of a drop-down list and everything a control draws by itself send no notice at all.

In a list of steps the reading after one step is the reading before the next one, if both are in the same window. The
helper compares the control with it once more right before it acts. Five seconds after the last action it stops listening.

## Pictures

`Win.Frame` is the one origin: a window's box on the screen, its controls and its pictures all count from the visible
corner of the window, in real pixels. A picture for the agent is at most 1568 px long, since models make larger ones
smaller themselves, and gets a name (`p2`). The lines of that look give each control's middle in the picture's own pixels.
A part of it is taken from the window at full resolution and is a picture with a name too. Once the window has moved, or
has another size, the names of its pictures no longer lead anywhere.

A step can name a point of a picture instead of an element (`p2@120,45`). No click is sent: it would bring the window to
the front, and nobody would know what it hits. `point` finds the control there among those that the agent was shown with
the picture, and from then on the step is an ordinary one on that control, with its name, the check for risky words, and
the refusal if it has changed. Two controls that overlap, or none, are refused.

The window draws itself into the picture (`PrintWindow`). Where that gives one colour, `helper/Capture` asks
Windows.Graphics.Capture, which Windows refuses on a desktop that is not shown. One colour there too means that there is no
picture: the window is empty, or keeps itself out of screenshots. In `docs/probe` these calls took 26 to 59 ms.

On a scaled display, a program that knows nothing of scaling draws itself in its own size, and Windows stretches that. The
helper stretches the picture likewise, or no position in it would be right.

`hand.picture` is for a person who watches. It draws only when it is called, does not wait for the steps that run, reads
no controls, and gives nothing when the picture would be the same as the one with the stamp that the caller has. A call
takes 17 ms for the Electron test window and 33 ms for the WinForms one. Nearly all of that is the window drawing itself,
so it is the same when nothing has changed.

`hand.show` brings a window to the front for a click of the user in the host. No tool leads there. The only other way is a
step for which the user lends their mouse and keyboard, and a test checks that nothing else in the helper leads there.

## Who says yes, and who stops

**Yes.** Over MCP the agent says with `irreversible: true` that the user wants a risky step. In a host that word does not
count: `check` asks the host, reads the window again after the answer, and goes on only if the question would still be the
same. A host that fails to answer has not said yes.

**Stop.** `hand.stop()`, or the signal of a call, ends it on both sides of the pipe. TypeScript starts no further step. The
helper reads its pipe on a thread of its own, so it learns of a stop while it is busy with a program; `Program.Sending()`,
which comes before everything that is sent, ends the step there. The stop names the last request, so later ones work.

## With the user's own mouse and keyboard

Some things cannot be done in the background: a shortcut, a text in the rich text box of a web page, a control that offers
nothing. Such a step can say `foreground: true`. It takes the user's window, mouse and keyboard for about a second, so:

- **Never by itself.** Only a host can offer it, with `lend`. The user is asked for each step, with the same question that
  tells of a risk. Over MCP nobody can be asked, so there it does not exist. What cannot be done well is refused before
  the question: line breaks (Enter sends in many programs), more than 500 letters, keys that belong to Windows.
- **Not while the user is busy.** `Lookout` waits until nothing was touched for 0.7 s and no key is down, for 5 s at most.
- **It ends at the first touch.** `Lookout` hears every input of the computer (low-level hooks), and each of ours carries a
  mark. It learns that something came, never what, and holds nothing back. Before every letter and every click, `Lent`
  asks whether the user has touched anything and whether the window is still in front, and for a letter also whether the
  element still has the keyboard. If not, nothing more is sent, and the step is `not_confirmed` with the reason. One
  letter can already be on its way when the user begins.
- **It is not held for a slow program.** Half a second after the last letter everything is given back. A program that is
  busy for longer still gets the text, but the step is `not_confirmed`, because it could not be read back.
- **No key stays down.** What is pressed is let go in the same `SendInput`. That alone is not enough: Windows takes the
  inputs of one call one after the other, and on the machines of the checks a key did stay down when the helper was ended
  in between. So `Guard` lets go of everything that is down when the helper has died.
- **Everything is given back** by `Guard`, a second process that waits for the end of its pipe. So it does the same after
  a step, after a stop, and after the helper has died. It puts the former window in front, unless the user or another
  program has put a third one there, and the pointer where it was, unless the user has moved it.
- **Only where the user is.** `SendInput` goes to the desktop with the input, whoever calls it. On any other one it is
  refused.

Not covered: the end of both processes at once, as when the whole tree is ended. Then the window stays in front, and a
key can stay down until it is pressed once. Dragging is not there: it needs a button that is held over several inputs.

## How an action is sent

1. **UI Automation**, with its habit of giving the focus switched off (`AutoSetFocus = 0`).
2. **A notice to a classic control**: the one a press or a choice sends to its program. Buttons take this way first,
   because a UI Automation call lasts as long as the dialog it opens and blocks reading the program until then. So do
   text fields, tabs and lists: UI Automation changes what they show, but the program does not learn of it. Notepad
   would close without asking to save, and a dialog would keep showing the page of the tab before. Boxes get the
   message that they have for a click (`BM_CLICK`), for the reason that holds for buttons.
   An entry of a classic menu is chosen by its notice too, so the menu never opens. Its state is asked for first, as
   when it opens.
3. **A plain key to a classic control**, without a click before it.
4. Otherwise refused. Posted clicks, setting the focus and Ctrl as a plain key are not in the code, and a test keeps them
   out: they activate the window or type stray letters. `docs/probe` has the measurements.

Text goes into an Electron rich text box, but the page is not told, so that is refused too.

## Routines, teaching and improvement

A routine is a list of steps that worked once, with what is needed to find their elements again. Teaching and a session
with an agent both end in the same records, and both become a routine the same way.

| File | Its one job |
|---|---|
| `routine` | What a routine is, and how records become one. |
| `find` | Finds an element again, exactly one or none. |
| `replay` | Repeats a plan step by step, each through `act`. |
| `improve` | What the records of runs change in a routine, and the way back. |
| `routine-file`, `routines` | One file for each routine in `~/.pure-computer/routines`; what can be done with them. |
| `tool`, `routine-tool`, `routine-report` | What a tool is; the fourth tool; its words. |
| `helper/Watch` | Where the user did something in one program, from its accessibility events. |
| `teach` | What it was, from two readings of the window, as records. |
| `lesson`, `terminal` | What the user reads while it records, the comments they type, and the key that ends it. |
| `comment`, `secrets` | A comment as it is kept and as it is handed on; what must not be in one. |

**Data.** A step has the verb, the element's role, name, id, the names around it, and which one it was among those that
are alike. A text that changes is a parameter: where a value, or the name of an element, was exactly that text, the file
holds the parameter's name and not the text. Positions on the screen, pictures and raw keys are not kept.

**Finding.** Role and name must fit. Several that fit are narrowed by the id, then by the names around them, then by the
place if there are as many as before. If that does not leave exactly one, the run stops. An element without a name must
have its id. A window is the one with the saved title. With another document in it (`a.txt - Notepad`, `b.txt -
Notepad`) it must be the only one of its kind. Any other title stops the run: its OK may answer another question. Only for
the first window can the agent say that it is the right one all the same.

**Teaching.** The helper listens to UI Automation's events for one process. Classic controls tell too little there, so it
also hears their own notices (`SetWinEventHook`, for that process only): a control that lets go of the pointer was
clicked, a menu says which entry was chosen. There is no hook for keys or the pointer, and a test keeps them out. The
helper answers only when it is asked, with a list of element numbers and `press`, `text` or `state`. What happened is
read from the window itself, by comparing it with the reading before. Changes count only where the keyboard focus is,
since programs change their own controls all the time. The exception is a text: a program that was busy, also because its
window was read, tells of it late, when the user is in the next control already. Such a text is a step when the user is
heard somewhere else right after it. When it comes after something that the user did elsewhere, the program may have
changed it, so it is no step, and the lesson says so. A typed text becomes a parameter at once and gets into no record.
A password field that is used, and anything that pure-computer cannot do in the background, becomes a step for the user.
Records and plans are the same as for an agent's actions, so nothing after that knows of teaching.

**Comments.** A comment says how a step is to be done when the element from the lesson is not the point. The run does not
interpret it: it stops there with `comment`, and the agent does the step through the usual tools, with all their checks.
The part of the run before and the part after are put together again when the next run begins at the step after it and
the version is still the same; this is kept in memory only. A comment is a new version of the routine, so `restore`
takes it back. A text that the user typed in the lesson stands in a comment as the name of its parameter.

**Refused, whatever the file says.** A routine is no permission: each step goes through `act` with all its checks, so
programs that the user has not allowed stay closed. A step that may be impossible to undo needs the user's word in every
run, and a run asks before its first step, not in the middle. Its mark in the file can only ask more: the names are
judged again. A password field becomes a step for the user, where the run stops. What was not confirmed is not saved.

**Improvement.** Each run notes for each step whether the id was still right, whether anything but the element changed,
and whether a scroll was needed. When two runs in a row agree, a new version leaves out the look after a step, the
scroll, or the id. The next run tries it. Only a run that gets to the end keeps it; otherwise the version before is back
at once. That run may have stopped for another reason, so the change is tried once more, but not a third time. A step
that no longer finds its element is mended with an action that was done by hand. Five older versions stay, and `restore`
goes back one. No model takes part, and no step that changes a program is ever left out.

| | pure-computer | Freefall (its public protocol, December 2026) |
|---|---|---|
| Saves | what an agent did, or a user showed | what its agent did, after the user has reviewed it |
| Finds again by | role, name, id, surroundings, place | role and label, exactly one |
| Texts | parameters; other texts that the agent typed are kept | none; a search step points at a word of the request |
| Asks again at each run | what may be impossible to undo | yes, by its ordinary safety checks |
| Comment on a step | stops there; the agent does the step | not described |
| Does not find a step | stops and says so | hands the rest to its planner |
| Gets better | yes, from its runs | not described |

A report of a run says of a step that it is *done*, *not needed*, or where the run *stopped*.

## What a program writes is data

Names, titles and values are quoted, or stand between marks with a random id. They never decide a permission, except to
take one away.

## Where the tests run

`npm test` needs no window and runs anywhere. The native tests use windows of our own on a desktop that nobody sees
(`test/native/desk.cs`), so they can run on a computer while somebody works at it.

Every pull request runs all of them on GitHub's `windows-latest`. Looked up there by a run, in December 2026:

| | |
|---|---|
| System | Windows Server 2025, build 26100 |
| Desktop | one that can be used: the session at the console, `WinSta0\Default`, with the input, and Explorer |
| Screen | one, 1024x768 at 100 %; sizes up to 1920x1080, and there a scaling up to 175 % |
| `SendInput`, `SetForegroundWindow` | work |
| Windows.Graphics.Capture | works |
| Rights | everything runs as an administrator |

pure-computer refuses programs with administrator rights, there too. So `desk` gives these rights up for what it starts:
a restricted token, medium integrity, and a default access list with the user in it. Without that list the command
cannot open the console and the desktop that are made for it, and ends with 0xC0000142.

`node scripts/test-native.mjs visible` needs the desktop that people see: pictures at 100, 125, 150 and 175 %, the system's
own picture, all native tests once more at 150 %, `show`, and the steps with the user's mouse and keyboard. In those a
second process plays the user, who moves the mouse, types, or has another window come up in the middle of a text. It changes the size of the screen and uses the mouse, so
it runs only on GitHub's own machines. The script and each of its programs check that for themselves.

## Later, on purpose not here

- **Dragging**: a button that is held while the user may take over has to be let go by somebody else if the helper dies.
- **DevTools for Electron programs**: it would allow rich text and drop-downs, quietly. Open security question: the port
  gives every local program full control over the app, and nothing on it asks who is calling.
