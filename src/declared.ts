// Everything OnTrack's screens offer, declared once (`declarePlugin`, capability
// `agent.declared-map`): ToolBelt computes OnTrack's map for agents from this alone and refuses a
// screen that isn't what it says, and ui.ts draws the screens from it (`ui.rowActions`, `ui.row`,
// `ui.form`, `ui.dialog`). Opening a dialog is `view`; its Save is the change. Actions with
// `preview` are described before the person is asked to allow an agent's run (preview.ts).
//
// Where two ways make the same change, agents get one and the other is `agent: false`: a task's
// fields are set in its drawer, not the Edit dialog; a relation in the drawer's Related field, not
// the Relate dialog; an update with add-update and its text, not the Updates dialog.
//
// A task's relations and its updates are lists (`lists`, capability `agent.lists`): things with
// actions of their own, read as lists and never set. The Related field and add-update add to
// them; removing a relation, and editing or deleting an update, are the item's own actions.
//
// One id has one meaning: an action asks first always or never. The label editor's Save asks only
// when tasks would lose a value, so it is two actions (`save-label`, `save-label-losing`) and the
// dialog's facts say which one finishes it.
import { declarePlugin, type ActionDefinition, type RecurrenceChoice, type Facts, type TagCatalog, type TagKey, type TagValue, type VocabularyEntry } from "@toolbelt/sdk";
import { DUE, DUE_BUCKETS, filterValues, labelFilterId, NO_VALUE, STATUS, STATUS_LABELS, YES, type StatusValue } from "./display";
import { homeOf, STATES } from "./lifecycle";
import { NO_CHOICE, PRESET_CHOICES, type Seen } from "./links";
import { calledFrom, readsBothWays, takesOne, type About, type Data, type Label, type RelationType, type SubtaskMode, type Task, type TaskState } from "./model";

/** The Repeats value of a series that repeats as soon as it's settled: a choice, not a rule. */
export const REPEAT_AT_ONCE = "immediate";
export const RECURRENCE_CHOICES: RecurrenceChoice[] = [
	{ value: REPEAT_AT_ONCE, label: "As soon as I settle it", description: "No schedule: settling it makes the next one at once. For lists you keep adding to." },
];

/** The Schedule menu's times (`snoozeChoices` in lifecycle.ts offers those still ahead). */
export const SNOOZE_CHOICE_IDS = ["3h", "evening", "tomorrow", "monday"] as const;
// Times on the person's clock ("9:00 AM", "09:00"); `monday` is the start of next week, on their first day of the week.
const SNOOZE_LABELS: Record<(typeof SNOOZE_CHOICE_IDS)[number], string> = { "3h": "3 hours", evening: "This evening", tomorrow: "Tomorrow {time}", monday: "Next {weekday} {time}" };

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
	"change the workflow with the task's actions: work, accept, inbox, done, stall, unstall, snooze:3h, snooze:evening, snooze:tomorrow, snooze:monday or snooze (a time of your own), watch, wake, unwatch, settle, settle-stop, schedule-for-its-time (an occurrence made ahead of its time, until it would have appeared) and reopen. A task's repeat is the drawer's Repeats, Next one (repeatFrom), Appears (repeatLead) and Subtasks (repeatSubtasks: copy, none to start each occurrence without subtasks, or open to move the open ones to the next) fields: its series' rule, the same on every occurrence; Doesn't repeat stops it. Occurrences are made when their date comes. Repeats can instead be As soon as I settle it (immediate), for a list like groceries: no schedule, and settling the open occurrence makes the next at once, its open subtasks moved to it; a task named like several of a series' occurrences means its open one.";

/**
 * What else a task is, for agents. Asked to start a shopping list, a small model otherwise looks
 * for a plugin of that kind, asks whether it should be a task or what goes on it, or makes a label.
 */
/** What World connection is, for agents. */
const ABOUT =
	"What in World it's about: the person's people and things (Blue hatchback, Dr. Okafor; the person is Me), arrangements (Car insurance), events and occurrences (a payment or service due: Rent, Jan 2027), each as its type's key (thing, arrangement, event, occurrence) with its name in Vocabulary as the value; several of each. A subject with an outcome starts with the Follow it link policy (the Follows World list), others with none.";
/** What the Follows World list is, for agents. */
const LINKS_LIST =
	"How the task follows each World subject it's connected to: the subject, its state now, and what its link policy does when that changes (settle, fail or cancel the task with it, cancel it when the subject is archived, deleted or ended, take one of its dates as the due date, keep it open while a condition is on, reopen what it closed). The policy only undoes its own changes; changes made by hand stand. edit-link opens the item's policy.";

export const KEPT_AS_A_TASK = "Starting or keeping a list (shopping, packing, reading) means adding one task named for the list, now and empty. A reminder, a note to self or an idea is one task too.";

/** What the Related field takes, for agents; what each relation does is said with its name (`RELATION_MEANS`). */
export const RELATIONS = "A relation links this task to another, given in the person's words for it with no read to find it; Vocabulary says what each relation does.";

/**
 * What each built-in relation does, by the Related field's key: a name doesn't say which task
 * becomes whose subtask. The person's own types only link. Each entry also says its limit, what
 * the task calls the other, and when to use it (`relationMeans`).
 */
export const RELATION_MEANS: Record<string, string> = {
	parent: "makes this task a subtask of that one",
	"~parent": "makes that task a subtask of this one",
	blocks: "that task waits for this one",
	"~blocks": "this task waits for that one",
	supersedes: "this task replaces that one",
	"~supersedes": "that task replaces this one",
};
const ONLY_LINKS = "a plain link";
/** Said once for all of them: how they read, which make subtasks, and where limits are said. */
export const RELATION_TYPES = "How a task relates to another, read from this task, as the Related field names it. Only the parent type (key parent, ~parent) makes subtasks; each relation says its limit, if it has one";

