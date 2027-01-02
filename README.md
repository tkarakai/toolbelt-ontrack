# Toolbelt OnTrack

OnTrack is a simple, flexible task tracker for [Toolbelt](https://github.com/tkarakai/toolbelt).
You create and manage every task yourself; nothing is imported or synced.

## Use

In Toolbelt's plugin manager, enter `tkarakai/toolbelt-ontrack`, review the release and publisher,
and approve execution. Plugin code runs with your user privileges; process isolation is not a
security sandbox.

OnTrack borrows the shape of T3 Code's thread list. You play the agent's part today; the model
keeps room for a real agent later.

- **Tasks** is grouped by Workflow to start with, in sections. There is no Pinned section: to keep
  some tasks in view, give them a yes/no label (say, *Pinned*) and filter by it. **Inbox** holds
  what you haven't reviewed yet, in your order: new tasks land at the top (yours or an
  agent's). **Progressing** holds everything you took on, in five sub-sections, one per
  state: **To do**, tasks you accepted but haven't started, in your order (where tasks you took
  on come back to; see [To do and the Inbox](#to-do-and-the-inbox)); **Working on**, what you're
  doing now, in your order; **Stalled**, tasks you chose but stopped touching, longest stalled
  first (see [Stalling](#stalling)); **Scheduled**, out of sight until a start date, soonest
  first (see [Scheduling](#scheduling)); and **Watching**, tasks out of your hands for now, next
  check-in first (see [Watching](#watching)).
  No task sits directly under Progressing; each sub-section shows even when it's empty and
  collapses on its own. **Settled** (done) is a collapsed shelf, newest first. **Archived** tasks
  are out of the way: include *Archived* in the Workflow filter and they show in a last, dimmed,
  collapsed group, newest archived first. The list shows the 100 most recently settled or
  archived tasks; **Older**, at the end, counts the rest and shows 100 more each time, up to 700
  tasks in the list (search or filter to reach the others), so the list stays quick with thousands
  of tasks. You can group and filter by Due and by any label too:
  see [Filters and grouping](#filters-and-grouping). Each task's ID is a small pill before its
  name. **New task** is N: besides the name, due date, labels and description, pick how it
  [repeats](#repeating-tasks), where it starts in the Workflow (Scheduled and Watching ask when on
  save) and its related tasks, added like labels. Once it's saved, the list lands on it.
- **Dots** sit to the left of a task's name, so names line up: blue for unread, red for overdue
  (the red one to the left of the blue one).
- **Keys** follow the [state machine](#states-and-keys): P starts work, or goes one step back
  (to To do, or to where the task came from); T accepts an Inbox task into To do; ⇧P marks a task
  you're working on stalled; Z, W and S schedule, watch and settle. **A** archives and unarchives. **E** edits,
  **↵** or **⇧U** adds an update, **R** goes to the drawer's Add relationship, **G** goes to a task it needs, **U** marks read/unread, **⌥↑/⌥↓** move (Inbox,
  To do and Working on), **⌥→/⌥←** make a subtask or move it out (with [subtasks](#subtasks) on), and
  **Back to Inbox** and **Delete** are in the ⋯ menu.
- **Swipe** a task sideways on a phone or another touch screen (ToolBelt 0.41.0 or newer). Right
  is its next step, the one its drawer labels first: Start working on it (then Accept, in the
  Inbox), Done for now, Back to To do (then Write the next step), Bring back now, Stop watching,
  Reopen or Unarchive; a scheduled or settled task you haven't accepted offers Accept, then the
  move back. Left is **Settle**, **Schedule…** and **Watch…**, as its state allows. Swiping all
  the way runs the first. Delete stays in the ⋯ menu.
- **Undo** follows every move between states (by key, drag, the drawer's Workflow or a line
  in the popover) and every removal: archiving or deleting a task, deleting an update, removing a
  relation, deleting a label or relation type. Click it or press ⌘Z (in a text field ⌘Z still
  undoes your typing). It lasts as long as its toast (eight seconds) and
  reverts only the latest change: a newer change, other than opening a task or changing the
  filters, withdraws it, so Undo never discards work done since. Edits, new tasks and updates, read/unread, unarchiving
  and reordering don't offer it.
- **Drag** tasks within the Inbox, To do and Working on to order them, or between groups. A drop
  into a Workflow group is the same move as its key and follows the same
  [state machine](#states-and-keys): into To do accepts it, into the Inbox sends it back there,
  onto Settled settles, into Scheduled or
  Watching opens the same dialog as Z or W, out of Stalled into Working on opens the Next step
  box, onto Archived archives (and out of it unarchives),
  and a move the keys don't allow (Scheduled straight to Working on, say) is refused with a
  hint. A drop lands in the sub-section it's in; a drop on the Progressing header itself starts
  work. A drop into a label's group sets that value (into its *No* group clears it), and into
  Due's Today or No date sets or clears the due date; one Undo reverts the whole drop.
- **Unread** tasks are bold with a blue dot and say why: back from Working on, its start date
  arrived, a check-in came due (spelled out: who it's waiting on, for how long, the last check and how
  often), it stalled or is still stalled, its due date is near or arrived, everything it needs was settled, or all its subtasks were settled. Keeping a
  task open for about two seconds marks it read. Nothing settles on its own.
- **Columns.** Task, Due and **Idle for**: how long since real work on the task (starting work, an
  update, or a change to its name, description or due date), or since it was made: `3 days`,
  `under an hour`. In the Inbox it's how long a task has waited for you. Working on and Stalled
  count the way stalling does and turn amber; Scheduled and Watching are waiting on purpose, so
  theirs is muted; Settled and Archived have none. The moment a state turns on is spelled out on
  the row's second line, before the description's first line: `Back Mon, Dec 14, 9:00 AM`,
  `Working since today, 10:20 AM`, `Stalled since Mon, Dec 7, 9:00 AM`, `Settled Nov 30, 4:00 PM`.
- **Dates and times follow ToolBelt's Language & Region** (ToolBelt 0.49 or newer): the order of
  dates (`Dec 20` or `20 Dec`), 12- or 24-hour time (`9:00 AM` or `09:00`) and where weeks start
  (Next Monday or Next Sunday, weekly repeats) change as soon as you change them there. Older
  ToolBelts follow the Mac's own formats, with weeks from Monday.
- Search matches names, descriptions, updates and label values.
- The **details drawer** is where you edit a task: see [Editing in the drawer](#editing-in-the-drawer).
- **Settings** (in ToolBelt's Settings → Plugin settings → OnTrack, or the cog in OnTrack's header;
  a tab before ToolBelt 0.46) defines labels (with color swatches) and relation types, each table with its
  own New button above it, how tasks stall (see [Stalling](#stalling)) and how due dates remind
  you (see [Due-date reminders](#due-date-reminders)).
- ToolBelt's menu bar popover lists the tasks that need a look, as **lines** among your other
  tools' (ToolBelt 0.20.0 or newer), most pressing first: overdue tasks (*Due yesterday*, marked
  late), tasks due later today (with their time, when they have one), then the other unread
  tasks, each saying why it came back (*Schedule ended*, *Time to check in*, *Ready: #12 is
  settled*, a stall or a reminder). Only tasks in the Inbox, To do, Working on and Stalled show;
  Scheduled and Watching tasks come back by themselves. A line shows the task's first label;
  opened, it shows the first line of its description, its due date, status, labels, who it waits
  on, its period when it repeats and its latest update, and up to three buttons: **Work** (or
  **Done for now** on a task you're working on), **Settle** and **Until tomorrow** (scheduled
  until tomorrow 9:00). They act at once, and the line offers Undo. Two buttons finish in the
  main window, on the task: **Write the next step** on a stalled task, and **Keep watching** on a
  task back from a check-in. At most 20 lines are sent. The plugin badge counts open tasks that
  are unread or overdue.

### Filters and grouping

The toolbar has one filter per thing a task has: **Workflow**, **Due** and each label. Each one
narrows the list to the values you check (**Show all** clears them; nothing checked means no
filtering), and each can **group** the list by its values with the **Group by** switch at the top
of its menu. Grouping filters come first in the row, numbered by level with › between them,
then a divider and the rest; the list nests in that order. Drag a filter to reorder the levels,
or across the divider to start or stop grouping by it (⌥← / ⌥→ on a focused filter does the
same). Turning Group by on adds the filter as the last level; turning it off puts it first among
the rest. Toolbelt keeps the search, filters and grouping for you: they're the same in the main
window, the menu bar and on your other devices, and they come back the next time you open OnTrack.
Upgrading from OnTrack 0.14 or earlier keeps the filters and grouping you had.

- **Workflow** offers the seven states and Archived, the way the list groups them: the Inbox, then
  Progressing's five states under that heading, then Settled and Archived. It starts on *Ongoing* (everything but
  Archived), and **Reset to Ongoing** brings that back. A Workflow selection you saved as Ongoing
  before To do existed shows To do too; other saved selections need To do checked by hand.
- **Due** offers Overdue (open tasks past due), Today, Next 6 days, Later, Past (finished tasks
  with an earlier date) and No date. Groups move on by themselves at midnight.
- A **label** offers its values and *No <label>* (a yes/no label: Yes and No).

### Find by meaning

With the [Retrieval](https://github.com/tkarakai/toolbelt-retrieval) plugin installed and allowed,
the search finds tasks by what they're about too, not only by their words: "teeth" finds *Book the
dentist*. What your words match comes first, as always; up to 20 more tasks close in meaning
follow under **By meaning**, the closest first, within your filters. Allow it in Settings → Plugins
→ OnTrack, under Services (ToolBelt 0.41.0 or newer). OnTrack then sends Retrieval each task's name,
description and updates, except archived tasks, and keeps them in step as you change them;
stopping it there can delete what Retrieval kept. Retrieval runs on your Mac with a local model
(oMLX). Without Retrieval the search works as before. When Retrieval is there but can't find by
meaning, a search says why under **By meaning** and where to fix it: not allowed yet, not running,
or finding by words only because of its model (for example *Finding by words only: oMLX refused
the API key. Fix it on Retrieval's screen*). The line goes by itself within seconds once meaning
works again. Agents reading your tasks with a search get the same tasks by meaning, and the same
line.

The Related pickers find by meaning too (ToolBelt 0.43.0 or newer): type a few words of what a task
is about when you add a related task, pause, and the tasks close in meaning that your words didn't
match follow under **By meaning**, the closest first, or the same quiet line says why it can't.

AI agents connected to Toolbelt can read your tasks, each with search, filters, grouping and
Subtasks choice of its own: what an agent looks at never changes what you see. When you allow it
(Settings → Agent Access, *Read and act*), an agent can also work with your tasks the way you do: create
them through New task, relate, schedule and watch them through their dialogs, move them through the
workflow, settle them, write updates and edit labels. Toolbelt asks you before each change unless
you allow that agent's changes for a while, and always before deleting or before a label edit
that takes values off tasks. When it asks, OnTrack says in its own words what the change will do:
the task and where it moves (from Inbox to Scheduled, until Mon, Nov 30, 9:00 AM), the update's
text, what a delete takes with it (with what it picked for the tasks under it, in the Delete
window's words) and which tasks lose a label value, and **View details**
highlights the task's Workflow field as it will read. An agent moves tasks with their actions
(Start, Accept, Schedule…, Watch…, Settle, Reopen…), not the drawer's Workflow field, which stays yours.
An agent's dialogs are its own, so your open drafts stay yours, and a task an agent opens stays
unread for you. Its changes offer you Undo like your own. The updates it writes and the work it
starts carry its name (`Claude Code`): the drawer shows who wrote each update and splits time
worked between you and each agent, and a popover line's latest update starts with the agent's
name. An agent sees a task's relations and its
updates as lists: it adds to them, and removes a relation or edits or deletes an update by naming
that one in your words ("remove the relation to the donation list"). Asked for something that is
so already, it is told nothing changed rather than that it was done.

Groups show only when they have tasks, except at the top of a Workflow grouping, where each state
you show is there even when empty, as before. Settled and Archived start collapsed. Grouping
goes 10 levels deep at most (Workflow counts two, for Progressing); a filter that would go deeper
can't turn Group by on and says why. Tasks keep Workflow order inside every group (each state's
own order, then Archived). Dragging to reorder the Inbox, To do and Working on works when Workflow is the
last level; elsewhere a drag moves a task between groups.

A task's row doesn't repeat what its group's header says: grouped by a label, the task drops that
label's pill. Its workflow state shows as a pill before its labels whenever Workflow isn't
grouping (or the task, following its parent, is in a different state from its group).

### What tasks are about

With the [World](https://github.com/tkarakai/toolbelt-world) plugin installed and allowed, a task
can say what in World it's about: **World connection** in the drawer and in New task picks the type
first (a person or thing, an arrangement, an event), then which one, as Labels do, and takes
several of each (*Renew Car insurance* connected to the Car insurance arrangement and Blue
hatchback). **Record what happened** then adds it to World's Events, today, about the same people
and things and arrangements. World, allowed to use OnTrack's tasks, lists the open tasks about a
person or thing, an arrangement or an event in its drawer and can make one here, in To do. Allow
each in Settings → Plugins, under Services (ToolBelt 0.41.0 or newer). Something added in World can
be picked at once with ToolBelt 0.47 and a World that says when its subjects change, and otherwise
once you come back to OnTrack. With ToolBelt 0.47, World also hears at once when a task about its
people and things changes here. Without World, a task still shows what it was connected to,
by the names it had. With World 0.1, World connection offers people and things only. With
ToolBelt 0.46 and a World that says where it shows them, clicking a value opens it in World,
selected there; Back (⌘[) returns to the task.

#### Tasks that follow World

A World connection can follow what it names. A task about *Rent, Jan 2027* (a payment due in
World) settles when World says it's paid, settles as **Failed** when it's written off or
**Canceled** when it's no longer due, reopens if the payment is undone, and keeps its due date on
the payment's. The drawer's **Follows World** section lists each subject the task follows, with its
state (*due Jan 1 · €1,200 of €2,000 paid*), its status and what the link does. **How it follows
World…** (L on the task, or E on the subject in Follows World) opens its link policy as plain
choices, each saying what it would do for that subject: **Follow it**, **Settle when it's done**,
**Only its date**, **Don't follow** or **Custom**. Custom starts from the policy you have and shows
each rule: settle, fail or cancel with it; cancel the task when it's archived, deleted or ended;
take one of its dates as the due date, some days before if you like; keep the task open while one
of its conditions is on; and reopen what it closed. **Connect to World…** (C) goes to the drawer's
World connection, so C, then L, links a subject and sets its policy from the keyboard.

- Connecting a task by hand to something with an outcome (a payment or a service due) starts with
  Follow it; a plain person or thing starts with no policy. A task World makes can bring its own.
- **It only undoes its own changes.** Settle, reopen or date a task yourself and that stands: when
  World's state would have changed it, a note says so instead (*Not changed: Rent, Jan 2027 failed
  (World: written off); it was set to succeeded by hand*). Once you set the task's own due date,
  yours wins, and a note says each time World's date moves.
- Every change it makes writes a line in the task's updates, by World (*Settled: Rent, Jan 2027
  succeeded (World)*, *Due date moved: Jan 5, 2027, “Due” of Rent, Jan 2027 (World)*); a reopened
  task or a note also marks the task unread. A task World settled or reopened says why on its row
  and at the top of its drawer, with a link mark (*Settled today, 3:05 PM · Rent, Dec 2026
  succeeded (World: Nothing outstanding)*), until it moves again. A failed or canceled task has a
  Failed or Canceled pill, in Settled too.
- When World can't be reached nothing changes, and the task catches up once it can. Something World
  no longer has counts as deleted. Archived tasks are left alone until they're unarchived.
- It needs a World that says the state of its things (`subjects` 1.7); with an older World, a link
  can still cancel its task when the thing is archived or deleted.

For plugin authors: OnTrack provides `tasks` (API 1.3.0) and uses `subjects` (API 1.0, facets from
1.7). The methods,
their limits and answers are in [docs/architecture.md](docs/architecture.md#what-tasks-are-about).
With `services.changes` (ToolBelt 0.47.0), `tasks` 1.2.0 signals changes: after each save, the ids
(as `about` answers them) of the tasks connected to something whose answer changed (made, renamed,
moved, settled, archived, due date, connection, deleted), or no ids when more than 100 changed at
once. Changes no answer shows, such as labels or descriptions, send nothing. OnTrack asks for
World's catalog again when World signals that its subjects changed (`subjects` 1.3). From 1.3,
`create` takes each subject as an id or as `{ id, policy? }` with an SDK `LinkPolicy`, and `about`
answers each task's link policies (`policies`, by subject id) and how a settled one ended (`outcome`).
Links with a policy read their subjects' record facets with `subjects.get` and reconcile with the
SDK's `reconcile` ([architecture](docs/architecture.md#links-that-follow)).

### Subtasks

A task's **Parent** relation makes it a subtask. The **Subtasks** menu, after the filters, picks
how they show. Like the filters, it's part of your view: Toolbelt keeps it, and agents choose
their own:

- **Off**: every task on a row of its own.
- **Stay in their own group**: subtasks nest under their parent within their own group. A
  parent that's in another group shows above them, dimmed, with its workflow state as a pill. It
  isn't counted and can't be dragged, but you can move onto it with the keyboard and act on it
  like the real task: its keys, menu and drawer are the task's. While one copy is selected, the
  others (and the real task) are softly highlighted.
- **Follow their parent**: a task's whole family sits in its top parent's group, a subtask in a
  different state from the group showing its own as a pill.

**Adding subtasks.** A task's **Children** section is always in its drawer, even with none yet,
and the box at its top adds them: type a name and press ↵, and the box is empty and ready for the
next. Paste a list there (from Notes, a message, a recipe) and a window shows its lines as
subtasks-to-be: bullets, numbers and checkboxes come off, blank lines are skipped, and an
indented line goes under the one above. Some lines start left out, saying why: ticked already
(`[x]`), an open subtask with the same name, or the list's title (the first line, named as the
task or ending in a colon). **Leave out** and **Put back** change that (the lines under a line
left out move up), and **Add 6 subtasks** makes them; up to 50 at once. New subtasks start in
the Inbox, on top, in your order, with the parent's labels; the drawer stays on the parent, and
the toast offers Undo. An agent adds subtasks the same way, its lines added once you allow it.

A parent shows how many of its subtasks are settled (`1/3`). With subtasks on, **⌥→** makes a
task a subtask of the one above it and **⌥←** moves it out a level; dropping a task onto another
makes it that task's subtask. Each offers Undo, and a task can't become its own ancestor.

### Waiting on other tasks

A task in To do or Working on that **Needs** one not settled yet can't go on, so it leaves its
section and shows under what it needs:

```
To do
  #12 Choose the tiles
      #13 Visit the showroom
      ┌ Then
      │ #15 Order the tiles       also needs #40
      │     Then #21 Lay the tiles
      └ #19 Book the tiler        Working on
```

- They're in a box named **Then**, after the task's own subtasks and level with them. It starts
  closed, as one line: `Then 2 tasks`, and `1 overdue` or `1 due soon` when something in it, at any
  depth, is. Clicking the line, or ↵ on it, opens and closes it. Selected, it acts as the task it's
  under. While that task itself is closed, a **Then 2** pill on it says what's inside.
- A task that needs several shows under each. The copies act as the one task, aren't counted in the
  section headers and can't be dragged; selecting one softly highlights the others.
- Two layers show in the list: what waits on a task in the box is under it, marked **Then**. What waits further on is in the drawer's Needed for section.
- Pills name what else it needs, besides the task it's under, with their state's icon.
  **Go to needed task** (**G**, or the ⋯ menu) goes there, asking which when there are several;
  Back (⌘[) returns. With ToolBelt 0.58 or newer, clicking or tapping a pill goes to its task too.
- Its state doesn't change. When the last task it needs is settled it's back in its section, unread:
  `Ready: #12 is settled, nothing it needs is open`. Archiving what it needs frees it too.
- **Start working on it** (P) works all the same: it then stays in Working on (and under what it
  needs) until you move it or it gets another need.
- In Working on, waiting stops its working time and it doesn't stall; both go on once it's free.
- Tasks in the Inbox, Stalled, Scheduled and Watching keep their own row, and show under what they
  need as well. A parent that needs its own subtask stays above it.
- A filter that hides everything it needs leaves it in its own section. A search opens the boxes, and
  gives a match past two layers a row of its own.

### Editing in the drawer

The details drawer edits the selected task in place; there's no dialog to open. → moves into it
(opening it if it's closed) and Esc comes back to the list. From top to bottom:

- The task's **ID**, then its **name**, large: click it (or press E on the task) to rename it; ↵
  saves, Esc puts it back.
- The **description**, right under the name and set in beside a thin line, formatted: click it
  or press ↵ on it to edit the Markdown; leaving it or ⌘↵ saves, Esc puts it back.
- **Workflow**, **Due** and **Labels**, which read as text until you point at them: pick a
  workflow state (Schedule asks until when), a due date, or add, change and remove label pills.
- **Repeats**, after Due, with **Next one**, **Appears** and **Subtasks** once it repeats, and a **Series**
  section further down: see [Repeating tasks](#repeating-tasks).
- A quiet line when it's archived or has time worked. Time an agent worked says so: `2h 30m worked
  by Claude Code in 3 sessions`, or, shared, `3h 10m worked in 4 sessions: you 40m, Claude Code
  2h 30m`.
- Then the sections. Stalled, the relation sections and Updates start open; Series and History
  start closed. Each opens and closes from its title (ToolBelt remembers how you left it, per
  task) and sums itself up on the right of its title, so a closed one still tells you how things
  stand:
  - **Series**, on a repeating task: which occurrence this is and when the next one comes
    (`No. 3 of 10 · next Mon, Dec 14`).
  - **Stalled** or **Stalls soon**, in amber: how long it's been untouched, or when it will stall.
    See [Stalling](#stalling).
  - **Add relationship**, a button of its own: pick the relation (Parent, Child, Needs…), then
    the task (see [Picking a related task](#picking-a-related-task)). Each change offers Undo.
    When the task doesn't exist yet, **New task** under the list opens the New task dialog named
    what you typed, already related the other way round (Needs here reads Needed for there);
    saving it adds the task and the relation, and this task stays selected.
  - A section for each relation the task has: its **Parent**, **Children**, **Needs** and
    **Needed for**, then your own relation types. See [Relation sections](#relation-sections).
  - **Updates**, with how many there are and when the latest was written. The update box stays
    under its title even while it's closed: ↵ on a task in the list lands there (or ⇧U). Write,
    press ⌘↵, and the box is ready for the next one. Open, it lists every update, newest first,
    each saying who wrote it (You, or the agent by name):
    Tab into them, move with ↑/↓, press E (or ↵, or double-click) to edit an update's text in
    place, or ⌫ to delete it. Change times… adjusts when it was added or last updated.
  - **History**, with when the task was last updated: every change to it, newest first, ending
    with when it was created.
- A selected row in a section shows only while the keyboard is in that section: move away and
  the selection goes.
- The task's actions in a dock floating over the bottom of the drawer: its main move (Start,
  Accept, Done for now…) labeled, the other workflow moves as icons (hover for the name and key;
  a wider drawer labels them), then editing and ordering as room allows, and the rest, Archive
  and Delete included, under ⋯ (or press .). Every action is in the row's ⋯ menu in the list, too.

When the window is too narrow for the drawer, Edit, Add update and Relate open their dialogs instead.

### Picking a related task

The task picker shows each task as its row does: its state icon, ID, name and due date (red when
overdue), with its state and labels underneath. It starts with up to five **Suggested** tasks, each
saying why ("Named in this description · Due before this"), then the open tasks in your list's
order, then settled and archived ones, and last, dimmed, the ones it can't take, saying why
("Already needed", "Under this task: would loop"). What's suggested depends on the relation:

- Named in this task's description or an update (by `#12` or by name) counts most, for any relation.
- **Needs**, **Needed for** and your own types: tasks with the same parent; for Needs, ones due
  before this task, for Needed for, ones due after it.
- **Parent**: the current parent's parent, and tasks that already have subtasks.
- **Child**: tasks waiting in the Inbox with no parent.
- Any relation: tasks made within ten minutes of this one, and tasks sharing a label value.

Settled and archived tasks are never suggested, and a task needs at least two of these (or a
mention) to be. Typing searches names, IDs, states, labels and descriptions, suggestions first.
↵ adds the highlighted task; ⌘↵ adds it and keeps the picker open for the next.

### Tasks

A task has an automatic ID, a name, created and last-updated times, an optional due date with an
optional time (local time; a date alone is due at the end of that day), a Markdown description
edited with live styling, a series of updates, at most one value per label (edited as colored
pills), relations to other tasks, and its place in the sections above, including work sessions
for time spent.

Dates use Toolbelt's date picker: type them the way you say them (`fri 5pm`, `+3d`, `next mon`,
`nov 20`), pick Today, Tomorrow, Next Monday or In a week, or move through the month with the
arrow and Page keys; ⌫ clears. Schedule's picker offers the Schedule menu's times as quick picks,
and dates ahead of the task's due date.

### States and keys

A task is in one state at a time, and the table below is every move it can make: the keys, a
drag, the drawer's Workflow and a line's buttons in the popover all go through it, and anything else is refused
with a hint (for example "Bring it back to To do first (P), then start working on it.").
**P** starts work from the Inbox and To do, and otherwise goes one step back: to To do from
Working on and Stalled, and to the task's home (see below) from Scheduled, Watching and
Settled. **T** accepts a task into To do. **Z** and **W** put a task in Scheduled or Watching, or
change the time when it's already there; **S** settles it. Settling is one-way: **S** on a settled
task does nothing, and **P** (Reopen) reopens it. **⇧P** marks a task you're working on stalled;
writing its next step (**↵**) brings it back. **Back to Inbox**, in the ⋯ menu, sends a task back
to be reviewed again.

| From \ key | **P** | **T** | **⇧P** | **Z** | **W** | **S** |
| --- | --- | --- | --- | --- | --- | --- |
| **Inbox** | → Working on | → To do (Accept) | — | → Scheduled (menu) | → Watching (dialog) | → Settled |
| **To do** | → Working on | — | — | → Scheduled | → Watching | → Settled |
| **Working on** | → To do (Done for now, unread) | — | → Stalled | → Scheduled | → Watching | → Settled |
| **Stalled** | → To do (unread) | — | — | → Scheduled | → Watching | → Settled |
| **Scheduled** | → its home (Bring back now) | → To do, when its home is the Inbox | — | change the start date | → Watching | → Settled |
| **Watching** | → To do (stop watching) | — | — | — | change the watch | → Settled |
| **Settled** | → its home (Reopen) | → To do, when its home is the Inbox | — | — | → Watching | — |
| *Archived* | **A** unarchives; E edits, ⇧U adds an update, Delete | | | | | |

Back to Inbox is offered from To do, Working on, Stalled, and from Scheduled and Settled when
their home is To do. From Stalled, ↵ (an update) is the way back to Working on: see
[Stalling](#stalling).

Three rules keep it simple. A move into the Inbox or To do from anywhere but the Inbox marks the
task unread, saying why (Back from Working on, Back from Stalled, Back from Scheduled, Back from
Watching, Back from To do, Reopened from Settled); accepting from the Inbox and P into Working on
read it, since you just chose it. **Z** always asks when (starting from the current start date when it's already
scheduled), and **W** always asks when to check in, whether from the key, a drag or the drawer's
Workflow. Scheduling a task in Watching or Settled needs P first.

The drawer's Workflow lists the same states, in the same order (Inbox, To do, Working on,
Scheduled, Watching, Stalled, Settled), but only those the task can move to from where it is. An
archived task doesn't move until it's unarchived (A); archiving a task in Working on or Stalled
leaves it in To do underneath.

### To do and the Inbox

The Inbox is for what you haven't reviewed yet; To do is for what you have, and took on. A task
is **accepted** once it moves to To do, Working on, Stalled or Watching, and stops being accepted
when it goes back to the Inbox; Scheduled and Settled keep whatever it was. Its **home** is To do
when it's accepted, else the Inbox.

Things that happen on their own mark a task unread, saying why, and move it only when it's out of
sight: a start date arriving brings a scheduled task to the top of its home, and a check-in
brings a watched task to the top of To do. A due date arriving on a hidden task does the same;
on a task you can see, it only marks it unread (`Due now`). A task a check-in brought back stays
watched (an eye mark), so **W** in To do is that check-in. A task you're working on and leave
untouched stalls, and a stalled task you touch goes back to Working on (see
[Stalling](#stalling)).

### Scheduling

**Schedule…** (Z, Scheduled in the drawer's Workflow, or a drag into Scheduled) puts a task out of
sight until a start date. Z's menu offers 3 hours, This evening, Tomorrow 9:00 AM and the start of
next week at 9:00 AM (Next Monday, or Next Sunday where weeks start on Sunday); its dialog asks:

- **Start on**: a date and time (a date alone means 9:00), with the menu's times as quick picks
  and, when the task has a due date, *Day before due*, *3 days before due* and *1 week before due*
  while they're ahead.
- **Then**: where it comes back to, To do (you've taken it on) or the Inbox (you'll review it
  then). It starts at the task's home; a task New task starts in Schedule… starts on To do.

So to start paying property taxes due Dec 10 a week early: give the task its due date, press Z,
pick *1 week before due* and To do. On Dec 3 it's on top of To do, unread: `Start date arrived ·
due in 7 days`, and [due-date reminders](#due-date-reminders) keep at it until it's done. A due
date arriving brings a scheduled task back early.

### Due-date reminders

The Due column shows each due date's day (`Dec 28`, `Today, 5:00 PM`, `Tomorrow`, with the year
when it isn't this one) and, under it, how far off it is (`In 3 days`, `In 2 weeks`, `In 4 months`,
`In 5 hours`; once past, `2 days overdue` while the task is open or `3 weeks ago` once it's done
with). On a phone, where the column doesn't fit, the day moves to the row's second line (`Due
Dec 28`). "Today" is today in the time zone set in ToolBelt's Language & Region.

As a due date nears, an open task's title and Due date turn amber, together, in every workflow
state, until it's settled; once it's overdue they turn red, with the red dot. Title and due date
always share one color (archived tasks are dimmed, both). A task in the Inbox or To do (not started
yet) is also marked unread, saying how soon (`Due in 3 days · not started`, `Due tomorrow at 5:00 PM
· not started`), and again every day until it's due, when `Due now` takes over. Starting work,
scheduling or watching it stops the reminders but not the color; changing the due date starts them
over.

**When it starts** is worked out per task: halfway between when the task got its due date (when it
was made, or when the date last changed) and the date, but never later than Settings' Start
warning (3 days) and never earlier than 30 days ahead. Property taxes due Dec 10 that appear two
weeks early turn amber a week ahead, on Dec 3; a task made the day before it's due warns for the
last 3 days. A task's own **Warn** field, under Due in its drawer, overrides that (1 hour to 30
days; Automatic goes back to the halfway rule) and says when it turns amber; occurrences of a
repeating task copy it from the one before.

For a date without a time the window counts whole days from the start of that day: 3 days before
Dec 10 is Dec 7 at midnight, when its row first says `In 3 days`.

OnTrack's **Settings** has a Due dates section after Stalling, each change saved at once:

- **Remind me before due dates**: on by default.
- **Start warning**: at least this long before it's due, 3 days by default, 1 hour to 30 days. Tasks
  you've had longer warn earlier, from halfway (above).
- **Remind me every**: a day by default, any length up to 30 days, or Never (only the first
  reminder).

### Repeating tasks

A task can repeat: property taxes every Dec 10, a report every Friday, rent on the 1st, a filter
3 months after you last replaced it. A repeating task is a **series**: one rule, and its
**occurrences**, each a task of its own with its own state, updates and time worked.

**Repeats** (in the drawer after Due, and in the New task and Edit dialogs) takes a rule: type
it the way you say it ("every 2nd tue", "every other fri", "last business day of the month",
"dec 10 yearly", "weekly until dec 31 2027", "every 3 days, 10 times") or build it: how often,
every how many, which weekdays, which days of the month or the year, and when it ends. It shows
the next few dates before you close it. Once it repeats, more fields:

- **Next one**: *On schedule* (Dec 10 whenever you paid last year's; every date gets its
  occurrence, even while earlier ones are open) or *After I settle the last one* (one at a time:
  settling dates the next a full period on, so 3 months after you replace the filter; "every other
  Friday", settled on a Wednesday, is the Friday two weeks on; the week or month you settle in
  counts as done). Point at the label for a reminder.
- **Appears** (for a task with a due date): on its due date, or a day, 3 days, a week, 2 weeks or
  30 days before. A task you scheduled ahead of its due date before giving it a rule starts with
  that lead.
- **Subtasks**: *Copy all subtasks fresh* (the default: every occurrence gets the newest one's subtasks,
  unsettled, for a checklist like the monthly close), *No subtasks* (add each occurrence's
  subtasks as they come) or *Move open subtasks only*: when the next one is made, what's still open
  moves to it, keeping everything it has, and what's settled stays where it was. On a schedule the
  next one is made on its date, so the open ones move then even if you haven't settled the last
  one; after time away they're on the newest. Deleting the next one before its date gives them
  back to the one before.

**Giving a task a rule** makes it occurrence 1, right where it is: nothing moves and nothing else
is made. Its date is its due date (or today, without one); the rule decides only the next date.
A task with a due date gives its occurrences due dates; one without gives them none.

**The next occurrence is made when its date comes**, or when it appears, with Appears: a fresh copy
of the newest occurrence (name, description, labels, parent, and its subtasks, fresh and unsettled,
unless Subtasks says No subtasks),
on top of To do, unread: `Repeats · occurrence 2 · due in 7 days`. Nothing waits in Scheduled ahead
of time. With *After I settle the last one*, settling the newest occurrence dates the next one.

- **Nothing is skipped.** If you're away, every occurrence whose date came is waiting in To do;
  settle each the way that fits (done, or dropped).
- **The rule is the series'.** Every occurrence shows the same Repeats, Next one, Appears and Subtasks,
  and you can change them from any of them; a change applies to occurrences still to come, never to
  the ones already there. A new pattern counts from the newest occurrence.
- **Numbers and dates stay.** Each occurrence has a number (1, 2, 3…) and the date it was made
  for, and neither ever changes (an occurrence deleted ahead of its time gives its number back; see
  below). Moving an occurrence's due date moves only that one, even past its
  neighbors; the schedule stays. While a series has only occurrence 1, its due date is where the
  schedule starts.
- **Stopping is ending.** Settle and stop repeating (⋯ menu), or Repeats set to Doesn't repeat,
  ends the rule with the newest occurrence (`until` its date). The occurrences stay a series; set
  an end date later, or remove it, and it goes on from today, with nothing made for the time it
  was stopped. A series of one that stops is a plain task again. A rule's end can't come before an
  occurrence that already exists.
- **Schedule for its time** (⋯ menu) is for an occurrence made ahead of its time, with Make now or a
  long Appears: it goes to Scheduled until the moment it would have appeared, keeping its number,
  date and everything you added to it, and comes back by itself (the Series section says `back Dec
  3, 2027`). Use it when you don't want next year's already in sight.
- **Deleting** an occurrence takes only that one; the series goes on. If it's the newest one and
  its time hasn't come (it was made ahead), its date comes round again: the series takes its
  number back, and when its time comes a fresh occurrence with that number is made, copied from the
  one before. What you added to the deleted one doesn't come back, so the Delete window says so and
  points to Schedule for its time; the toast says when the fresh one appears. Otherwise its date is skipped
  and its number isn't given out again. Deleting the last one takes the series with it (Undo
  brings both back).
- **Repeats don't nest.** Subtasks are copied with each occurrence of their parent, so a task under
  a repeating task (or above one) can't repeat itself, even in a series with No subtasks.

**As soon as I settle it**, offered in the Repeats field above the rules, is for a list you keep
adding to, like groceries: no schedule and no dates. There's always one open: settle it as you
leave the store and the next one is there at once, in To do where the settled one was (on top if
it was elsewhere), already read. Its Subtasks start as *Move open subtasks only*, so what you
couldn't buy is on the next list, and the toast says so (`Groceries No. 9 is ready in To do, with
Olive oil and Dish soap`), with Undo taking back both. Next one and Appears don't show: there are
no dates. Only settling the newest makes the next, and only once.

- **Settled too early?** Reopen the one before while the new one is untouched (still in To do,
  nothing added or changed on it, no update) and the new one goes, its subtasks back where they
  were. Once you've touched it, both stay open.
- **Stopping**: Settle and stop repeating, or Repeats set to Doesn't repeat, as for any series;
  archiving the open one stops it too (its toast says so). Picking As soon as I settle it again
  goes on, at once when the newest is settled. Deleting the open one asks what then: *Start a
  fresh one* (the default: a fresh one, copied from the one before, takes its place) or *Stop
  repeating*.
- **Changing kind**: a rule picked later counts from the newest occurrence, nothing made for the
  time before.
- A task named like several of a series' occurrences means its open one when an agent names it.

**Each occurrence names its period** in a gray ↻ pill right after its name wherever it shows
(the table, the drawer's Series and relation lists; beside the id above the
drawer's name, and in the toast that says it was made), so two occurrences of one series are easy to tell apart. The pill reads
from the date the occurrence was made for, so it never changes: the year for a yearly rule
(`2026`), the month for a monthly or quarterly one (`Dec 2026`), the day for weekly and daily ones
(`Dec 7`, with the year when it isn't this one). A rule with several dates a period says the next
finer one ("Jan 15 and Jul 15 yearly": `Jul 2026`; "the 1st and the 15th": `Dec 15`), and an
occurrence that would read like another of its series says its full date. Its tooltip gives the
rule and the occurrence's number. One that repeats as soon as it's settled has no period: its pill
is its number (`No. 9`), its tooltip when it started.

In a repeating task's drawer, **Next one**, **Appears** and **Subtasks** sit
indented under Repeats, and a **Series** section lists its occurrences, numbered (`3. #15 Pay
rent`), each with the date it was made for (and its due date when that moved) and as in the list:
the one you're looking at has a filled dot and a bold name; click another to go to it. Last comes
the next one, drawn dashed because it isn't made yet (`4. Pay rent · due Feb 1, 2027 · appears
Jan 18, 2027`), with **Make now** to make it ahead of its date (still due on it; Undo takes it
back). While the next waits on settling the newest, it says so and has no button; once the series
has ended, the section says how. A long series lists ten around this one (the two before it, then on to the newest) until
**Show all**, in the section's header, lists every one (**Show fewer** goes back).

### Stalling

Some tasks you start, then stop touching: still yours, still chosen, but not happening. Working
on should mean *now*, so those move to **Stalled**, under Progressing, where you can see them.

- **Amber first.** A task in Working on without an update or edit for 2 days turns its Idle
  for column amber (`2 days`), and its drawer has a *Stalls soon* section saying when.
- **Then it stalls.** After 3 days it moves to Stalled, unread, saying why: `Stalled · untouched
  3 days · stalled 2× before`. Its work session ends, so time worked stays honest. **⇧P** (Mark
  stalled, or a drag into Stalled) stalls a task yourself, read.
- **It reminds you.** While it stays stalled, it's marked unread again every day: `Still stalled ·
  untouched 5 days · stalled for 2 days`.
- **Touching it brings it back.** Only real work counts: an update written or edited, its name,
  description or due date changed, a subtask added or settled. Opening it, reading it, its labels,
  relations or place in a list don't.

A stalled row reads `Untouched 6 days · stalled 3×`. Its drawer has a *Stalled* section: how long
it's been untouched, since when it's stalled, how many times and the next reminder. Then decide:

- **Write the next step** (↵, Write the next step in its actions, or on its line in the popover): the
  smallest concrete thing to do, as an update. Saving it moves the task back to the top of
  Working on. Dragging it back to Working on, or choosing Working on in the drawer's Workflow,
  opens a *Next step* box for the same.
- **Schedule** it (Z) if you're putting it off on purpose; **Watch** it (W) if it turns out you're
  waiting on someone; **P** brings it back to To do, and Back to Inbox to the Inbox when you're no
  longer committed; **Settle** (S) drops it or calls it done.

A task remembers how many times it stalled, so the ones you keep avoiding show.

OnTrack's **Settings** has a Stalling section, each change saved at once. Lengths of time are edited
as days, hours and minutes: ↑/↓ step the part you're on, digits type it, and the menu at the end
offers quick picks.

- **Stall tasks left untouched**: on by default. Off, nothing stalls, warns or reminds, ⇧P isn't
  offered, and Stalled shows only while tasks are still in it.
- **Stall after**: 3 days by default, anywhere from 2 minutes to 30 days.
- **Turn amber after**: 2 days by default, always sooner than Stall after (it can't be set later).
  To stall sooner than amber allows, turn amber earlier first.
- **Remind me every**: a day by default, any length up to 30 days, or Never.
- **Count weekends**: on by default. Off, time on Saturdays and Sundays doesn't count: a task
  touched on Friday at 5 PM with 3 days to stall stalls on Wednesday at 5 PM.

### Watching

Some tasks aren't done but aren't yours to move right now: you signed up and are waiting for the
other side to enable it, or something just needs a look once a month. **Watch…** (W, or Watching…
in the drawer's Workflow, or a drag into the Watching sub-section) puts a task in Watching, from any section,
Settled included. The Watch dialog asks:

- **Waiting on**: who or what, optional, suggesting the names you used before.
- **Check in**: every week (the default), every 2 weeks, every month, every 3 months, every day,
  once, or no reminders.
- **First check-in** (or **Check in on**): a week from today at 9:00 by default, with quick picks.
  Repeats keep its day and time (monthly on the 31st falls on the last day of shorter months).

A watched row reads `Waiting on Cobra team · 3 weeks · next check Thu, Dec 10, 9:00 AM · every
week · checked 2×`. When a check-in comes due, the task goes back to the top of To do,
unread, saying why: `Time to check in · waiting on Cobra team for 3 weeks · last checked 7
days ago · every week`. It stays watched, marked with an eye. Then:

- Nothing's changed: **Watch** it again (W). The dialog is titled *Check in*: it proposes the
  next date on the schedule (a week out for a one-off watch), with quick picks, and takes an
  optional note. A date on the schedule keeps it; another date restarts it from there; No
  reminders turns them off. **Keep watching** writes `Checked in: still waiting on Cobra team.`
  (and your note) as an update and sends the task back to Watching.
- It's on you again: **Start working on it** (P), which ends its watch.
- It's finished: **Settle** (S).

In Watching, **W** changes the watch (not a check) and **P** stops watching: back to To do as an
ordinary task.

A due date arriving brings a watched task back early too. The drawer shows the whole schedule:
since when, how often, the next check-in, and how many times you checked. Use updates for the
history and child tasks for concrete steps; both work as usual on a watched task.

### Updates

Updates record progress on a task: each has the time it was added, the time it was last updated,
a Markdown text and who wrote it: you or an agent, by its name (updates written before OnTrack
kept track don't say). Add them in the details drawer (above). Without the
drawer, **Add update** opens the task's updates in a dialog: write in the editor at the top and
press ⌘↵ to add it; the list below shows every update, newest first, where E edits an update
(its text, when it was added and when it was last updated) and ⌫ deletes it. Last updated moves
to now when you change the text, unless you set it yourself; neither time can be in the future,
and an update can't be last updated before it was added. Deleting offers Undo.

### Labels

A label has a name, a color and a type:

- **Yes/no** labels are either on a task or not (isPersonal).
- **Text** labels pick one value from their list (Priority: High, Medium, Low). With **Allow
  free-form values**, a task can also use a new value, which then joins the list (Project).

The label editor keeps a text label's values in one list: type in the last row to add one
(Return keeps adding; pasting several lines adds one value per line), click a value to rename
it, drag its grip or press ⌥↑ ⌥↓ to move it, and remove it with ×. Each value shows how many
tasks use it. Renaming a value renames it on those tasks (renaming it to another value's name
merges the two); removing one takes it off them, and saving then offers Undo.

**Colors**: a text label draws its values either in one **label color** or **each in its own
color** (the label then shows a rainbow dot instead of a color of its own). Every value gets a color when it's added (one the label uses least, never grey) and
keeps it through renames and moves; with a color per value, click a value's dot to change it.
With one color, the values can instead get their own **intensity** of it, in list order:
strongest first (High · Medium · Low, as Priority does on a fresh install) or lightest first.
Every shade and color keeps its text readable in light and dark themes.

**Copies into new subtasks** and **Copies into the next task in a series** (both on by default)
say which new tasks take the label from the task they come from. A subtask you add gets its
parent's labels that copy into subtasks; a repeating task's next occurrence, and the copies of its
subtasks, keep the labels that copy into a series, each from the task it copies. Turn both off for
a label that records how one task went (Completion), and only the first for one that describes a
single task's own work (Size). Subtasks moved on to the next occurrence keep all their labels.

A fresh install has Project and Status coloring each value, isPersonal, and Priority shading
its values (Status: Todo, In progress, Blocked; done is Settled). Colors show on pills, filter
dots, details and in the task editor's value picker. Deleting a label removes it from every
task.

### Relation sections

In a task's drawer, each relation it has is a section of its own, open to start with (ToolBelt
remembers how you leave it, per task). Children is there even with none yet: its box adds
subtasks (see [Subtasks](#subtasks)). Closed, a section is one line that says how it stands:

- A **bar** with one mark per related task: green for settled (archived counts), gray for being
  worked on (Working on, Scheduled, Watching), amber for stalled, red for overdue, and an outline
  for not started. Past ten tasks, marks of a kind merge into stretches.
- A **line of words**: the task itself when there's one (`#30 Q1 activation push`), otherwise a
  count (`1 of 3 settled`, `All 3 settled`), followed by the task most in trouble (`#38 is 2d
  late`, `+1 more` for the rest), in amber. **Needs** says `Ready` in green once everything is
  settled. **Needed for** says who is held up: `2 waiting · 1 only on this` (the one that needs
  nothing else), and in amber when one of them is due before this task is (`#51 is due Tomorrow,
  before this`).

Open, a section lists its tasks with what the table shows: state, ID, name, labels, due date and
dots. They come in the bar's order (settled, being worked on, stalled, overdue, not started;
your list's order within each), and each task's dot on the section's line has its mark's color,
so a row reads as its place in the bar. On a row:

- Click it (or ↵) to go to that task in the list; the drawer follows.
- Its **Remove relation** button (or **X** on the selected row) takes the relation off both
  tasks, with Undo.

The section's **+** opens the Add relationship picker right there, already set to that relation
(**Add to Children…**), where **New task** makes one on the spot. The Parent section has none: a
task has one parent, and adding a second is refused, naming the one it has. To give a task another
parent, remove the relation and add the new one (or drag the task, or indent and outdent it, in
the list). A section goes away with its last relation; Children stays, saying None yet.

### Relations

A relation type has a name and how it reads from the other task: Parent/Child,
Related to, Supersedes/Superseded by and Needs/Needed for to start with.
**Parent** and **Needs** are built in, marked with a lock in Settings: Parent makes subtasks, and
Needs brings a task back, unread, once everything it needs is settled (`Ready: #12 is settled,
nothing it needs is open`). A need that's met stays listed, as a record of what came first. Rename them as you like
(Epic/Story, say); they can't be deleted. (A [repeating task](#repeating-tasks)'s occurrences
aren't relations: they belong to its series.) A relation is stored
once and shown on both tasks. A task can't be related to itself, and neither Parent nor
Needs relations can go round in a loop (`#1 needs #3 needs #2 needs #1` is refused). Deleting a task removes its relations; a relation type in use can't be deleted.

**Deleting a task** opens a window that shows it large at the top, as the list names it (its number
before its name and an occurrence's period after it), and says in a line what goes with it: its
updates and relations, and what happens to its series. When it has subtasks, the window asks what
happens to them, with two answers side by side that each say what they do: **Keep them** (its
subtasks move to the top level, theirs stay under them) or **Delete them too** (every task under
it goes, at every level). Neither is picked at first, and Delete waits until you pick one. Under the
question it lists every task under it, nested, each saying, once you've picked, whether it will be
deleted or where it will stay, and the button says **Delete task and subtasks** when they go. Undo
brings everything back. An agent asked to delete such a task asks you which you want unless you
said, and its approval shows the answer in the same words with the tasks under it.

### History

Toolbelt (0.14.0 and later) keeps what each change did to your tasks, field by field: which task,
what it was and what it became ("Workflow: Inbox → Scheduled until Dec 2 at 9:00 AM", "Priority:
High → Urgent"), who made it (you, a paired device or an agent) and when. Each task's drawer ends
with its **History**, newest first; Toolbelt's History screen lists every change. Changes to a
task's workflow (moves, schedules, watching, settling, archiving), its fields (name, due date,
description, labels, related tasks set in the drawer, an update's text) and a label's settings can be **reverted**
there, one at a time, long after Undo is gone. A label edit that renames or removes a value shows
on every task it changed, and reverting it puts the label and those values back. A revert is
refused, saying why, when the task changed again since or is gone; a start date or check-in that has
passed since can't come back. Reverting is a change too, so it can be reverted.

Data lives in `ontrack.json` in the plugin's managed data folder. Removing the plugin retains data
unless you choose to delete it. Toolbelt keeps snapshots of all of it, to restore from its History
screen.

### Development tasks for coding agents (dogfooding)

If you keep your own development work in OnTrack, coding agents such as Claude Code, Codex or pi
can take their tasks from it. [`templates/ontrack-tasks`](templates/ontrack-tasks/SKILL.md) is
an agent skill for that. It's a template: no agent loads it from this repository; you copy it
into your agent's skills folder, and copy it again to update it.

1. **Labels.** Create these labels in OnTrack's Settings:
   - **Project**, a lookup label whose values are your repositories' names, in any case
     (`ToolBelt` for `github.com/tkarakai/toolbelt`). Give each development task its Project. A
     repository whose name differs from its project names it with a line `OnTrack project:
     <name>` in its `AGENTS.md` or `CLAUDE.md`.
   - **Assignee**, a lookup label with **Allow free-form values** on, so an agent's name joins
     its values the first time the agent claims a task. Its values are agents' names
     (`Claude Code`, `Codex`, `pi`) and yours: an agent claims a task by setting its own name, and
     a task with someone else's name is left alone. Assign a task to yourself to keep agents off
     it. Names are per agent, not per session, so the list stays short.
   - **Completion** (optional), a lookup label with values such as `Achieved` and `Abandoned`:
     agents set `Achieved` when you let them settle a task.

   Anything that grows every day (branches, worktrees, PRs, CI) goes in the task's updates as
   Markdown with links, not in labels. There's no estimate label.
2. **Tasks.** Accept the tasks an agent may take into **To do**, unassigned. Agents leave the Inbox
   alone, so it stays yours to review; they file what they find along the way there.
3. **Toolbelt.** Use ToolBelt 0.28.1 or later: agents' label changes carry the values they read,
   so two agents can't both claim a task and nobody's change is overwritten unseen, and one
   approval covers a whole move on a task (claim, start and plan; an update and Watching). Turn on
   Settings → Agent Access → Let agents use ToolBelt, and let agents act on OnTrack. The skill
   runs the `toolbelt` command of `/Applications/Toolbelt.app` (`TOOLBELT_APP` points it
   elsewhere).
4. **The skill.** Copy the template into your agent's skills folder, where every session finds it:

   ```sh
   cp -R templates/ontrack-tasks ~/.claude/skills/    # Claude Code
   cp -R templates/ontrack-tasks ~/.agents/skills/    # Codex and pi
   ```

   Other agents name themselves in Toolbelt's approvals by setting `TOOLBELT_CLIENT` (Claude Code
   is recognized; Toolbelt 0.25.0 or later shows the name).

Then, in a repository, ask the agent what's next or to pick up a task (`pick up #109`). It resumes
a task assigned to it first; otherwise it lists the free To do tasks of that repository's project
(and says so and stops when there's no such project). For the task you choose it sets Assignee to
its name and starts working on it, in one approval; if another agent got there first, it's told
and picks another. It adds Markdown updates as it goes (its plan, branch, PR link, CI, the merge),
marks the task stalled when it needs your decision, and watches it while its PR waits for your
review. Nothing wakes an agent: tell it to check on the task and continue, and it reads your
updates as answers. When the PR is merged it offers to settle the task, with Completion
`Achieved`; settling stays yours to allow. Toolbelt asks you before each change, as for any
agent.

## Develop and maintain

Read [the architecture](docs/architecture.md) and [agent instructions](AGENTS.md).

```sh
bun install --frozen-lockfile
bun run typecheck
bun test
bun run package
bun scripts/verify-package.ts
```

Releases follow [docs/releases.md](docs/releases.md).
