// Everything OnTrack's screens offer, declared once (`declarePlugin`, capability
// `agent.declared-map`): ToolBelt computes OnTrack's map for agents from this alone and refuses a
// screen that isn't what it says, and ui.ts draws the screens from it (`ui.rowActions`, `ui.row`,
// `ui.form`, `ui.dialog`). Opening a dialog is `view`; its Save is the change. Actions with
// `preview` are described before the person is asked to allow an agent's run (preview.ts).
//
// Where two ways make the same change, agents get one and the other is `agent: false`: a task's
// fields are set in its drawer, not the Edit dialog; a relation in the drawer's Related field, not
// the Relate dialog; an update with add-update and its text, not the Updates dialog.
import { declarePlugin, type ActionDefinition, type Facts, type VocabularyEntry } from "@toolbelt/sdk";
import { DUE, DUE_BUCKETS, filterValues, labelFilterId, NO_VALUE, STATUS, STATUS_LABELS, YES, type StatusValue } from "./display";
import { homeOf, STATES } from "./lifecycle";
import type { Data, Label, SubtaskMode, Task, TaskState } from "./model";

/** The Schedule menu's times (`snoozeChoices` in lifecycle.ts offers those still ahead). */
export const SNOOZE_CHOICE_IDS = ["3h", "evening", "tomorrow", "monday"] as const;
const SNOOZE_LABELS: Record<(typeof SNOOZE_CHOICE_IDS)[number], string> = { "3h": "3 hours", evening: "This evening", tomorrow: "Tomorrow 9:00", monday: "Next Monday 9:00" };

/**
 * Each move's action id and the state it moves the task to; `home` is the task's home, To do once
 * it's accepted, else the Inbox.
 */
export const MOVES: Record<string, TaskState | "home"> = {
	work: "working",
	accept: "todo",
	inbox: "inbox",
	done: "todo",
	wake: "home",
	unwatch: "todo",
	reopen: "home",
	unstall: "todo",
	stall: "stalled",
	resume: "working",
	snooze: "snoozed",
	watch: "watching",
	settle: "settled",
};

/** Where move `name` takes `task`. */
export const targetOf = (name: string, task: Pick<Task, "accepted">): TaskState => {
	const to = MOVES[name]!;
	return to === "home" ? homeOf(task) : to;
};

/** Where an agent changes a task's workflow, instead of the drawer's Workflow field. */
export const WORKFLOW_ACTIONS =
	"change the workflow with the task's actions: work, accept, inbox, done, stall, unstall, snooze:3h, snooze:evening, snooze:tomorrow, snooze:monday or snooze (a time of your own), watch, wake, unwatch, settle, settle-stop, schedule-for-its-time (an occurrence made ahead of its time, until it would have appeared) and reopen. A task's repeat is the drawer's Repeats, Next one (repeatFrom), Appears (repeatLead) and Subtasks (repeatSubtasks: copy, or none to start each occurrence without subtasks) fields: its series' rule, the same on every occurrence; Doesn't repeat stops it. Occurrences are made when their date comes.";

/** What the Related field's relations mean, for agents: a name doesn't say which task becomes whose subtask. */
export const RELATIONS =
	"A relation links this task to another, given in the person's words for it with no read to find it: parent makes this task a subtask of it, ~parent makes it a subtask of this task, ~blocks makes this task wait for it, blocks makes it wait for this task, supersedes makes this task replace it, ~supersedes makes it replace this task.";

/** Delete's question on an occurrence whose date frees (`freesItsDate`): what comes back, and what doesn't. */
export const DELETE_EARLY =
	"Delete this occurrence? Its date hasn't come yet, so a fresh one, copied from the one before, comes then, with this number. What you added to this one goes. To keep it instead, use Schedule for its time.";

// ── choices the declaration and the screens share ───────────────────────

const STATE_CHOICES = STATES.map((s) => ({ value: s, label: STATUS_LABELS[s] }));