/** The Related list, for agents: limits, and how a subtask moves (there is no change action). */
export const RELATED_LIST =
	"A relation may take one task at most from a side (a task has one Parent): one more is refused, never replaced. To move a subtask to another parent, remove its Parent item, then add the new one, as two steps of one change.";

/** What a Related key means for agents: what it does, its limit, what the task calls the other, and when to use it. */
export function relationMeans(t: RelationType, inverse: boolean): string {
	const key = `${inverse ? "~" : ""}${t.id}`;
	const called = calledFrom(t, inverse);
	const parts = [RELATION_MEANS[key] ?? ONLY_LINKS];
	if (takesOne(t, inverse)) parts.push(`a task has one at most${readsBothWays(t) ? ", the two pairing up" : ""}`);
	// The other task's side: refused when that task has its one already.
	if (!readsBothWays(t) && takesOne(t, !inverse)) parts.push(`that task must not have its ${calledFrom(t, !inverse)} yet (it takes one)`);
	if (called !== (inverse ? t.inverse : t.name)) parts.push(`the task shows the other as its ${called}`);
	if (inverse) parts.push(`the other side of ${t.name}`);
	// When to use it is written from the holding task: said on its own side.
	return `${parts.join("; ")}${t.use && !inverse ? `. ${t.use}` : ""}`;
}

/** What Delete's dialog does, for agents: `subtasks` takes the whole branch; its questions have no default. */
const DELETES = "Opens the Delete dialog, whose Delete button deletes the task for good, with its updates and relations; Undo brings it back. Pass values in the same call: {} when the dialog asks nothing (the task has no subtasks), else the answers the person gave.";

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
	{ value: "copy", label: "Copy all subtasks fresh" },
	{ value: "none", label: "No subtasks" },
	{ value: "open", label: "Move open subtasks only" },
];
const SNOOZE_THEN = [
	{ value: "todo", label: "To do: I've taken it on" },
	{ value: "inbox", label: "Inbox: I'll review it then" },
];

