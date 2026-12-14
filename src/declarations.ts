// What each of OnTrack's actions and forms does (plugin protocol 3). Toolbelt refuses a screen
// that uses an id missing here, and agents acting on OnTrack ask the person before anything
// that isn't `view`. Opening a dialog is `view`; its Save is the change. Actions with
// `preview` are described before the person is asked to allow an agent's run (preview.ts).
import type { ActionDeclaration, FormDeclaration } from "@toolbelt/sdk";
import { homeOf } from "./lifecycle";
import type { Task, TaskState } from "./model";

/** The Schedule menu's times (`snoozeChoices` in lifecycle.ts offers those still ahead). */
export const SNOOZE_CHOICE_IDS = ["3h", "evening", "tomorrow", "monday"] as const;

/**
 * Each move's action id and the state it moves the task to (see `actionFor` in ui.ts); `home` is
 * the task's home, To do once it's accepted, else the Inbox.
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

const write = (describe?: string): ActionDeclaration => ({ effect: "write", ...(describe && { describe }) });
/** A write the person reads OnTrack's description of before allowing an agent's run. */
const previewed = (describe?: string): ActionDeclaration => ({ ...write(describe), preview: true });
const view = (describe?: string): ActionDeclaration => ({ effect: "view", ...(describe && { describe }) });
/**
 * A write the person can revert later from the task's history (ToolBelt's per-record history):
 * its records carry what `onRevert` needs to put the change back (records.ts).
 */
const revertible = (action: ActionDeclaration): ActionDeclaration => ({ ...action, revertible: true });

export const ACTIONS: Record<string, ActionDeclaration> = {
	// ── the state machine (TRANSITIONS in lifecycle.ts) ──
	work: revertible(previewed("Starts working on the task: it moves to Working on.")),
	accept: revertible(previewed("Accepts the task: it moves to To do, reviewed and taken on but not started.")),
	inbox: revertible(previewed("Sends the task back to the Inbox, as not reviewed yet.")),
	done: revertible(previewed("Stops working on it for now: back to To do. It doesn't finish the task; Settle does.")),
	wake: revertible(previewed("Ends the schedule now: back to To do, or to the Inbox if it wasn't accepted.")),
	unwatch: revertible(previewed("Stops watching it: back to To do.")),
	reopen: revertible(previewed("Reopens a settled task: back to To do, or to the Inbox if it wasn't accepted.")),
	unstall: revertible(previewed("Back to To do from Stalled.")),
	resume: view("Opens the Next step box for a stalled task; adding that update moves it back to Working on."),
	stall: revertible(previewed("Marks a task you're working on stalled.")),
	settle: revertible(previewed("Marks the task done: it moves to Settled. Reopen (reopen) brings it back. On a repeating task set to After I settle the last one, it dates the next occurrence.")),
	"settle-stop": previewed("Settles an occurrence of a repeating task and stops its series: it ends with its newest occurrence (a series of one becomes a plain task). Changing the rule later lets it go on."),
	snooze: view("Opens the Schedule dialog to choose when the task comes back, and whether to To do or the Inbox."),
	...Object.fromEntries(SNOOZE_CHOICE_IDS.map((id) => [`snooze:${id}`, revertible(previewed("Schedules the task out of sight until this time."))])),
	watch: view("Opens the Watch dialog: who the task waits on and when to check in."),
	// ── the rest of a task's actions ──
	edit: view("Opens the Edit dialog."),
	"add-update": previewed("Adds an update to the task: its text is `text` (the drawer's composer)."),
	"write-update": view("Opens the task's Updates dialog (the Next step box for a stalled task); its Save adds the update. To add one directly, use add-update with text."),
	relate: view("Opens the Relate dialog."),
	"mark-read": write(),
	"mark-unread": write(),
	indent: write("Makes the task a subtask of the task above it."),
	outdent: write("Moves a subtask out a level."),
	up: write(),
	down: write(),
	archive: revertible(write()),
	unarchive: revertible(write()),
	delete: { effect: "destructive", preview: true },
	"delete-early": { effect: "destructive", preview: true, describe: "Delete on the newest occurrence of a repeating task made ahead of its time: deletes it, and its date comes round again, making a fresh occurrence with its number, copied from the one before, when its time comes. What was added to it goes; schedule-for-its-time keeps it instead." },
	// The map gives agents a describe's first sentence: a subtask is a new task with a parent, by the relation's id.
	"new-task": view('Adds a task; a subtask of X takes Related {"parent": "<the person\'s words for X>"}, with no read to find X. It opens the New task dialog, whose Save adds the task.'),
	"new-related": view("Opens the New task dialog related to the drawer's task: `key` is the Related key picked on that task, `text` (optional) the new task's name."),
	// ── updates ──
	"edit-update-text": revertible(write("Changes the update's text to `text` (the drawer's timeline). Change times… (edit-update) opens the editor instead.")),
	"edit-update": view("Opens an update to change its text and times."),
	"update-back": view(),
	"delete-update": { effect: "destructive" },
	// Following a relation selects that task.
	"open-task": view(),
	"series-make-next": write("Makes the next occurrence of the drawer task's repeating series now, ahead of its date (still due on it); the series' next date moves on. Not while the next waits on settling the newest occurrence."),
	"schedule-for-its-time": revertible(previewed("Schedule for its time: schedules an occurrence of a repeating task made ahead of its time (Make now, or a long Appears) until it would have appeared, keeping its number, date and everything added to it.")),
	"series-all": view(),
	"series-fewer": view(),
	"show-older": view("The Older section's button: shows 100 more of the settled and archived tasks the list leaves out (it shows the most recent ones)."),
	"add-related": view("A relation section's Add button: opens the Relate dialog when the drawer's Related field can't take it."),
	unrelate: write("Removes one relation of the drawer's task: `item` is the row of its relation section (`rel:<id>@<key>`), `list` that section."),
	"go-to-task": view("Selects task `id` in the list (a toast's Show)."),
	// ── dialogs and toasts ──
	save: revertible(previewed("The dialog's main button: saves it.")),
	undo: write(),
	// ── Settings ──
	"new-label": view("Opens the New label dialog."),
	"edit-label": view("Opens the label editor."),
	"delete-label": { effect: "destructive" },
	"new-relation-type": view("Opens the New relation type dialog."),
	"edit-relation-type": view("Opens the relation type editor."),
	"delete-relation-type": { effect: "destructive" },
};

