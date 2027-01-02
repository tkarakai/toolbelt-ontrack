# Changelog

## Unreleased
- **What comes after a task is now in a box under it, named *Then***, level with the task's subtasks and after them, instead of behind a *Needed for 2 tasks* line with its tasks a level further in. Closed, it's one line that says how many tasks follow and whether any is overdue or due soon; click it to open it. What waits on a task in the box is right under it, marked *Then* too. A copy no longer repeats which task it's under, only what else it needs. The box needs ToolBelt 0.60; older versions show the same rows without it.
- In the drawer, an overdue task in a relation or Series section has one red dot, on the section's line, instead of a second one before its number. With ToolBelt 0.60, the blue unread dot comes after the name there, so numbers and names line up.
- **Going to a task your filters hide now opens it**, from a needed task's pill, **Go to needed task** (G) or a related task in the drawer. It joins the end of the list under *Hidden in this view*, and goes once you select another task or change the search or filters. A search is cleared, so the task shows in its place. Before, a message only said it was hidden.

## 0.50.0 — 2027-01-02
- **Tasks that wait on another show under it.** A task in To do or Working on that needs one not settled yet leaves its section and shows under each task it needs, behind a *Needed for 2 tasks* line, closed until you open it. So To do and Working on list what you can do now. The line says when something under it is overdue or due soon, and opens two layers deep; the drawer has the rest. Once what it needs is settled, the task is back in its section, *Ready*. The task itself doesn't change: start it anyway (P) and it stays in Working on. Inbox, Stalled, Scheduled and Watching tasks keep their own row as well.
- A row names the open tasks it needs in pills: *Needs #12*, then *Also needs #40* with that task's state icon. **Go to needed task** (G) goes to it, asking which when there are several; on a computer, Back returns. With ToolBelt 0.58 or newer, the pills themselves go there: *Needs #12*, *also needs* #40.
- While a task you're working on waits for what it needs, its working time stops and it doesn't stall. It goes on once it's free.
- Needs can't go round in a loop any more: a relation that would make one is refused, naming the tasks. Tasks already in a loop keep their own rows, marked *In a loop*.

## 0.49.1 — 2026-12-30
- Rebuilt with updated development dependencies (Bun types 1.5, TypeScript 7.1). What OnTrack does is unchanged.

## 0.49.0 — 2026-12-22
- **A relation type's dialog shows how it reads, first.** New and Edit relation type start with a tinted box holding the example sentences ("#23 Child of #12 (its Parent)") and its limits, which change as you fill in the fields below. It was the dialog's last section.

## 0.48.1 — 2026-12-21
- **Overdue shows red on a phone too.** Where the Due column moves to the task's second line, an overdue date keeps its red (*Due Dec 26 · overdue*), as in the column. *· overdue* stays, so it reads without color and to a screen reader. Needs ToolBelt 0.51 or newer; older ToolBelts write that line uncolored.
- A long Series section's **Show all** and **Show fewer** say so on their buttons instead of only as a tooltip on chevrons beside the section's own. Needs ToolBelt 0.51 or newer; older ToolBelts show the icon alone.
- Built with ToolBelt SDK 0.40.0 (was 0.39.0). Its test host now stops the plugin when a test closes it, so OnTrack's own test wrapper is gone.

## 0.48.0 — 2026-12-21
- **Due dates fit on a phone.** The Due column now shows the day first (*Dec 28*, *Today, 5:00 PM*) with how far off it is under it (*In 3 days*, *1 day overdue*); a date that has passed says so (*Dec 26 · overdue*, *2 days ago* under it). Where the column doesn't fit, as on a phone, the day moves to the task's second line (*Due Dec 28*, *Due Dec 26 · overdue*), so task names keep their room. Needs ToolBelt 0.50 or newer; older ToolBelts drop the column on narrow screens, as before.
- **"Today" follows your time zone.** Today, overdue, due soon, Schedule's times, check-ins and repeating periods count in the time zone set in ToolBelt's Language & Region, not the Mac's.
- **Updates from World read more naturally**, with dates in your format: *Settled: Rent, Jan 2027 is done (World)*, *Due Jan 5, 2027: “Due” of Rent, Jan 2027 (World)*.
- Series and related-task lists, and World events in World connection, write their dates in your format (*Sep 15, 2026* instead of *2026-09-15*).
- A label's Type (Text, Yes/no) and a relation type's To how many (Many, One) are side-by-side choices you can move through with the arrow keys. Needs ToolBelt 0.50 or newer; older ToolBelts show a dropdown.
- Built with ToolBelt SDK 0.39.0 (was 0.38.0).

