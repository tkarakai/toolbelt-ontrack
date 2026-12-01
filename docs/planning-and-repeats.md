# Planning and repeating tasks: design

Status: agreed design, built in three steps (see [Delivery](#delivery)). Step 1 is built; its
behavior lives in [README.md](../README.md) and [architecture.md](architecture.md). What remains
here is what's still to build.

## The problem

The Inbox did two jobs: it held tasks nobody had reviewed yet, and it was where every task that
needed attention landed (a snooze ending, a check-in, a due date, Done for now). A task you had
already accepted came back looking like something just dropped on you. There was also no way to
plan a start ahead of a deadline (pay property taxes due Dec 10, starting Dec 3) and be held to
it, and no repeating tasks.

Underneath, a task has separate properties, and the old states covered only some combinations:

| Property | Values |
| --- | --- |
| Commitment | not reviewed · accepted · settled |
| Activity (once accepted) | idle · working · stalled |
| Visibility | now · hidden until a date · hidden while waiting on someone |
| Deadline | the due date |

"Accepted, visible, not started" had no state. **To do** is that state.

## Principles

1. **Place is commitment; attention is unread.** Events (a snooze ending, a check-in, a due date,
   a reminder) mark a task unread, saying why. Only a hidden task moves, so that it shows, and it
   moves to the visible home that matches its commitment.
2. **The Inbox holds only what you haven't reviewed.** New tasks (yours, an agent's, the quick
   view's) land there. Nothing you accepted goes back there unless you send it.
3. **A start date is a snooze.** Scheduled (formerly Snoozed) means "not before this date".
4. **One schedule engine.** Watching's check-ins and repeating tasks use the same date
   arithmetic.

## Step 1: To do, Scheduled and due-date reminders

Built: see README's [States and keys](../README.md#states-and-keys), [To do and the
Inbox](../README.md#to-do-and-the-inbox), [Scheduling](../README.md#scheduling) and [Due-date
reminders](../README.md#due-date-reminders), and architecture's [state
machine](architecture.md#the-state-machine). What the later steps rely on: a task's `accepted`
flag and its home (`homeOf`: To do when accepted, else the Inbox), Scheduled as a start date
(`snoozedUntil`, the id `snoozed` kept), and the clock moving only hidden tasks, to their home.

## Step 2: the recurrence field (Toolbelt and SDK)

The SDK has no field that edits "every 2 weeks on Mon and Thu". Following AGENTS.md, it's added in
the Toolbelt repository, released in an SDK version and then pinned here:

- A **`recurrence` field**, drawn like the date picker: typed rules ("every 2nd tue", "every
  weekday", "dec 10 yearly", "every 3 months"), controls to build one, and a preview of the next
  few dates.
- A **`Recurrence` type** and pure helpers (`nextOccurrences(rule, anchor, after, count)`,
  `describeRecurrence(rule)`) exported by the SDK, so the picker's preview and OnTrack's model
  always agree, and other plugins can use them.

### The rule

A structured subset of the iCalendar repeat rule (RFC 5545 `RRULE`), stored as data, not a
string:

```ts
type Weekday = "mo" | "tu" | "we" | "th" | "fr" | "sa" | "su";
type Recurrence = {
	freq: "daily" | "weekly" | "monthly" | "yearly";
	interval: number;                          // every n periods, 1 or more
	byDay?: { day: Weekday; nth?: number }[];  // nth 1 to 5 or -1 to -5 (monthly, yearly)
	byMonthDay?: number[];                     // 1 to 31, or -1 (last) to -31
	byMonth?: number[];                        // 1 to 12 (yearly)
	bySetPos?: number[];                       // picks within each period: -1 is the last
	until?: string;                            // local date, inclusive
	count?: number;                            // how many occurrences in all
};
```

| Rule | As data |
| --- | --- |
| Every 3 days | daily, interval 3 |
| Every weekday | weekly, byDay Mon–Fri |
| Every Mon and Thu | weekly, byDay Mon, Thu |
| Every other Friday | weekly, interval 2, byDay Fri |
| 1st and 15th of each month | monthly, byMonthDay 1, 15 |
| Last day of the month | monthly, byMonthDay -1 |
| 2nd Tuesday of each month | monthly, byDay 2nd Tue |
| Last business day of the month | monthly, byDay Mon–Fri, bySetPos -1 |
| Every Dec 10 | yearly, byMonth 12, byMonthDay 10 |
| 4th Thursday of November | yearly, byMonth 11, byDay 4th Thu |
| Every quarter on the 1st | monthly, interval 3, byMonthDay 1 |

Dates are local wall-clock dates, like due dates. A day that doesn't exist in a month (the 31st,
Feb 29) falls on the month's last day. An occurrence keeps the anchor's time of day.

## Step 3: repeating tasks

### The model

Settling a repeating task leaves it as that occurrence's record; the next occurrence is a fresh
copy of it. Copies of a series are chained by a new built-in relation, **Previous / Next** (id
`previous`, held by the newer copy).

The rule lives on each copy, as `repeat`:

```ts
type Repeat = {
	rule: Recurrence;
	from: "schedule" | "settled"; // count from the schedule, or from when a copy is settled
	lead: number;                 // minutes before its date a copy appears (0: on its date)
	anchor: string;               // the series' first date (local), what the schedule counts from
	date: string;                 // this copy's scheduled date (local)
	series: number;               // the first copy's id
	n: number;                    // this copy's number in the series, from 1
};
```

- **Only the newest copy's rule is live.** Once a copy has a Next, its rule is frozen: a record
  of what made the next one. Its drawer says *Repeats · continued by #57* and links there; the
  rule is edited on the newest copy.
- **A copy's scheduled date is separate from its due date.** Moving one copy's due date (the
  county moves this year's deadline to Dec 12) doesn't move the series, which counts from
  `anchor`.
- **The series id and number** give "Property taxes · 3rd", `count` ends, and the drawer's list
  of a series' copies, without walking the chain.
- A copy's due date is its scheduled date (with the anchor's time, if any). A task without a due
  date when the rule was set repeats on its start date instead: no due dates, and `lead` 0.

### When the next copy is created

> **A series always has exactly one copy waiting in Scheduled.** It holds the live rule. When it
> wakes into To do (its start date arrives, or you move it out of Scheduled early) or is settled,
> the next copy is created into Scheduled.

- Nothing is skipped: copies pile up in To do while you don't settle them. After time away, the
  clock catches up, creating and waking every copy that came due (each unread in To do) and one
  more waiting in Scheduled. A run is capped (1,000 copies) so a broken rule can't run away.
- Settling a copy that already has a Next never creates another.
- Setting a rule on an open task makes it copy 1 and creates copy 2 at once, waiting in
  Scheduled. Set on a scheduled task, that task is the waiting copy.
- Copies wake into To do (a series is accepted).
- **Counting from when you settle** ("3 months after I replace the filter"): the next date isn't
  known until then, so the open copy holds the rule and settling it creates the next one, dated
  from the settle time by the same rule. No copy waits in Scheduled.
- A series ends when the rule's `until` or `count` is reached, when the rule is removed
  (**Settle and stop repeating**, or clearing the Repeats field), or when the newest copy is
  deleted. Undo brings back a deleted copy and its series.
- Archiving the waiting copy pauses the series until it's unarchived.

### What a new copy gets

- Copied: name, description, labels, its parent (a series can live under a project task), and
  the rule (moved on: its `date`, `n`).
- Dates: due and start move to the next occurrence: start is `lead` before it.
- Fresh: updates, work sessions, stall count, unread reason, watch, other relations.
- Subtasks: copied as fresh, unsettled children (recursively, archived ones left out), scheduled
  with their parent and waking with it into To do. Their due dates keep their offset from the
  parent's. A subtask's own repeat rule isn't copied.

### Editing

- The drawer gets a **Repeats** field (the recurrence field) after Due, with *Counts from*
  (schedule or settling) and *Appears* (on its date, or a lead time) when a rule is set. It
  edits the newest copy; a frozen copy shows its rule as text with the link.
- Saving a changed rule on the waiting copy re-dates it to the rule's first date after the
  previous copy's (or from today, for a first copy); its due and start follow.
- **Repeat…** in a task's actions opens the same fields in a dialog (narrow windows, agents).
- The settle actions on a repeating copy: **Settle** (S) and **Settle and stop repeating**.

### Undo, history and agents

- Undo of a settle (or a wake) removes the copies it created, as one change.
- Reverting a settle later from History puts the workflow back but leaves the copy it created,
  which has its own *added* record; the reopened copy has a Next, so it never creates another.
- Records: the Repeats field on the copy where it changed; created copies as *added* records.
- Agents: `repeat` (opens the dialog, a `view`) and its Save (a `write` with a preview). Every
  preview of a move that creates a copy says so: "…and creates the next one, due Dec 10, 2027,
  appearing Dec 3".

### Migration (schema 9 → 10)

`previous` joins the built-in relation types; no task repeats yet.

## Delivery

1. **OnTrack**: step 1, schema 9 (built).
2. **Toolbelt**: step 2, then an SDK release.
3. **OnTrack**: step 3, pinned to that SDK with a matching `requires.host`, schema 10.

Each is its own PR with tests, README, architecture and changelog updates.