/** Where an agent changes a task's workflow, instead of the drawer's Workflow field. */
export const WORKFLOW_ACTIONS =
	"change the workflow with the task's actions: work, accept, inbox, done, stall, unstall, snooze:3h, snooze:evening, snooze:tomorrow, snooze:monday or snooze (a time of your own), watch, wake, unwatch, settle, settle-stop, schedule-for-its-time (an occurrence made ahead of its time, until it would have appeared) and reopen. A task's repeat is the drawer's Repeats, Next one (repeatFrom), Appears (repeatLead) and Subtasks (repeatSubtasks: copy, or none to start each occurrence without subtasks) fields: its series' rule, the same on every occurrence; Doesn't repeat stops it. Occurrences are made when their date comes.";

/**
 * What the Related field's relations mean, for agents: the map lists them by name only, and a name
 * doesn't say which task becomes whose subtask. By relation type id (the person can rename the
 * types; the map gives an id next to a name that differs), for the built-in types that have a meaning.
 */
export const RELATIONS =
	"A relation links this task to another, given in the person's words for it with no read to find it: parent makes this task a subtask of it, ~parent makes it a subtask of this task, ~blocks makes this task wait for it, blocks makes it wait for this task, supersedes makes this task replace it, ~supersedes makes it replace this task.";

/** Dialog forms edit a draft until Save (`view`); the drawer and Settings save as they change. */
export const FORMS: Record<string, FormDeclaration> = {
	// Choosing Scheduled or Watching in the drawer's Workflow field only opens a dialog (two
	// approvals); agents move tasks with the workflow actions instead.
	task: {
		effect: "write",
		fields: { state: { agent: false, describe: WORKFLOW_ACTIONS } },
	},
	// The drawer's Add relationship: the Related field on its own, saved as it changes.
	"task-related": { effect: "write", fields: { related: { describe: RELATIONS } } },
	"task-draft": { effect: "view", fields: { related: { describe: RELATIONS } } },
	relate: { effect: "view" },
	snooze: { effect: "view" },
	watch: { effect: "view" },
	"update-new": { effect: "view" },
	"update-edit": { effect: "view" },
	label: { effect: "view" },
	"label-values": { effect: "view" },
	"label-color": { effect: "view" },
	relationType: { effect: "view" },
	stall: { effect: "write" },
	dueSoon: { effect: "write" },
};
