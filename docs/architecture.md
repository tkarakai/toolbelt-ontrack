# OnTrack architecture

OnTrack owns its screens, data model, schema, migration, tests and release packages. Toolbelt owns
rendering, plugin installation, the runtime process and managed-data recovery.

## Runtime and UI

Toolbelt launches the bundled `index.js` with Bun. The plugin uses the public `@toolbelt/sdk`
package over JSON lines on stdin/stdout; stderr is diagnostic output. UI is a declarative tree;
Toolbelt keeps selection, typing, scroll and drag feedback. The search, filter selections,
filter arrangement and Subtasks choice are the SDK's view (protocol 3): one per open instance of
a surface, saved by Toolbelt for the person (`views.json`), never by OnTrack. Dialog drafts and
the Undo snapshot live in plugin memory and reset on restart.

Every person's screen (window, popover, paired devices) shares the `PERSON` instance; AI agents
read through `agent:…` instances of their own and, with `agent.access` `act`, act in a private
instance per session and screen. Each instance has its own open dialog (`dialogs` in
`plugin.ts`, keyed by instance): an event works on its sender's dialog, `screenView` passes each
instance its own, and `onClose` drops an agent instance's. Rendering is a pure function of the
data, the instance's view and what its search means ([Find by meaning](#find-by-meaning)); data, timers and polling stay per surface. See
[Agents](#agents).

The stable plugin id is `ontrack`. Screens are `tasks` (default, shortcut T) and `labels` (titled
Settings, shortcut S; the id stays `labels`).
Task row ids are the task id as a string, on the table and as the id of the task's line in the
popover, so a line's link and `navigate` select its row. Label rows are `l<id>`, relation type rows `r<id>`.
The Tasks table (id `tasks`) declares `appearance: "document"`, `selectEvents`, `paneButtons`
and, while anything groups, `sections` and `reorder`; New task has key N. Its columns are the
name (the task id as its `prefix` pill), Due and Idle for (key `idle`: `idleCell`, the time since
`touched`, else `created`, in words that keep for an hour; Working on and Stalled use the stall
clock). The moment a state turns on (back, working since, stalled since, settled, the next
check-in) is on the name cell's `sub` (`rowSub`), not a column. The plugin redraws on the hour,
which also moves due groups on at midnight. An overdue task's red dot is `Row.dot`. The sections come from the filter
row (see [Filters and grouping](#filters-and-grouping)): with the default Status grouping they
are inbox, progressing (no rows of its own; sub-sections todo, working, snoozed, watching, stalled), settled and,
when Archived is shown, archived, with the same ids as before. `snoozed` is shown as Scheduled; its
ids (state, section, filter value, the `snooze` and `wake` actions, the `state-snoozed` icon) keep
the old name so saved views and agents' ids stay valid. Each row's `group` is its innermost
section's id. Scheduled, Watching, Settled, Archived and label groups sort themselves (`order:
"fixed"`). Undo toasts carry `key: "cmd+z"` (`ui.toast-key`). Saving a new task calls `navigate("tasks", {select})` so the
list lands on it (optional `navigate` capability; Toolbelt honors navigation only while handling
the event, on the screen that sent it, and gives an agent's to the agent). Settings wraps each table in a card
whose action creates its kind of row. With the optional `ui.group-add`, a grouped table carries `groupAdd: new-task-in` (declared on `page:tasks`, `agent: false`, key `n`): a + on each group header opens New task with `groupStart`'s values, read from the innermost section id in the event's `groups` as `dropTarget` reads a drop (state and label values; Progressing is Working on; due buckets and No groups leave their field empty). Stalled and Archived (states New task can't start in, `NEW_STATES`), Older and By meaning carry `add: false`. A `reorder` event becomes `dropInto` (below); a `select` event from the person (`origin:
"person"`) marks the task read after `READ_AFTER_MS` (1.6 s, about 2 s with Toolbelt's 400 ms
settle) unless another selection comes first. Required capabilities are `ui.core`, `ui.action-key`, `lifecycle`, `ui.split-action` (the
Schedule menu), `ui.rich-fields`, `ui.row-select`, `ui.row-reorder`, `ui.modifier-keys` and
`ui.timeline` (update timelines), `ui.row-pane` (the editable details drawer), `ui.composer`
(update boxes), `ui.lines` (the popover's [lines](#lines)), `assets` (state
icons), `ui.sub-sections` (Progressing), `ui.toast-key` (⌘Z for Undo), `ui.options-field` (label
values), `ui.nested-sections` (grouping levels, the dimmed Archived group), `ui.filter-group` (the filter
row), `ui.row-tree` (subtask rows, context rows, drops onto tasks), `ui.choice-control` (the
Subtasks menu), `ui.context-select` (context rows act as their task), `ui.section-pill` (label
groups as pills), `ui.row-dot` (the overdue dot), `ui.pane-buttons` (the drawer's buttons),
`ui.tag-multiple` (the Related field), `ui.heading-note` (the id above the drawer's name),
`ui.cell-prefix` (the id pill before a task's name), `ui.list-open` (the drawer's relation
lists), `ui.duration-field` (the Stalling settings), `ui.recurrence-field`
(the Repeats field), `ui.recurrence-choices` (its As soon as I settle it), `ui.cell-suffix` (an occurrence's period after its name),
`ui.collapsible-cards`, `ui.card-segments` and `ui.list-rail-dot` (the drawer's relation
sections: a bar in the header, each row's dot its mark's color),
`ui.tag-add-only` (the drawer's Related field is only its Add button), `agent.lists` and
`event.unchanged` (a task's relations and updates as lists, and "nothing changed" as an answer;
"Agents" below), `ui.focus-tag-key` (a
section's Add opens the Related picker at its relation, there), `ui.tag-add-button` (that button
reads Add relationship, filled), `ui.card-pinned` (the Updates and Children composers stay while
their sections are closed), `ui.composer-lines` (a list pasted into the Children box arrives with
its lines), `ui.card-description-at` (the times in the Updates and History summaries),
`ui.rich-tag-picker` (the Related pickers' rich rows and suggestions), `ui.lazy-panes` (drawers
built only for the rows asked for), `ui.section-more` (Older's button) and `ui.catalog-values`
(the Related keys take the task catalog's values); see [Long lists](#long-lists). Optional
`ui.list-inset` indents the relation lists, whose items have no icon, `ui.filter-sections`
groups the Workflow filter's menu, `ui.history` adds the drawer's History section (see
[History](#history)), `ui.history-created` ends it with when the task was created, and `ui.tag-create` adds New task to the drawer's Related picker, `move-on` lets the list move on from a task sent out of the way (below), `ui.section-focus` lets the person focus on a few of the task list's sections (the view declares `focus: { tasks: [] }`; ToolBelt 0.32.0 or newer draws it, keeps it with the view and prunes the table itself, so the plugin renders every section as before), and `ui.row-swipe` reveals a row's workflow moves under a sideways swipe on touch screens (ToolBelt 0.41.0 or newer; older hosts ignore `swipe`, below). `preferences` and `ui.typed-values` (optional) carry language and region ([Language and region](#language-and-region)). The package is portable JavaScript, uses SDK 0.45.0 (clickable pills; preferences, typed values and their format functions, date styles, folding columns, segmented fields, `ctx.today()`; record facets, `reconcile`; plugin
protocol 3, approval previews, person-only fields, per-record history and revert, tag `create`,
the `recurrence` field, its rule helpers and `choices`, `ui.cell-suffix`, card `segments`, list `railDot`,
tags `addOnly`, `focusKey` and `add`, card `pinned` and `descriptionAt`, history `created`, `tagCatalogs`, `moveOn`, `ctx.lines`, `lazyPane`, `Section.more`, catalog values, declared mode, lists on a row, `unchanged` results, required select fields, approval choices, row `swipe`, composer `lines`, service change signals, labelled section buttons) and needs ToolBelt 0.41.0 or newer (`requires.host`; the release tooling probes
packages as the pinned SDK's `HOST_VERSION`).

### Language and region

`src/formats.ts` writes every date and time OnTrack spells out itself: row lines (`Back …`,
`Settled …`), the drawer, toasts, approval previews, records, popover lines, check-in and Schedule
presets. It keeps the current `Preferences` (module state, like the clock): the host's
`ctx.preferences` when it offers `preferences` (`usePreferencesOf` at start and in
`onPreferences`, which then sends the lines and badge again; screens re-render on the host's own),
otherwise `systemPreferences()`: the Mac's region, clock and zone with weeks from Monday, as
OnTrack behaved before (the SDK's `DEFAULT_PREFERENCES` would start weeks on Sunday). Its helpers
only bind these preferences to the SDK's formatters (`formatMonthDay`, `formatWeekdayDate`,
`formatDate` with the `month` style, `formatDateTime`, `formatTimeOfDay`, `formatTime`,
`localToday`); OnTrack has no date formatting of its own.

- **Time zone.** OnTrack's days and times (today, overdue, due soon, snoozes, check-ins, periods,
  occurrence dates) are worked out with `Date`'s local fields, in some 26 places. Rather than pass
  a zone through each, `usePreferencesOf` points the process's zone at the person's
  (`useTimeZone`: `process.env.TZ`, which Bun applies at once; back to the process's own without
  preferences or with a zone that isn't one). That is process-wide state, and acceptable because
  ToolBelt runs each plugin in its own Bun process: nothing else shares the zone. It follows
  preference changes: `onPreferences` calls `usePreferencesOf` again (the SDK has already updated
  `ctx.preferences`), then re-sends the lines and badge, and screens re-render on the host's own
  signal, so a new zone moves "today" at once. Those local fields, `dayOf(now)` (the SDK's
  `localToday`; the day `ctx.today()` gives, but on OnTrack's injectable clock, which tests set)
  and the SDK's formatters therefore agree. Due dates stay zone-less wall-clock strings: a zone
  change moves "today", not them.
- **Typed values.** Screens carry dates as `typed.date` where a date stands alone: the Due cell
  (`day`, or `medium` in another year; `weekday` under Today and Tomorrow), a related task's or an
  occurrence's meta in lists (`weekday`/`long`, `day`, `medium`), and the Follows World line
  (`facetsText`). A host with `ui.typed-values` writes them in its own formats, the SDK writes them
  as text for an older one, and for a host without `ui.date-styles` (ToolBelt before 0.50) it
  writes the `day`, `weekday` and `month` styles as text. Pills, picker lines and popover lines
  are text OnTrack formats.
- **Week start.** `firstDayOfWeek()` sets where a weekly repeat's period starts (`periodAfter`) and
  the Schedule menu's next-week preset: its id stays `monday` (`snooze:<id>` with `monday`) while
  its label is `Next {weekday} {time}`, filled per row (`ui.action(id, values)`; the declared
  labels `SNOOZE_LABELS` are templates). `Tomorrow {time}` likewise.
- **Reason lines.** `reconcile` gets `prefs` (`ctx.preferences` when the host sends them, else
  OnTrack's own copy, the Mac's formats, on hosts before ToolBelt 0.49) and `today`, and
  writes its lines' dates by the person's region: *Due Jan 5, 2027: “Due” of Rent, Jan 2027
  (World)*, *Settled: Rent, Jan 2027 is done (World)*. Tests compare OnTrack's stored notes, so
  they pin the SDK's wording; code compares outcomes, never reason text.
- **Tests.** Every test file runs in one process, so `test/setup.ts` (preloaded by `bunfig.toml`)
  pins the zone to UTC, the fake host's, and after each test puts back the Mac's preferences and
  the process's zone. Each file's `afterEach` (and a test that starts the plugin again) awaits the
  SDK fake host's `close()`, which sends `shutdown` and waits for the plugin's `stop`: a plugin
  left running kept its clock and World passes going beside later tests and saved into their
  data. `stop` sets `stopped`, so a pass still reading
  World then changes nothing. `bun test --randomize` shakes out order dependence.

### Long lists

A thousand tasks stay within Toolbelt's limits (50,000 values and 4 MiB a render) and draw in
some 50 ms (`test/scale.test.ts`):

- Each row's drawer is `lazyPane(() => drawerFor(…))` (`ui.lazy-panes`): rows go with
  `lazyPane: true` and the SDK builds drawers only for the rows Toolbelt asks for (the selected
  row and those beside it, the rows agents read). `drawerFor` adds what the view opens in a
  drawer (`PaneOptions`: New related, History, a whole series).
- The list shows at most `SETTLED_SHOWN` (100) settled and archived tasks, the most recently
  closed (`recentClosed`), plus 100 for each press of Older's button (`show-older`, a `view`
  action counted per instance in `View.older`), and never more than `LISTED_MAX` (700) tasks
  in all: closed tasks fill what open ones leave. Older (`OLDER_SECTION`, last, `order: false`,
  no rows) counts the rest in its `empty` line and carries the button as `more`
  (`ui.section-more`) while there's room; when full it says to search or filter, which narrow
  the pool before the cap.
- The task catalog goes only while a key names it (the SDK drops unused catalogs) and keys don't
  repeat its values (`ui.catalog-values`).
- `tasksScreen` draws from a read-only copy (`forReading`), so `taskById`, `parentOf` and
  `childrenOf` use an index instead of scanning every task (drawing was cubic in the number of
  tasks through the parent's `settled/total` pill).

### Find by meaning

`src/meaning.ts` uses the `retrieval` service (API 1.0, `services.uses` in the manifest,
capability `services`, optional: older hosts and a missing provider leave the search as it was).
It's created in `ontrack()` with the data and an `invalidate` for the Tasks screen.

- **Keeping the index in step.** Each task that isn't archived is an item (`itemOf`): id the task
  id, title its name, text its description and updates (at most 64,000 characters). `save` in
  `plugin.ts` tells the index after every write (`changed`); a moment later (`syncAfterMs`, 1 s)
  `step` diffs the tasks against `sent` (task id → hash of what the provider has) and sends
  `remove` for tasks gone or archived, then `upsert` for new and changed ones, in batches of at
  most 50 items and 512 KiB. One sync runs at a time and calls go one after another, so the index
  keeps the order of changes and OnTrack never holds more than one of ToolBelt's 16 calls for it;
  a change during a sync runs another after it. When ToolBelt says the service is `available`
  (`onServiceState`, at start and when a provider starts or the person allows it or picks another),
  `sent` is cleared and everything goes again (Retrieval skips items it already has), then
  `status` is compared: more items than tasks (deleted while the index wasn't reachable) clears
  the index and sends it all again. `unavailable` and `unauthorized` stop sending; another failure
  is logged and retried after 30 s. Probe mode sends nothing.
- **Searching.** `tasksScreen` takes `View.meaning` from `lookup(view.search)`: a search of at
  least 3 characters that isn't a task number asks `search` (`limit` 50, Retrieval's most) and
  remembers the last 20 answers, cleared when the index changes or the state does. Only answers in
  `mode: "meaning"` give tasks (a provider whose model is down answers by words, which OnTrack's
  own search already does). One without meaning, or a failed call, keeps a hint saying why
  (`unansweredHint`): Retrieval's `reason` cut to its first clause (`shortReason`, at most 100
  characters) and "Fix it on Retrieval's screen", or OnTrack's own line for a call that failed
  (`timeout`, `busy`, `unavailable`, other codes; those last are logged). 10 s later
  (`unansweredMs`, one timer) such answers turn stale and the screen draws again: a stale answer
  still shows its hint, so the line doesn't blink, and asks again; a new answer redraws only when
  what it shows differs. An open search, or an agent's instance ToolBelt keeps open, so gets its
  meaning back with the model, and loses the line, without a change to the tasks. `byMeaning`
  takes the hits the words didn't match that pass the filters, at most `MEANING_SHOWN` (20), the
  closest first, as rows of the By meaning section (`MEANING_SECTION`, after the words' sections
  and before Older, `order: false`). The closest in meaning isn't always close (a search about
  nothing in the list still has a closest task; neither a similarity floor nor a z-score separated
  those on the recall set), so they stay below the words' matches. Filter counts are the words'
  matches. A hint (`Meaning`'s `{ hint }`) shows in the By meaning section beside the words'
  matches, or in the empty list's text: `HINT` while `unauthorized`; the unanswered hints (kept,
  stale, when a task change makes the answers ask again); and,
  once a provider was there this run (`seen`), ToolBelt's `unavailable` reason (not running, wrong
  API) with "See Settings → Plugins", except "No installed plugin provides…". Without a provider
  since the start, or when meaning answers with nothing beyond the words' matches, nothing shows.
- **The person's screen never waits**: the render draws without meaning, the answer invalidates
  the screen and it draws again. **An agent's read** (any instance but `PERSON`) waits for its
  search's meaning, at most `MEANING_WAIT_MS` (2 s), then draws the instance's latest view, so the
  one tree an agent reads has the tasks by meaning in it, or the same hint the person sees; still
  unanswered then, `lookup(search, true)` says Retrieval didn't answer in time. The SDK renders instances one after
  another, so that wait holds other renders of the same flush too, at most that long.
- **The Related pickers** (`ui.tag-search`): while a search could say something (`offered()`: a
  provider available, not allowed yet, or one seen this run that can't be used), the task catalog
  carries `search: true` (`View.meaningSearch`). When the person pauses on a query in a picker over
  it, ToolBelt asks `onTagSearch`, which waits for that query's meaning at most
  `PICKER_MEANING_WAIT_MS` (1.5 s, inside ToolBelt's 2 s) through the same `wait` and `lookup(query,
  true)` the Tasks screen and agents use (one call per query, remembered). `pickerMeaning` answers
  with the tasks as the catalog names them (`#id name`), the closest first, at most `MEANING_SHOWN`,
  headed `MEANING_LABEL`; or the hint as the group's note. ToolBelt drops the tasks the words already
  matched and those the key can't take. Older hosts ignore `search` and never ask.

### What tasks are about

`src/subjects.ts` connects OnTrack with World, the person's people and things, arrangements and
events, through two services, both optional (capability `services`): older hosts and a missing
provider leave tasks as they were.

- **World connection** (the `about` field) uses `subjects` (API 1.0, `services.uses`). `subjects()`
  keeps the provider's catalog, asked with `list` (`limit` 500, `CATALOG_LIMIT`) when ToolBelt says
  the service is `available` (`onServiceState`), when the provider says its subjects changed
  (`onServiceChange`, below), when OnTrack comes into view (`onInView`, capability `in-view`), and
  when a render finds it older than `CATALOG_FRESH_MS` (30 s, `touch`); a changed catalog draws the
  screen again. A provider whose `api` is 1.1 or newer (`answersTypes`)
  is asked with `types: ["thing", "arrangement", "event"]` and answers each subject's `type` and
  `typeLabel` (and World an `icon`, a Lucide name); a 1.0 provider's subjects are all people and
  things (`DEFAULT_TYPE` `thing`). A subject's malformed optional fields are left out of it. From
  1.7 (`answersFacets`) `occurrence` is asked for too, and each subject may carry `facets` (SDK
  `RecordFacets`, kept when `facetsProblem` passes), which [Links that follow](#links-that-follow)
  read.
- **Events, and Worlds before `subjects` 1.6.** From `subjects` 1.6 World calls what happened an
  event: type `event`, recorded by `recordEvent`. Worlds 0.2–0.4 (`subjects` 1.1–1.5) called them
  happenings, and OnTrack works with both: by the provider's `api` (`answersEvents`) it asks `list`
  for `event` or `happening` (`askedTypes`) and records with `recordEvent` or `recordHappening`
  (`recordMethod`), and it reads an answered `happening` (with its "Happening" labels) as `event`
  (`isSubject`, `subjectType` for `get`). A task kept about a `happening` is about an `event` once
  read (`parseData` repairs it, no schema change; it's saved so with the next change), so a World
  connection made with an older World matches World's events by id as before. OnTrack 0.45–0.46
  keep working with a World at `subjects` 1.6, which still reads `happening` in `types` and answers
  `recordHappening` (World's docs/architecture.md, "Callers written before 1.6").
- The `subjects` vocabulary (`entries`) has a key per type, in `SUBJECT_TYPES` order (Person or
  thing, Arrangement, Event; another type a provider names follows, by its `typeLabel`), its
  values the subjects' labels: the catalog's, then those tasks are about that it doesn't hold
  (another provider's, or gone) by the names they hold, labeled "(not in World)" when the provider
  is the catalog's; a label taken in its type gets `(provider id)`. The field's keys (`keys`) take
  several values each (`multiple`) and name the page's catalog of their type (`subjects-thing`,
  `catalogs`), whose rows show the subject's icon (the type's when it gives none), its kind and
  Archived, Ended, its date or *Not in World*. So the picker asks the type first, then which, as
  Labels and Related do. The task and task-draft forms' `about` tags field shows while the service
  can be used or the task is about something (fact `subjects`); its values are `{ key: type, value:
  label }` (`tags`). Saving it (`resolve`) refuses a value in neither, naming the type ("Arrangement
  has no "X" to choose.") or the types to choose. A task stores `about: [{ provider, id, name,
  type? }]` (`setAbout`, at most `MAX_ABOUT` 50, without duplicates, removed when empty), so it
  still reads by name and type without World. `type` needs no schema change: older OnTrack keeps the
  rest, and an entry without it is a person or thing.
- **Opening a value in World.** A `subjects` 1.2 provider says the screen that shows each subject
  (`screen`, kept when it's an id-like word). With `ui.tag-open` and `navigate.plugins`, and a
  catalog where some subject has a screen (`opens`), the drawer's World connection field has `open`
  (`open-connection`, view, not for agents): clicking a value finds its subject (`place`: the
  provider, its id there, its screen) and calls `ctx.navigate(screen, { plugin: provider, select:
  id })`; the window's Back returns. A value the catalog doesn't hold, or without a screen, is
  refused with words; otherwise values aren't links.
- **Record what happened** (`record-event`, external, on rows with fact `recordable`: about
  some of the catalog provider's people and things or arrangements while the service can be used)
  calls the provider's `recordEvent` (`recordHappening` before 1.6) with the task's name, those
  subjects (not the events it is about, `recordsAbout`) and the notes `From OnTrack #12.`, and toasts `Recorded in World: …`.
  The provider's refusal (`invalid`) shows as the event's error.
- **Change signals** (capability `services.changes`, optional, ToolBelt 0.47.0): World signals
  subject changes from `subjects` 1.3, and OnTrack asks for the whole catalog again (`changed`),
  after any ask already under way, since that answer may predate the change. A catalog holds at
  most 500 subjects and `get` can't say what dropped out of it, so ids aren't used. Changes marked
  `yours` (OnTrack's own Record what happened) ask too: the new event isn't in the catalog yet.
  `onServiceChange` doesn't toast; the catalog's own `invalidate` draws the screen when something
  changed. Older hosts and Worlds never signal: coming into view and the 30 s staleness still ask.
- **`tasks` 1.3.0** is what OnTrack provides (`services.provides`) so World can list the tasks about
  its subjects and make one. A caller sees only what tasks say about its own subjects
  (`caller.plugin` is the `provider` of `about`); its ids are strings of at most 64 characters, at
  most 50 a call.

| Method | Params | Answer |
| --- | --- | --- |
| `about` | `{ subjects?, open? }`: the caller's subject ids (all of them when left out); `open` (default true) leaves settled and archived tasks out | `{ tasks: [{ id, number, title, state, stateLabel, done, due, subjects, screen, outcome?, policies? }] }`, by due date (none last) then number, at most 1000; `state` is a workflow state or `archived`, `due` `""` for none, `subjects` the caller's ids; `screen` (1.1) is `tasks`, OnTrack's screen where `id` selects the task (`ctx.navigate(screen, { plugin: "ontrack", select: id })`); `outcome` (1.3, settled tasks) is `succeeded`, `failed` or `canceled`; `policies` (1.3) the link policy of each of the caller's subjects that has one, by subject id |
| `create` | `{ title, subjects?, due?, notes? }`: `title` at most 1000 characters; each of `subjects` a subject id or (1.3) `{ id, policy? }` with an SDK `LinkPolicy` (checked with `linkPolicyProblem`, each subject once); `due` `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, `notes` the description (at most 100,000 characters) | `{ id, number }` of the new task, in To do |

  `create` names each subject and keeps its type as the caller's catalog does, asking the caller's
  `subjects.get` (`{ ids }`) for ids the catalog doesn't hold (an event past the catalog's
  limit, one just made; `#id` and no type if it doesn't answer), withdraws the standing Undo, saves,
  and draws the screen. A subject given with a policy keeps it on its link, and those links follow
  their subjects at once ([Links that follow](#links-that-follow)); a plain id, as callers before
  1.3 send, makes a link without one. Bad params answer `invalid` with a message the person can read
  (a bad policy names it: `subjects[0].policy: outcomes: …`); `forget` keeps everything, as what tasks
  are about is the person's.

  **Changes** (1.2.0, capability `services.changes`): after every save, `taskChanges()` compares
  what `about` can answer of each task connected to something (its answer with every provider's
  subjects) with what it could answer before, and `ctx.services.notify("tasks", { ids })` reports
  the tasks that differ, by the `id` `about` answers: made, renamed, moved in the workflow (settled,
  archived, reopened, undone), given another due date, connected differently, disconnected or
  deleted, whoever or whatever (the clock, Undo, a revert) changed them. Changes no answer shows
  (labels, descriptions, updates, read, a task connected to nothing) send nothing. More than 100
  changed tasks at once (`CHANGE_IDS`, `LIMITS.serviceChangeIds`) send no ids: anything may have
  changed. `stateLabel` comes from fixed names, so no setting changes every answer. The signal goes
  right after the save is written, in the method's async context when `create` saves, so the SDK
  marks it `yours` for the caller. Consumers that don't hear changes ask as before. A changed link
  policy changes the `about` answer, so it's reported too; a link's memory isn't in the answer.

### Links that follow

`src/links.ts` lets a task react to the state of what it's about, with the SDK's record facets
(docs/plugins.md, "Record facets", SDK 0.37.0). No host capability: it's the `subjects` service's
answers and the SDK's pure `reconcile`.

- **Stored on the link.** Each entry of a task's `about` may hold `policy` (an SDK `LinkPolicy`)
  and, only with it, `memory` (an SDK `LinkMemory`, what `reconcile` returned last). `setAbout`
  keeps both for links already there unless the input sets the policy (`AboutInput.policy`, `null`
  removes it); `setLinkPolicy` sets one link's policy and keeps its memory (`reconcile` reads a new
  due rule as the person's choice). `parseData` drops a damaged policy or memory, never the link.
  A settled task that ended otherwise than done says so in `Task.outcome` (`failed` or `canceled`);
  `transition` clears it on every move, and it's part of the workflow a revert puts back.
- **Reading the subjects** (`linkWatcher`, created in `ontrack()`): a pass reads the subjects of
  the current `subjects` provider that links point to with `get` (`{ ids }`), `GET_BATCH` (50) at a
  time, one call after another: those with a policy on tasks that aren't archived first, then those
  open tasks show, at most `LINKED_MAX` (1000). A subject's `facets` are taken when `facetsProblem`
  passes (else it's skipped); a subject without them (a provider before 1.7) has none, and an
  archived one is `existence: "archived"`. An id `get` leaves out is `{ existence: "deleted" }`. A
  call that fails (unavailable, not allowed, failing) ends the pass and says nothing: its ids are
  skipped, never deleted. One pass runs at a time; requests during one (all, or ids) merge and run
  after it. Passes run only in active mode while the service can be used (`followLinks`).
- **When.** At start; when `onServiceState` says `subjects` is available (anything may have
  changed while it wasn't); on `onServiceChange` (the ids it names, all without); when OnTrack
  comes into view; on a new local day, seen by the clock, a view or the next event (`newDay`: dates
  that repeat roll over, days before count again); after an event that made links or changed a
  policy (`changedLinks`, those ids); and after `tasks.create` with policies.
- **Reconciling** (`reconcileAll`, `reconcileLink`): for each link with a policy on a task that
  isn't archived, `reconcile(facets, policy, memory, item, { title, source, today })` with `item`
  from the task (`itemOf`): Settled is its `outcome` (done is `succeeded`), any other state `open`;
  its due date the day alone. Manual changes are found by `reconcile` comparing the task with the
  memory: everything OnTrack itself applies goes through here. The answer maps onto OnTrack's states:
  `succeeded` settles (no `outcome`), `failed` and `canceled` settle with that `outcome`, `open`
  reopens a settled task to its home (To do once accepted, else the Inbox, `homeOf`) with the reason
  line as why it came back; a due date is set by `setDueFromLink`, keeping the task's time of day,
  without touching the task (it isn't work: it neither stalls nor resumes it), then `followDue`.
  The reason lines and notes are one update the task gets (`addNote`: by the provider's name,
  `World`, not work; several lines as a list), and a note marks the task unread with it. A move
  sets `cameBack` with `by` (the provider), closing or reopening: the row's second line, a link
  mark (its tooltip the reason) and the drawer's top line say why until the next move
  (`movedByLink`; a settled row reads *Settled today, 3:05 PM · Rent, Dec 2026 succeeded (World:
  …)*). A settled task isn't marked unread (unread doesn't apply to it); a reopened one is, by its
  transition. The memory returned is stored every
  time. A move the task can't make leaves the link, memory too, as it was.
- **Saving** (`applyLinks`): a change to a task is OnTrack's own, like the clock's: saved at once,
  the standing Undo withdrawn, new occurrences of a series made (`extendSeries`), no toast and no
  record (it isn't an event). A change to memory only is saved and keeps the Undo. The `tasks`
  change signal follows the save as for any other, and a repeated signal reconciles to nothing.
- **Defaults.** A subject linked by hand (the drawer's World connection, New task) starts with
  `defaultPolicy`: Follow it for a subject with a status (or of type `occurrence`), none otherwise.
  `subjects` 1.7 adds the type `occurrence` (a due point of a term), asked for in `list` only from
  1.7 (`askedTypes`), and nothing is recorded about one (`recordsAbout`).
- **Follows World** (`linksCard`, card `links`, list `links`): each link with a policy or facets to
  show, titled by the subject, its state in a line (`facetsLine`: deleted, archived, ended or
  starting, its main date while open, progress, summary, conditions on), its status and preset as
  pills (the preset's pill's tooltip, and the line of a custom one, say what it does:
  `policyWords`); the card's description counts the links that change the task. Its item action
  `edit-link` (E), and the row action `follow-link` (L, the last listed link; fact `worldLinks`),
  open the `link` dialog: `link-policy`'s `preset` as cards (`presetChoices`: `follow`, `settle`,
  `date`, `off`, `custom`, each described for that subject, with its dates), and only under Custom
  (fact `custom`, `LinkDialog.custom`) switches for the outcomes (fact `status`), what cancels
  (`ended` with fact `phase`, or while the saved policy has it), the date to follow (vocabulary
  `link-dates`), how early (`days-before`) and the condition (`link-conditions`), and mirror. A
  preset sets the details for that subject (`presetPolicy`); Custom starts from the saved policy
  (`LinkDialog.saved`, else Follow it's), not from the presets passed on the way, and stays Custom
  while its details happen to match one; a dialog opened on a policy no preset matches opens as
  Custom (`presetOf`). The row action `connect` (C) focuses the drawer's World connection. The choice vocabularies read the subjects of the open link dialogs.
  Save sets the policy (an empty one removes it), recorded as `Follows <name>` in its history, and
  agents read the list, open the dialog and save it with approval (the preview says what it will do).

### Subtasks

A task's parent is the first Parent relation it holds (`parentOf`); `setParent` replaces it,
refusing cycles. How subtasks show (`off`, `own`, `parent`) is the `subtasks` choice control, a
view control with those options: each instance has its own, and `data.subtasks` is where views
start (nothing writes it any more). With subtasks on, `display.forest` turns each group's tasks into a tree: a task under its
parent, and a parent that isn't in the group as a context node, up to the top. Rows nest as
`Row.children` (started open); a context row is `c<task>@<group>` with `context: "<task>"` and
the task's own row (cells, actions, targets, pane) with its state pill always shown. The table's
`contextSelect` lets it be selected and makes its events name the task. Following their parent, `placement` puts each shown task in its
top parent's group (`groupTasks` reads that task's values). Parents carry a `settled/total` tag. `indent` (⌥→, its `targets` the task above) and
`outdent` (⌥←) set the parent; a `reorder` with `onto` (the table's `reorderOnto`) does too. Each
offers Undo. A `reorder` whose `before` is a context row (`c<task>@<group>`) lands where that row
shows: before the first task in the section under it (`placeBefore`).

### Waiting on needed tasks

`src/waiting.ts` (pure) works out who waits on whom from the built-in Needs relation (`blocks`,
held by the needed task): `waitingIn(data)` gives each task's open `needs`, what each task `holds`
up, the `looped` ones and which tasks `waits` (To do and Working on, held up, not started
`anyway`). It's cached for read-only copies (`forReading`). A need on one's own subtask holds
nothing up. No state changes: `arrange` splits what a view shows into `own` (grouped as usual) and
`under`, and `waitingRows` in `src/ui.ts` draws the latter as context rows, after the
task's subtasks: a box (`Row.tray`, `ui.row-tray`) headed by `n<task>@`, "Then", standing for the
needed task, and in it copies `c<task>@<path>`, the path being the needed tasks' ids from the top,
so what's open stays open as tasks move. The second layer is right under its copy, its id pill led
by "Then". The task's row has a "Then 2" pill while it's closed (`Tag.whenClosed`). Hosts without
the capability draw them as ordinary nested rows. A search adds `?` to box ids, to open them
without touching the person's choice. `WAITING_LAYERS` bounds the depth; if a list would get
too many copies, nothing moves. `contextSelect` is therefore always on.

`relate` refuses a loop of needs (`needsPath`), and the Related picker dims what would make one
(`needsLineage`). Loops in older data keep their own rows. Two optional task fields, no schema
change: `anyway` (set by a move into Working on with an open need, cleared by any move or another
need) and `held` (since when it waits in Working on). `syncHeld`, run on every save and tick, sets
`held` and ends the work session, and on release starts a session and touches the task, so time
waiting neither counts as work nor stalls it. `move` (⌥↑/⌥↓) passes over waiting tasks.

`go-to-need` (G) selects an open need with `navigate`: its own row, else its first copy (`shownRow`).
Its `targets` are left out with a single need, as the host asks even about one. With the optional
`ui.cell-tag-open`, the pills do the same: the table's `tagOpen` is `open-need`, each pill's `value`
its task, and "also needs" their `lead` instead of part of the first one's text.

### Filters and grouping

The toolbar's filter row is `{id, group, selected}` for `workflow-state` (the Workflow filter), `due` and `label:<id>`, in
order, grouping ones first. `src/display.ts` (pure) owns it. `data.filters` is the stored row:
where views start. `normalizeFilters` keeps it in step with the labels (run on load and after
every event), and nothing else writes it any more; it holds what each person had chosen before
Toolbelt kept views (schema unchanged), so an upgrade starts from it.
The Workflow filter's id is `workflow-state`; up to 0.15.0 it was `status`, which
`normalizeFilters` and `filterRow` still read as `workflow-state` in stored rows and in views
Toolbelt saved, so selections and grouping survive the rename. Since protocol 3 the SDK drops
undeclared ids from a saved arrangement, so one saved with `status` arrives without the
Workflow filter: `filterRow` puts it back first, grouping, when the stored row groups it (an
arrangement Toolbelt saves always lists every filter, and agents can't set one).

`viewDeclaration` declares the Tasks screen's view from the stored row: `search`, one filter per
row entry with its stored selection, `arrange` with its stored order and grouping, the
`subtasks` control from `data.subtasks`, and `options`: each filter's values (`filterValues`)
and the control's modes, so the SDK refuses a view asking for others. `views` in `plugin.ts` is
that function of the data. It is read at the handshake, before `start`, so `loadOnce` loads the
data file (normalizing the stored row) for whichever comes first. After every event `redeclare`
sends the declarations again (`ctx.declare()`) when they changed: a label or label value added,
renamed, deleted or brought back by Undo, or a value removed from a stored selection. The SDK
applies `search`, `filter`, `filter-arrange` and the control's `field` events itself; they never
reach `onEvent`. `onView` catches up with the clock, refuses (returns `false`) a view grouping
past `MAX_LEVELS` (`requestedLevels`), and, for the person's Tasks view, cancels a pending
mark-read when that task no longer shows.

`filterRow` turns an instance's view into the row it renders: its arrangement (listed ids first,
unknown ones dropped, ones it lacks after them, not grouping), repaired by `normalizeFilters`, which
also stops grouping past `MAX_LEVELS` (10) levels with Status counting two for Progressing, and
its selections limited to values that exist. `tasksScreen` uses that row in place of
`data.filters`. The toolbar can't group past the limit (`groupDisabled`), and `onView` refuses a
view asking for more; the cap in `normalizeFilters` remains for the stored row. `ui.ts` sends each filter with faceted counts (the
search and the other filters applied), `groupDisabled` once it couldn't fit, and Status's
`default` (Ongoing: every state but archived). Filter values are Status values (the seven states
and `archived`), Due buckets (`overdue` open tasks past due, `today`, `next6`, `later`, `past`
finished tasks, `none`; `dueBucket`) and label values, with `__none` for no value and `yes` for a
yes/no label. A view's Workflow selection that is exactly the Ongoing of 0.18 and earlier (the six
states without `todo`) reads as today's Ongoing in `filterRow`, since Toolbelt saved it before To
do existed; any other selection is taken as chosen. View changes save nothing and don't withdraw a standing Undo; Undo restores data,
not views.

`groupTasks` nests the shown tasks (`tableOrder`: each state's order, then archived newest
first) by the grouping filters. A section's id is its path of segments joined by `/`: a Status
value as is (`inbox`; Progressing's states don't include `progressing`), `d=<bucket>` for Due and
`l<id>=<value>` (URI-encoded) for a label. Only groups with tasks are declared, except each
selected state at the top of a Status grouping (Stalled only while stalling is on). `LOOKS` in `ui.ts` gives each group its label,
icon, collapsed/muted state and drop behavior. `dropTarget` reads a drop's section id back into
values; `dropInto` in `plugin.ts` sets labels and the due date (only Today or No date can be
set; other Due groups refuse), then archives (onto Archived), unarchives (out of it) and makes the
state move through `moveTo`, or reorders within the task's own Inbox, To do or Working on. One Undo
covers the drop. The timer redraws once the day changes, so Due groups move on at midnight.

A row's pills (`rowTags`) leave out what its group's header says (`groupSays`, the group's id
read back through `dropTarget`; nested rows use their top row's group): its state pill
(`stateTag`, Archived for an archived task, which then needs no archive mark) shows unless the
group names that state, and a label's pill unless the group names that value.

Each task row carries a `pane` (`taskPane` in `src/ui.ts`): an inline form `task` (name as the
heading with the id as its `note`, the description right under it, unlabeled and `indent`ed,
then status, due, the repeat fields and labels), a facts line when archived or worked, then the
sections: the Series and stall cards, the `task-related` form (`RELATED_FORM`, below), a card
per relation and Updates (`updatesCard`). Every section is a `collapsible` card whose
`description` sums it up (Updates: how many and, as `descriptionAt`, when the latest was added).
The stall cards, the relation cards and Updates send `open: true`, so they start open and then
stay as the person leaves them; Series and History start closed. The Updates card's `update`
composer is `pinned`, so it shows while the card is closed; its children are the editable
`updates` timeline. The Children card (`rel-children`) is there with no children too: its
pinned `subtask` composer (`single`, `lines`) sends `add-subtasks` with `text`. `subtaskLines`
in the model reads the text (bullets and checkboxes off, indents nest) and `addSubtasks` makes the
tasks under the parent (Inbox, on top in line order, the parent's labels that copy into subtasks), with Undo. Several
lines from the person open the `subtasks` dialog (`SubtasksDialog`: the lines, those left out,
`leftOutWhy` picking the first ones, `keptLines` re-nesting what's kept); its `add-listed` adds
them. Several lines from an agent are added at once, its approval (`describeSubtasks`) nesting
them under the parent. The row's actions show in ToolBelt's dock over the drawer's
bottom, in their groups: flow, edit, order, other, then danger (Delete); the first flow action
is the main one, so `actionsFor` puts the likeliest move first. `paneButtons` stays for older
hosts and changes nothing on 0.18. Pane events carry
`rowId`; `editInPlace` in `src/plugin.ts` applies form fields (status runs the lifecycle; Schedule
opens the Schedule dialog; `related` goes to `addRelations`), `add-update` with `text` adds an update, and `edit-update-text` edits
one. The row's Add update and the table's `enter` are `write-update` (a `view`), whose `focus` is
the composer; the composer's own action is `add-update` (a `write`, with `text`), so an agent adding
an update directly is asked once. `edit` focuses the name.
Both open their dialogs when the host sends them instead (the window too narrow for the drawer).

The Related field (`related`, in the drawer's `task-related` form and the New task dialog) is a `tags` field whose keys
are the relation types and their inverses (`~<type>`), labeled as this task relates (Child of,
Parent of), `multiple` unless that side takes one task (`takesOne`), and whose values
are tasks as `#<id> <name>` (`relatedKeys`, `relatedEntries`, `relatedId`). It is declared to add
to the task's Related list (`adds: "related"`), so in the drawer `ui.form` draws it
`addOnly`: only its Add button, labeled *Add relationship* and filled (`add`), alone on its line
(the field's `label` is empty) just above the relation sections, with no pills (the sections show
them) and `value: []`. Its form is `task-related`, a `write` form like `task`, and `editInPlace`
takes both. Its keys list no `values`: they take the page's task catalog's (`ui.rich-tag-picker`
and `ui.catalog-values`: `tagCatalogs[TASK_CATALOG]`, `taskCatalog`, in table order, sent once
and only while a drawer or dialog with the field is on screen): for open tasks the state icon,
id, name, due date, state and labels, with the description as search text; for the most recent
`CATALOG_CLOSED` settled and archived tasks only the icon, id, name and state; grouped Open,
Settled, Archived. The drawer's task is in the catalog too, so `unavailableFor` lists it as
*This task*. In the drawer each key also carries `suggested`
(`relationSuggestions`: every open task the key can take is scored, named in this task's
description or an update 5, the same parent or, for Parent, the grandparent 3, due before (Needs)
or after (Needed for) 2, already having subtasks (Parent) or in the Inbox with no parent (Child)
2, made within ten minutes 2, each shared label value 1; the best five scoring 3 or more, the
reason being the top one or two) and `unavailable` (`unavailableFor`: what the key holds already,
Parent/Child loops, and tasks whose own side takes one and has it: *Has its Parent*). The New task dialog's keys name the catalog only. Each pick arrives on its own as `[{ key, value }]` and `addRelations` makes it (a
relation the task already has stays; one over a limit is refused, never replacing), one Undo for the
change; an agent setting the field adds each tag it names. In the New task dialog the field
keeps its pills, as the dialog's draft. `relate` focuses it (`focus: "related"`); the Relate dialog
remains for narrow windows. With
`ui.tag-create` (optional; `View.createRelated`, added by `withNewRelated`) its `create`
(`new-related`, "New task") starts a related task from a key's picker: the New task dialog opens
named the typed search (`text`), its Related holding the drawer's task under the reversed key
(`reverseRelatedKey`: `blocks` ↔ `~blocks`; a type that reads the same both ways keeps its key).
`NewTaskStart.from` remembers the drawer's task, so Save keeps it selected instead of landing on
the new task.

A relation type is named from the task holding it: `name` is how that task relates to the other
(Child of, Supersedes, Needed for), `inverse` how the other relates back (Parent of); a type that
reads the same both ways (Related to) has `inverse` equal to `name` (`readsBothWays`). Optional
`called` and `inverseCalled` are what each task calls the other on its page (Parent, Children:
`calledFrom`, else the names): the drawer's section titles, history's field names and the
preview's chips use them, while the Related keys, the Relate dialog and the vocabulary use the
names, which read as sentences ("Child of #12"). `use` is When to use, written from the holding
task; it reaches agents with the holding side's key and shows in Settings. `one` and
`inverseOne` are the limits: a task holds the type to one other task at most, or is held by one
at most (reading the same both ways, `one` pairs tasks up). `relate` refuses one more over a
limit from either side, naming the one there (`partnersOf`), and never replaces it.

The relation type dialog (`relationTypeDialog`, its draft `RelationTypeDraft`) starts with what
the type will read like (`relationTypeExample`, Markdown) in a tinted box (the card
`relationType-example`, How it reads, tone `info`, `boxed`), which changes as the fields below
are filled in. Then one sentence per task, top to bottom: the `relationType` form (name, To how many, Called on this task, When to
use, Reads the same both ways) and `relationType-other` (Relates back as, To how many, Called on
the other task), left out while it reads the same both ways. A built-in type's counts and the switch aren't drawn (fact
`builtIn`); a line says its limits instead. Tightening a limit tasks are over
(`relationConflicts`) adds a `relationType-keep` form, titled Over the new limit, one select per task over it (`agent:
false`), whose choice is the relation it keeps (the first, unchosen), and Save becomes *Save and
remove N relations*. `saveRelationType` removes the rest in the same change, offered with Undo.
The host's sentence rows and an animated height for the switch are still to come (Toolbelt);
until then the sentences are stacked fields.

`BUILT_IN_RELATIONS` in `src/model.ts` names the relation types code relies on: `parent`
(subtasks: `parentOf`, `setParent`, `forest`, the settled count, "All subtasks are settled"),
read Child of / Parent of and called Parent / Children, one Parent per task;
`blocks`, read Needed for / Needs (`afterSettle`: "Ready" once everything a task needs is settled), unlimited. A repeating task's occurrences aren't related: they name their
series (see [Repeating tasks](#repeating-tasks)). `deleteRelationType` refuses them, Settings offers them
only Edit, `saveRelationType` keeps their limits and refuses making them read the same both ways,
and `parseData` adds back one that's missing and puts their limits back.

The drawer's `relationCards` gives every relation the task has a section, by Related key
(`sectionKeys`: `parent`, `~parent`, `~blocks`, `blocks`, then the other types in Settings order,
each side of a two-sided type on its own). A section is a `collapsible` card (`relationSectionId`:
`rel-parent`, `rel-children`, `rel-blocked-by`, `rel-blocks`, otherwise `rel-<key>`), closed
until the person opens it; ToolBelt keeps that per task and card. Its tasks are grouped by
`standingOf` (settled, with archived; moving: Working on, Scheduled, Watching; stalled; overdue;
waiting: Inbox, To do), table order within each. The card's `segments` and each item's `railDot`
are the same `SEGMENTS` mark per standing, in that order, so a row reads as its place in the
bar; these items, and the Series section's, have no `dot` of their own. Its `description` and `descriptionTone` come from `relationSummary`: one task named,
several counted, the most overdue (then stalled) one named after with "+n more", `warning`;
all settled, `success`; Needs "Ready"; Needed for who waits, how many on nothing else, and
when one is due before this task. The card's action (`add-related`; none on Parent, which holds one task at most) has `focus: "related"` and
`focusKey` (the section's key), so ToolBelt opens the Related picker at that relation; sent
instead (no Related field in reach), it opens the Relate dialog. Adding through the Related
field sets `View.openedRelation` for that instance until its next event, and
`withOpenedRelation` sends that section `open: true`, which opens it once. The section's `list`
has items `rel:<id>@<key>` (`relatedItemId`, `relatedItemRef`; the Series list keeps `rel:<id>`)
with the task's
state, id, labels, due date and dots, and one action, `unrelate` (Remove relation, X; its event names the row as `item`), which
removes that relation from whichever task holds it, with Undo. The list's `open` (`open-task`) selects
the task's row (or a context row standing for it) with `navigate`. One the person's view
doesn't list joins it as `View.peek`, in a section of its own (`PEEK_SECTION`), until they've been on
it and select another or change the view (the host clears the search on the way; `goTo`, `peek` in `plugin.ts`); an agent is told it's hidden. The row is looked up in the view of the instance that sent the event
(`onEvent`'s `event.view`), so an agent's view decides for the agent. New task's dialog state carries `start` (`NewTaskStart`: the Workflow
state and Related values); saving adds the task, relates it, then moves it (Scheduled and Watching
open their dialog on the new task; the Schedule dialog then starts on To do, since scheduling a
task as you create it is planning it).

The Updates dialog (id `updates`, view state `{kind: "updates", id, draft, editing?}`) shows a
composer form (`update-new`) or the update being edited (`update-edit`) above a `timeline` of
the task's updates. The composer's field id is `text-<nextUpdateId>`, so after each added update
it mounts fresh, empty and focused (`autofocus`). Timeline actions arrive with
`{timeline, entryId}`; in the drawer they carry `rowId` instead of a dialog. The dialog remains
for narrow windows and for Change times…, which opens it on one update (`closeAfter`).

A stalled task's Updates dialog has `resume`: titled *Next step*, it closes once the update is
added, and that update brings the task back to Working on. `moveTo` opens it for a stalled
task moving to Working on (a drag, the drawer's Status), as do `write-update` and
`resume` when the host sends them.

The Schedule dialog (id `snooze`, view state `SnoozeDialog`: `until` as a local datetime and
`then`, `todo` or `inbox`) opens from `snooze` and the drawer's Workflow. `then` starts at the
task's home (`homeOf`); saving passes `accept: then === "todo"` to the transition. Its `until`
presets are the Schedule menu's times and, with a due date, the day, 3 days and a week before it
at 9:00 while ahead (`beforeDue`). The menu's times (`snooze:<id>`) keep the task's home.

The Watch dialog (id `watch`, view state `WatchDialog`: `on`, a `repeat` id from `REPEATS`,
`next` as a local datetime and `nextSet`) opens from `watch` and the drawer's
Status. Until the person picks `next`, changing `repeat` moves it to the default for that
cadence. Saving it offers Undo.

### The state machine

`TRANSITIONS` in `src/lifecycle.ts` lists every state a task can move to from each state, and
`transition(data, id, to, options, now)` is the only code that changes `state`. It refuses a
move the table doesn't allow, or any move of an archived task, with `refusal`'s message (which
names the key that helps), then applies the move's effects: work sessions, unread with a reason
for every move into the Inbox or To do (but Inbox → To do, which reads it), the `accepted` flag,
the watch bookkeeping (`watchInto`), the schedule time, settling and its relations, and order.
The clock (`tick`) and drags (`drop`) call it too.

A task's `accepted` flag says it was reviewed and taken on: moves into To do, Working on, Stalled
and Watching set it, a move into the Inbox clears it, and Scheduled and Settled keep it (a move
into Scheduled can set or clear it with `accept`). `homeOf` is where a task comes back to: To do
when accepted, else the Inbox. `ARRANGED` (`inbox`, `todo`, `working`) are the sections in the
person's order (`data.order`, `move`, `drop`, `place`).

Each move has one action id, and `actionsFor` derives a row's moves from the table
(`actionFor`), P's move first: P is `work` from the Inbox and To do, `done` (Working on → To do),
`unstall` (Stalled → To do), `wake` (Scheduled → home), `unwatch` (Watching → To do) and `reopen`
(Settled → home); T is `accept` (into To do where P goes elsewhere: from the Inbox, and from
Scheduled or Settled whose home is the Inbox); `inbox` (Back to Inbox, no key) is the move into
the Inbox where P goes elsewhere; ⇧P `stall` (only while stalling is on), Z `snooze`, W `watch` and
S `settle`. `MOVES` in `src/declared.ts` maps each id to its state, `home` for `wake` and
`reopen`, which `targetOf` resolves per task. Settling is one-way: a settled task offers nothing on
S, and `reopen` (P) is the way back. Stalled → Working on is `resume` (Write the
next step, `focus: "update"`): it lands in the drawer's update box, and the update brings the
task back. In the plugin, every entry point (row actions, drags, the drawer's Status, a line's
button) goes through `moveTo`: Scheduled and Watching open their dialog (for an event from a line,
surface `lines`, on the Tasks screen after `navigate`), whose save is the `transition`, and a stalled task going to Working on opens its
Next step box; other states are a `transition` at once. The drawer's
Status offers only the states the table allows from where the task is. Other row keys: A
archive/unarchive (a flag, not a state), E edit, ⇧U add update, R relate, U read/unread. Actions
sharing a key never appear on the same row.

On touch screens a sideways swipe on a row reveals the row actions declared with `swipe`
(`ui.row-swipe`), and a full swipe runs a side's first. ToolBelt takes them in the table's order,
which is the declaration's, not `ROW_ORDER`. Leading (swiped right) are the moves back into play:
`work`, `accept`, `done`, `wake`, `unwatch`, `reopen`, `unstall`, `resume` and `unarchive`, so
the first a row offers is its main move as the drawer's dock labels it: P's, except that `accept`
comes before `wake` and `reopen` on a task that isn't accepted. Trailing (swiped left) are
`settle`, `snooze` and `watch`, so a full swipe settles (Watch… on a settled task). No row offers
more than three a side; Delete and the series' moves stay in the menu. `swipe` is drawing only,
like `icon` and `inline`: it isn't in the declarations agents read, and older hosts ignore it, so
`ui.row-swipe` is optional and `requires.host` stays as it was. `test/declared.test.ts` lists what
each state reveals.

`watch` on a task a check-in brought back (it still has `watch` but isn't in Watching) opens the
Watch dialog in check-in mode (`checkIn`): the next date from `nextOnSchedule` and a `note`.
Saving moves it to Watching, which counts the check and logs it as an update. From a line
(Keep watching), `watch` also calls `navigate("tasks", {select})` (optional `navigate` capability;
without it the event is refused with "Open OnTrack to choose when.") so the dialog shows on the
Tasks screen. A drop into Watching of such a task opens the same dialog.

Moves that take a task out of your way call `doneWith`, which sends `moveOn` (optional `move-on`
capability): saving Watch… or Schedule… (including Keep watching), a Schedule menu pick, Settle
(also settle-and-stop and a drop into Settled), and Archive (also a drop into Archived). Where
that task's row is selected, Toolbelt selects the next task beside the drawer, or on a phone
closes the details sheet. Moves you keep working with (To do, the Inbox, Working on, Stalled)
keep the selection. Without the capability the selection stays where it was.

### Lines

`taskLines` (ui.ts, pure) builds what OnTrack shows in ToolBelt's popover (`ctx.lines`,
capability `ui.lines`): the tasks in the Inbox, To do, Working on and Stalled that are overdue,
due today or unread, `LINE_LIMITS.lines` at most. Scheduled and Watching tasks have none (the
badge still counts them): they come back by themselves, and a line's Until tomorrow must take
its line away.

| Task | `urgency` | `reason` | `at` |
| --- | --- | --- | --- |
| Overdue | `late` | `Due yesterday`, then its unread reason unless that is about the due date too | its due time (a date alone: the end of that day) |
| Unread as `Due now`, not yet overdue | `late` | `Due now` | its due time, when it has one today |
| Due later today | `soon` | `Due today · 5:00 PM`, then its unread reason, as above | its due time; none for a date alone |
| Unread otherwise | `later` | its `unreadReason`, or `Unread` | none |

Late lines come first, longest overdue first, then those due today by their time, then the rest
in the table's order. A line's `id` is the task's row id, its `tag` the task's first label, and
its `detail` the description's first line (`snippet`) with the facts Due, Status (with the time
spent while working), Labels, Waiting on, Repeats (`occurrencePeriod`) and Latest update, those
that exist. Buttons (`lineActions`) are existing actions, by state: `work` (Work), or `done`
(Done for now) while working, then `settle` and `snooze:tomorrow` (Until tomorrow); these go
through `moveTo` like the same action from a row and toast with Undo, which ToolBelt shows on the
line. Two are `leaves`, because they ask something first: `resume` (Write the next step) on a
stalled task and `watch` (Keep watching) on a task back from a check-in. `moveTo` opens their
box as the person's dialog and navigates to the task on the Tasks screen.

The plugin sends lines wherever it sends the badge (`badge` in plugin.ts: at start, after every
change, a read task, a revert, the clock's changes) and when the hour turns, so a due date that
became "yesterday" reads so. They're sent only when they differ from the last ones sent.

### Stalling

`data.stall` (`StallSettings`: `on`, `after`, `warnAfter`, `remindEvery`, `weekends`) holds
minutes. Settings' Stalling section is a form `stall` (Toolbelt draws a page-level form as its own
card) with `duration` fields (`ui.duration-field`) whose events carry minutes, or `null` for
Never; each saves alone through `setStall`, which checks them together (`after` 2 minutes to
`MAX_STALL_MINUTES`, 30 days; `warnAfter` 1 to `after` − 1, which is also its field's `max`;
`remindEvery` 1 to 30 days or `null`). `parseData` repairs damaged settings (`DEFAULT_STALL`: on,
3 days, 2 days, a day, weekends counted), moving amber to two thirds of the stall when it
wouldn't come first.

A task's `touched` is its last real work. `model.ts` sets it when an update is added or its text
edited, when the name, description or due date changes (`updateTask`) and when it gets a
subtask (`relate`, `setParent`); `lifecycle.ts` when it moves into Working on and when one of
its subtasks settles. Labels, relations, order and reading don't touch it.

Time counts as elapsed milliseconds (`elapsed`, `afterElapsed`), without local Saturdays and
Sundays when `weekends` is off. `stallsAt` is `after` minutes of counted time past `touched`;
`stallWarning` (the amber When cell and the drawer's *Stalls soon* section) holds from
`warnAfter`; `remindsAt` is `remindEvery` past `remindedAt`. `span` words a length roughly
("45 minutes", "3 hours", "2 days"). `tick` stalls a task whose time came (unread,
`stallReason`), reminds (unread again, `reminderReason`, `remindedAt` moves on) and first runs
`resumeTouched`: a stalled task touched after `stalledAt` goes back to the top of Working on.
The plugin runs `resumeTouched` after each event too, to toast it. `nextWake` includes stall
and reminder times.

### Repeating tasks

A repeating task is a series (`Series` in `src/model.ts`, in `data.series`) and its occurrences,
each a task of its own whose `series` (`Occurrence`: `{id, n, date}`) names it, with its number and
the date it was made for. The series holds the one rule (the SDK's `Recurrence`; `count` counts
occurrences by number), `from` (`schedule`, `settled` or `immediate`), `due` (occurrences get due dates), `lead`
(minutes early they appear), `subtasks` (optional: `none` when occurrences start without subtasks,
`open` when the open ones move to the next occurrence; absent, they copy them;
`parseData` drops any other value), `anchor` (what the schedule counts from: occurrence 1's date, or the
newest one's when the pattern changed), `next` (the next occurrence's date, when there is one) and
`last` (the last number given out).

An `immediate` series (schema 14) has no `rule`, `due`, `lead` or `next`: settling its newest
occurrence makes the next one at once, dated today. It may have `ended` (the day it stopped:
archiving its open occurrence, deleting it with Stop repeating, Doesn't repeat; picking the kind
again clears it). Any series that moves open subtasks on keeps `moved`, the ids of those moved to
its newest occurrence, so reopening the one before (immediate) or deleting the newest before its
date (`goesBack`) can give them back. `checkSeries` refuses a rule or `next` on one, `ended` on any
other. Every occurrence shows and edits that rule; nothing is copied
per occurrence and there are no relations between them.

Integrity, kept by the code and checked by `parseData` (`checkSeries`): every occurrence names a
series that exists, with a number it gave out (`n <= last`), no two the same; a series without an
occurrence is dropped (`deleteTask` drops one with its last occurrence). Numbers and dates never
change; numbers aren't reused, except that deleting the newest occurrence ahead of its time gives
them back (`life.deleteTask`, below). `repeatingIn` finds a repeating task above or below one, so
`relate`/`setParent` and `setTaskRepeat` refuse nesting one repeat under another (subtasks are
copied with their parent's occurrences).

`src/lifecycle.ts` owns the behavior, with the SDK's `occurrences` behind `ruleDateAfter` (in the
model: the rule's first date after a date, on or after a day, within `until` or `count`), so dates
match the field's preview.

- `appearsAt(series, date)` is the date's start (its time, else 9:00, `startOf`) less `lead` when
  `due`. `seriesOf`, `occurrencesOf` (by number) and `newestOf` read a series.
- `planNext` works `next` out afresh, never on a day already past: the schedule's first date after
  the newest occurrence's, or, counting from settling, the rule's first date in the period `interval`
  periods after the one the newest occurrence was settled in (`periodAfter`: days, weeks from
  Monday, months, years; so the settle period counts as done), none while it's open. Setting or changing a rule, `from` or `lead` calls it,
  so a rule set on an overdue task, or an ended series given a later end, makes nothing for days
  already past.
- `extendSeries(data, now)`: for each series (counting from settling, planning `next` once the newest
  is settled), while `appearsAt(next)` has come, `makeOccurrence` adds a fresh copy of the newest
  occurrence through `addTask` (name, description, the labels that copy into a series; due on the date when `due`) in To do,
  unread (`Repeats · occurrence 3 · due in 7 days`), with its parent and, unless `subtasks` is
  `none`, its unarchived subtasks copied fresh and recursively (due dates shifted by the days
  between the two dates), takes the
  next number, and moves `next` on in the same step: the schedule's following date, even one already
  past (so time away leaves every one), or none counting from settling. At most 1,000 a call. `tick`
  runs it last, and the plugin after every event (before records), so an occurrence is recorded
  with its event and Undo takes it back. `nextWake` includes each series' `appearsAt(next)`.
- `upcoming(data, series, now)`: `{next}`, `{waiting}` (counting from settling or immediate, the
  open newest occurrence) or `{ended}`.
- Immediate series: `transition` remembers where a settled occurrence stood in To do
  (`rememberSpot`), and `extendSeries` handles immediate series first: once the newest is settled
  (and the series hasn't ended), `makeAtOnce` makes the next, read, in that spot of To do (on top
  if it wasn't in To do), moving its open unarchived subtasks to it when `subtasks` is `open`
  (`moveOpenSubtasks`, ids kept in `moved`), copying them when `subtasks` is absent. Reopening
  the occurrence before the newest calls `giveBack`: while the newest is as it was made (`asMade`:
  still in To do, no update, name, description and labels as copied (`copiedLabels`), no subtasks beyond `moved`)
  it's removed and its subtasks move back; otherwise both stay. `endsWithArchive` is the open
  newest occurrence of a running immediate series: `archive` sets `ended`, and the plugin's toast
  says the series stops. `deleteTask` with `stop` sets `ended` instead of making a fresh one.
  `deleteNeeds` says what Delete must be told first: whether the tasks under the task go too, and
  for the open one of a running immediate series, `stop` or not. Neither has a default: the dialog
  starts with nothing picked (`ui.select-unpicked`), its button stays disabled, both fields are
  declared `required` (`agent.required-fields`), and `delete-task` refuses without them.
  `itsTime`, `freesItsDate`, `followDue` and Make now don't apply.
- `itsTime(data, task, now)`: for an occurrence made ahead of its time (number above 1,
  `appearsAt` its date still ahead, `refusal` allows Scheduled, not scheduled until then already),
  that moment; `scheduleForItsTime` moves it to Scheduled until then (`schedule-for-its-time`, Schedule for
  its time), so it keeps everything added to it.
- `freesItsDate(data, task, now)`: the task is the newest occurrence of a series with others and
  `appearsAt` its date is still ahead. `life.deleteTask` (the plugin deletes through it) then
  sets `last` to the newest remaining number and runs `planNext`, stepping past any date whose
  time has already come (so nothing is made at once), and returns the occurrence to come, `{n,
  date}`. Its date then makes a fresh occurrence, copied from the newest remaining one, with that
  number. Deleting any other occurrence leaves `last` and `next`: its date is skipped. Unless its
  subtasks go too, `goesBack` gives the open subtasks moved to it (`moved`) back to the one
  before; the Delete dialog and its approval say so ("Will go back to #12").
- `setTaskRepeat(data, id, { rule?, from?, lead?, subtasks? }, now)` (`subtasks`: `copy`, `none`
  or `open`, stored only as `none` or `open`). `from: "immediate"`
  makes or converts the series (no rule, dated today, `open` by default) and clears `ended`; a rule
  given to an immediate series counts from its newest occurrence's date; `null` sets `ended`: on a plain task, a rule makes a series
  with the task as occurrence 1, dated its due date (or its start, or today), `due` from whether it
  has one and `lead` from how early it's scheduled before it; a rule ending before that date is
  refused. On an occurrence it changes the series: a new pattern (the rule without `until`/`count`)
  moves `anchor` to the newest occurrence's date; an end before the newest occurrence's date or a
  `count` below `last` is refused. `null` stops it: a series of one goes (a plain task again),
  otherwise the rule gets `until` the newest occurrence's date and loses `count`.
- `followDue(data, id, now)`: while a series has only occurrence 1, its due date is the start (it
  moves `date`, `anchor` and `due`); afterwards a due date moves only its occurrence. The plugin
  calls it after the drawer's Due field and the Edit dialog.

The drawer's `task` form has `repeat` (a `recurrence` field: value the series' rule or null, `anchor`
the newest occurrence's date, else the due date or start, `none` "Doesn't repeat", a `description`
on an occurrence saying it's the series' rule), then `repeatFrom`, with `due` `repeatLead`, and `repeatSubtasks`
(`copy`/`none`/`open`, for every kind), shown by the facts `repeats`, `scheduled` and `appears`
(`repeatFacts`) (`repeatFields`). The `repeat` value of an immediate
series is `REPEAT_AT_ONCE` (`"immediate"`), which the plugin maps to `{from: "immediate"}`; the field
declares it as a choice (`RECURRENCE_CHOICES`, capability `ui.recurrence-choices`); the Due field on an occurrence says whether it moves the schedule (`dueNote`). The
`series` card (`seriesCard`) has a `list` of occurrences (`rel:<id>` items, `number` `3.`,
`occurrenceMeta` as meta: the date made for, and the due date when it moved; this one `current`
(ToolBelt fills its dot on the section's line) and bold; `open` goes there, and does nothing
for this one), then `nextItem`: the next one as a `planned` item (id `next`, drawn dashed) with `series-make-next` (Make now: `makeNextNow` makes that occurrence now, read, and the next
date moves on; it offers Undo), or, waiting on settling, saying so without a button. An ended
series gets `seriesNext`'s line instead. Over `SERIES_LISTED` (10), `seriesWindow` lists the two before this one and on to the
newest, and the card offers `series-all` /
`series-fewer` ("Show all 15", "Show fewer"), written beside their chevrons (`showLabel`,
`ui.section-button-label`, optional) so they don't pass for the card's own chevron; the plugin keeps which series each screen instance shows whole
(`wholeSeries`, `View.allSeries`, applied by `withAllSeries`). `repeatFrom`, `repeatLead` and `repeatSubtasks` are
`indent`ed under `repeat`. The card is `collapsible`, titled *Series*, and its description is
`seriesSummary`: this occurrence's number (of the rule's count, when it has one) and what comes
next ("No. 3 of 10 · next Mon, Dec 14", "next when #9 is settled", "ended"). The New task and Edit dialogs keep a `RepeatDraft` (`repeat` on the dialog state)
with the same fields; Save calls `setTaskRepeat` when it changed. An occurrence's period
(`occurrencePeriod`, from `series.date` and the rule's `freq`: the year, `Dec 2026` or the day,
one step finer when the rule gives several dates a period, the full date when two occurrences of
the series would read alike) is `periodSuffix`, a gray `repeat` pill with the rule and number as its
tooltip, set as the `suffix` (`ui.cell-suffix`: right after the text, on its line) of table and
context rows' name cells and `relatedItem` (the Series and relation lists). It
follows the id in the name field's `note` (`#58 · ↻ 2027`) and is in the made and Make now
toasts. `settle-stop` (Settle and stop repeating, on an open occurrence of a series with more to come:
`canSettleStop`) stops the rule, then settles through `moveTo`, so it offers Undo. `taskOffers`
gives `actionsFor` Settle and stop, `schedule-for-its-time` (when `itsTime` has a moment; its toast names it)
and which Delete: `delete-early` when `freesItsDate`, else `delete`. Both open the same Delete
dialog, whose line (`deleteSays`) then says the date comes round and points to Schedule for its
time; the delete toast says when the fresh occurrence appears. `occurrenceMeta` adds `back <date>` for a
scheduled occurrence. Records show a
changed rule (`Repeats`) on every occurrence; for the drawer's own field event the plugin reports
all but the edited row's, which ToolBelt records.

### Due-date reminders

`data.dueSoon` (`DueSoonSettings`: `on`, `before`, `remindEvery`) holds minutes. Settings' Due dates
section is the `dueSoon` form after Stalling, each field saved alone through `setDueSoon` (`before`
1 hour to 30 days, `remindEvery` 1 minute to 30 days or `null`); `parseData` repairs it
(`DEFAULT_DUE_SOON`: on, 3 days, a day). `dueRemindsAt` is when a task in the Inbox or To do with
a due date is next reminded: from `warnsAt`, `dueWindowStart(due, warnWindow)` (the window ahead of
`dueAt` with a time; without one, ahead of the start of the day, whole days counted on the calendar), then `remindEvery` past `dueRemindedAt`,
never at or after the due moment, whose arrival `tick` announces instead (`Due now`). `tick` marks
it unread (`dueReason`: `Due in 3 days · not started`, worded by `dueIn`) and sets
`dueRemindedAt`; `updateTask` deletes it when the due date changes. `dueWarning` (inside the window,
not yet due, any state but settled or archived) is amber. `warnWindow` is the task's `warnBefore`
(minutes, 1 hour to 30 days, set by `setWarnBefore` from the drawer's Warn field, copied to the
next occurrence by `freshCopy`; `null` deletes it) or `autoWarnWindow`: half the time from
`dueSince` (set by `updateTask` when the due date changes; else `created`) to the due moment (the
start of the day without a time, then rounded to whole days), at least `dueSoon.before`, at most
30 days. Both fields are optional, repaired by `parseData` (no schema change). A task coming back
from Scheduled, or an occurrence being made, says how soon it's due in its reason, so it sets
`dueRemindedAt` and the next reminder waits its turn. `dueTone` is the one color a row's title
and Due cell share: muted when archived, `danger` overdue, `warning` for `dueWarning`. The Due cell
reads the day first (`Today`/`Tomorrow`/`Yesterday` with the time, else a typed `day` date, or
`medium` in another year) over `dueDistance` ("In 3 days", "1 day overdue", "3 weeks ago"; under
Today or Tomorrow the date when the distance says nothing more). An open task whose date passed
before yesterday reads "Dec 26 · overdue" over "2 days ago" (`daysSpan`), its time left out. The
column is 200 px, room for "Dec 26, 2025 · overdue", and has `fold: true`: when ToolBelt 0.50 hides
it for width it writes the title and the first line on the name's second line ("Due Dec 28",
"Due Dec 26 · overdue"), which is why the day, not the distance, comes first, and why "overdue"
is in that line: the folded value keeps the cell's red (ToolBelt 0.51.0; 0.50 writes it
uncolored), and the word says it without color and to a screen reader. Yesterday and Today keep
their names, which read as late beside the row's red dot and title. `nextWake` includes reminder times and window starts; the plugin redraws when `warnsSince`
finds a window opened since it last looked.

The drawer's stall section (`stallCard`) is a `collapsible` `card` titled *Stalled* or *Stalls
soon*, summed up in the warning tone ("Untouched 3 days · stalled 2×", "Stalls Dec 8 at 9:00 AM"), with
`details` rows (the untouched time in the warning tone) and one muted line on what to do; the
other moves are the drawer's buttons. A stalled task's unread line isn't repeated above it.
Above the name, the drawer's first line (`whyHere`) says what's new while the task is unread
(`New · …`, info tone). Once it's read, it shows `cameBack` instead, muted with how long ago
(`Time to check in · waiting on Cobra team for 6 days · … · 2 days ago`). That line stays while
the task is in the Inbox or To do and the move that put it there was its latest. Reading a task
right after selecting it only changes the line's tone, so it never just disappears.
The Workflow filter's Progressing options carry `section: "Progressing"`
(`ui.filter-sections`, optional), so its menu groups the way the list does.

## Agents

The manifest's `agent.access` is `act`, and OnTrack is in declared mode (capability
`agent.declared-map`): `src/declared.ts` declares everything its two screens offer, ToolBelt
computes OnTrack's map for agents from that alone and refuses a screen that isn't what it says,
and `src/ui.ts` draws from it (`ui.rowActions`, `ui.row`, `ui.form`, `ui.dialog`, `ui.filter`).

- **A task's facts** (`taskFacts`): its state, and what is true of it among archived, accepted,
  unread, stalling (the setting), settleStop, itsTime, freesDate, canIndent, canOutdent, warns,
  repeats and appears, and of what its drawer holds: linked, nextPlanned,
  seriesCut and seriesWhole (`drawerFacts` in `ui.ts`). `accepted` is the task's own flag, as stored.
  Each row action's rule names facts (`work`: not archived, state Inbox or
  To do); a row offers exactly the actions its facts call for, in `ROW_ORDER`. A rule with two
  cases is a list of rules: Accept is offered in the Inbox, or in Scheduled or Settled when not
  accepted; Back to Inbox in To do, Working on or Stalled, or in Scheduled or Settled when
  accepted (`test/declared.test.ts` checks both over every state, accepted or not, archived or not). The rules replace
  the code that derived a row's actions from `TRANSITIONS`; `test/declared.test.ts` checks that
  they reach exactly the states `TRANSITIONS` allows, with one action per state. The drawer's
  actions have rules too (Make now: `nextPlanned`), and ToolBelt checks a drawer offers each
  exactly when they pass.
  Going to a related task and showing more or less of a series are the person's (`agent: false`).
- **Lists** (`lists` on the tasks table, capability `agent.lists`): a task's relations
  (`related`) and its updates (`updates`) are collections of things with actions of their own, so
  agents read them as lists and never set them. The Related field `adds` to `related` and
  `add-update` to `updates`; `unrelate` is on `items:related`, `edit-update-text` and
  `delete-update` on `items:updates`. Each relation section's `list` names the list (`of:
  "related"`) and its section title as `group`, so an item reads `Parent → #130 Donation list`;
  the Updates timeline has `of: "updates"`. An agent names an item by the person's words. There is
  no action that changes or moves a relation: `RELATED_LIST` tells agents to move a subtask by
  removing its Parent item and adding the new one, as two steps of one change.
- **One parent, never replaced.** `model.relate` refuses a second Parent, from either side,
  naming the task and the parent it has ("#2 Reply to Anna already has a parent, #1 Write spec: a
  task has one. Remove that Parent relation first, then add this one."). A new task's Related
  never holds two parents (the draft's field refuses them). `setParent`, which replaces, is only the
  list's own moves (drag, indent, outdent).
- **Done, already so, refused.** An event that asks for what is so already (a relation the task
  has, the state it is in) is answered `{ unchanged: true }` (`same` in `plugin.ts`, capability
  `event.unchanged`): ToolBelt tells an agent nothing changed and records nothing. What can't be
  done is `InvalidInput` saying what to do instead.
- **One route per change for agents.** A task's fields are set in its drawer (form `task`), so
  the Edit dialog (`task-edit`) and its opener are `agent: false`; a relation goes in the drawer's
  Related field (`task-related`), so the Relate dialog, `relate`, `add-related` and `new-related`
  are; an update is `add-update` with its text (on a stalled task it is the next step), so the
  Updates dialog, `write-update`, `resume` and `edit-update` are.
- **Dialogs agents fill**: New task (`task`), Schedule (`snooze`), Watch (`watch`) and the relation
  type editor (`relationType`), each with its form and `save` as its submit, and the label editor
  (`label`: forms `label`, `label-values`, `label-color`, `label-copy`). The label's Type and the
  relation type's two To how many selects are `appearance: "segmented"` (`ui.segmented-field`,
  optional; the SDK sends a dropdown to hosts without it). The label editor's Save asks only when
  tasks would lose a value, and one action id asks always or never, so it has two: `save-label`
  and `save-label-losing` (with the confirmation), both the dialog's `submit`, chosen by its fact
  `loses` (`labelFacts`). The plugin runs each only in its own case, so the plain one can't save
  what should have asked. Fields that come and
  go follow the dialog's facts (`repeats`, `appears`; `reminders`, `checkIn`).
- **Vocabularies**: `labels` (a tags key per label with its values), `label-filters` (a filter per
  label), `relations` (the Related field's keys), `appears` and `waiting-on`, read from the data
  the running plugin holds (`bind`).
- A label that changes with the task (`Due` or `Overdue`, the Watch dialog's check-in date) is
  declared as a template; ToolBelt's map names such a field by its id.

Every action id the trees and toasts use, including each Schedule menu time, and every form has
its effect: opening a dialog or the Next step box, following a relation and `update-back` are `view`;
moves, edits, Save, Undo and the rest are `write`; deletes are `destructive`. `add-update` is
`write` because with `text` it adds an update. A handler never does more or less than its
effect: `add-update` without text, `work` on a stalled task (only the next step would open) and
`resume` on a task that isn't stalled (it would move it) aren't handled, so a tree drawn before
the task changed can't make one id do the other's job. The drawer's Workflow is a field of the
`write` form `task`, and choosing Scheduled or Watching there (or Working on for a stalled task)
only opens a dialog, which would cost an agent two approvals; so the field is the person's
(`fields.state: { agent: false, describe: WORKFLOW_ACTIONS }`): Toolbelt shows it to agents as
"person only" and refuses filling it, and agents use the move actions, whose `snooze`, `watch`
and `resume` open the same dialogs without asking. Dialog forms (`task-draft`, `relate`, `snooze`,
`watch`, `update-new`, `update-edit`, `label`, `label-values`, `label-color`, `relationType`) are
`view`: drafts until Save. The drawer's `task` and Settings' `stall` and `dueSoon` are `write`. The New task
and Edit dialogs' form is `task-draft`, apart from the drawer's `task`.

What a name doesn't tell an agent is declared too, and ToolBelt's map of OnTrack gives it. The
Related field of `task-draft` and `task-related` has a `describe` (`RELATIONS`): what a relation
is and that the other task goes by the person's words for it with no read to find it. What each
type does is said with its name in the `relations` vocabulary (`RELATION_MEANS`; a type the
person made is "a plain link"), whose own line says which make subtasks and that only Parent has
a limit (`RELATION_TYPES`). `new-task`'s `describe` starts with how a subtask is made (`Related {"parent": …}` in the
same call), because the map gives an action's first sentence, at most 110 characters. Both name
relation types by id (`parent`, `~parent`), never by name: the person can rename a type, the id
stays, ToolBelt takes a tag by either, and the map prints the id beside a name that differs.
These texts were chosen by measuring a local model (the host's `evals/agent-models`,
`one-call-subtask*`): reword them with a run of those cases, not by taste. Toolbelt rejects a render that uses an undeclared id; the tests fail on any.

**Delete.** `delete` and `delete-early` are views that open the Delete dialog (`DeleteDialog`,
`deleteDialog` in ui.ts); its button `delete-task` is the destructive change. The dialog shows the
task as its relation lists do (`relatedItem`) in a list drawn as the dialog's subject
(`appearance: "subject"`, capability `ui.list-subject`: a soft panel, the title large and whole),
named as in the table: its id in a pill before the title and, on an occurrence, its period in an
outlined pill after it (`periodSuffix`), as every task the dialog lists is named. `deleteSays` is
the line under it: what goes (`deletedWith` counts updates and relations once each, a Parent link
to a task that goes counted as a subtask, not a relation) and what happens to its series. With
subtasks (fact `branch`) the `delete` form asks what happens to them: its field `subtasks` is a
select drawn as cards (`appearance: "cards"`, capability `ui.choice-cards`), `keep` (the default)
or `delete` (toned `danger`), each card's description saying what it does (`underChoices`). Under
it the card `delete-under` (`boxed`, capability `ui.card-boxed`: a frame, not a dialog section), titled with how many tasks are under it (toned `danger` once they go),
holds the tree (`descendantsOf`, nested with `number` indents), each row saying what will happen
to it once Delete is pressed: it will be deleted, move to the top level (its own subtasks), or
stay under its parent. The button says "Delete task and subtasks" when they go. A long tree
scrolls with the dialog's body. With `delete`, `life.deleteTask(…, { subtasks: true })` deletes
every task under it first, each as Delete takes one (a series under it ends, or its date comes
round), then the task; Undo brings all back. On the open newest occurrence of a running
immediate series with others (fact `atOnce`), the `delete-series` form comes first: its field
`then`, cards `fresh` (the default: a fresh one copied from the one before takes its place) or
`stop` (`DeleteDialog.stop`, passed to `deleteTask` as `stop`: the series ends).

**Approval previews.** The moves (`work`, `accept`, `inbox`, `done`, `wake`, `unwatch`, `reopen`,
`unstall`, `stall`, `settle`), `settle-stop`, `schedule-for-its-time`, the Schedule menu's times, `add-update`,
the Delete dialog's `delete-task` and every other dialog's `save` are
declared `preview: true`. Before Toolbelt asks the person to allow an agent's run of one, it asks
`onPreview`, and `describe` in `src/preview.ts` answers in light Markdown: the task, from → to
with the concrete local time for a schedule and where it comes back to, the update's text quoted as a code block, what a delete
takes (updates, relations; subtasks stay without a parent, or with the dialog's `subtasks` the
whole branch, nested, and any series under it that ends; for an occurrence that frees its date,
the fresh one to come and when it appears), the next copy a move makes of a
repeating task (its due date, when it appears, the subtasks copied under it), the tasks that lose each value in a
label edit, and each dialog's draft as it will be saved (its repeat in words, `repeatText`: the rule,
counting from settling, how early, starting without subtasks; Edit marks a changed repeat on
`repeat`). New task's Save also answers with a structured summary (`PreviewSummary`), which
Toolbelt draws as the approval's headline and details: "Create a task", the task's name without a
number (it has none until it's made), its workflow state, due date, labels, repeat and relations on
chips, the same facts as rows for the details, and its description as what changes. Every other
preview has one too. A change to a task (`taskSummary`) is read off the data before and after it
(`changesOf`: name, workflow state, when a schedule ends, due date, each label, each relation,
description, updates, the watch and the series' rule), with the task as it is now as the subject
(`subjectOf`): its facts on chips, those that change marked, and the facts that stay as groups
for the details (Task, Labels, Relations, Repeats, Description). The verb is the action's
("Settle", "Schedule", "Add an update") or, for the Edit dialog, what it changes ("Rename",
"Remove a label", "Edit the description", else "Edit"); `scope` carries what else happens (a
task shown as new, an occurrence made, where a schedule comes back to). Delete has no changes
and tone `danger`, so Toolbelt shows the task as what goes (with its branch, every task in it,
"Delete 3 tasks", each row marked `remove`). Settings' label and relation type
dialogs summarize the label or type instead of a task. Marks point at what changes: the drawer's
Workflow field (`row`, form `task`, field `state`, `from`/`to` as the field's option labels read
before and after), a dialog's fields (`task-draft`, `label`, `label-values`), or the deleted row
(`remove`). An added update gets none: the new entry isn't in the timeline yet. `describe` never
changes anything: it catches the clock up on a copy, runs the model's own functions (`transition`,
`addUpdate`, `updateLabel`, …) on another copy and compares, so a payload the event would refuse
is declined with the same message (`{ unavailable }`), as is a task that's gone or a Save with no
dialog open. The Schedule and Watch dialogs' drafts are read by the same helpers the events use
(`snoozeUntil`, `watchInput`).

An agent acts the way the person does, through the same events in its own instance: it opens
New task, Relate, Schedule, Watch or a label's editor, fills the draft, and presses Save, which
Toolbelt asks the person to approve. `onEvent` returns `{ data }` with what it created: `{ task }`
for Save in New task, `{ task, update }` for an added update, `{ label }` for
a new label. An event naming nothing OnTrack handles (an unknown action, a field or Save for a
dialog the instance hasn't open) returns `false`. A refused change (`InvalidInput`) shows in the
sender's open dialog on Save, or as a toast to the person, and is the event's error, so agents
read it in their result (no toast for them) and the change journal records it. OnTrack never
marks a task read for an agent: only the person's `select` reads.

## History

Toolbelt keeps per-record history (SDK 0.10.0): each journaled change carries records, one per
row and field, which the person can revert later. OnTrack reports records for every `write` and
`destructive` action and every `reorder` (`record` in `src/plugin.ts`): after a change succeeds,
`changes` in `src/records.ts` compares the data after the clock's catch-up with the data after
the event, so a record says what the event really did, side effects included (a stalled task
resuming, relations a delete took off other tasks, the values a label edit renamed or removed on
each task). A thrown change reports nothing: its data is rolled back. Rows are named as the screens
name them: a task by its id, a label `l<id>`, a relation type `r<id>`. Fields are what the screens
call them and values are display text: Workflow (the drawer's Workflow label, "Scheduled until
Dec 2 at 9:00 AM"), Archived, Name, Due (a date, never "Today": records are read later), Description,
Repeats (the rule in words, what it counts from, how early copies appear, "continued by #58";
recorded without a way back),
each label by its name ("Priority: High → Urgent", one record per task, so a label edit or delete
reports a record for every task it touched), each relation by what this task calls the other ("Parent",
"Children"; a relation is recorded on both tasks), Update (added, edited, deleted text), and on
Settings rows a label's Name, Values, Colors, Color, Intensity, Allow free-form values and Type
and a relation type's Name, The other way, Called on this task, Called on the other task, When to
use and How many. Added and removed tasks, labels and relation
types are `add`/`remove` records. When nothing else changed on the task the event names, its
Unread or Position ("2 of 5 in Working on") is recorded. Clock-driven fields (touched, reminders)
and other tasks merely marked unread aren't recorded.

**Form fields are Toolbelt's.** Field events of the `write` forms (the drawer's `task` and
`task-related`, Settings' `stall`, `dueSoon`) report no records of their own row: Toolbelt records
them itself, with their labels and option text, and reverts them by setting the field back. Tasks
such an event adds (a repeat's copies) are reported as `add` records. Toolbelt records a field
only when the plugin reports nothing for the event, so once an event changes other rows too (a
relation's other task, a series' other occurrences), OnTrack reports the field's own row as well. Choosing Scheduled or Watching in the drawer's Workflow (or
Working on for a stalled task) only opens a dialog, so that field event isn't handled (`false`):
nothing changed, and Toolbelt keeps no record of it; the dialog's Save records the move. When
Toolbelt reverts a Workflow field edit back to one of those (in its `toolbelt:revert:` instance),
OnTrack refuses with what to do instead, since the old time or check-ins aren't in the record.
The drawer's description field has no label (it spans the drawer), so Toolbelt names its records
by the field's id in words: its id is `description` (it was `desc` before 0.18.1, which OnTrack
still accepts), so they read "Description".

**Revert.** The moves (`work`, `accept`, `inbox`, `done`, `wake`, `unwatch`, `reopen`, `unstall`,
`stall`, `settle`), the Schedule menu's times, `archive`, `unarchive`, `edit-update-text` and every dialog's
`save` are declared `revertible: true`; other actions' records are sent without their `revert`
payload. A revert payload holds the value before and after (`Revert` in `src/records.ts`) for
Workflow (the task's state with its `accepted` flag and its schedule, watch, settled and stalled times), Archived, Name,
Due, Description, a task's label value, an update's text and a label's setting. `onRevert` runs
`revertChange`: it refuses (`InvalidInput`, the person reads the message) when the row is gone
("#12 no longer exists.") or no longer shows the record's change ("#12's Workflow changed again
since."), and otherwise puts the value back through the model's checks, which refuse a label
value the label no longer has, so reverting a label edit as a whole (Toolbelt reverts a change's
records newest first) puts the label's settings back before the tasks' values. A Workflow comes
back exactly as it was (`restoreWorkflow` in `src/lifecycle.ts`), not through `TRANSITIONS`:
a work session ends or starts, the Inbox, To do and Working on take it at the top, and it refuses an
archived task, a start date or check-in that has passed since, and Stalled while stalling is off. Tasks a settle
made ready stay unread. A revert reports its own records with their payloads, so it can be reverted
in turn, and withdraws a standing Undo like any change.

**The history element.** With `ui.history` (optional), each task row's drawer ends with a History
card holding a `history` node for the task's id (`historyCard` in `src/ui.ts`; a context row's
drawer shows its task's). Toolbelt fills it with the task's records, newest first, with Revert on
the Mac, ending with a *Created* entry at the node's `created` (the task's `created`;
`ui.history-created`). The card is `collapsible` and its summary is "Last updated" with the task's
`updated` as `descriptionAt`. Without the capability the drawer has no History section, and records and revert still
work from Toolbelt's History screen.

**Snapshots.** OnTrack declares no `history`: its one data file, `ontrack.json`, is all data and
is written whole by write-then-rename, so every snapshot keeps all of it. It keeps no cache.

## Code ownership

| Location | Responsibility |
| --- | --- |
| `src/model.ts` | Types, seed data, validation, task/label/relation operations, schema upgrade. No I/O. |
| `src/lifecycle.ts` | The state machine (`TRANSITIONS`, `transition`), sections, ordering, drag moves, unread rules and the clock (`tick`). No I/O. |
| `src/store.ts` | Loads and atomically saves `ontrack.json` (temporary file, then rename). |
| `src/display.ts` | The filter row: normalizing, the view declaration and a view's row, where a task falls (status, due bucket, label value), the grouped sections and drop targets. No I/O. |
| `src/ui.ts` | Pure tree builders for both screens and dialogs, and the popover's lines. |
| `src/formats.ts` | Dates and times as the person's language and region write them (the host's preferences, else the Mac's). No I/O. |
| `assets/` | The state icons (`state-*.svg`), declared under `assets` in the manifest and copied into the package by `scripts/build.ts`. Monochrome: they use `currentColor`, so Toolbelt tints them with the text color. |
| `src/declared.ts` | Everything the screens offer, declared once (`declarePlugin`): each action with its label, place, the facts of the rows that offer it and how its button is drawn; dialogs, forms and fields; filters; the vocabularies (labels, relation types). ToolBelt's map for agents is computed from it and `src/ui.ts` draws from it. |
| `src/plugin.ts` | SDK lifecycle, declarations, event dispatch and results, previews, each instance's dialog, Undo and the wake timer; saves after each change. |
| `src/meaning.ts` | Find by meaning: keeps the Retrieval service's index in step with the tasks and answers what a search means. |
| `src/subjects.ts` | What tasks are about: World's catalog for World connection, Record what happened, and the `tasks` service OnTrack provides. |
| `src/preview.ts` | Approval previews: what an agent's event would do, computed on copies of the data. Pure. |
| `src/records.ts` | Per-record history: the records a change makes (`changes`) and putting one back (`revertChange`). Pure. |
| `src/index.ts` | Production entry: binds the plugin to `dataDir()`. |
| `src/migrate.ts` | Seeds a fresh install and upgrades schema 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 → 11 → 12 → 13 → 14 → 15. |
| `scripts/` | Build, package and clean-archive verification. |
| `templates/ontrack-tasks/` | A template of the agent skill for coding agents taking development tasks from OnTrack (`SKILL.md`) and its `tb` wrapper around the installed Toolbelt's `toolbelt` command; people copy it into their agent's skills folder. Not packaged, and not loaded from here. Its commands use the Tasks screen's action ids (`work`, `stall`, `done`, `settle`) and filter labels (Workflow, Project): renaming those breaks it. |

## Data

Schema 17 is one JSON document: `nextTaskId`, `nextLabelId`, `nextUpdateId`, `nextSeriesId`, `tasks`, `series` (repeating tasks, above), `labels`,
`relationTypes`, `order` (`inbox`, `todo`, `working`: task ids in the person's order), `filters` (the
stored filter row where views start, above), `subtasks` (where the Subtasks choice starts), `stall` (stalling settings, above)
and `dueSoon` (due-date reminder settings, above). IDs
are never reused. A task's `updates` are `{id, added, updated, text, by?}` (epoch ms, Markdown;
`by` is who wrote it: `ME` (`"me"`) or an agent's client name, absent on updates from before
schema 16 and on those OnTrack writes itself, such as a check-in's note) in the order written; they are shown newest first by `added`. Adding, editing or deleting one
changes the task's `updated`.
A task's `labels` maps label id to its value (`true` for yes/no labels). A text label's `values`
are `{text, color}`: the one list of its values, and every value a task carries is in it. With
`freeform`, a task saved with a new value adds it (`rememberValues`); without, other values are
refused. Each value's color is picked when it's added (`leastUsedHue` from the SDK) and kept;
`valueColors: true` draws values in their own colors instead of the label's. Without it, the
optional `shades` (`strongest-first` or `lightest-first`) gives values a `Tag.shade` in list order.
The label editor sends values as `{text, color, from}`: `from` (the text when the editor opened)
makes a changed text a rename, applied to tasks; renaming onto another value merges them, and
tasks whose value left the list lose it. `labelLosses` works out (on a copy) which tasks a draft
would take values off; the label dialog's Save then carries a `confirm` naming them, so Toolbelt
asks before saving. The values field's items carry the editor's keys (`applyValues`); an item
without one, as agents send the list, is the existing value with that text, keeping its color.
A label's optional `noCopy` lists the new tasks it doesn't copy into: `subtasks` (`addSubtasks`
under a task that has it) and `series` (`freshCopy`: an occurrence and its subtasks' copies, each
from the task it copies). Absent, it copies into both; it is stored only when something is off,
repaired by `parseData` (no schema change; older OnTrack ignores it and copies every label). The
editor's `label-copy` form holds it as two switches (`copySubtasks`, `copySeries`); `copiesInto`
and `copiedLabels` read it. Subtasks moved on by an immediate series keep all their labels. `due` is a local
wall-clock string, `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`, deliberately without a time zone. A relation
`{task, type}` is stored on one task and read from both sides through the relation type's `name`
and `inverse`. A relation type is `{id, name, inverse}` with optional `called`, `inverseCalled`,
`use` (texts) and `one`, `inverseOne` (`true` or absent; above).

Each task has `state` (`inbox`, `todo`, `working`, `stalled`, `snoozed`, `watching`, `settled`),
`accepted` (`true` or absent, above), `archived` with `archivedAt`, `unread` with `unreadReason`,
`cameBack` (`{reason, at, by?}`: why the last move brought it back to the Inbox or To do, or why a
link settled it, `by` naming the provider then; it outlasts reading, `transition` and archiving
clear it),
`snoozedUntil` (its start date while Scheduled), `watch`, `settledAt`, `outcome` (`failed` or
`canceled` while settled by a link that ended that way, see [Links that follow](#links-that-follow)),
`touched`, `stalledAt` and `remindedAt` (while stalled), `stalls` (how many times it stalled,
kept), `dueAnnounced` (the due value already
announced, so it's announced once), `dueRemindedAt` (the last reminder that it's near), `repeat`
(see [Repeating tasks](#repeating-tasks)) and `sessions` (`{start, end?, by}`; `by` is `ME` or the
agent that started the work), and `about` (what it's about: `{key, type, name, provider, policy?,
memory?}`, the link's policy and what reconciling it remembered).
**Who made it:** after an event's handler runs (and `resumeTouched`), `model.sign` gives `by` to
the updates it added (ids from the earlier `nextUpdateId` on) and the work sessions it started
(new since then, started at or after the event's time): `ME` for the person, else the event's
`agent` (`EventInfo`, its client name). Nothing in the model takes the actor, so every path that
writes an update or starts work is signed the same way, and Undo bringing a task back keeps who
made its updates and sessions. Timers sign nothing. The drawer's timeline sends `author` (You or
the agent's name), the facts line splits time worked by `timeBy`, and a line's latest update
starts with an agent's name. A task's section is its `state` (`sectionOf`); there is
no pinning (a yes/no label does that job). Scheduling, watching and stalling keep a task's
Inbox, To do or Working on position; stalling ends the work session, and archiving a task in
Working on or Stalled puts it in To do.

`watch` is `{on?, since, every?, anchor?, next?, checked?, checks}`: who it waits on, when watching
started, an optional cadence `{n, unit: "day" | "week" | "month"}`, the first check-in of the
current schedule, the next check-in, the last check and how many there were. Repeats are
`anchor` plus whole cadences on the local calendar (`addCadence`, month ends clamp), so the day
and time never drift. No `next` means no reminders. A check-in moves the task to To do but
keeps `watch`, so watching it again is that check (counted, logged as an update); moving to Working on or Settled, or P from Watching,
deletes it. When a move into Watching gets a date on the old schedule (same cadence), it keeps `anchor`; any
other date becomes the new `anchor`.

The clock: `tick(now)` brings touched stalled tasks back to Working on, brings scheduled tasks
whose start date came to the top of their home (unread, "Start date arrived · due in 7 days"),
brings watched tasks whose check-in came due to the top of To do (unread, with `checkInReason`:
who, how long, the last check, the cadence), wakes scheduled and watched tasks whose due date
arrived the same way and marks other open tasks unread when their due date arrives ("Due now"),
reminds of due dates that near (see [Due-date reminders](#due-date-reminders)), then stalls tasks
left untouched and reminds of stalled ones (see [Stalling](#stalling)).
Settling marks tasks that needed it unread once everything they need is settled, and a parent unread once
all its children are settled. Nothing settles automatically, except through a link's policy. In active mode a timer runs `tick` at
the next wake time or at least every minute; every event runs it too. Probe mode starts no timer.

Each event works on a clone of the data; a rejected change (`InvalidInput`) restores it and shows
the message in the open dialog or a toast. Every state move (`moveTo`, or saving the Schedule and
Watch dialogs, or a Schedule menu time), archive, and every removal (task, update, relation, label,
relation type) keep the previous data for `UNDO_MS` (eight seconds, Toolbelt's toast with a
button) behind the toast's Undo button. The toast's payload carries a token; `undo` accepts only
the latest token. Any later data change, including a clock tick, withdraws the Undo so restoring
can't discard it, except `select` marking a task read, which is copied into the snapshot instead. Successful changes are written
before the event returns, so `prepare` is always ready. Migration upgrades schema 1 (tasks whose
Status was Done become settled; the rest go to the Inbox in ID order) and schema 2 (every task
gets an empty `updates` list and `nextUpdateId` starts at 1) and schema 3 (no task is watched yet;
`pinned` and `order.pinned` are dropped, and pinned tasks get a yes/no "Pinned" label, made, or
reused when one of that name exists, only if some task was pinned) and schema 4 (a text label's
values become `{text, color}` with colors it uses least, and values tasks typed into a free-text
label join its list, A–Z, after the listed ones; labels keep showing one color) and schema 5 (the
filter row starts as the list looked: Status grouping and showing Ongoing, then Due and each
label; archived tasks get `archivedAt` from `updated`) and schema 6 (`subtasks` starts `off`)
and schema 7 (`stall` starts with its defaults, in minutes; a task in Working on gets `touched` from its
latest work session or update, `lastWork`; a Status filter showing Working on shows Stalled too)
and schema 8 (`order.todo` starts empty; every task outside the Inbox gets `accepted`; a stored
Workflow selection showing the Inbox or Working on shows To do too; `dueSoon` starts with its
defaults) and schema 9 (the relation type `previous`, Previous / Next, joins unless one of that id
exists; no task repeats yet) and schema 10 (`upgrade10to11`: each chain of 0.19 copies becomes a
series, numbered as they were, with the newest copy's rule; a chain whose newest copy had a next copy
(deleted since) or had ended gets `until` the newest copy's date, so its rule can change again; a
running one gets `next` after its newest copy; Previous / Next relations within a chain go, and the
`previous` type too unless other relations use it) and schema 11 (`upgrade11to12`: the `blocks`
type reads Needed for / Needs when it still had the old default names, Blocks / Blocked by; names
set by hand stay) and schema 12 (`upgrade12to13`: the `parent` type, still named Parent / Child,
reads Child of / Parent of called Parent / Children; renamed by hand it keeps its names, an inverse
still named Child being called Children; it takes one Parent, every other type stays unlimited)
and schema 13 (`upgrade13to14`: only the number; schema 14 lets a series repeat as soon as it's
settled, which older versions couldn't read) and schema 14 (`upgrade14to15`: only the number;
older versions would drop what tasks are about) and schema 15 (`upgrade15to16`: only the number;
older versions would drop who wrote an update; earlier updates say nobody and earlier sessions
stay `me`) and schema 16 (`upgrade16to17`: only the number; older versions would drop a link's
policy, its memory and a settled task's outcome). `parseData` refuses damaged series and drops an update's `by` that isn't a name.

## Tests

`test/model.test.ts` covers the rules, `test/lifecycle.test.ts` the sections, transitions,
ordering, drops and clock, `test/plugin.test.ts` drives the real plugin through the
SDK's fake host (which checks every message and rejects renders with undeclared ids: each test
fails on any), including agents acting in their own instances, `test/preview.test.ts` each
preview's text, marks and declines through the fake host's `preview()` (which fails if anything
is sent while describing) and that previews change no data, `test/history.test.ts` the records
each kind of change reports, reverts, their refusals and the drawer's History section, `test/lines.test.ts` which
tasks become lines, how they read and what each button does through the fake host's `lines` and
`line()`, `test/scale.test.ts` that a thousand tasks fit Toolbelt's limits and draw quickly
(lazy drawers, the catalog, Older and `LISTED_MAX`), `test/meaning.test.ts` Find by meaning
against a fake Retrieval provider (the fake host's `services`: what the index gets and when,
reconciling, batches, By meaning and its 20 rows, the hints, the lines saying why for providers
that fail, stop or match only words and their clearing, and agents' reads waiting for meaning), `test/service-changes.test.ts`
the `tasks` change signals (which changes report which ids, the 100-id limit, `create`'s `answering`,
nothing without the capability) and asking World again when it signals, `test/links.test.ts` links
that follow (the outcome mapping, mirror, corrections, manual changes, due dates, deleted subjects,
presets and the editor, and on the fake host: on load, World's signals, the provider gone or failing,
a new day, `tasks.create` with a policy and older callers, the drawer and an agent's edit), and `test/store.test.ts` covers
persistence and the migration process.
`scripts/verify-package.ts` runs the built archive from an empty temporary folder.