/** The Subtasks control's choices. */
export const SUBTASK_OPTIONS: { value: SubtaskMode; label: string; description?: string; section?: string }[] = [
	{ value: "off", label: "Off", description: "Every task on a row of its own" },
	{ value: "own", label: "Stay in their own group", description: "A parent elsewhere shows dimmed above them", section: "Subtask hierarchy" },
	{ value: "parent", label: "Follow their parent", description: "The whole family sits with its top parent", section: "Subtask hierarchy" },
];

/** Where a new task can start: anywhere (Scheduled and Watching ask for their details on save). */
export const NEW_STATES: { value: Task["state"]; label: string }[] = [
	{ value: "inbox", label: "Inbox" },
	{ value: "todo", label: "To do" },
	{ value: "working", label: "Working on" },
	{ value: "snoozed", label: "Schedule…" },
	{ value: "watching", label: "Watching…" },
	{ value: "settled", label: "Settled" },
];

/** How early occurrences can appear, as the Appears field offers it (minutes before their date). */
export const LEADS: { value: number; label: string }[] = [
	{ value: 0, label: "On its due date" },
	{ value: 1440, label: "1 day before" },
	{ value: 3 * 1440, label: "3 days before" },
	{ value: 7 * 1440, label: "1 week before" },
	{ value: 14 * 1440, label: "2 weeks before" },
	{ value: 30 * 1440, label: "30 days before" },
];

/** How often to check in, as the Watch dialog offers it (their cadences are `REPEATS` in ui.ts). */
export const REPEAT_CHOICES = [
	{ value: "week", label: "Every week" },
	{ value: "2weeks", label: "Every 2 weeks" },
	{ value: "month", label: "Every month" },
	{ value: "3months", label: "Every 3 months" },
	{ value: "day", label: "Every day" },
	{ value: "once", label: "Once" },
	{ value: "none", label: "No reminders: I'll look myself" },
];

const REPEAT_FROM = [
	{ value: "schedule", label: "On schedule" },
	{ value: "settled", label: "After I settle the last one" },
];
const REPEAT_SUBTASKS = [
	{ value: "copy", label: "Copy to each one" },
	{ value: "none", label: "Start each one empty" },
];
const SNOOZE_THEN = [
	{ value: "todo", label: "To do: I've taken it on" },
	{ value: "inbox", label: "Inbox: I'll review it then" },
];

/** A label filter's choices: its values, then none. */
export const labelFilterOptions = (data: Pick<Data, "labels">, label: Label) =>
	filterValues(data, labelFilterId(label)).map((value) => ({ value, label: value === NO_VALUE ? (label.type === "bool" ? "No" : `No ${label.name}`) : value === YES && label.type === "bool" ? "Yes" : value }));

// ── the person's own words ──────────────────────────────────────────────

let source: () => Data | undefined = () => undefined;
/** Whose data the vocabularies read: the running plugin's (plugin.ts binds it when it starts). */
export const bind = (read: () => Data | undefined) => void (source = read);

const labels = (): VocabularyEntry[] => (source()?.labels ?? []).map((l) => ({ id: String(l.id), label: l.name, ...(l.type === "bool" ? { flag: true } : { values: l.values.map((v) => v.text), ...(l.freeform && { freeform: true }) }) }));
const labelFilters = (): VocabularyEntry[] => {
	const data = source();
	return (data?.labels ?? []).map((l) => ({ id: labelFilterId(l), label: l.name, values: labelFilterOptions(data!, l) }));
};
const relations = (): VocabularyEntry[] =>
	(source()?.relationTypes ?? []).flatMap((t) => [{ id: t.id, label: t.name }, ...(t.inverse === t.name ? [] : [{ id: `~${t.id}`, label: t.inverse }])]);
