// What each of OnTrack's actions and forms does (plugin protocol 3). Toolbelt refuses a screen
// that uses an id missing here, and agents acting on OnTrack ask the person before anything
// that isn't `view`. Opening a dialog is `view`; its Save is the change. Actions with
// `preview` are described before the person is asked to allow an agent's run (preview.ts).
import type { ActionDeclaration, FormDeclaration } from "@toolbelt/sdk";
import type { TaskState } from "./model";

/** The Snooze menu's times (`snoozeChoices` in lifecycle.ts offers those still ahead). */
export const SNOOZE_CHOICE_IDS = ["3h", "evening", "tomorrow", "monday"] as const;

/** Each move's action id and the state it moves the task to (see `actionFor` in ui.ts). */
export const MOVES: Record<string, TaskState> = {
	work: "working",
	done: "inbox",
	wake: "inbox",
	unwatch: "inbox",
	reopen: "inbox",
	unstall: "inbox",
	stall: "stalled",
	resume: "working",
	snooze: "snoozed",
	watch: "watching",
	settle: "settled",
};

const write = (describe?: string): ActionDeclaration => ({ effect: "write", ...(describe && { describe }) });
/** A write the person reads OnTrack's description of before allowing an agent's run. */
const previewed = (describe?: string): ActionDeclaration => ({ ...write(describe), preview: true });
const view = (describe?: string): ActionDeclaration => ({ effect: "view", ...(describe && { describe }) });
/**
 * A write the person can revert later from the task's history (ToolBelt's per-record history):
 * its records carry what `onRevert` needs to put the change back (records.ts).
 */
const revertible = (action: ActionDeclaration): ActionDeclaration => ({ ...action, revert: true });

export const ACTIONS: Record<string, ActionDeclaration> = {
	// ── the state machine (TRANSITIONS in lifecycle.ts) ──
	work: revertible(previewed("Starts working on the task: it moves to Working on.")),
	done: revertible(previewed("Stops working on it for now: back to the Inbox. It doesn't finish the task; Settle does.")),
	wake: revertible(previewed("Ends the snooze: back to the Inbox.")),
	unwatch: revertible(previewed("Stops watching it: back to the Inbox.")),
	reopen: revertible(previewed("Reopens a settled task: back to the Inbox.")),
	unstall: revertible(previewed("Back to the Inbox from Stalled.")),
	resume: view("Opens the Next step box for a stalled task; adding that update moves it back to Working on."),
	stall: revertible(previewed("Marks a task you're working on stalled.")),
	settle: revertible(previewed("Marks the task done: it moves to Settled. Reopen (reopen) brings it back.")),
	snooze: view("Opens the Snooze dialog to choose when the task comes back."),
	...Object.fromEntries(SNOOZE_CHOICE_IDS.map((id) => [`snooze:${id}`, revertible(previewed("Snoozes the task until this time."))])),
	watch: view("Opens the Watch dialog: who the task waits on and when to check in."),
	// ── the rest of a task's actions ──
	edit: view("Opens the Edit dialog."),
	"add-update": previewed("Adds an update to the task: its text is `text` (the drawer's composer, the quick view)."),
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
	"new-task": view("Opens the New task dialog."),
	"quick-task": write("Adds a task named `text` to the Inbox."),
	// ── updates ──
	"edit-update-text": revertible(write("Changes the update's text to `text` (the drawer's timeline). Change times… (edit-update) opens the editor instead.")),
	"edit-update": view("Opens an update to change its text and times."),
	"update-back": view(),
	"delete-update": { effect: "destructive" },
	// Following a relation selects that task.
	"open-task": view(),
	"open-related": view(),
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
	"change the workflow with the task's actions: work, done, stall, unstall, snooze:3h, snooze:evening, snooze:tomorrow, snooze:monday or snooze (a time of your own), watch, wake, unwatch, settle and reopen.";

/** Dialog forms edit a draft until Save (`view`); the drawer and Settings save as they change. */
export const FORMS: Record<string, FormDeclaration> = {
	// Choosing Snoozed or Watching in the drawer's Workflow field only opens a dialog (two
	// approvals); agents move tasks with the workflow actions instead.
	task: {
		effect: "write",
		fields: { state: { agent: false, describe: WORKFLOW_ACTIONS } },
	},
	"task-draft": { effect: "view" },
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
};