/** The label editor's choices. */
export const LABEL_TYPES = [
	{ value: "string", label: "Text" },
	{ value: "bool", label: "Yes/no" },
];
export const LABEL_COLORS = [
	{ value: "one", label: "One color for every value" },
	{ value: "each", label: "Each value its own color" },
];
/** A relation side's count. */
export const COUNTS = [
	{ value: "many", label: "Many" },
	{ value: "one", label: "One" },
];
export const LABEL_SHADES = [
	{ value: NO_VALUE, label: "The same for every value" },
	{ value: "strongest-first", label: "Strongest first, then lighter" },
	{ value: "lightest-first", label: "Lightest first, then stronger" },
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
	(source()?.relationTypes ?? []).flatMap((t) => [
		{ id: t.id, label: t.name, describe: relationMeans(t, false) },
		...(readsBothWays(t) ? [] : [{ id: `~${t.id}`, label: t.inverse, describe: relationMeans(t, true) }]),
	]);
/** Appears' choices: the usual ones, and any other a series already has. */
export const leadChoices = (data: Pick<Data, "series"> | undefined, label: (minutes: number) => string) => {
	const own = [...new Set((data?.series ?? []).map((s) => s.lead))].filter((lead) => !LEADS.some((l) => l.value === lead)).sort((a, b) => a - b);
	return [...own.map((lead) => ({ value: lead, label: label(lead) })), ...LEADS];
};
let leadLabel: (minutes: number) => string = (m) => `${m} minutes before`;
/** How a lead that isn't one of the usual ones reads ("5 days before"): ui.ts gives its wording. */
export const leadsReadAs = (label: (minutes: number) => string) => void (leadLabel = label);
const leads = (): VocabularyEntry[] => leadChoices(source(), leadLabel).map((l) => ({ id: String(l.value), label: l.label }));

/**
 * What tasks can be about (World connection): the `subjects` vocabulary, the field's keys, the
 * page's catalogs and a task's values (subjects.ts), and whether its provider can be used now.
 * plugin.ts binds them when it starts.
 */
export type SubjectBinding = { entries: () => VocabularyEntry[]; keys: () => TagKey[]; catalogs: () => Record<string, TagCatalog>; tags: (about: About[]) => TagValue[]; on: () => boolean; opens: () => boolean };
let subjectBinding: SubjectBinding = { entries: () => [], keys: () => [], catalogs: () => ({}), tags: () => [], on: () => false, opens: () => false };
export const bindSubjects = (binding: SubjectBinding) => void (subjectBinding = binding);
const subjectEntries = () => subjectBinding.entries();
const subjectsOn = () => subjectBinding.on();
/** World connection's keys: a type of subject each, several of each, with its rich catalog. */
export const subjectKeys = () => subjectBinding.keys();
/** The page's catalogs of subjects, one per type. */
export const subjectCatalogs = () => subjectBinding.catalogs();
/** What a task is about, as World connection's values. */
export const subjectTags = (about: About[] | undefined) => (about?.length ? subjectBinding.tags(about) : []);
/** Whether World connection's values open in World (`ui.tag-open`, `navigate.plugins`, a provider that says where it shows them). */
export const subjectsOpen = () => subjectBinding.opens();
/** Whether a task's World connection shows: subjects can be chosen, or it's about some already. */
export const showsAbout = (task?: Pick<Task, "about">) => subjectsOn() || !!task?.about?.length;
/** Whether New task's World connection shows. */
export const choosesSubjects = () => subjectsOn();
/** What happened can be recorded about these: people and things and arrangements (not events or occurrences). */
export const recordsAbout = (a: About) => a.type !== "event" && a.type !== "occurrence";

/**
 * What the link editor's choices read from (links.ts): the dates and conditions of the subjects
 * whose link dialogs are open, and their days before. plugin.ts binds it when it starts.
 */
export type LinkBinding = { dates: () => VocabularyEntry[]; conditions: () => VocabularyEntry[]; days: () => number[]; seen: (a: About) => Seen | undefined; source: () => string };
let linkBinding: LinkBinding = { dates: () => [], conditions: () => [], days: () => [], seen: () => undefined, source: () => "World" };
export const bindLinks = (binding: LinkBinding) => void (linkBinding = binding);
/** What the subject a link names last said of itself: its provider's latest answer, else its catalog's. */
export const seenOf = (a: About) => linkBinding.seen(a);
/** The name of the plugin that provides the subjects (World). */
export const linkSource = () => linkBinding.source();
/** How early a due date can be before the record's date, the usual choices and any a link holds. */
export const DAYS_BEFORE = [0, 1, 2, 3, 5, 7, 10, 14, 21, 30, 45, 60, 90];
export const daysLabel = (n: number) => (n === 0 ? "On the day" : n === 1 ? "1 day before" : `${n} days before`);
const daysBefore = (): VocabularyEntry[] => [...new Set([...DAYS_BEFORE, ...linkBinding.days()])].sort((a, b) => a - b).map((n) => ({ id: String(n), label: daysLabel(n) }));
export { NO_CHOICE };
/** Whether a task can record what happened with its subjects' provider: it's about some it can record about, and the provider can be used. */
export const recordable = (task: Pick<Task, "about" | "archived">) => subjectsOn() && !!task.about?.some(recordsAbout) && !task.archived;

/** Who or what tasks have waited on, as the Watch dialog suggests them. */
export const waitingOn = (data: Pick<Data, "tasks"> | undefined) => [...new Set((data?.tasks ?? []).map((t) => t.watch?.on).filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));

// ── a task's facts ──────────────────────────────────────────────────────

/** What a task's actions depend on beyond itself (`taskOffers` in ui.ts). */
export type Offers = { settleStop?: boolean; scheduleForItsTime?: boolean; freesDate?: boolean };
/** Where a row stands in its group's tree, and what its drawer's fields depend on. */
export type RowExtras = { canIndent?: boolean; canOutdent?: boolean; warns?: boolean; repeats?: boolean; scheduled?: boolean; appears?: boolean; subjects?: boolean; recordable?: boolean; worldLinks?: boolean; needs?: boolean; waiting?: boolean };
/** What a task's drawer holds, which its drawer's actions depend on (`drawerFacts` in ui.ts). */
export type DrawerFacts = { linked?: boolean; nextPlanned?: boolean; seriesCut?: boolean; seriesWhole?: boolean };

/**
 * A task's facts, which the rules below read: its row offers exactly the actions they call for,
 * and its drawer shows the fields they call for.
 */
export function taskFacts(task: Task, stallOn: boolean, offers: Offers = {}, extras: RowExtras = {}, drawer: DrawerFacts = {}): Facts {
	const flags = {
		archived: !!task.archived,
		accepted: !!task.accepted,
		unread: !!task.unread,
		stalling: stallOn,
		settleStop: !!offers.settleStop,
		itsTime: !!offers.scheduleForItsTime,
		freesDate: !!offers.freesDate,
		canIndent: !!extras.canIndent,
		canOutdent: !!extras.canOutdent,
		warns: !!extras.warns,
		repeats: !!extras.repeats,
		scheduled: !!extras.scheduled,
		appears: !!extras.appears,
		subjects: !!extras.subjects,
		recordable: !!extras.recordable,
		worldLinks: !!extras.worldLinks,
		needs: !!extras.needs,
		waiting: !!extras.waiting,
		linked: !!drawer.linked,
		nextPlanned: !!drawer.nextPlanned,
		seriesCut: !!drawer.seriesCut,
		seriesWhole: !!drawer.seriesWhole,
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
	purpose: "Tasks you manage yourself: an Inbox to review, To do, Working on, Scheduled, Watching, Stalled and Settled, repeating tasks, colored labels, due dates and related tasks.",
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
						accepted: { describe: "The person took it on: a scheduled or settled task comes back to To do when accepted, to the Inbox when not." },
						unread: {},
						stalling: { describe: "Stalling is on in Settings." },
						settleStop: { describe: "The newest occurrence of a series that can end here." },
						itsTime: { describe: "An occurrence made ahead of its time." },
						freesDate: { describe: "Deleting it frees its date for a fresh occurrence." },
						canIndent: { describe: "A task is right above it in its group." },
						canOutdent: { label: "is a subtask" },
						warns: { describe: "Its due date is one reminders warn about." },
						repeats: { describe: "Repeats holds a rule, or As soon as I settle it." },
						scheduled: { describe: "Repeats holds a rule (a schedule)." },
						appears: { describe: "Its occurrences have due dates." },
						subjects: { describe: "Its World connection field shows: the person's people and things, arrangements and events (World) can be chosen, or it's connected to some." },
						recordable: { describe: "It's connected to some of the person's people and things or arrangements, and World can be reached to record what happened." },
						worldLinks: { describe: "Its drawer's Follows World section lists a World subject it's connected to." },
						needs: { describe: "It needs a task that isn't settled yet." },
						waiting: { describe: "It waits on a task it needs, so it shows under that task instead of in its own section." },
						// What its drawer holds: the drawer's actions are on these parts.
						linked: { describe: "It has relations or is in a series." },
						nextPlanned: { label: "its series' next occurrence is planned" },
						seriesCut: { describe: "Its series is long and shown in part." },
						seriesWhole: { describe: "Its series is long and shown whole." },
					},
					forms: ["task", "task-related"],
					lists: {
						related: { label: "Related", item: "<relation> → <task>", describe: RELATED_LIST },
						updates: { label: "Updates", item: "an update's text, newest first" },
						links: { label: "Follows World", item: "<subject> · <its state> · <what its link policy does>", describe: LINKS_LIST },
					},
				},
			},
		},
		// The screen id stays `labels` (renderer state and shortcuts key on it); it's titled Settings.
		"screen:labels": {
			purpose: "Settings: the labels and relation types tasks use, when tasks stall, and due-date reminders.",
			facts: { stalling: { label: "tasks stall" }, reminders: { label: "due-date reminders are on" } },
			tables: {
				labels: { row: "A label tasks can carry." },
				"relation-types": { row: "A way one task relates to another, read from the task that holds it, with how many tasks each side takes.", facts: { builtIn: { describe: "Built in: it can be renamed, not deleted, and its limits are fixed." } } },
			},
			forms: ["stall", "dueSoon"],
		},
	},
	actions: {
		// ── a task's row, in the order its menu shows them: the state machine (TRANSITIONS in lifecycle.ts) first ──
		// `swipe` (touch screens): swiped right, a row reveals its moves back into play, in this order,
		// so the first, which a full swipe runs, is its main move as the drawer's dock labels it (P's,
		// or Accept before Bring back now and Reopen); swiped left, Settle, Schedule… and Watch…, so a
		// full swipe settles. Delete stays in the menu. test/declared.test.ts lists them per state.
		work: { ...revertible(previewed("Starts working on the task: it moves to Working on.")), label: "Start working on it", on: ROWS, when: { ...OPEN, state: ["inbox", "todo"] }, icon: "play", key: "p", inline: true, group: "flow", swipe: "leading" },
		accept: { ...revertible(previewed("Accepts the task: it moves to To do, reviewed and taken on but not started.")), label: "Accept", on: ROWS, when: [{ ...OPEN, state: "inbox" }, { ...OPEN, state: ["snoozed", "settled"], accepted: false }], icon: "list-todo", key: "t", inline: true, group: "flow", swipe: "leading" },
		done: { ...revertible(previewed("Stops working on it for now: back to To do. It doesn't finish the task; Settle does.")), label: "Done for now", on: ROWS, when: { ...OPEN, state: "working" }, icon: "list-todo", key: "p", inline: true, group: "flow", swipe: "leading" },
		wake: { ...revertible(previewed("Ends the schedule now: back to To do, or to the Inbox if it wasn't accepted.")), label: "Bring back now", on: ROWS, when: { ...OPEN, state: "snoozed" }, icon: "calendar-x", key: "p", inline: true, group: "flow", swipe: "leading" },
		unwatch: { ...revertible(previewed("Stops watching it: back to To do.")), label: "Stop watching", on: ROWS, when: { ...OPEN, state: "watching" }, icon: "eye-off", key: "p", inline: true, group: "flow", swipe: "leading" },
		reopen: { ...revertible(previewed("Reopens a settled task: back to To do, or to the Inbox if it wasn't accepted.")), label: "Reopen", on: ROWS, when: { ...OPEN, state: "settled" }, icon: "rotate-ccw", key: "p", inline: true, group: "flow", swipe: "leading" },
		unstall: { ...revertible(previewed("Back to To do from Stalled.")), label: "Back to To do", on: ROWS, when: { ...OPEN, state: "stalled" }, icon: "list-todo", key: "p", inline: true, group: "flow", swipe: "leading" },
		// A stalled task goes back to Working on through an update: this lands in the drawer's box.
		// For agents that is add-update on the stalled task.
		resume: { ...view("Opens the Next step box for a stalled task; adding that update moves it back to Working on."), agent: false, label: "Write the next step", on: ROWS, when: { ...OPEN, state: "stalled" }, icon: "footprints", inline: true, group: "flow", focus: "update", swipe: "leading" },
		stall: { ...revertible(previewed("Marks a task you're working on stalled.")), label: "Mark stalled", on: ROWS, when: { ...OPEN, state: "working", stalling: true }, icon: "hourglass", key: "shift+p", group: "flow" },
		settle: { ...revertible(previewed("Marks the task done: it moves to Settled. Reopen (reopen) brings it back. On a repeating task set to After I settle the last one, it dates the next occurrence.")), label: "Settle", on: ROWS, when: { ...OPEN, state: UNSETTLED }, icon: "check", key: "s", group: "flow", swipe: "trailing" },
		// A repeating task's newest copy: settled, with no next copy.
		"settle-stop": { ...previewed("Settles it and ends its repeating series here. A series of one becomes a plain task; changing the rule later lets it go on."), label: "Settle and stop repeating", on: ROWS, when: { ...OPEN, settleStop: true }, icon: "check-check", group: "flow" },
		// An occurrence made ahead of its time: Scheduled until it would have appeared.
		"schedule-for-its-time": { ...revertible(previewed("Schedules an occurrence made ahead of its time until it would have appeared. It keeps its number, date and everything added to it.")), label: "Schedule for its time", on: ROWS, when: { ...OPEN, itsTime: true }, icon: "calendar-clock", group: "flow" },
		snooze: { ...view("Schedules the task out of sight until a time of your own, coming back to To do or the Inbox."), label: "Schedule…", on: ROWS, when: { ...OPEN, state: ["inbox", "todo", "working", "stalled", "snoozed"] }, opens: "snooze", alternates: SNOOZE_CHOICE_IDS.map((id) => `snooze:${id}`), icon: "calendar-clock", key: "z", group: "flow", swipe: "trailing" },
		...Object.fromEntries(SNOOZE_CHOICE_IDS.map((id) => [`snooze:${id}`, { ...revertible(previewed("Schedules the task out of sight until this time.")), label: SNOOZE_LABELS[id], icon: "calendar-clock" } satisfies ActionDefinition])),
		watch: { ...view("Moves the task to Watching: who it waits on and when to check in."), label: "Watch…", on: ROWS, when: OPEN, opens: "watch", icon: "eye", key: "w", group: "flow", swipe: "trailing" },
		// Un-accepting: rare, so it has no key; the ⋯ menu, the drawer's Workflow and drags do it.
		inbox: { ...revertible(previewed("Sends the task back to the Inbox, as not reviewed yet.")), label: "Back to Inbox", on: ROWS, when: [{ ...OPEN, state: ["todo", "working", "stalled"] }, { ...OPEN, state: ["snoozed", "settled"], accepted: true }], icon: "inbox", group: "flow" },
		// Both go into the details drawer when it's showing; otherwise they open a dialog. Agents set a task's fields in its drawer.
		edit: { ...view("Opens the Edit dialog."), agent: false, label: "Edit", on: ROWS, icon: "pencil", key: "e", group: "edit", focus: "name" },
		// Its own id, a view: it goes to the drawer's composer (add-update, which takes the text and
		// is the change) or opens the Updates dialog, whose Save is.
		"write-update": { ...view("Opens the task's Updates dialog; its Save adds the update."), agent: false, label: "Add update", on: ROWS, icon: "message-square-plus", key: "shift+u", group: "edit", focus: "update" },
		// In the drawer, R goes to its Related field; otherwise it opens a dialog.
		relate: { ...view("Opens the Relate dialog."), agent: false, label: "Relate to…", on: ROWS, when: OPEN, icon: "link", key: "r", group: "edit", focus: "related" },
		// C picks a World subject in the drawer's World connection field; L opens how the task follows its newest one.
		connect: { ...view("Opens the World connection field's picker."), agent: false, label: "Connect to World…", on: ROWS, when: { ...OPEN, subjects: true }, icon: "globe", key: "c", group: "edit", focus: "about" },
		"follow-link": { ...view("Opens how the task follows the newest World subject it's connected to."), agent: false, label: "How it follows World…", on: ROWS, when: { worldLinks: true }, icon: "link-2", key: "l", group: "edit" },
		"mark-unread": { ...write(), label: "Mark unread", on: ROWS, when: { ...OPEN, state: UNSETTLED, unread: false }, icon: "mail", key: "u", group: "edit" },
		"mark-read": { ...write(), label: "Mark read", on: ROWS, when: { ...OPEN, state: UNSETTLED, unread: true }, icon: "mail-open", key: "u", group: "edit" },
		// Its `targets` are the open tasks it needs, when there are several; `inline`, so its key asks which one. An agent reads a row by its id.
		"go-to-need": { ...view(), agent: false, label: "Go to needed task", on: ROWS, when: { needs: true }, icon: "corner-left-up", key: "g", inline: true, group: "edit" },
		indent: { ...write("Makes the task a subtask of the task above it."), label: "Make it a subtask", on: ROWS, when: { canIndent: true }, icon: "indent-increase", key: "alt+right", group: "order" },
		outdent: { ...write("Moves a subtask out a level."), label: "Move out a level", on: ROWS, when: { canOutdent: true }, icon: "indent-decrease", key: "alt+left", group: "order" },
		up: { ...write(), label: "Move up", on: ROWS, when: { ...OPEN, state: ["inbox", "todo", "working"], waiting: false }, icon: "arrow-up", key: "alt+up", group: "order" },
		down: { ...write(), label: "Move down", on: ROWS, when: { ...OPEN, state: ["inbox", "todo", "working"], waiting: false }, icon: "arrow-down", key: "alt+down", group: "order" },
		archive: { ...revertible(write()), label: "Archive", on: ROWS, when: OPEN, icon: "archive", key: "a", group: "other" },
		unarchive: { ...revertible(write()), label: "Unarchive", on: ROWS, when: { archived: true }, icon: "archive-restore", key: "a", group: "other", swipe: "leading" },
		// Reaches World through the subjects service: what happened goes in its Events.
		"record-event": { effect: "external", label: "Record what happened", on: ROWS, when: { recordable: true }, icon: "history", group: "other", describe: "Records in World (as an event, today) that this happened, to the people and things and arrangements it's connected to. For a task done, or something it led to." },
		delete: { ...view(DELETES), label: "Delete", on: ROWS, when: { freesDate: false }, opens: "delete", icon: "trash-2", tone: "destructive", group: "danger" },
		// Delete on the newest occurrence of a series, made ahead of its time: its date comes round again.
		"delete-early": {
			...view(`${DELETES} Its date comes round again: a fresh occurrence, copied from the one before, with this number; schedule-for-its-time keeps this one instead.`),
			label: "Delete",
			on: ROWS,
			when: { freesDate: true },
			opens: "delete",
			icon: "trash-2",
			tone: "destructive",
			group: "danger",
		},
		// ── the Tasks screen ──
		// The map gives agents a describe's first sentence: a subtask is a new task with a parent, by the relation's id.
		"new-task": { ...view('Adds a task; a subtask of X takes Related {"parent": "<the person\'s words for X>"}, with no read to find X. It opens the New task dialog, whose Save adds the task.'), label: "New task", on: "toolbar:tasks", opens: "task", icon: "plus", primary: true, key: "n" },
		// A group header's +: New task with that group's values. Agents fill New task's fields themselves.
		"new-task-in": { ...view(), agent: false, label: "New task", on: "page:tasks", opens: "task", icon: "plus", key: "n" },
		// A pill naming a task a row needs; its keyboard way is go-to-need.
		"open-need": { ...view(), agent: false, label: "Go to needed task", on: "page:tasks" },
		"show-older": { ...view("Shows 100 more of the older settled and archived tasks the list leaves out."), label: "Show {count} more", on: "page:tasks", icon: "chevrons-down" },
		// ── a task's drawer ──
		"add-update": { ...previewed("Adds an update to the task, its text as `text`. On a stalled task it is the next step: the task moves back to Working on."), label: "Add update", on: DETAILS, adds: "updates", text: true, icon: "send-horizontal" },
		// The Children section's box. A name is one subtask; a list, one per line, nested by indent.
		"add-subtasks": {
			...previewed("Adds subtasks under the task, one per line of `text`, each named by its line; a line indented further than the one above goes under it. Each starts in the Inbox with the task's labels that copy into new subtasks. For a subtask with a due date or description, use new-task with Related parent."),
			label: "Add subtasks",
			on: DETAILS,
			text: true,
			icon: "list-plus",
		},
		// A pasted list's look before it's added: leave a line out or put it back, then add them.
		"subtask-leave-out": { ...view(), agent: false, label: "Leave out", icon: "minus", key: "x" },
		"subtask-put-back": { ...view(), agent: false, label: "Put back", icon: "plus", key: "x" },
		"add-listed": { ...write(), agent: false },
		"edit-update-text": { ...revertible(write("Changes an update's text to `text`.")), label: "Edit", on: "items:updates", text: true, icon: "pencil", key: "e" },
		// Its times are the person's to correct, in the Updates dialog.
		"edit-update": { ...view("Opens an update to change its text and times."), agent: false },
		"update-back": { ...view(), agent: false },
		"delete-update": { effect: "destructive", label: "Delete", on: "items:updates", confirm: "Delete this update?", icon: "trash-2", tone: "destructive" },
		// Following a relation, or an occurrence of its series, selects that task: the person's way
		// around their screen, like showing more or less of a series. An agent reads a row by its id.
		"open-task": { ...view(), agent: false, label: "Go to this task", on: DETAILS, when: { linked: true }, icon: "arrow-up-right" },
		"new-related": { ...view("Opens the New task dialog related to the drawer's task."), agent: false },
		"add-related": { ...view("A relation section's Add button: opens the Related picker there."), agent: false },
		unrelate: { ...write("Removes that relation; both tasks stay."), label: "Remove relation", on: "items:related", icon: "unlink", key: "x" },
		"series-make-next": { ...write("Makes its series' next occurrence now, ahead of its date. It is still due on that date, and the series' next date moves on."), label: "Make now", on: DETAILS, when: { nextPlanned: true }, icon: "plus" },
		"series-all": { ...view(), agent: false, label: "Show all {count}", on: DETAILS, when: { seriesCut: true }, icon: "chevrons-up-down" },
		"series-fewer": { ...view(), agent: false, label: "Show fewer", on: DETAILS, when: { seriesWhole: true }, icon: "chevrons-down-up" },
		"go-to-task": view("Selects task `id` in the list (a toast's Show)."),
		// A World connection's link policy, in its dialog: its Save is the change.
		"edit-link": { ...view("Opens the link policy of a World subject the task follows: how the task follows it."), label: "How it follows…", on: "items:links", opens: "link", icon: "settings-2", key: "e" },
		// A World connection value opens where its provider shows it (World's screen, selected there).
		"open-connection": { ...view(), agent: false },
		// ── dialogs and toasts ──
		save: revertible(previewed("The dialog's main button: saves it.")),
		"delete-task": { effect: "destructive", preview: true, describe: "The Delete dialog's button: deletes the task, and with subtasks delete, every task under it." },
		undo: write(),
		// ── Settings ──
		"new-label": { ...view("Adds a label tasks can carry."), label: "New label", on: "page:labels", opens: "label", icon: "tag", primary: true },
		"edit-label": { ...view("Changes a label: its name, values and colors."), label: "Edit", on: "rows:labels", opens: "label", icon: "pencil", key: "e", inline: true },
		// The label editor's Save, and the one that asks first: saving would take values off tasks.
		"save-label": { ...revertible(previewed("The label editor's Save.")), when: { loses: false } },
		"save-label-losing": { ...revertible(previewed("The label editor's Save when tasks lose their value of the label: it asks first.")), when: { loses: true }, confirm: "Tasks lose their value of this label. Save anyway?" },
		"delete-label": { effect: "destructive", label: "Delete", on: "rows:labels", confirm: "Delete this label and remove it from every task?", icon: "trash-2", tone: "destructive" },
		"new-relation-type": { ...view("Adds a way tasks relate, named from the task that holds it."), label: "New relation type", on: "page:labels", opens: "relationType", icon: "link", primary: true },
		"edit-relation-type": { ...view("Changes a relation type: its names, when to use it and, unless built in, how many tasks each side takes."), label: "Edit", on: "rows:relation-types", opens: "relationType", icon: "pencil", key: "e", inline: true },
		"delete-relation-type": { effect: "destructive", label: "Delete", on: "rows:relation-types", when: { builtIn: false }, confirm: "Delete this relation type?", icon: "trash-2", tone: "destructive" },
	},
	dialogs: {
		task: { title: "New task", forms: ["task-draft"], submit: "save", facts: { subjects: { describe: "The person's people and things, arrangements and events (World) can be chosen for World connection." }, repeats: { label: "Repeats holds a rule or As soon as I settle it" }, scheduled: { label: "Repeats holds a rule" }, appears: { label: "Repeats holds a rule and Due a date" } } },
		"task-edit": { agent: false },
		subtasks: { agent: false },
		relate: { agent: false },
		updates: { agent: false },
		label: {
			title: "{title}",
			forms: ["label", "label-values", "label-color", "label-copy"],
			submit: ["save-label", "save-label-losing"],
			facts: {
				text: { label: "Type is Text" },
				ownColors: { label: "Colors is Each value its own color" },
				several: { label: "it has two values or more" },
				loses: { label: "tasks would lose their value of the label" },
			},
		},
		snooze: { title: "Schedule {task}", forms: ["snooze"], submit: "save" },
		link: {
			title: "{title}",
			forms: ["link-policy"],
			submit: "save",
			facts: {
				status: { describe: "The subject has an outcome (open, succeeded, failed, canceled)." },
				phase: { describe: "The subject has a life that can end (an arrangement, a document's validity)." },
				dates: { describe: "The subject has dates." },
				follows: { label: "Due date follows a date" },
				custom: { label: "When it changes is Custom: the details show" },
				conditions: { describe: "The subject has conditions (on or off)." },
			},
		},
		delete: { title: "Delete this task?", forms: ["delete-series", "delete"], submit: "delete-task", facts: { branch: { label: "the task has subtasks" }, atOnce: { label: "the task is the open one of a series that repeats as soon as it's settled" } } },
		watch: { title: "{title}", forms: ["watch"], submit: "save", facts: { reminders: { label: "Check in isn't No reminders" }, checkIn: { describe: "It is a check-in on a task being watched." } } },
		relationType: {
			title: "{title}",
			forms: ["relationType", "relationType-other", "relationType-keep"],
			submit: "save",
			facts: { both: { label: "Reads the same both ways is on" }, builtIn: { describe: "Built in: its limits are fixed." } },
		},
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
				repeat: { label: "Repeats", type: "recurrence", none: "Doesn't repeat", choices: RECURRENCE_CHOICES },
				repeatFrom: { label: "Next one", type: "select", options: REPEAT_FROM, when: { scheduled: true } },
				repeatLead: { label: "Appears", type: "select", options: { vocabulary: "appears" }, when: { repeats: true, appears: true } },
				repeatSubtasks: { label: "Subtasks", type: "select", options: REPEAT_SUBTASKS, when: { repeats: true }, describe: "Copy (fresh), none, or open: when the next occurrence is made, the open ones move to it and the settled ones stay." },
				labels: { label: "Labels", type: "tags", keys: { vocabulary: "labels" } },
				about: { label: "World connection", type: "tags", keys: { vocabulary: "subjects" }, when: { subjects: true }, describe: ABOUT },
			},
		},
		// The drawer's Add relationship: the Related field on its own, saved as it changes.
		"task-related": { effect: "write", fields: { related: { label: "Related", type: "tags", keys: { vocabulary: "relations" }, values: { rows: "tasks" }, adds: "related", describe: RELATIONS } } },
		// Dialog forms edit a draft until Save (`view`).
		"task-draft": {
			effect: "view",
			fields: {
				name: { label: "Name", type: "text", describe: KEPT_AS_A_TASK },
				state: { label: "Workflow", type: "select", options: NEW_STATES, describe: "Where it starts: the Inbox unless said otherwise." },
				due: { label: "Due", type: "datetime" },
				repeat: { label: "Repeats", type: "recurrence", none: "Doesn't repeat", choices: RECURRENCE_CHOICES },
				repeatFrom: { label: "Next one", type: "select", options: REPEAT_FROM, when: { scheduled: true } },
				repeatLead: { label: "Appears", type: "select", options: { vocabulary: "appears" }, when: { appears: true } },
				repeatSubtasks: { label: "Subtasks", type: "select", options: REPEAT_SUBTASKS, when: { repeats: true }, describe: "Copy (fresh), none, or open: when the next occurrence is made, the open ones move to it and the settled ones stay." },
				labels: { label: "Labels", type: "tags", keys: { vocabulary: "labels" } },
				about: { label: "World connection", type: "tags", keys: { vocabulary: "subjects" }, when: { subjects: true }, describe: ABOUT },
				related: { label: "Related", type: "tags", keys: { vocabulary: "relations" }, values: { rows: "tasks" }, adds: "related", describe: RELATIONS },
				desc: { label: "Description", type: "textarea" },
			},
		},
		relate: { effect: "view", agent: false },
		"delete-series": {
			effect: "view",
			when: { atOnce: true },
			fields: {
				then: {
					label: "{task} is the open one of a series that makes the next as soon as it's settled. What then?",
					type: "select",
					options: [
						{ value: "fresh", label: "Start a fresh one" },
						{ value: "stop", label: "Stop repeating" },
					],
					required: true,
					describe: "fresh: a fresh occurrence takes its place at once, copied from the one before. stop: the series ends with the one before; the settled ones stay a series. Pass it only from the person's words; if they didn't say, ask them.",
				},
			},
		},
		delete: {
			effect: "view",
			when: { branch: true },
			fields: {
				subtasks: {
					label: "{task} has {tasks} under it. What happens to {them}?",
					type: "select",
					options: [
						{ value: "keep", label: "Keep {them}" },
						{ value: "delete", label: "Delete {them} too" },
					],
					required: true,
					describe: "keep: its subtasks move to the top level, without a parent, and theirs stay under them. delete: every task under it goes too, at every level, with their updates and relations. delete only when the person said the tasks under it go too, keep when they said only this one; if their words don't say, ask them.",
				},
			},
		},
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
		// How a task follows a World subject (the SDK's link policy): a preset, then its details.
		"link-policy": {
			effect: "view",
			fields: {
				preset: { label: "When it changes", type: "select", options: PRESET_CHOICES.map(({ value, label, description }) => ({ value, label, description })), describe: "follow, settle, date or off set the details for this subject; custom shows the details below, to choose each." },
				succeeded: { label: "Settle it when it's done", type: "switch", when: { custom: true, status: true } },
				failed: { label: "Settle it as failed when it fails", type: "switch", when: { custom: true, status: true } },
				canceled: { label: "Settle it as canceled when it's canceled", type: "switch", when: { custom: true, status: true } },
				archived: { label: "Cancel it when it's archived", type: "switch", when: { custom: true } },
				deleted: { label: "Cancel it when it's deleted", type: "switch", when: { custom: true } },
				ended: { label: "Cancel it when it ends", type: "switch", when: { custom: true, phase: true } },
				due: { label: "Due date follows", type: "select", options: { vocabulary: "link-dates" }, when: { custom: true, dates: true }, describe: "Which of its dates the task's due date takes, until the person sets the task's own date." },
				daysBefore: { label: "How early", type: "select", options: { vocabulary: "days-before" }, when: { custom: true, follows: true } },
				condition: { label: "Keep it open while", type: "select", options: { vocabulary: "link-conditions" }, when: { custom: true, conditions: true }, describe: "The task is open while this condition is on and settles when it turns off." },
				mirror: { label: "Reopen it when it opens again", type: "switch", when: { custom: true }, describe: "When what closed the task goes away (the subject is open again, back from the archive), the task reopens, if the policy closed it and nobody changed it since." },
			},
		},
		"update-new": { effect: "view", agent: false },
		"update-edit": { effect: "view", agent: false },
		// The label editor: what it is, its values (a text label's), and how it is colored.
		label: { effect: "view", fields: { name: { label: "Name", type: "text" }, type: { label: "Type", type: "select", options: LABEL_TYPES } } },
		"label-values": {
			effect: "view",
			when: { text: true },
			fields: {
				values: { label: "Values", type: "options", describe: "All its values, in order, as texts. One left out comes off the tasks that have it." },
				freeform: { label: "Allow free-form values", type: "switch" },
			},
		},
		"label-color": {
			effect: "view",
			fields: {
				valueColors: { label: "Colors", type: "select", options: LABEL_COLORS, when: { text: true } },
				// "Label color" on a text label, else "Color".
				color: { label: "{color}", type: "color", when: { ownColors: false } },
				shades: { label: "Intensity", type: "select", options: LABEL_SHADES, when: { text: true, ownColors: false, several: true } },
			},
		},
		// Which new tasks take the label from the task they come from.
		"label-copy": {
			effect: "view",
			fields: {
				copySubtasks: { label: "Copies into new subtasks", type: "switch", describe: "On: a subtask added under a task with this label gets the same value. Off for labels that describe one task only (Done, Size)." },
				copySeries: { label: "Copies into the next task in a series", type: "switch", describe: "On: a repeating task's next occurrence, and the copies of its subtasks, keep the value the one before had. Off for labels that record how one occurrence went (Done)." },
			},
		},
		relationType: {
			effect: "view",
			fields: {
				name: { label: "Relates to the other as", type: "text", describe: "How the task holding it relates to the other, read from that task: Child of, Supersedes, Needed for." },
				one: { label: "To how many", type: "select", options: COUNTS, when: { builtIn: false }, describe: "How many other tasks the holding task can relate to this way. Saving One while tasks have more removes the extra relations: each task keeps its first (the person can choose another in the window), and the approval says how many go." },
				called: { label: "Called on this task", type: "text", describe: "Optional: what the holding task calls the other one (Parent); empty shows the name." },
				use: { label: "When to use", type: "textarea", describe: "Optional: when to choose this relation, from the holding task's side." },
				both: { label: "Reads the same both ways", type: "switch", when: { builtIn: false } },
			},
		},
		"relationType-other": {
			effect: "view",
			when: { both: false },
			fields: {
				inverse: { label: "Relates back as", type: "text", describe: "How the other task relates back to the holding one: Parent of, Superseded by, Needs." },
				inverseOne: { label: "To how many", type: "select", options: COUNTS, when: { builtIn: false }, describe: "How many tasks can relate this way to one other task. Saving One while tasks have more removes the extra relations, each task keeping its first." },
				inverseCalled: { label: "Called on the other task", type: "text", describe: "Optional: what the other task calls the holding ones (Children); empty shows its name." },
			},
		},
		// Which relation each task over a tightened limit keeps: one field per task, for the person.
		"relationType-keep": { effect: "view", agent: false },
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
		relations: { describe: RELATION_TYPES, entries: relations },
		appears: { describe: "How early an occurrence of a repeating task appears", entries: leads },
		subjects: { describe: "What in World a task can be connected to, by type (thing: people and things, arrangement, event): each type's names", entries: () => subjectEntries() },
		"waiting-on": { describe: "Who or what tasks have waited on; any text is taken", entries: () => waitingOn(source()).map((v) => ({ id: v, label: v })) },
		"link-dates": { describe: "The dates of the World subject whose link is open, or none", entries: () => [{ id: NO_CHOICE, label: "No date" }, ...linkBinding.dates()] },
		"link-conditions": { describe: "The conditions of the World subject whose link is open, or none", entries: () => [{ id: NO_CHOICE, label: "No condition" }, ...linkBinding.conditions()] },
		"days-before": { describe: "How many days before the subject's date the task is due", entries: daysBefore },
	},
});
