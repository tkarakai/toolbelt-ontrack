# Sharing tasks with agents

Status: **design, agreed; not built yet.** Mockups of every part and four step-by-step flows:
[OnTrack with agents](https://claude.ai/artifact/3tEvCda3xuhiSQnvYzWhiZ). When a part ships, its
behavior moves into the README and [architecture](architecture.md), and this document loses that
part; it goes away once everything has shipped.

## Why

Today agents share tasks with the person by convention, through the `ontrack-tasks` skill: an agent
claims a task by writing its name into a user-made **Assignee** label, writes updates, and uses
Stalled and Watching to say it's blocked or waiting for review. That mixes up who is who:

- Nothing records who wrote an update or who worked a session (`Session.by` is always `me`).
- Stalled means "the person stopped touching it", but agents use it for "I need a decision".
  Watching means "waiting on an outside party", but agents use it for "waiting for your review".
- Agents' work sits in Working on next to the person's own, and stalls on the person's timer.
- The rules (only claim free tasks, leave other agents' tasks alone, never settle) live only in the
  skill. OnTrack doesn't know them.

## The model

Every task has:

- **One owner**, always the person. The owner decides what gets done, accepts tasks from the Inbox,
  and has the last word.
- **One doer**, either the person (the default) or one agent, named by its client name
  (`Claude Code`, `Codex`). It's an agent kind, not a session: two Claude Code sessions share the name.
- **A turn**, meaning whose move it is: the doer's, or the person's when an agent is waiting on them.

## Decisions

1. **Turn shows as unread with a reason, plus a line in the menu bar popover.** There's no Turn
   section, column or filter. A Delegated row's line under its title says whose move it is.
2. **Doer is a built-in field.** A migration moves the Assignee label into it, then deletes the label.
3. **Delegated is a new sub-section of Progressing**, between Working on and Stalled.
4. **Agents may settle.** Settling is a change like any other: ToolBelt asks the person, unless
   they've allowed that agent's changes for a while. OnTrack doesn't refuse it.
5. **Every Assignee value is an agent.** A task with a value gets that agent as its doer. A task
   without one is the person's.
6. **Agents don't claim tasks.** The person gives a task to an agent with **Hand to…**. When the
   person asks in an agent's chat ("take #162"), that agent makes the same Hand to… change to
   itself, and ToolBelt asks the person as it does for any change. The skill allows this only when
   the person asks.

## What changes

### Attribution

Every update and every work session records who made it, taken from the event that made it:
`origin: "person"` is `me`, and `origin: "agent"` is the event's `agent` (its client name). The SDK
already sends both on every event (`EventInfo`).

- `Update` gains `by: string`. Updates written before the migration have no `by` and show no author.
- `Session.by` holds the real doer. Starting work as an agent opens a session by that agent.
- The drawer shows an author chip on each update, and the time line splits time worked by who did
  it (`3h 10m · you 40m, Claude Code 2h 30m`).

### Doer

- `Task` gains `doer?: string`: an agent's client name, or absent for the person.
- `Data` gains `agents: string[]`: the agent names OnTrack has seen (migrated Assignee values, and
  every agent that has made a change since). These are the choices offered by the doer field and by
  Hand to….
- The drawer shows **Doer** among a task's fields: *You* or an agent. A settled task keeps its doer
  as the record of who did it (*Done by Claude Code*).
- The list's toolbar gets a **Doer** filter and group, like a label's.

### Workflow

- **Delegated** holds open tasks whose doer is an agent, in To do or Working on.
  Scheduled and Watching keep agent tasks in their own sub-sections, because those are real waits
  (a start date, or an outside party such as a CI run or another person's review). In Delegated,
  unread tasks (the person's turn) come first, then the rest by latest activity.
- **Working on and Stalled hold only the person's own work.** An agent's task never stalls. When it
  has been untouched for the stall period, it's marked unread instead (`Idle 2 days · Claude Code's
  turn`) and repeats on the stall reminder interval. The row offers **Resume** once agents can be
  woken (see [Later](#later-needs-toolbelt)).
- Each Delegated row's line under its title says what's happening: `Claude Code asks: 5 tries or
  the full hour?`, `Codex working`, `Ready to settle`, `Claude Code's turn`.
- The popover lists Delegated tasks when they're unread. Today it lists only Inbox, To do,
  Working on and Stalled tasks.

### Actions

| Action | Who | From → to | Effect |
| --- | --- | --- | --- |
| **Hand to…** | you, or an agent to itself when you ask in its chat | any open task whose doer is you (accepts it from the Inbox) | pick an agent and write a brief; doer = that agent; it lands in Delegated; the brief is an update |
| **Hand back** | doer agent | its task | Done / Next / Needs from you (a handoff update); doer = you; back to To do, unread `Handed back by Codex` |
| **Release** | doer agent | its task, nothing to hand over | doer = you; back to To do, unread `Released by Codex` |
| **Ask** | doer agent | its task | a question update; unread `Claude Code asks: …`; your answer is an update by you |
| **Request review** | doer agent | its task | unread `Review requested` with its link |
| **Ready to settle** | doer agent | its task | unread `Ready to settle`; the popover line offers **Settle** |

- The person can still change the doer in the drawer at any time. Hand to… is the same change plus a brief.
- A handoff update is an update with a `handoff: { from, to }` field. The drawer shows the chain of
  doers from these updates (`You → Codex → You → Claude Code`).
- Hand to…'s brief starts from the last handoff's **Next**, if there is one.

### Rules in the model

The model enforces these, so the skill no longer has to:

- An agent changes only tasks it's the doer of, apart from filing new tasks into the Inbox and
  handing one of the person's tasks to itself.
- An agent can't hand a task to another agent or take one from another agent, and can't edit the
  doer field. Agents give tasks up with Hand back and Release.
- Agents still leave the Inbox alone, apart from filing new tasks into it, and still don't touch
  the drawer's Workflow field.

## Migration (schema 16 → 17)

1. Find the lookup label named `Assignee` (any case). If there isn't one, nothing else happens.
2. For each task with an Assignee value, set `doer` to that value and take the value off the task.
   Tasks without a value keep no doer, which means the person.
3. Add every Assignee value to `agents`, then delete the label definition.
4. A stalled task that now has an agent doer goes back to Working on and drops its stall
   reminders, because agents' tasks don't stall.
5. Leave existing updates without `by`, and keep existing sessions as they are (all `me`).

Saved views, focus sections and filters that named the Assignee label lose that filter. The
CHANGELOG says so, and points to the Doer filter.

## The skill and the README

- `templates/ontrack-tasks/SKILL.md` drops the Assignee label and its claim step. Its "Yours /
  Free / Someone else's" become doer is you / the person's / another agent's. Asked what to work on
  next, it works through the tasks handed to it. If there are none, it suggests To do tasks and
  waits for the person to hand one over, either in OnTrack or by saying so in chat. It uses Ask,
  Request review, Ready to settle, Hand back and Release as each ships, and stops using Stalled for
  decisions and Watching for reviews. It still uses Watching for real outside waits such as CI.
- The README's agent setup drops the Assignee label. Project and Completion stay.

## Order of work

1. **Attribution** (schema 16): `Update.by`, real `Session.by`, the drawer's author chips and time split.
2. **Doer and Delegated:** the field, the migration, Hand to…, Release, the Delegated
   sub-section, idle in place of stalling, the popover, and the skill and README rewrite. These ship
   together, because the skill must change in the same release as the migration.
3. **Requests and handoffs:** Ask, Request review, Ready to settle, Hand back, and the doer chain.

None of these needs anything new from ToolBelt: the SDK already says which agent made each event,
the popover already lists unread lines, and approval already covers every agent change.

## Later (needs ToolBelt)

**Waking agents.** Today an agent can't learn that it's its turn until someone opens its session.
This needs two host contracts: an agent session identity on events, so a task can link to the
session working on it, and a way for a plugin to post a message into that session. With those, a
task shows its session link, **Resume** reopens that session, and answering a question or approving
a review nudges the agent. Until then, the person tells the agent in its own chat, and the skill
reads its turn on each run.