## 0.47.0 — 2026-12-21
- **Dates and times follow ToolBelt's Language & Region.** Due dates, check-ins, Schedule's times, row lines, the drawer, updates and popover lines use your date order and 12- or 24-hour clock, and weeks start where you say: Z's menu offers *Next Monday 9:00 AM* or *Next Sunday 9:00 AM*, and weekly repeats count from that day. A change there shows at once. Needs ToolBelt 0.49 or newer; older ToolBelts follow the Mac's formats, with weeks from Monday, as before. Updates from World write dates as you read them (*Due date moved: Jan 5, 2027*).
- **A task World settled or reopened says why at a glance**: its row and the top of its drawer read *Settled today, 3:05 PM · Rent, Dec 2026 succeeded (World: Nothing outstanding)* with a link mark, and its updates are by World. Failed and canceled tasks carry a Failed or Canceled pill, in Settled too.
- **How it follows World is plain choices.** The policy dialog shows Follow it, Settle when it's done, Only its date, Don't follow and Custom as cards, each saying what it would do for that subject (*keeps the due date in step with it (Dec 20)*); the rules show only under Custom, which starts from the policy you have. From the keyboard, C goes to World connection and L opens how the task follows World.
- **Tasks follow what they're about in World.** A task connected to a payment or service due in World settles when World says it's done, settles as Failed or Canceled when it failed or was called off, reopens if it opens again, and keeps its due date on World's. Each link has a policy you can see and change in the drawer's new **Follows World** section: presets (Follow it, Settle when it's done, Only its date, Don't follow) and the details underneath, also for agents with your approval. Connecting one by hand starts with Follow it; a plain person or thing starts with none. What you change by hand stands, with a note; every automatic change writes its reason in the task's updates (*Settled: Rent, Jan 2027 succeeded (World)*). Needs a World that says the state of its things (`subjects` 1.7). Data schema 17.
- `tasks` API 1.3.0: `create` takes a link policy per subject (`{ id, policy }`, the SDK's `LinkPolicy`), and `about` answers each task's `policies` and a settled task's `outcome`. Callers sending plain ids work as before (SDK 0.37.0).
- **World's happenings are events.** World connection's third type is Event, and Record what happened adds an event to World's Events, as World now names them. It works with older Worlds too: their happenings show as events, and tasks already connected to one stay connected.

## 0.46.0 — 2026-12-21
- **Add a task right into a group.** When the list is grouped, hovering a group's header shows a + at its right end: it opens New task already in that group, with the groups above it too. Under To do › Priority High the new task starts in To do with Priority High; under Progressing it starts as Working on. With a group header selected, N does the same. Under Settled it starts settled. Stalled and Archived have no +, as a new task can't start there, and a due date group leaves the due date empty. Needs ToolBelt 0.48 or newer.

## 0.45.0 — 2026-12-20
- **Changes show up at once between OnTrack and World.** A task you make, rename, move, settle, delete or connect differently shows up in World right away, and a person, thing, arrangement or happening added or changed in World can be picked in World connection right away, without coming back to OnTrack first. Needs ToolBelt 0.47 or newer (and, for World's changes, a World that says when they happen); otherwise both catch up as before.
- `tasks` API 1.2.0: OnTrack tells consumers which tasks changed (capability `services.changes`, SDK 0.35.0).

## 0.44.0 — 2026-12-20
- **World connection opens World.** Click a person, thing, arrangement or happening in a task's World connection and World shows it, selected; Back (⌘[) returns to the task. Needs ToolBelt 0.46 and a World that supports it.
- **OnTrack's Settings live in ToolBelt's Settings.** With ToolBelt 0.46, labels, relation types, stalling and due-date reminders are under Settings → Plugin settings → OnTrack, also reached by the cog in OnTrack's header. Older ToolBelts keep them as a tab (without its ⌘S shortcut).
- `tasks` API 1.1.0: each task says the OnTrack screen that shows it (`screen`), so World can open it there.
- **Updates and time worked say who did them.** Each update in the drawer says who wrote it, you or an agent by its name, and time worked is split between you and each agent (`3h 10m worked in 4 sessions: you 40m, Claude Code 2h 30m`). A popover line's latest update starts with the agent's name. Updates written before this version don't say who wrote them. Data schema 16.
- **About is now World connection**, and it reaches World's arrangements and happenings too: pick the type first (a person or thing, an arrangement, a happening), then which one, as with labels, with each one's icon and kind, and several of each. A task made from World's arrangement or happening is connected to it. **Record what happened** records to the people and things and arrangements a task is connected to. Arrangements and happenings need World 0.2 or newer; with World 0.1, World connection offers people and things, as before.

## 0.43.0 — 2026-12-19
- **What tasks are about**: with the World plugin installed and allowed (Settings → Plugins, under Services), a task's **About** picks the people, things and places it's about from World, in the drawer and in New task, and **Record what happened** adds it to World's Happenings. World can list the open tasks about a person or thing and make one in OnTrack, in To do: OnTrack provides the `tasks` service (API 1.0.0) for it. Without World, a task still shows what it was about, by name. Needs ToolBelt 0.41.0 or newer.
- Labels say which new tasks they copy into: **Copies into new subtasks** and **Copies into the next task in a series**, two switches in the label editor, both on by default (as before). Turn them off for a label that belongs to one task only: with both off, a Completion label isn't on a new subtask or on the next occurrence of a repeating task; with only the first off, Size stays off new subtasks but carries over to the next occurrence. The subtasks dialog names the labels the new subtasks get, and the approval of a label edit says what stops copying.

## 0.42.0 — 2026-12-17
- **The Related pickers find by meaning too.** When you add a related task, type a few words of what it's about and pause: the tasks close in meaning that your words didn't match follow under **By meaning**, the closest first, as on the Tasks screen. When Retrieval isn't allowed or can't find by meaning, a quiet line there says why. Needs ToolBelt 0.43.0 or newer; older versions find by words, as before.

## 0.41.0 — 2026-12-17
- **Find by meaning** says why when it can't: if Retrieval is allowed but finding by words only, for example because oMLX refused its API key or isn't reachable, a search shows one quiet line under **By meaning** with Retrieval's reason and where to fix it (*Finding by words only: oMLX refused the API key. Fix it on Retrieval's screen*). A search that fails, takes too long, or finds Retrieval stopped says so too. The line goes by itself within seconds once meaning works again. Agents reading your tasks see the same line.
- **By meaning** lists up to 20 tasks instead of 3, the closest first, after your words' matches and within your filters.

## 0.40.0 — 2026-12-17
- **Find by meaning**: with the Retrieval plugin installed and allowed (Settings → Plugins → OnTrack, under Services), the search finds tasks by what they're about too, not only by their words. Your words' matches come first as always; up to three tasks close in meaning follow under **By meaning**, within your filters. OnTrack sends Retrieval each task's name, description and updates, except archived tasks, and keeps them in step as you change them. Agents reading your tasks with a search get the same. Without Retrieval, or while its model isn't running, the search works as before; installed but not allowed, a search says where to allow it.

## 0.39.0 — 2026-12-17
- On a phone or other touch screen, swipe a task sideways for its quick actions. Swiped right, a task offers its next step: **Start working on it** (and **Accept** in the Inbox), **Done for now**, **Back to To do** (and **Write the next step**) when stalled, **Bring back now**, **Stop watching**, **Reopen**, or **Unarchive**; a scheduled or settled task you haven't accepted offers **Accept** first. Swiped left, it offers **Settle**, **Schedule…** and **Watch…**, as the task allows. Swipe all the way to run the first: right for the next step, left to settle (Undo brings it back). Delete stays in the ⋯ menu. Needs ToolBelt 0.41.0 or newer; nothing changes with a mouse or keyboard, or on older versions.
- Built with ToolBelt SDK 0.32.0 (was 0.30.0).
- Adding subtasks is one line each: a task's **Children** section, always in its drawer now, has a box at its top. Type a name and press ↵, and it's a subtask; the box is ready for the next. New subtasks start in the Inbox with the parent's labels, the drawer stays on the parent, and the toast offers Undo.
- Paste a list into that box and its lines become subtasks, after a look: bullets, numbers and checkboxes come off, indented lines go under the one above, and ticked lines, subtasks you already have and the list's title start left out. Leave any line out or put it back, then **Add**.
- Agents can add several subtasks in one step, one per line; the approval shows them nested under the task.
- A task's drawer opens with its Stalled, relation and Updates sections open; Series and History start closed. Each stays as you leave it. A section you closed no longer reopens by itself when you add to it.
- Needs ToolBelt 0.41.0 or newer.

## 0.38.0 — 2026-12-16
- Deleting a task with subtasks no longer assumes you'll keep them: neither **Keep them** nor **Delete them too** is picked at first, and Delete waits for your answer. The same goes for the open task of a list that repeats as soon as it's settled: **Start a fresh one** or **Stop repeating**.
- An agent asked to delete such a task asks you what happens to the tasks under it, unless you said. Its approval shows the answer in the Delete window's own words, with the tasks under it nested below, in red when they go too, and "Delete 6 tasks" when they do. It no longer lists each subtask's "Parent of" link or repeats every task's details. Before, the answer was only visible under Look.
- An agent deleting a task without subtasks presses Delete in one go instead of only opening the window and saying it deleted the task.
- Needs ToolBelt 0.40.0 or newer.
- **Move open subtasks only** works for repeats on a schedule too (daily, weekly, …): when the next one is made on its date, what's still open moves to it, even if you haven't settled the last one, and what's settled stays. Deleting the next one before its date gives them back to the one before; the Delete window says so. A repeating task now has one Subtasks field with all three choices.

## 0.37.0 — 2026-12-16
- A repeating task's **Subtasks** choices say plainly what they do: *Copy all subtasks fresh* (was Copy to each one) and *No subtasks* (was Start each one empty).
- A task can now repeat **as soon as you settle it**, for a list you keep adding to, like groceries: pick it in Repeats, above the rules. There's always one open: settle it and the next is there at once, in To do where the settled one was, already read, numbered (`No. 9`) instead of dated. Its Subtasks start as the new **Move open subtasks only**: what's still open moves to the next one and the toast names it (`Groceries No. 9 is ready in To do, with Olive oil and Dish soap`); Undo takes back both. Move open subtasks only is offered for After I settle the last one too.
- Settled one too early? Reopen it while the new one is untouched and the new one goes, its subtasks back where they were. Archiving the open one stops the series (the toast says so, with Undo); deleting it asks whether to **Start a fresh one** or **Stop repeating**.
- Needs ToolBelt 0.39.0 or newer. Built with ToolBelt SDK 0.29.0 (was 0.28.0).

## 0.36.0 — 2026-12-15
- Relation types read from the task that has the relation: Parent / Child is now **Child of** / **Parent of**, so "#23 Child of #12" says what it means. On a task's page the sections still read Parent and Children: each side of a relation type can be shown under a short name of its own ("called"). A Parent / Child type you renamed keeps your names.
- A relation type can say **When to use** it, in a sentence written from the task that has it (optional). It shows in Settings and tells agents when to choose it. New installs start with one for each relation type they come with.
- A relation type can limit how many tasks each side takes: one or many (many is the default). "Duplicate of" can take one original while an original has many duplicates; one that reads the same both ways can pair tasks up. Adding one more is refused, naming the one there, and the Related picker shows such tasks as unavailable ("Has its Parent"). Child of keeps its one Parent and Needed for stays unlimited; built-in limits can't change.
- Tightening a limit that tasks are already over lists them in the relation type's window, each choosing the relation it keeps; Save removes the others, and Undo brings them back.
- Agents connected to ToolBelt learn each relation's limits from both sides (a task has one Parent; the other task must not have one yet), what each task calls the other, and when to use it. They can create and edit relation types too; when an agent tightens a limit, the approval says how many relations go, and each task keeps its first.
- The relation type window is now one part per task: how this task relates, to how many, and what it calls the other; then the same for the other task (left out when it reads the same both ways), with an example of how it will read. Settings lists both sides and how many each takes, and its New relation type button is filled like New label.
- Delete now opens a window that says which task you are deleting, so it's clear on a phone, where the list behind it is blurred: the task large at the top, never cut short, with its number before its name and, on a repeating task's occurrence, its period after it, and a line saying what goes with it (its updates and relations) and what happens to its repeat.
- Deleting a task can now delete every task under it too, at every level. When the task has subtasks, the window asks what happens to them, with two answers side by side that each say what they do: **Keep them** (the default: its subtasks move to the top level and theirs stay under them, as before) or **Delete them too**. Below, it lists every task under it in a frame, nested as in the list, each saying what will happen to it; the frame turns red and the button says **Delete task and subtasks** when they go. Undo brings them all back. Agents can do the same, and the approval asks you with every task listed.
- Needs ToolBelt 0.38.0 or newer. Built with ToolBelt SDK 0.28.0 (was 0.27.0).

## 0.35.0 — 2026-12-15
- Agents now see a task's relations and its updates as lists of things, each with actions of its own, instead of as a value to overwrite. They add a relation or an update, and remove a relation or edit or delete an update by naming that one in your words ("remove the relation to the donation list"). An agent that tried to remove a relation by clearing the Related field used to be told it was done when nothing had changed; it is now told to remove that relation itself.
- A task has one parent, and adding a second is now refused, naming the parent it has, for you and for agents: remove that relation first, then add the new one. Before, a second Parent was added next to the first, though the Parent section's button read Change parent…; that button is gone. Moving a subtask in the list (dragging, indenting, outdenting) works as before. A new task can't be given two parents either.
- Asked to add a relation a task already has, an agent is told it was there already and nothing changed, instead of "done". When it adds several and one can't be added, it is told which were added, which were there and which failed, with the reason.
- Agents read with each relation whether it makes a subtask and whether it has a limit, and that moving a subtask to another parent is two steps: remove its Parent, add the new one.
- Asking to put a task under its own subtask is refused as the loop it would be, naming both tasks, instead of as a relation the tasks "already have"; two tasks already related the other way round (one needed for the other) are told so.
- Needs ToolBelt 0.37.0 or newer.
- Built with ToolBelt SDK 0.27.0 (was 0.26.0).

## 0.34.0 — 2026-12-15
- OnTrack now tells ToolBelt exactly what its screens offer, and agents connected to ToolBelt learn OnTrack from that instead of from what its screens happened to show: which tasks offer each action (by a task's state and whether it is archived, accepted, repeating and so on), the fields of the New task, Schedule and Watch windows, and what a task's drawer takes. ToolBelt checks every OnTrack screen against it. Needs ToolBelt 0.36.0 or newer.
- Agents have one way to make each change: they set a task's fields in its drawer, relate tasks with its Related field and add an update with its text. The Edit, Relate and Updates windows are for you. Agents create and edit labels in Settings as before; when an edit would take a value off tasks, you are asked first.
- Agents read when a task offers Accept as the two cases it is (in the Inbox, or Scheduled or Settled and not yet accepted) instead of as one combined condition, and Back to Inbox the same way (in To do, Working on or Stalled, or Scheduled or Settled and accepted). "Accepted" now means to agents what it means in OnTrack: you took the task on. The same tasks offer both actions as before.
- Asked for a shopping list, a packing list, a reminder or a note to self, an agent more often adds it as a task at once, instead of asking whether it should be a task, saying ToolBelt has no such thing, or making a label: OnTrack's map now says that starting or keeping a list means adding one task named for it, and that a reminder or a note to self is a task too.
- Built with ToolBelt SDK 0.26.0 (was 0.25.0).

## 0.33.1 — 2026-12-14
- Agents connected to ToolBelt, the Assistant included, more often create a subtask in one step when you ask for one ("add ordering the catering as a subtask of the team offsite"), instead of first searching for the other task (and then copying that task's labels onto the new one). OnTrack now tells them what its relations mean (Parent makes the new task a subtask of the task named, Needs makes it wait for it) and that the other task goes by your words for it. The relations' meanings reach agents on a ToolBelt newer than 0.34.0; nothing changes on your screens.
- The `ontrack-tasks` skill reads OnTrack's map (`toolbelt map ontrack`) once per session to learn its actions, the fields of their dialogs and the values each label takes. A ToolBelt that has the map leaves those out of what it prints for a task or a list; on an older ToolBelt the skill finds them there, as before. Copy the template into your agent's skills folder again to get it.

## 0.33.0 — 2026-12-13
- Focus on a few sections of the task list and nothing else (ToolBelt 0.32.0 or newer). Press the ◎ button on a section's header, or `F` with the header selected, and only that section stays: the other sections, the filter row, the sidebar and the tabs are put away. Add more sections from the bar at the top, for example To do and Working on together. Press Esc twice to leave; ToolBelt remembers your focus across your devices. Older ToolBelt versions show the list as before.
- Built with ToolBelt SDK 0.23.0 (was 0.21.0).

## 0.32.1 — 2026-12-13
- Built with ToolBelt SDK 0.21.0 (was 0.20.0). Revertible actions are declared with the SDK's new `revertible: true` spelling instead of the deprecated `revert: true`. Nothing changes for you: Revert works as before, on any ToolBelt version.

## 0.32.0 — 2026-12-12
- The `ontrack-tasks` skill asks you once for each move on a task instead of once per change: claiming, starting and the plan update come as one approval, and so do an update with Stalled or Watching, picking it up again, and giving it back. Needs ToolBelt 0.28.1, which runs several changes to one task in one batch; copy the template into your agent's skills folder again to get it.

## 0.31.0 — 2026-12-12
- When an agent asks to create a task, the approval in ToolBelt leads with "Create a task" and the task's name, with its workflow, due date, labels and relations on green pills, and Details lists everything the new task will have. It no longer shows a number for a task that doesn't exist yet. Needs ToolBelt 0.28.0 for the full layout.
- Every other change an agent asks for gets the same treatment: settling and the other workflow moves, scheduling, watching, editing, updates, relations, deleting, and labels and relation types in Settings. The approval names what happens ("Settle", "Remove a label", "Edit the description"), marks which of the task's facts change, and Details shows each change before and after with what stays as it is. Deleting shows the whole task that goes.
- The edit dialog is titled "Edit task" (it was "Edit #" and the task's number).

## 0.30.0 — 2026-12-12
- Coding agents such as Claude Code, Codex or pi can take your development tasks from OnTrack: copy the `ontrack-tasks` skill template from this repository into your agent's skills folder and create the Project and Assignee labels (see the README). In a repository, the agent resumes the task assigned to it, or claims a free To do task of its project by setting Assignee to its name (another agent that got there first wins, and nothing is overwritten); it starts it, adds Markdown updates with its branch and PR links, watches it while the PR waits for your review, files what it finds along the way in the Inbox, and offers to settle it once merged, asking you in Toolbelt before each change. Needs ToolBelt 0.27.0.
- The README points to Settings → Agent Access, Toolbelt's current name for the agents tab.
- Built with ToolBelt SDK 0.19.0 (was 0.18.0). An agent's change to a task's field (a label, the name, the due date) is refused, instead of overwriting it, when the field changed since the agent read it (with ToolBelt 0.27.0). A label change also keeps the task's other labels as they are, even if one changed meanwhile.

## 0.29.0 — 2026-12-11
- **A repeating task can start each occurrence without subtasks.** Its new **Subtasks** field, under Repeats, is *Copy to each one* (as before) or *Start each one empty*, for a weekly shopping list whose items change every time. Like the rest of the rule, it's the series' and applies to occurrences still to come.
- When an agent asks to save the Edit dialog, the approval now says how the task's repeat changes (it left it out before); New task's says when each occurrence starts without subtasks.

## 0.28.0 — 2026-12-09
- **OnTrack stays quick with a thousand tasks or more.** A task's details are sent only when you look at it, so a long list no longer fails with "Protocol complexity limit" on the Mac or your phone, and the list draws in a fraction of the time.
- **Older** at the end of the list counts the settled and archived tasks it leaves out: it shows the 100 most recent at first, and **Show 100 more** brings more in, up to 700 tasks in the list. Search or filter to reach the rest.
- The Related picker shows the drawer's own task under *Can't add* as *This task*, and lists settled and archived tasks more simply (their state, without labels or due date).
- Needs ToolBelt 0.23.0 or newer.

## 0.27.0 — 2026-12-08
- **Stalled is the last section under Progressing**, after Scheduled and Watching, in the task list, the Workflow filter and the drawer's and new task's Workflow choices.
- An empty description's hint says **Markdown works**, like the Add an update box.

## 0.26.0 — 2026-12-08
- **The Due column says how far off each due date is**: `In 3 days`, `In 2 weeks`, `In 4 months`, `In 5 hours`, or once it's past, `2 days overdue` (or `3 weeks ago` for a finished task), with the date and time on the line under it.
- **A task's title and due date are always colored together**: amber as the due date nears, red once it's overdue, dimmed when archived, never one without the other.
- **A nearing due date stays amber until the task is settled.** Starting work on it, scheduling it, watching it or moving it back keeps the color; only the unread reminders stop once you've started.
- **Warnings start earlier for tasks you've had longer.** A task now turns amber halfway between when it got its due date and the date: property taxes that appear two weeks early warn for the last week. Settings' **Start warning** (formerly Start reminding, 3 days) is the latest it starts, 30 days the earliest. A task's new **Warn** field, under Due in its drawer, sets its own time and says when it turns amber; occurrences of a repeating task copy it. Reminders for tasks in the Inbox and To do follow the same start.
- **Due-date warnings for a date without a time start on the right day**: 3 days before Dec 10 is now Dec 7 at midnight, when the row first says `In 3 days`, not the evening of Dec 7. Reminders start then too.

## 0.25.0 — 2026-12-07
- **Tasks that need a look show as lines in ToolBelt's menu bar popover**, among your other tools', replacing OnTrack's quick view: overdue tasks first (*Due yesterday*), then tasks due later today with their time, then the other unread tasks, each saying why it came back (a schedule ending, a check-in, a task it needed being settled, a stall or a reminder). Only tasks in the Inbox, To do, Working on and Stalled show, 20 at most. A line carries the task's first label; opened, it shows the first line of the description, the due date, status, labels, who it waits on and the latest update.
- **A line's buttons act without opening the window**: **Work** (**Done for now** on a task you're working on), **Settle** and **Until tomorrow**, each with Undo on the line. **Write the next step** on a stalled task and **Keep watching** on a task back from a check-in open the main window on the task, in their box.
- The quick view's New task line, Add update prompt and custom Schedule… are gone with it; they stay in the main window (N, the drawer's update box, Z). The `quick-task` action is removed.
- Requires ToolBelt 0.20.0 (SDK 0.17.0).

## 0.24.0 — 2026-12-07
- **Done with a task, the list moves on.** After Watch… or Keep watching, Schedule… (or a Schedule menu pick), Settle or Archive, the next task is selected, so the drawer shows it. On a phone, the details sheet closes instead of staying open on a task you're finished with. Moving a task between the Inbox, To do and Working on keeps it selected. This needs ToolBelt 0.19.0; on older versions the selection stays where it was.
- Uses SDK 0.16.0.
- The list's **Idle** column is now headed **Idle for**, which says what its durations mean (`Idle for 3 days`).
- **The drawer no longer loses why a task came back.** A task a check-in, a schedule ending or a reopen brought back to the Inbox or To do used to show its blue *New ·* line for under two seconds, until it was marked read. Now the line stays: once the task is read it turns muted and says how long ago it came back (`Time to check in · waiting on Cobra team for 6 days · … · 2 days ago`). It goes away when the task moves again.
- **Schedule for its time**, in a repeating task's ⋯ menu, for an occurrence made ahead of its time (with Make now or a long Appears): it goes to Scheduled until the moment it would have appeared, keeping its number, date and everything you added to it, and comes back by itself. The Series section shows when a scheduled occurrence is back (`back Dec 3, 2027`).
- **Deleting the newest occurrence before its time no longer skips its date.** The series takes its number back, and when the date comes a fresh occurrence with that number is made, copied from the one before. Delete asks first, says what you added won't come back and points to Schedule for its time; the toast says when the fresh one appears. Deleting any other occurrence still skips its date.

## 0.23.0 — 2026-12-07
- **The list's When column is now Idle**, with one meaning on every row: how long since real work on the task (`3 days`, `under an hour`). In the Inbox that's how long a task has waited for you; Working on and Stalled turn amber as before, Scheduled and Watching are muted, Settled and Archived leave it empty. When was a different moment per state (last edited, working since, back on, next check-in, settled), told apart only by an icon.
- **The moment a state turns on is now spelled out on the row's second line**, ahead of the description: `Back Mon, Dec 14, 9:00 AM`, `Working since today, 10:20 AM`, `Stalled since Mon, Dec 7, 9:00 AM · stalled 2×`, `Settled Nov 30, 4:00 PM`, and a watched task's line names its next check-in.

## 0.22.0 — 2026-12-07
- **A calmer, tidier task drawer.** The description now sits right under the task's name, set in beside a thin line, ahead of Workflow, Due and Labels. Every section (Series, Stalled, each relation, Updates and History) starts closed and sums itself up on the right of its title, so a closed drawer still says how things stand: Series names this occurrence and the next date (`No. 3 of 10 · next Mon, Dec 14`), Stalled how long it's been untouched, Updates how many there are and when the latest was written, History when the task was last updated.
- The **update box stays visible** under Updates even while the section is closed, so ↵ on a task can always write one.
- **History ends with when the task was created**, in the same day-and-time style as its other entries. The separate *Created … · changed …* line is gone.
- **Add relationship** is a button of its own, just above the relation sections, instead of a Related property. A section's **+** is now a filled button, so it can't be mistaken for the section's arrow, and it opens the picker right where you clicked.
- A drawer section's rail now runs under its title, and a selected row in a section shows only while the keyboard is there.
- **A better task picker for relationships.** Each task shows as its row does: state icon, ID, name, due date (red when overdue), its state and labels. Up to five **Suggested** tasks come first, each saying why (named in this task's description or updates, the same parent, due before or after it, the current parent's parent, an Inbox task with no parent, made together, a shared label), then open, settled and archived tasks. Those it can't take show last, dimmed, saying why ("Already needed", "Under this task: would loop"). Search also finds descriptions; ⌘↵ adds one and keeps the picker open.
- **The drawer's buttons are now a floating dock**: the main move labeled, the other moves as icons with their name and key on hover (labeled in a wider drawer), and everything else under ⋯ or `.`.
- Fixed: a relation added from the drawer wasn't recorded in the task's own history (only in the other task's).
- Requires ToolBelt 0.18.0 (SDK 0.15.0).

## 0.21.0 — 2026-12-07
- **A task's relations each get a section of their own, and that's where you manage them.** Every relation a task has (Parent, Children, Needs, Needed for and your own types) is a section in its drawer, closed until you open it. Closed, it's one line that says how it stands: a small bar with a mark per task (green settled, gray being worked on, amber stalled, red overdue, an outline for not started) and a few words, such as `1 of 3 settled · #38 is 2d late`. Needs says `Ready` once everything is settled; Needed for says who is waiting, how many on nothing else, and warns when one is due before this task.
- Open, a section lists its tasks in the bar's order, each one's dot on the section's line the color of its mark. A row's **Remove relation** button (or X) takes the relation off, with Undo; the section's **+** opens the Related picker already set to that relation, where **New task** makes one on the spot. A section opens by itself when you add to it.
- **Related** in the drawer is now only its **+ Add** button: the relations no longer repeat there as pills.
- Requires ToolBelt 0.17.0 (SDK 0.14.0).

## 0.20.2 — 2026-12-06
- **Each occurrence of a repeating task names its period** in a gray ↻ pill, so two occurrences of one series no longer look the same: `2026` and `2027` for a yearly rule, `Dec 2026` for a monthly one, `Dec 7` for weekly and daily ones. It sits right after the name on table rows, in the quick view and in the drawer's Series and relation lists, and shows beside the id above the drawer's name and in the toast that says an occurrence was made. It replaces the repeat mark; its tooltip still gives the rule and the occurrence number.
- Requires ToolBelt 0.16.2 (SDK 0.13.1).

## 0.20.1 — 2026-12-06
- **Blocks / Blocked by is now Needs / Needed for.** "Blocked by" stopped being true once the blocker was settled, yet it stayed on the task. A need that's met reads fine: the drawer lists a task's **Needs** with how many are settled (`Needs · 2/3 settled`), and the other task lists what it's **Needed for**. On upgrade, the relation is renamed only if it still had its original names; names you chose stay.
- When the last thing a task needs is settled, it comes back unread with *Ready: #12 is settled, nothing it needs is open* instead of *Unblocked*.
- Data schema 12.

## 0.20.0 — 2026-12-03
- **Repeating tasks, redone as a series.** A repeating task is now a series: one rule, shared by all its occurrences, each a task of its own. Every occurrence shows the same **Repeats**, **Next one** and **Appears**, and you can change them from any of them; a change applies to occurrences still to come.
- **Giving a task a rule no longer makes a second task.** The task becomes occurrence 1 right where it is, and the next occurrence is made only when its date comes (or when it appears, with Appears), in To do. Nothing waits in Scheduled ahead of time; while you're away, every occurrence whose date came still turns up. When occurrences are made while OnTrack is open, a toast says which, with **Show** to go there.
- **Counts from** is now **Next one**: *On schedule* or *After I settle the last one*. With the latter, only one occurrence is open at a time, and the week or month you settle in counts as done: the next falls a full period on ("every other Friday", settled on a Wednesday, is the Friday two weeks later; "every Mon and Thu" is next week's Monday).
- A task's drawer has a **Series** section listing its occurrences, numbered (`3. #15 Pay rent`), each with the date it was made for (and its due date when that moved); the one you're looking at has a filled dot, and a click on another goes there. Last comes the next one, drawn dashed because it isn't made yet, with **Make now** to make it ahead of its date (it stays due on its date; Undo takes it back), or saying it waits on settling the newest. A long series lists ten around this one until **Show all**. **Next one** and **Appears** sit indented under **Repeats**. Occurrence numbers and dates never change, and moving one occurrence's due date moves only that one.
- **Stopping is ending.** Settle and stop repeating, or Doesn't repeat, ends the rule with the newest occurrence; give it a later end date (or none) and it goes on from today, with nothing made for the time it was stopped. A series of one that stops is a plain task again. A rule can't end before an occurrence that's already there.
- Deleting an occurrence takes only that one, and the series goes on; deleting the last one takes the series with it. A repeating task can't be put under another repeating task.
- The **Previous / Next** relation is gone: occurrences belong to their series instead. On upgrade, each chain of copies becomes one series with the newest copy's rule, numbered as before; a series whose newest copy was deleted or had ended keeps its rule, ended, so you can change it again.
- Requires ToolBelt 0.16.0 (SDK 0.13.0). Data schema 11.

## 0.19.0 — 2026-12-01
- **Repeating tasks.** Give a task a rule in its new **Repeats** field (the drawer, New task and Edit): type it the way you say it ("every 2nd Tuesday", "last business day of the month", "Dec 10 yearly", "weekly until Dec 31") or build it with controls, and see the next dates before you close it. **Counts from** picks the schedule or when you settle it ("3 months after I replace the filter"); **Appears** shows a copy up to 30 days before it's due.
- Settling a repeating task keeps it as the record of that time; the next time is a fresh copy with the same name, description, labels and parent, its subtasks copied fresh, waiting in Scheduled until it appears, then on top of To do, unread. Nothing is skipped: after time away, every copy that came is waiting in To do.
- Copies are chained by a new built-in relation, **Previous / Next**. An older copy's drawer says what its rule was and which copy continued it; the rule is changed on the newest copy. **Settle and stop repeating** (⋯ menu) ends a series. Undo of a settle takes back the copy it made, and History lists each copy as added.
- Requires ToolBelt 0.15.0 (SDK 0.12.0). Data schema 10.
- A description edited in a task's drawer reads “Description” in its history, instead of “desc”. Edits recorded before this can no longer be reverted from the history; set the description again instead.
- **To do**: a new state, first under Progressing, for tasks you've reviewed and taken on but haven't started. T (Accept) moves an Inbox task there; P starts it. The Inbox now holds only what you haven't reviewed yet.
- **Tasks you took on come back to To do, not the Inbox**: Done for now, P from Stalled, stopping watching, a check-in coming due, and a start date arriving or reopening a task you had accepted. Back to Inbox (in the ⋯ menu, the drawer's Workflow, or a drag) sends a task back to be reviewed again.
- **Snoozed is now Scheduled**: Schedule… (Z) puts a task out of sight until a start date. Its dialog offers dates ahead of the task's due date (*Day before due*, *3 days before due*, *1 week before due*) and asks where it comes back to, To do or the Inbox. A task New task starts in Schedule… comes back to To do. When it comes back it says so, and when it's due: `Start date arrived · due in 7 days`.
- **Due-date reminders**: a task in the Inbox or To do is marked unread as its due date nears (`Due in 3 days · not started`), again every day until it's due, and its due date turns amber. Settings has a new Due dates section, next to Stalling, to turn them off or change when they start and how often they repeat.
- The quick view lists To do after the Inbox, and T accepts there too.
- Agents get Accept and Back to Inbox like the other moves, with previews, history and revert.
- On upgrade, every task outside the Inbox counts as taken on, and Inbox tasks stay there for you to review. A Workflow filter showing the Inbox or Working on shows To do too, as does one saved as Ongoing; other saved Workflow selections need To do checked by hand.
- **Create a related task from the drawer.** In a task's Related field, **+ Add**, pick the relation, and when the task doesn't exist yet, choose **New task** under the list. The New task dialog opens named what you typed, already related to this task the other way round ("Blocks" here is "Blocked by" there); fill in the rest and save. The new task is added with the relation, and the task you started from stays selected, showing it.

## 0.18.0 — 2026-12-01
- **Your tasks have a history.** Each task's drawer ends with a History section (on ToolBelt 0.14.0 and later): every change to the task, newest first, with what it was and what it became (Workflow, Name, Due, Description, each label, related tasks, updates), who made it and when. ToolBelt's History screen lists them too.
- **Revert a change later**, from the drawer's History or ToolBelt's History screen: a move between states, a snooze or watch, settling, archiving, a field you edited, a label value, an update's text, or a label's settings. A label edit that renamed or removed a value shows on every task it changed, and reverting it puts both back. OnTrack refuses, saying why, when the task changed again since or is gone, or when a snooze or check-in has passed since.
- Choosing Snoozed or Watching in the drawer's Workflow only opens its dialog, so it no longer counts as a change by itself; saving the dialog does.
- Uses SDK 0.10.0. Still runs on ToolBelt 0.11.0; history needs 0.14.0.

## 0.17.0 — 2026-11-29
- **See what an agent's change will do before you allow it.** When ToolBelt asks you, OnTrack describes the change in its own words: the task and where it moves (from Inbox to Snoozed, until the exact time), the update's text, what deleting a task takes with it (its updates and relations; its subtasks stay), which tasks lose which value when a label edit removes values, and what a dialog's Save will save. **View details** highlights the task's Workflow field as it will read after the change.
- Agents change a task's workflow with its actions (Start, Done for now, Snooze…, Watch…, Settle, Reopen…). The drawer's Workflow field is yours: agents can't fill it, so a snooze or watch asks you once instead of twice.
- **Settling is one-way again**: S on a settled task does nothing. Reopen it with P (Back to Inbox).
- Dragging a task just above a parent that shows dimmed in another group (with Subtasks on) puts it there instead of at the end of the group.
- Requires ToolBelt 0.11.0 (SDK 0.8.0).

## 0.16.1 — 2026-11-29
- An agent adding an update to a task asks you once: the row's Add update, which only opens the Updates dialog, no longer counts as a change itself.
- For an agent, Start working on it never just opens the next-step box, and Write the next step never moves a task by itself, even from a screen drawn before the task stalled or came back.

## 0.16.0 — 2026-11-28
- **AI agents can now work with your tasks when you allow it** (Settings → Agents, *Read and act*): create tasks through New task, relate, snooze and watch them through their dialogs, move them through the workflow, settle them, write updates and edit labels. ToolBelt asks you before each change, showing what it will do, unless you let that agent make changes for a while; deleting, and a label edit that takes values off tasks, always ask. An agent's dialogs are its own, so your open drafts stay yours, and its changes offer you Undo like your own. An agent that creates a task learns its number.
- A task an agent opens or looks at stays unread for you.
- **S toggles done**: on a settled task, S (Not done) brings it back to the Inbox.
- Saving a label edit that takes values off tasks asks first, naming how many tasks lose which values. Undo still works after.
- The Subtasks choice is now part of your view, like the filters: ToolBelt keeps it for you, and agents choose their own. Your current choice carries over.
- AI agents see the Workflow filter as `workflow-state` instead of `status`, so it can't be confused with a label named Status. Your saved filters and grouping carry over.
- Requires ToolBelt 0.10.0 (SDK 0.7.0, plugin protocol 3).

## 0.15.0 — 2026-11-26
- The search, filters and grouping are now the same everywhere you see OnTrack: the main window, the menu bar and your other devices. Toolbelt saves them and brings them back when you open OnTrack. Upgrading keeps the filters and grouping you had.
- AI agents connected to Toolbelt can read your tasks, each with its own search, filters and grouping, without changing what you see. They can't change tasks.
- A task you search or filter away before it has been selected long enough to count as read stays unread.
- Requires Toolbelt 0.6.0 (SDK 0.4.0).

## 0.14.0 — 2026-11-24
- **Stalled**: a new state under Progressing for tasks you chose to work on but stopped touching. A task in Working on without an update or edit for 3 days moves to Stalled, unread, saying why (`Stalled · untouched 3 days · stalled 2× before`), and its work session ends. ⇧P (Mark stalled) or a drag into Stalled stalls a task yourself.
- **Amber before it stalls**: after 2 days untouched, the task's When column says `Untouched 2 days` in amber, and its drawer says when it will stall.
- **Reminders**: while a task stays stalled, it's marked unread again every day.
- **Writing the next step brings it back**: an update (↵, Write the next step, or U in the quick view) moves a stalled task back to the top of Working on. Editing its name, description or due date, or adding or settling a subtask, does too; labels, relations and opening it don't. Dragging it back to Working on, or choosing Working on in the drawer, opens a *Next step* box. P brings it back to the Inbox; Z, W and S work as usual.
- A stalled row reads `Untouched 6 days · stalled 3×`; its drawer has a Stalled section listing how long it's been untouched, since when, how many times and the next reminder. The quick view lists stalled tasks after Working on.
- **Settings has a Stalling section**: turn stalling off, and set how long until tasks stall (3 days) and turn amber (2 days, always sooner), how often stalled tasks remind you (a day, or never) and whether weekends count. Lengths go down to the minute, edited as days, hours and minutes with arrow keys, typing and quick picks.
- The Workflow filter's menu follows the list: the Inbox, Progressing's states under their own heading,, then Settled and Archived.
- On upgrade, each task in Working on counts as last touched at its latest work session or update, so one untouched for 3 days or more stalls as soon as OnTrack starts. A Workflow filter that showed Working on shows Stalled too.
- Data schema 8.
- Requires Toolbelt 0.3.24 (SDK 0.3.18).

## 0.13.2 — 2026-11-24
- The drawer's Parent, Children, Blocked by and Blocks lists drop the state icon before each task (its state pill already says it) and indent the tasks by its width instead (Toolbelt 0.3.23 and later).
- Fixed: the selected task in those lists hid its ID and state pills (fixed in Toolbelt 0.3.23).
- Uses SDK 0.3.17.

## 0.13.1 — 2026-11-24
- On a Related pill, only the task (#12 Its name) is the link to it; the relation ("Blocks:") opens the picker to choose another task again (Toolbelt 0.3.22 and later).
- Hovering a task in the drawer's Parent, Children, Blocked by or Blocks lists no longer closes the drawer (fixed in Toolbelt 0.3.22).
- Uses SDK 0.3.16.

## 0.13.0 — 2026-11-24
- The Tasks header no longer shows the "N open · M watching · showing X" line. On Toolbelt 0.3.21 and later the header is always a single row: search, filters and Subtasks scroll sideways when they don't fit, and New task turns into an icon button on narrow windows.

## 0.12.1 — 2026-11-24
- **Parent and Blocks are built in**: they can be renamed but not deleted, since subtasks and unblocking rely on them. Settings marks them with a lock and says what each does. If one was deleted before, it comes back.
- **The drawer lists a task's Parent, Children, Blocked by and Blocks**, each task shown as in the table (state, ID, name, labels, due date, dots). Click one, or press ↵ on it, to go to that task.
- **Related pills are links**: click a pill's name to go to that task.
- Remove relation is gone from the actions; the Related field's × removes a relation.
- The drawer's ID is a pill, like the table's.
- Requires Toolbelt 0.3.20 (SDK 0.3.15).
- 0.12.0 was never published (its release couldn't get a macOS runner); this release carries its changes.
- Releases are now checked on Linux only, with a check for file names that would clash on a Mac's case-insensitive disk.

## 0.11.0 — 2026-11-24
- **Rows don't repeat their group.** Grouped by a label, a task no longer shows that label's pill; the header already says it.
- **Workflow state as a pill.** When Workflow isn't grouping, every task shows its state as a pill before its labels. A parent shown dimmed in another group (subtasks staying in their own group) shows its state the same way instead of an "In …" line, and a subtask following its parent shows its state only when it differs from the group's.
- **Working on it** is now **Working on**.
- **Move onto a dimmed parent with the keyboard and act on it as the task.** With subtasks staying in their own group, the dimmed parent is no longer skipped: its keys, menu and drawer are the real task's, and while one copy is selected the others and the real task are softly highlighted.
- **Label groups show their value as its pill**, in the label's colors, the way tasks show it.
- **IDs move to the name**: a small pill before each task's name replaces the # column, and the drawer shows the ID above the name.
- **The overdue dot joins the unread dot** to the left of the name, so names line up.
- **The drawer's actions are buttons at its bottom**: workflow moves first, then editing, ordering and archiving, with Delete apart. The bar and ⋯ menu on top are gone (the row's ⋯ menu remains).
- **Relations are edited like labels**: the drawer's Related field adds them with + Add (the relation, then a search for the task) and removes them with ×, with Undo. R goes there. When it was created and changed now sits on its own line, just above Updates.
- **New task** can set where the task starts in the Workflow (Snoozed and Watching ask when on save) and its related tasks.
- The label editor's fields line up, with "Allow free-form values" wrapping.
- Requires Toolbelt 0.3.19 (SDK 0.3.14). Data schema 7.

## 0.10.0 — 2026-11-24
- **Subtasks nest under their parent.** A new **Subtasks** menu after the filters: Off, or a subtask hierarchy where subtasks either **stay in their own group** (a parent that's elsewhere shows dimmed above them, saying where it is) or **follow their parent** (the whole family sits with its top parent, each subtask showing its own state). Saved like the filters.
- Parents show how many subtasks are settled (`1/3`). **⌥→** makes a task a subtask of the one above, **⌥←** moves it out a level, and dropping a task onto another makes it a subtask, each with Undo.
- The built-in Status filter and the drawer's Status are now called **Workflow**, so they don't clash with a label named Status.
- Requires Toolbelt 0.3.18 (SDK 0.3.13). Data schema 7.

## 0.9.0 — 2026-11-24
- **Group the list by what matters to you.** Every filter in the toolbar (Status, the new Due, and each label) can also group the list: flip **Group by** at the top of its menu. Grouping filters line up first, numbered by level with › between them; drag a filter (or press ⌥← ⌥→ on it) to change the order, or across the divider to start or stop grouping by it. Groups nest in that order, up to 10 levels: Project › Status gives each project its own Inbox, Progressing and Settled.
- **Due** groups and filters by Overdue, Today, Next 6 days, Later, Past (finished tasks with an earlier date) and No date, moving on by itself at midnight.
- **Drag between groups to change things.** A drop into a label's group sets that value (its *No* group clears it), into Today or No date sets or clears the due date, and into a Status group is that move, as before. One Undo reverts the whole drop.
- **Archived is part of Status.** The Ongoing / Archived switch is gone: check Archived in the Status filter (or Show all) and archived tasks appear in a last, dimmed, collapsed group, newest archived first; archived tasks elsewhere carry an archive mark. Drag onto Archived to archive, out of it to unarchive. Status starts on Ongoing, and Reset to Ongoing brings that back.
- Label filters offer *No <label>* for tasks without a value (Yes and No for yes/no labels), and every filter counts what the search and the other filters leave.
- **Filters and grouping are saved**; the search still resets. Changing them no longer withdraws a standing Undo.
- Requires Toolbelt 0.3.17 (SDK 0.3.12). Data schema 6.

## 0.8.0 — 2026-11-23
- **Label values have colors of their own.** A text label can draw its values in its color or each in its own. A value's color is chosen when it's added (one the label uses least, never grey), stays through renames and moves, and can be changed from its dot. Colors show on pills, filters, details and in the task editor's value picker, and such a label shows a rainbow dot instead of a color of its own.
- **A real list editor for label values**, replacing the comma-separated box: add, rename in place, drag or ⌥↑ ⌥↓ to reorder, remove, with how many tasks use each value. Renaming a value renames it on its tasks (or merges it into another of that name); removing one takes it off its tasks, and saving offers Undo.
- **One list of values.** With Allow free-form values (formerly Allow any text), a value typed on a task joins the label's list instead of living only on tasks. Existing typed values join their lists when you update.
- The label editor is grouped into what the label is, its values and its colors, and hides settings that don't apply (Label color and Intensity only show with one color; Intensity also needs two values).
- Requires Toolbelt 0.3.16 (SDK 0.3.11). Data schema 5.

## 0.7.0 — 2026-11-23
- **Overdue tasks get a red dot and a red title**, in the table and the quick view; hovering the dot says “Overdue”. In the quick view every dot now sits before the title, the unread one first.
- **A task reads after about two seconds open**, not right away, so passing over it on the way elsewhere keeps it unread.
- Requires Toolbelt 0.3.15 (SDK 0.3.10).

## 0.6.0 — 2026-11-23
- **Progressing's Working on it, Snoozed and Watching are real sub-sections**: headers like a section's, indented under Progressing, each showing even when empty (“Nothing snoozed”), collapsing on its own and remembering it. A drag lands in the sub-section it's dropped in; a drop on the Progressing header itself starts work. Progressing's open/closed state starts fresh once.
- **⌘Z presses Undo** while its toast shows; in a text field ⌘Z still undoes your typing.
- Requires Toolbelt 0.3.14 (SDK 0.3.9).

## 0.5.0 — 2026-11-22
- **Progressing** gathers everything still in motion in three groups: Working on it, Snoozed and Watching. No task sits directly under it.
- **One state machine for every task.** P starts work from the Inbox and brings a task back to the Inbox from anywhere else (Done for now, wake, stop watching, reopen). Z, W and S snooze, watch and settle, or change the snooze or watch when the task is already there. A archives. D and the old Wake (W) and Un-settle (S) keys are gone; the README has the full table.
- **The state machine is enforced everywhere.** Keys, drags, the drawer's Status and the quick view all make the same moves, and a move the table doesn't allow (such as Snoozed straight to Working on it) is refused with a hint naming the key that helps. The drawer's Status lists only the states a task can move to from where it is, and archived tasks don't move until they're unarchived.
- **P into the Inbox always marks the task unread**, saying why (Back from Working on it, Back from Snoozed, Back from Watching, Reopened from Settled). **Z always asks how long and W always asks when to check in**, from the key, a drag, the drawer's Status or the quick view (which opens the dialog in the main window).
- Working is now called **Working on it**, and the toolbar's Tasks / Archived switch is now **Ongoing** / Archived.
- **Undo is consistent.** Every move between states offers it (starting work, Done for now, waking, stopping a watch, reopening, as well as settle, snooze and watch), whether by key, drag, the drawer's Status or the quick view, and so does every removal: removing a relation and deleting a label or relation type now offer it too. Undo lasts as long as its toast (eight seconds; it used to stop working after five while the button was still there).
- Fixed: Undo on an older toast reverted the latest change instead of its own; it now says only the latest change can be undone. Fixed: Undo after another change also threw away that later change; a later change now withdraws the Undo (opening a task doesn't).
- States and groups have OnTrack's own icons, one set drawn in thin, quiet strokes: Inbox (an arrow dropping into a tray), Progressing (a rising line), Working on it (play), Snoozed (a crescent moon), Watching (an eye) and Settled (a check), on section and group headers, drop targets, the When column, the watch mark and the quick view. Action buttons keep their icons.
- The quick view lists tasks in the table's order (the Inbox, then Working on it), and every task shows one icon for its state instead of the pulsing dot and mixed icons.
- After you create a task, the list selects it.
- **Pinned is gone.** Labels do the job: give tasks a yes/no label and filter by it. Tasks you had pinned get a yes/no **Pinned** label on upgrade, so you can still find them; delete the label if you don't need it.
- **Watching**, for tasks that are out of your hands but not done, such as waiting on another party or something to check now and then. Watch… (W) asks who it's waiting on and how often to check in (every week by default, or every 2 weeks, month, 3 months, day, once, or no reminders). Watched tasks wait in a Watching group under Progressing, next check-in first, and read like “Waiting on Cobra team · 3 weeks · every week”.
- At each check-in the task comes back to the top of the Inbox, unread, saying why: “Time to check in · waiting on Cobra team for 3 weeks · last checked 7 days ago · every week”. Watch it again (W, also in the quick view, which opens the window) to say you're still waiting: the dialog proposes the next date on the schedule and takes an optional note, logs the check as an update and sends the task back. Starting work, settling or P in Watching ends the watch. Watch from any section, Settled included, from the drawer's Status, or by dragging onto Watching (weekly).
- Existing data is upgraded to schema 4.
- Requires Toolbelt 0.3.13 (SDK 0.3.8).

## 0.4.0 — 2026-11-15
- Edit tasks right in the details drawer, without a dialog. The drawer is redesigned to be dense and to show each thing once: a bar of action icons, the name in large type (click it or press E to rename), Status, Due and Labels as quiet properties you change in place, the description as formatted text that becomes an editor when you click it, one line of facts (ID, time worked, created, changed), related tasks, and the updates.
- Write updates in the drawer: ↵ on a task (or ⇧U) goes straight to the update box; ⌘↵ adds the update and the box is ready for the next one. Edit an update's text in place with E, ↵ or a double-click; Change times… adjusts its times. Return no longer starts or stops work; use W and D.
- → on a task moves into its details (opening the drawer if needed), and Esc comes back to the list. The arrow keys keep the keyboard in the list, so ← / → and Tab no longer switch screens after you've moved through the tasks.
- The quick view does more without opening the window: jot a new task into the Inbox (N), add an update to a task (U), snooze it until tomorrow (Z), and see each task's latest update.
- Requires Toolbelt 0.3.12 (SDK 0.3.8).

## 0.3.0 — 2026-11-15
- Tasks have **updates**: a series of Markdown notes, each with when it was added and when it was last updated. Add update (⇧U) opens the task's updates with an editor on top (⌘Return adds, and the editor is ready for the next one) and every update below, newest first. Tab into the list, use ↑/↓, E to edit an update (its text and both times) and ⌫ to delete it; deleting can be undone. The details drawer lists the updates with their own Edit and Delete buttons, and search finds tasks by their updates.
- Due dates and snooze times use Toolbelt's new date picker. An empty due date now reads “No due date” instead of showing a date. Type dates like “fri 5pm”, “+3d” or “nov 20”, pick a quick choice (Snooze offers its menu's times), or use the arrow and Page keys in the calendar.
- Due dates read as “Today · 5:00 PM”, “Tomorrow” or “Fri, Nov 20”, and the details drawer shows times as “Nov 14, 9:30 AM”. Descriptions in the drawer are shown as formatted Markdown.
- Requires Toolbelt 0.3.11 (SDK 0.3.7). Existing data is upgraded: every task starts with no updates.

## 0.2.0 — 2026-11-15
- The task list reads like a document: one background, no lines between rows, rounded hovered and selected rows. Sections, nesting, dragging and the details drawer work as before.
- N creates a new task (shown on the New task button). The Name field has focus when a task dialog opens, Return saves, and ⌘Return saves from the description too.
- The Labels tab is now **Settings** (⌘S), with New label above the labels table and New relation type above the relation types table.
- A label can shade its listed values from strongest to lightest (or the reverse) in its color, for example High · Medium · Low. Priority does this on fresh installs.
- Requires Toolbelt 0.3.10 (SDK 0.3.6).
- Free-text labels such as Project suggest the values your other tasks already use.

## 0.1.0 — 2026-11-15
- Tasks live in T3 Code-style sections: Pinned, Inbox, Working, Snoozed and Settled, plus Archive.
  Start working on a task (W), send it back with Done for now (D), snooze it until a chosen time,
  settle it when it's done, pin it, or archive it. Settle, snooze, unpin, archive and delete can be
  undone for five seconds.
- Order Pinned, Inbox and Working by dragging or with ⌥↑/⌥↓. Dragging between sections pins,
  starts work, finishes for now, wakes, settles or un-settles.
- Unread tasks are bold with a blue dot and say why: back from Working, the snooze ended, the due
  date arrived, a blocker was settled, or all subtasks were settled. Opening a task marks it read.
- Edit descriptions in a Markdown editor that styles text as you type, pick due dates with a date
  and time picker, edit labels as colored pills, pick label colors from swatches, and find related
  tasks with a searchable list.
- The quick view is a focus list: what you're working on, then Pinned and the Inbox, with buttons
  to start, finish for now and settle. The badge counts unread and overdue tasks.
- Time spent on a task is recorded from its work sessions.
- Requires Toolbelt 0.3.9. Existing data is upgraded: tasks whose Status was Done are settled, and
  Status no longer has a Done value for new installs.
- Track tasks with an automatic ID, name, created and last-updated times, an optional due date
  and time, a Markdown description, label values and related tasks.
- Define colored labels (yes/no, lookup list or free text). Project, isPersonal, Priority and
  Status are created on first install.
- Relate tasks with named relation types read from both sides (Parent/Child, Related to,
  Supersedes/Superseded by, Blocks/Blocked by), with self, duplicate and parent-cycle checks.
- Search and filter tasks by any label.