/** Appears' choices: the usual ones, and any other a series already has. */
export const leadChoices = (data: Pick<Data, "series"> | undefined, label: (minutes: number) => string) => {
	const own = [...new Set((data?.series ?? []).map((s) => s.lead))].filter((lead) => !LEADS.some((l) => l.value === lead)).sort((a, b) => a - b);
	return [...own.map((lead) => ({ value: lead, label: label(lead) })), ...LEADS];
};
let leadLabel: (minutes: number) => string = (m) => `${m} minutes before`;
/** How a lead that isn't one of the usual ones reads ("5 days before"): ui.ts gives its wording. */
export const leadsReadAs = (label: (minutes: number) => string) => void (leadLabel = label);
const leads = (): VocabularyEntry[] => leadChoices(source(), leadLabel).map((l) => ({ id: String(l.value), label: l.label }));

/** Who or what tasks have waited on, as the Watch dialog suggests them (a vocabulary's words are at most 200 characters). */
export const waitingOn = (data: Pick<Data, "tasks"> | undefined) => [...new Set((data?.tasks ?? []).map((t) => t.watch?.on).filter((v): v is string => !!v && v.length <= 200))].sort((a, b) => a.localeCompare(b));

// ── a task's facts ──────────────────────────────────────────────────────

/** What a task's actions depend on beyond itself (`taskOffers` in ui.ts). */
export type Offers = { settleStop?: boolean; scheduleForItsTime?: boolean; freesDate?: boolean };
/** Where a row stands in its group's tree, and what its drawer's fields depend on. */
export type RowExtras = { canIndent?: boolean; canOutdent?: boolean; warns?: boolean; repeats?: boolean; appears?: boolean };

/**
 * A task's facts, which the rules below read: its row offers exactly the actions they call for,
 * and its drawer shows the fields they call for.
 */
export function taskFacts(task: Task, stallOn: boolean, offers: Offers = {}, extras: RowExtras = {}): Facts {
	// Accepted follows the state where the state decides it: never in the Inbox, always once taken on.
	const accepted = task.state === "inbox" ? false : task.state === "snoozed" || task.state === "settled" ? !!task.accepted : true;
	const flags = {
		archived: !!task.archived,
		accepted,
		unread: !!task.unread,
		stalling: stallOn,
		settleStop: !!offers.settleStop,
		itsTime: !!offers.scheduleForItsTime,
		freesDate: !!offers.freesDate,
		canIndent: !!extras.canIndent,
		canOutdent: !!extras.canOutdent,
		warns: !!extras.warns,
		repeats: !!extras.repeats,
		appears: !!extras.appears,
	};
	// Only what is true goes on the row: a true-or-false fact left out is false, and a thousand rows carry these.
	return { state: task.state, ...Object.fromEntries(Object.entries(flags).filter(([, on]) => on)) };
}

const OPEN = { archived: false } as const;
const UNSETTLED: TaskState[] = ["inbox", "todo", "working", "stalled", "snoozed", "watching"];

const write = (describe?: string): Pick<ActionDefinition, "effect" | "describe"> => ({ effect: "write", ...(describe && { describe }) });
/** A write the person reads OnTrack's description of before allowing an agent's run. */
const previewed = (describe?: string) => ({ ...write(describe), preview: true });
const view = (describe?: string): Pick<ActionDefinition, "effect" | "describe"> => ({ effect: "view", ...(describe && { describe }) });
/** A write the person can revert later from the task's history: its records carry what `onRevert` needs (records.ts). */
const revertible = <T extends object>(action: T) => ({ ...action, revertible: true });
const ROWS = "rows:tasks";
const DETAILS = "details:tasks";

export const ui = declarePlugin({
	purpose: "Tasks the person manages: an Inbox to review, To do, Working on, Scheduled, Watching, Stalled and Settled. A shopping list, a reminder, a chore or a note to self is a task here.",
	surfaces: {
		"screen:tasks": {
			purpose: "Every task, in a section per workflow state; a task's drawer holds its fields, relations and updates.",
			filters: {
				[STATUS]: { label: "Workflow", options: (filterValues({ labels: [] }, STATUS) as StatusValue[]).map((v) => ({ value: v, label: STATUS_LABELS[v] })) },
				[DUE]: { label: "Due", options: DUE_BUCKETS.map((b) => ({ value: b.id, label: b.label })) },
			},
			filtersFrom: "label-filters",
			controls: { subtasks: { label: "Subtasks", options: SUBTASK_OPTIONS.map((o) => ({ value: o.value, label: o.label })) } },
			tables: {
				tasks: {
					row: "A task, titled by its name; its number (#12) is its id.",
					facts: {
						state: { values: STATE_CHOICES },
						archived: {},
						accepted: { describe: "The person took it on: it comes back to To do, not the Inbox." },
						unread: {},
						stalling: { describe: "Stalling is on in Settings." },
						settleStop: { describe: "It is the newest occurrence of a repeating series that can end here." },
						itsTime: { describe: "It is an occurrence made ahead of its time." },
						freesDate: { describe: "Deleting it frees its date: a fresh occurrence comes then." },
						canIndent: { describe: "A task is right above it in its group." },
						canOutdent: { describe: "It is a subtask." },
						warns: { describe: "It has a due date that due-date reminders warn about." },
						repeats: { describe: "It repeats: Repeats holds a rule." },
						appears: { describe: "Its occurrences have due dates." },
					},
					forms: ["task", "task-related"],
				},
			},
		},
		// The screen id stays `labels` (renderer state and shortcuts key on it); it's titled Settings.
		"screen:labels": {
			purpose: "Settings: the labels and relation types tasks use, when tasks stall, and due-date reminders.",
			facts: { stalling: { label: "tasks stall" }, reminders: { label: "due-date reminders are on" } },
			tables: {
				labels: { row: "A label tasks can carry." },
				"relation-types": { row: "A way one task relates to another.", facts: { builtIn: { describe: "Built in: it can be renamed, not deleted." } } },
			},
			forms: ["stall", "dueSoon"],
		},
	},
	actions: {
		// ── a task's row, in the order its menu shows them: the state machine (TRANSITIONS in lifecycle.ts) first ──
		work: { ...revertible(previewed("Starts working on the task: it moves to Working on.")), label: "Start working on it", on: ROWS, when: { ...OPEN, state: ["inbox", "todo"] }, icon: "play", key: "p", inline: true, group: "flow" },
		accept: { ...revertible(previewed("Accepts the task: it moves to To do, reviewed and taken on but not started.")), label: "Accept", on: ROWS, when: { ...OPEN, state: ["inbox", "snoozed", "settled"], accepted: false }, icon: "list-todo", key: "t", inline: true, group: "flow" },
		done: { ...revertible(previewed("Stops working on it for now: back to To do. It doesn't finish the task; Settle does.")), label: "Done for now", on: ROWS, when: { ...OPEN, state: "working" }, icon: "list-todo", key: "p", inline: true, group: "flow" },
		wake: { ...revertible(previewed("Ends the schedule now: back to To do, or to the Inbox if it wasn't accepted.")), label: "Bring back now", on: ROWS, when: { ...OPEN, state: "snoozed" }, icon: "calendar-x", key: "p", inline: true, group: "flow" },
		unwatch: { ...revertible(previewed("Stops watching it: back to To do.")), label: "Stop watching", on: ROWS, when: { ...OPEN, state: "watching" }, icon: "eye-off", key: "p", inline: true, group: "flow" },
		reopen: { ...revertible(previewed("Reopens a settled task: back to To do, or to the Inbox if it wasn't accepted.")), label: "Reopen", on: ROWS, when: { ...OPEN, state: "settled" }, icon: "rotate-ccw", key: "p", inline: true, group: "flow" },
		unstall: { ...revertible(previewed("Back to To do from Stalled.")), label: "Back to To do", on: ROWS, when: { ...OPEN, state: "stalled" }, icon: "list-todo", key: "p", inline: true, group: "flow" },
		// A stalled task goes back to Working on through an update: this lands in the drawer's box.
		// For agents that is add-update on the stalled task.
		resume: { ...view("Opens the Next step box for a stalled task; adding that update moves it back to Working on."), agent: false, label: "Write the next step", on: ROWS, when: { ...OPEN, state: "stalled" }, icon: "footprints", inline: true, group: "flow", focus: "update" },
		stall: { ...revertible(previewed("Marks a task you're working on stalled.")), label: "Mark stalled", on: ROWS, when: { ...OPEN, state: "working", stalling: true }, icon: "hourglass", key: "shift+p", group: "flow" },
		settle: { ...revertible(previewed("Marks the task done: it moves to Settled. Reopen (reopen) brings it back. On a repeating task set to After I settle the last one, it dates the next occurrence.")), label: "Settle", on: ROWS, when: { ...OPEN, state: UNSETTLED }, icon: "check", key: "s", group: "flow" },
		// A repeating task's newest copy: settled, with no next copy.
		"settle-stop": { ...previewed("Settles an occurrence of a repeating task and stops its series: it ends with its newest occurrence (a series of one becomes a plain task). Changing the rule later lets it go on."), label: "Settle and stop repeating", on: ROWS, when: { ...OPEN, settleStop: true }, icon: "check-check", group: "flow" },
		// An occurrence made ahead of its time: Scheduled until it would have appeared.
		"schedule-for-its-time": { ...revertible(previewed("Schedule for its time: schedules an occurrence of a repeating task made ahead of its time (Make now, or a long Appears) until it would have appeared, keeping its number, date and everything added to it.")), label: "Schedule for its time", on: ROWS, when: { ...OPEN, itsTime: true }, icon: "calendar-clock", group: "flow" },
		snooze: { ...view("Schedules the task out of sight until a time of your own, coming back to To do or the Inbox."), label: "Schedule…", on: ROWS, when: { ...OPEN, state: ["inbox", "todo", "working", "stalled", "snoozed"] }, opens: "snooze", alternates: SNOOZE_CHOICE_IDS.map((id) => `snooze:${id}`), icon: "calendar-clock", key: "z", group: "flow" },
		...Object.fromEntries(SNOOZE_CHOICE_IDS.map((id) => [`snooze:${id}`, { ...revertible(previewed("Schedules the task out of sight until this time.")), label: SNOOZE_LABELS[id], icon: "calendar-clock" } satisfies ActionDefinition])),
		watch: { ...view("Moves the task to Watching: who it waits on and when to check in."), label: "Watch…", on: ROWS, when: OPEN, opens: "watch", icon: "eye", key: "w", group: "flow" },
		// Un-accepting: rare, so it has no key; the ⋯ menu, the drawer's Workflow and drags do it.
		inbox: { ...revertible(previewed("Sends the task back to the Inbox, as not reviewed yet.")), label: "Back to Inbox", on: ROWS, when: { ...OPEN, state: ["todo", "working", "stalled", "snoozed", "settled"], accepted: true }, icon: "inbox", group: "flow" },
		// Both go into the details drawer when it's showing; otherwise they open a dialog. Agents set a task's fields in its drawer.
		edit: { ...view("Opens the Edit dialog."), agent: false, label: "Edit", on: ROWS, icon: "pencil", key: "e", group: "edit", focus: "name" },
		// Its own id, a view: it goes to the drawer's composer (add-update, which takes the text and
		// is the change) or opens the Updates dialog, whose Save is.
		"write-update": { ...view("Opens the task's Updates dialog; its Save adds the update."), agent: false, label: "Add update", on: ROWS, icon: "message-square-plus", key: "shift+u", group: "edit", focus: "update" },
		// In the drawer, R goes to its Related field; otherwise it opens a dialog.
		relate: { ...view("Opens the Relate dialog."), agent: false, label: "Relate to…", on: ROWS, when: OPEN, icon: "link", key: "r", group: "edit", focus: "related" },
		"mark-unread": { ...write(), label: "Mark unread", on: ROWS, when: { ...OPEN, state: UNSETTLED, unread: false }, icon: "mail", key: "u", group: "edit" },
		"mark-read": { ...write(), label: "Mark read", on: ROWS, when: { ...OPEN, state: UNSETTLED, unread: true }, icon: "mail-open", key: "u", group: "edit" },
		indent: { ...write("Makes the task a subtask of the task above it."), label: "Make it a subtask", on: ROWS, when: { canIndent: true }, icon: "indent-increase", key: "alt+right", group: "order" },
		outdent: { ...write("Moves a subtask out a level."), label: "Move out a level", on: ROWS, when: { canOutdent: true }, icon: "indent-decrease", key: "alt+left", group: "order" },
		up: { ...write(), label: "Move up", on: ROWS, when: { ...OPEN, state: ["inbox", "todo", "working"] }, icon: "arrow-up", key: "alt+up", group: "order" },
		down: { ...write(), label: "Move down", on: ROWS, when: { ...OPEN, state: ["inbox", "todo", "working"] }, icon: "arrow-down", key: "alt+down", group: "order" },
		archive: { ...revertible(write()), label: "Archive", on: ROWS, when: OPEN, icon: "archive", key: "a", group: "other" },
		unarchive: { ...revertible(write()), label: "Unarchive", on: ROWS, when: { archived: true }, icon: "archive-restore", key: "a", group: "other" },
		delete: { effect: "destructive", preview: true, label: "Delete", on: ROWS, when: { freesDate: false }, confirm: "Delete this task and its relations?", icon: "trash-2", tone: "destructive", group: "danger" },
		// Delete on the newest occurrence of a series, made ahead of its time: its date comes round again.
		"delete-early": {
			effect: "destructive",
			preview: true,
			describe: "Delete on the newest occurrence of a repeating task made ahead of its time: deletes it, and its date comes round again, making a fresh occurrence with its number, copied from the one before, when its time comes. What was added to it goes; schedule-for-its-time keeps it instead.",
			label: "Delete",
			on: ROWS,
			when: { freesDate: true },
			confirm: DELETE_EARLY,
			icon: "trash-2",
			tone: "destructive",
			group: "danger",
		},
		// ── the Tasks screen ──
		// The map gives agents a describe's first sentence: a subtask is a new task with a parent, by the relation's id.
		"new-task": { ...view('Adds a task; a subtask of X takes Related {"parent": "<the person\'s words for X>"}, with no read to find X. It opens the New task dialog, whose Save adds the task.'), label: "New task", on: "toolbar:tasks", opens: "task", icon: "plus", primary: true, key: "n" },
		"show-older": { ...view("The Older section's button: shows 100 more of the settled and archived tasks the list leaves out (it shows the most recent ones)."), label: "Show {count} more", on: "page:tasks", icon: "chevrons-down" },
		// ── a task's drawer ──
		"add-update": { ...previewed("Adds an update to the task, its text as `text`. On a stalled task it is the next step: the task moves back to Working on."), label: "Add update", on: DETAILS, text: true, icon: "send-horizontal" },
		"edit-update-text": { ...revertible(write("Changes an update's text to `text`.")), label: "Edit", on: DETAILS, text: true, icon: "pencil", key: "e" },
		// Its times are the person's to correct, in the Updates dialog.
		"edit-update": { ...view("Opens an update to change its text and times."), agent: false },
		"update-back": { ...view(), agent: false },
		"delete-update": { effect: "destructive", label: "Delete", on: DETAILS, confirm: "Delete this update?", icon: "trash-2", tone: "destructive" },
		// Following a relation selects that task.
		"open-task": { ...view(), label: "Go to this task", on: DETAILS, icon: "arrow-up-right" },
		"new-related": { ...view("Opens the New task dialog related to the drawer's task."), agent: false },
		"add-related": { ...view("A relation section's Add button: opens the Related picker there."), agent: false },
		unrelate: { ...write("Removes one relation of the drawer's task: `item` is the row of its relation section (`rel:<id>@<key>`), `list` that section."), label: "Remove relation", on: DETAILS, icon: "unlink", key: "x" },
		"series-make-next": { ...write("Makes the next occurrence of the drawer task's repeating series now, ahead of its date (still due on it); the series' next date moves on. Not while the next waits on settling the newest occurrence."), label: "Make now", on: DETAILS, icon: "plus" },
		"series-all": { ...view(), label: "Show all {count}", on: DETAILS, icon: "chevrons-up-down" },
		"series-fewer": { ...view(), label: "Show fewer", on: DETAILS, icon: "chevrons-down-up" },
		"go-to-task": view("Selects task `id` in the list (a toast's Show)."),
		// ── dialogs and toasts ──
		save: revertible(previewed("The dialog's main button: saves it.")),
		undo: write(),
		// ── Settings ──
		// The label editor's Save asks only when values would come off tasks, so it stays the person's for now.
		"new-label": { ...view("Opens the New label dialog."), agent: false, label: "New label", on: "page:labels", icon: "tag", primary: true },
		"edit-label": { ...view("Opens the label editor."), agent: false, label: "Edit", on: "rows:labels", icon: "pencil", key: "e", inline: true },
		"delete-label": { effect: "destructive", label: "Delete", on: "rows:labels", confirm: "Delete this label and remove it from every task?", icon: "trash-2", tone: "destructive" },
		"new-relation-type": { ...view("Adds a way tasks relate."), label: "New relation type", on: "page:labels", opens: "relationType", icon: "link" },
		"edit-relation-type": { ...view("Renames a relation type."), label: "Edit", on: "rows:relation-types", opens: "relationType", icon: "pencil", key: "e", inline: true },
		"delete-relation-type": { effect: "destructive", label: "Delete", on: "rows:relation-types", when: { builtIn: false }, confirm: "Delete this relation type?", icon: "trash-2", tone: "destructive" },
	},
	dialogs: {
		task: { title: "New task", forms: ["task-draft"], submit: "save", facts: { repeats: { label: "Repeats holds a rule" }, appears: { label: "Repeats holds a rule and Due a date" } } },
		"task-edit": { agent: false },
		relate: { agent: false },
		updates: { agent: false },
		label: { agent: false },
		snooze: { title: "Schedule {task}", forms: ["snooze"], submit: "save" },
		watch: { title: "{title}", forms: ["watch"], submit: "save", facts: { reminders: { label: "Check in isn't No reminders" }, checkIn: { describe: "It is a check-in on a task being watched." } } },
		relationType: { title: "{title}", forms: ["relationType"], submit: "save" },
	},
	forms: {
		// The drawer's fields, each saved as it changes. Choosing Scheduled or Watching in its
		// Workflow field only opens a dialog (two approvals); agents move tasks with the workflow actions.
		task: {
			effect: "write",
			fields: {
				name: { label: "Name", type: "text" },
				description: { label: "Description", type: "textarea" },
				state: { agent: false, describe: WORKFLOW_ACTIONS },
				// Its label says Overdue once it is.
				due: { label: "{due}", type: "datetime", describe: "Its due date; a date alone is due at the end of that day." },
				warnBefore: { label: "Warn", type: "duration", none: "Automatic", when: { warns: true }, describe: "How long before its due date it turns amber; null for automatic." },
				repeat: { label: "Repeats", type: "recurrence", none: "Doesn't repeat" },
				repeatFrom: { label: "Next one", type: "select", options: REPEAT_FROM, when: { repeats: true } },
				repeatLead: { label: "Appears", type: "select", options: { vocabulary: "appears" }, when: { repeats: true, appears: true } },
				repeatSubtasks: { label: "Subtasks", type: "select", options: REPEAT_SUBTASKS, when: { repeats: true } },
				labels: { label: "Labels", type: "tags", keys: { vocabulary: "labels" } },
			},
		},
		// The drawer's Add relationship: the Related field on its own, saved as it changes.
		"task-related": { effect: "write", fields: { related: { label: "Related", type: "tags", keys: { vocabulary: "relations" }, values: { rows: "tasks" }, describe: RELATIONS } } },
		// Dialog forms edit a draft until Save (`view`).
		"task-draft": {
			effect: "view",
			fields: {
				name: { label: "Name", type: "text" },
				state: { label: "Workflow", type: "select", options: NEW_STATES, describe: "Where it starts: the Inbox unless said otherwise." },
				due: { label: "Due", type: "datetime" },
				repeat: { label: "Repeats", type: "recurrence", none: "Doesn't repeat" },
				repeatFrom: { label: "Next one", type: "select", options: REPEAT_FROM, when: { repeats: true } },
				repeatLead: { label: "Appears", type: "select", options: { vocabulary: "appears" }, when: { appears: true } },
				repeatSubtasks: { label: "Subtasks", type: "select", options: REPEAT_SUBTASKS, when: { repeats: true } },
				labels: { label: "Labels", type: "tags", keys: { vocabulary: "labels" } },
				related: { label: "Related", type: "tags", keys: { vocabulary: "relations" }, values: { rows: "tasks" }, describe: RELATIONS },
				desc: { label: "Description", type: "textarea" },
			},
		},
		relate: { effect: "view", agent: false },
		snooze: { effect: "view", fields: { until: { label: "Start on", type: "datetime", describe: "When it comes back; a date alone means 9:00 that day." }, then: { label: "Then", type: "select", options: SNOOZE_THEN } } },
		watch: {
			effect: "view",
			fields: {
				on: { label: "Waiting on", type: "combobox", options: { vocabulary: "waiting-on" }, freeform: true },
				repeat: { label: "Check in", type: "select", options: REPEAT_CHOICES },
				// "First check-in", "Check in on" or "Next check-in", by the repeat.
				next: { label: "{next}", type: "datetime", when: { reminders: true }, describe: "The first or only check-in; a date alone means 9:00 that day." },
				note: { label: "Anything new?", type: "textarea", when: { checkIn: true } },
			},
		},
		"update-new": { effect: "view", agent: false },
		"update-edit": { effect: "view", agent: false },
		label: { effect: "view", agent: false },
		"label-values": { effect: "view", agent: false },
		"label-color": { effect: "view", agent: false },
		relationType: { effect: "view", fields: { name: { label: "Name", type: "text" }, inverse: { label: "From the other task", type: "text", describe: "How it reads from the other task; empty when it reads the same both ways." } } },
		stall: {
			effect: "write",
			fields: {
				on: { label: "Stall tasks left untouched", type: "switch" },
				after: { label: "Stall after", type: "duration", when: { stalling: true } },
				warnAfter: { label: "Turn amber after", type: "duration", when: { stalling: true } },
				remindEvery: { label: "Remind me every", type: "duration", none: "Never", when: { stalling: true } },
				weekends: { label: "Count weekends", type: "switch", when: { stalling: true } },
			},
		},
		dueSoon: {
			effect: "write",
			fields: {
				on: { label: "Remind me before due dates", type: "switch" },
				before: { label: "Start warning", type: "duration", when: { reminders: true } },
				remindEvery: { label: "Remind me every", type: "duration", none: "Never", when: { reminders: true } },
			},
		},
	},
	vocabularies: {
		labels: { describe: "The person's labels: a task carries one value of each", entries: labels },
		"label-filters": { describe: "A filter per label, by its values", entries: labelFilters },
		relations: { describe: "How a task relates to another, as the Related field names it", entries: relations },
		appears: { describe: "How early an occurrence of a repeating task appears", entries: leads },
		"waiting-on": { describe: "Who or what tasks have waited on; any text is taken", entries: () => waitingOn(source()).map((v) => ({ id: v, label: v })) },
	},
});
