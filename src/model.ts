// OnTrack's data model and the pure operations on it. Nothing here touches the disk or the SDK,
// so every rule is testable on plain objects.
import { HUES, isLocalDate, isRecurrence, leastUsedHue, linkMemoryProblem, linkPolicyProblem, occurrences, type Hue, type LinkMemory, type LinkPolicy, type Recurrence } from "@toolbelt/sdk";
import { defaultFilters, normalizeFilters, type FilterSetting } from "./display";

export const SCHEMA = 17;

export type LabelType = "string" | "bool";

/**
 * A label is a named, colored attribute a task can carry with one value.
 * - `bool` labels are either present (true) or absent; they have no values.
 * - `string` labels pick from `values`, the one list of every value the label has: every value
 *   a task carries is in it. With `freeform`, tasks can add to it by typing a new value.
 */
export type Label = {
	id: number;
	name: string;
	type: LabelType;
	/** The label's color: its name's dot, and every value's unless `valueColors`. */
	color: Hue;
	values: LabelValue[];
	freeform: boolean;
	/** Each value is drawn in its own color instead of the label's. */
	valueColors?: true;
	/**
	 * With one color (no `valueColors`), values get their own intensity of it, in list order: the
	 * first strongest (High · Medium · Low) or the first lightest. Absent: all the same.
	 */
	shades?: LabelShades;
	/**
	 * Which new tasks don't get it from the task they come from: `subtasks` (a subtask added under
	 * a task that has it) and `series` (a repeating task's next occurrence, and its subtasks'
	 * copies). Stored only when off: absent, it copies into both.
	 */
	noCopy?: LabelCopy[];
};

/** The new tasks a label can copy into: subtasks of a task that has it, and a series' next occurrence. */
export type LabelCopy = "subtasks" | "series";
export const LABEL_COPIES: readonly LabelCopy[] = ["subtasks", "series"];

/** Whether `label` copies into the new tasks of `kind`. */
export const copiesInto = (label: Label, kind: LabelCopy) => !label.noCopy?.includes(kind);

/**
 * The labels of `labels` (a task's) that copy into a new task of `kind`; labels deleted meanwhile
 * are left off too.
 */
export function copiedLabels(data: Data, labels: Task["labels"], kind: LabelCopy): Task["labels"] {
	return Object.fromEntries(
		Object.entries(labels).filter(([id]) => {
			const label = data.labels.find((l) => String(l.id) === id);
			return label !== undefined && copiesInto(label, kind);
		}),
	);
}

/**
 * A value of a text label. Its color is chosen when the value is added (one the label uses least)
 * and stays with it through renames and moves until the person changes it; it shows when the
 * label has `valueColors`.
 */
export type LabelValue = { text: string; color: Hue };

export type LabelShades = "strongest-first" | "lightest-first";
export const LABEL_SHADES: readonly LabelShades[] = ["strongest-first", "lightest-first"];

/**
 * How one task relates to another. Stored once on the task that holds it, read from both sides:
 * `{ task: 7, type: "parent" }` on task 3 reads "#3 Child of #7" (#7 is its Parent) and "#7
 * Parent of #3" (#3 is one of its Children).
 */
export type RelationType = {
	id: string;
	/** How the holding task relates to the other: "Child of". */
	name: string;
	/** How the other task relates back: "Parent of". The same as `name` when it reads the same both ways. */
	inverse: string;
	/** What the holding task calls the other one on its page ("Parent"); `name` when absent. */
	called?: string;
	/** What the other task calls the holding one ("Children"); `inverse` when absent. */
	inverseCalled?: string;
	/** When to use it, written from the holding task's side; optional. */
	use?: string;
	/** A task holds it to one other task at most (one Parent). Reading the same both ways: each task has one such relation. */
	one?: true;
	/** A task is the other side of it for one task at most. */
	inverseOne?: true;
};

/** Whether a relation type reads the same from both tasks ("Related to"). */
export const readsBothWays = (t: Pick<RelationType, "name" | "inverse">) => t.inverse === t.name;

/** What a task calls the other one on its page: the holder `called`, the other task `inverseCalled`, else the names. */
export const calledFrom = (t: RelationType, inverse: boolean) => (inverse && !readsBothWays(t) ? t.inverseCalled || t.inverse : t.called || t.name);

/** Whether a task takes one relation of this type at most from this side (`inverse`: as the other task). */
export const takesOne = (t: RelationType, inverse: boolean) => (readsBothWays(t) || !inverse ? !!t.one : !!t.inverseOne);

export type Relation = { task: number; type: string };

/**
 * Where a task is in its life, as in T3 Code's thread list: waiting in the Inbox (not reviewed
 * yet), accepted in To do, being worked on, stalled (still yours and chosen, but untouched for a
 * while), scheduled (`snoozed`: out of sight until a date), watched (out of your hands for now,
 * checked on from time to time) or settled (done). Archiving is a separate flag on top.
 */
export type TaskState = "inbox" | "todo" | "working" | "snoozed" | "watching" | "stalled" | "settled";

/**
 * When a task you're working on stalls, in minutes of time that counts: all of it, or without
 * Saturdays and Sundays when `weekends` is off.
 */
export type StallSettings = {
	/** Tasks stall on their own, Working on rows warn, and stalled tasks remind. */
	on: boolean;
	/** Minutes without an update or edit before a task in Working on stalls (2 to 30 days). */
	after: number;
	/** Minutes without one before its row turns amber (1 to `after` − 1). */
	warnAfter: number;
	/** Minutes between reminders while it stays stalled (marked unread again); null: never. */
	remindEvery: number | null;
	/** Saturdays and Sundays count. */
	weekends: boolean;
};

const DAY = 1440;
/** The longest stall threshold or reminder interval, in minutes: 30 days. */
export const MAX_STALL_MINUTES = 30 * DAY;
export const DEFAULT_STALL: StallSettings = { on: true, after: 3 * DAY, warnAfter: 2 * DAY, remindEvery: DAY, weekends: true };

/**
 * Reminders as a due date nears, for tasks in the Inbox or To do (not started), in minutes: from
 * `before` ahead of the due moment, and again every `remindEvery` until it's due (null: once).
 */
export type DueSoonSettings = {
	on: boolean;
	/** How long before the due moment reminders start (1 hour to 30 days). */
	before: number;
	/** Minutes between reminders (1 minute to 30 days); null: only the first. */
	remindEvery: number | null;
};
export const DEFAULT_DUE_SOON: DueSoonSettings = { on: true, before: 3 * DAY, remindEvery: DAY };

export type CadenceUnit = "day" | "week" | "month";
export const CADENCE_UNITS: readonly CadenceUnit[] = ["day", "week", "month"];
/** How often a watched task asks to be checked on: every `n` days, weeks or months. */
export type Cadence = { n: number; unit: CadenceUnit };

/**
 * A task you keep an eye on: someone else has the ball, or it just needs checking now and then.
 * It stays with the task while it's watched and after a check-in brings it back to To do,
 * so watching it again (W) is that check; starting work, settling or P in Watching ends it.
 */
export type Watch = {
	/** Who or what it's waiting on ("Cobra team"). */
	on?: string;
	/** Epoch ms watching started. */
	since: number;
	/** Repeat; absent means one check-in (or none, without `next`). */
	every?: Cadence;
	/** The first check-in of the current schedule; repeats count from it, keeping its day and time. */
	anchor?: number;
	/** The next check-in (while watching), or the one that brought it back. Absent: no reminders. */
	next?: number;
	/** Epoch ms of the last check (watching it again after a check-in). */
	checked?: number;
	/** How many times it was checked on. */
	checks: number;
};

/**
 * A repeating task: the one rule its occurrences share, and what comes next. Each occurrence is a
 * task of its own that names its series (`Task.series`); the series holds the rule, so every
 * occurrence shows and edits the same one. A series always has at least one occurrence: it goes
 * with its last. One made `immediate` has no rule: settling its newest occurrence makes the next
 * at once (a shopping list), so exactly one is open while it goes on.
 */
export type Series = {
	id: number;
	/**
	 * When it repeats (the SDK's `Recurrence`, an iCalendar RRULE subset on local dates). `until`
	 * ends it on a date; `count` after that many occurrences, counted by number. Every series has
	 * one but an `immediate` one, which has none.
	 */
	rule?: Recurrence;
	/**
	 * Count from the schedule, from when its newest occurrence is settled ("3 months after I
	 * replace it"), or make the next the moment the newest is settled (`immediate`, without a rule).
	 */
	from: "schedule" | "settled" | "immediate";
	/** Occurrences are due on their date; without, the date is only when they appear. */
	due: boolean;
	/** Minutes before its date an occurrence appears (with `due`; 0: on its date). */
	lead: number;
	/**
	 * `none`: each occurrence starts without subtasks; `open`: the newest one's open subtasks move
	 * to the next (counting from settling only: what you didn't buy goes on the next list); absent:
	 * each copies the newest one's, fresh.
	 */
	subtasks?: "none" | "open";
	/**
	 * The local date (maybe with a time, which every occurrence keeps) the schedule counts from:
	 * occurrence 1's, or the newest one's when the rule's pattern last changed.
	 */
	anchor: string;
	/**
	 * The next occurrence's date: it's made when that comes (`lead` earlier with due dates), and
	 * this moves on in the same step. Absent when there's none yet (counting from settling, while
	 * the newest is open) or the rule has no dates left.
	 */
	next?: string;
	/** The number its newest occurrence got. Numbers are never reused, so a deleted one leaves a gap. */
	last: number;
	/**
	 * An `immediate` series stopped: the date of its newest occurrence then (a rule ends with
	 * `until` instead). Settling makes nothing while it's set.
	 */
	ended?: string;
	/**
	 * The open subtasks the newest occurrence took from the one before when it was made: while it's
	 * untouched, reopening that one gives them back and takes the newest away.
	 */
	moved?: number[];
};

/**
 * A task's place in its series: which one, its number (from 1) and the date it was made for. Its
 * due date can move apart from that date; the date and number never change.
 */
export type Occurrence = { id: number; n: number; date: string };

/** How a settled task ended other than done (`Task.outcome`). */
export type SettledOutcome = "failed" | "canceled";
export const SETTLED_OUTCOMES: readonly SettledOutcome[] = ["failed", "canceled"];

/** Who made something: the person (`ME`) or an agent, by its client name (`Claude Code`). */
export const ME = "me";

/** A stretch of work on a task, by whoever worked on it: the person (`ME`) or an agent's name. */
export type Session = { start: number; end?: number; by: string };

/**
 * A progress note on a task: what happened, in Markdown. `added` and `updated` are epoch ms;
 * both can be corrected by hand, and `updated` moves on by itself when the text changes. `by` is
 * who wrote it (`ME` or an agent's name); notes from before schema 16, and those OnTrack writes
 * itself, have none.
 */
export type Update = { id: number; added: number; updated: number; text: string; by?: string };

export type Task = {
	id: number;
	name: string;
	/** Epoch ms. */
	created: number;
	/** Epoch ms; changes on every edit of the task's own fields, labels or relations. */
	updated: number;
	/** Local wall-clock due date, `YYYY-MM-DD` or `YYYY-MM-DDTHH:MM`. */
	due?: string;
	/** Markdown. */
	desc: string;
	/** Label id → value (`true` for bool labels). */
	labels: Record<string, string | boolean>;
	relations: Relation[];
	state: TaskState;
	/** Out of the way: shown only when the Status filter includes Archived, in its own group. */
	archived: boolean;
	/** Epoch ms it was archived (while `archived`); the Archived group shows newest first. */
	archivedAt?: number;
	/** Something happened since the person last opened it; `unreadReason` says what. */
	unread: boolean;
	unreadReason?: string;
	/**
	 * Why the last move brought it back to the Inbox or To do (a check-in, a schedule ending, a
	 * reopen), or settled it when a World link's policy did, and when. Unlike `unreadReason` it
	 * outlasts reading: it says why the task is here until it moves again, so the drawer and the
	 * row can keep showing it. `by` names what moved it when it followed a link ("World").
	 */
	cameBack?: { reason: string; at: number; by?: string };
	/**
	 * Accepted: reviewed and taken on. Set by moving into To do, Working on, Stalled or Watching,
	 * cleared by moving into the Inbox, kept through Scheduled and Settled. Its home (where a
	 * schedule ending or reopening brings it) is To do when accepted, else the Inbox.
	 */
	accepted?: true;
	/** Epoch ms the schedule ends (state `snoozed`, shown as Scheduled). */
	snoozedUntil?: number;
	/** Watching it: who it's waiting on and when to check in. */
	watch?: Watch;
	/** Epoch ms it was settled (state `settled`). */
	settledAt?: number;
	/**
	 * How a settled task ended when it didn't simply get done: `failed` (it should have happened
	 * and didn't) or `canceled` (no longer needed). Set when a World link's policy settles it so
	 * (links.ts); absent means done. Cleared whenever it leaves Settled or is settled again.
	 */
	outcome?: SettledOutcome;
	/**
	 * Epoch ms of the last real work on it: starting work, an update written or edited, its name,
	 * description or due date changed, a subtask added or settled. What stalls a task and what
	 * brings a stalled one back. Labels, relations, order and reading don't count.
	 */
	touched?: number;
	/** Epoch ms it stalled (state `stalled`). */
	stalledAt?: number;
	/** Epoch ms it was last marked unread as stalled (state `stalled`); reminders count from it. */
	remindedAt?: number;
	/** How many times it has stalled, kept after it moves on. */
	stalls?: number;
	/** The `due` value whose arrival was already announced, so it's announced once. */
	dueAnnounced?: string;
	/** Epoch ms of the last reminder that its due date nears; deleted when the due date changes. */
	dueRemindedAt?: number;
	/** Epoch ms its due date was last set or changed; without it, `created`. The automatic warning counts from it. */
	dueSince?: number;
	/** Minutes before its due date it starts warning, set on the task; without it, the automatic window (`warnWindow`). */
	warnBefore?: number;
	/** It's an occurrence of a repeating series (`Data.series`). */
	series?: Occurrence;
	sessions: Session[];
	/**
	 * Started while something it needs was still open: it stays in Working on instead of waiting
	 * under that task, until it moves or gets another need. Optional (no schema change).
	 */
	anyway?: true;
	/**
	 * Epoch ms since when it waits, in Working on, for something it needs (`syncHeld` in
	 * lifecycle.ts): its work session is stopped and it doesn't stall. Optional (no schema change).
	 */
	held?: number;
	/**
	 * What it's about (World connection): subjects of the `subjects` service (World's people and
	 * things, arrangements and events), each by its provider's plugin id, the provider's id for
	 * it, its type there and its name when last seen. Absent when none. `type` is optional (no
	 * schema change): older OnTrack keeps the rest, and a subject of no type reads as a person or thing.
	 */
	about?: About[];
	/** Progress notes, in the order they were written (shown newest first). */
	updates: Update[];
};

/** The person's order of the sections they arrange; ids not listed go last. */
export type Order = { inbox: number[]; todo: number[]; working: number[] };

export type Data = {
	schema: typeof SCHEMA;
	nextTaskId: number;
	nextLabelId: number;
	nextUpdateId: number;
	nextSeriesId: number;
	tasks: Task[];
	/** Repeating tasks' series. */
	series: Series[];
	labels: Label[];
	relationTypes: RelationType[];
	order: Order;
	/** The stored filter row, in order (what each filter shows, which ones group): where views start. */
	filters: FilterSetting[];
	/** How subtasks show: not nested, nested in their own groups, or following their parent. */
	subtasks: SubtaskMode;
	/** When tasks you're working on stall. */
	stall: StallSettings;
	/** Reminders as due dates near. */
	dueSoon: DueSoonSettings;
};

/**
 * `off`: every task is a row of its own. `own`: tasks nest under their parent within their own
 * group, the parent shown dimmed for context when it's elsewhere. `parent`: a task's whole family
 * sits in its top parent's group.
 */
export type SubtaskMode = "off" | "own" | "parent";
export const SUBTASK_MODES: readonly SubtaskMode[] = ["off", "own", "parent"];

export class InvalidInput extends Error {}
const fail = (message: string): never => {
	throw new InvalidInput(message);
};

// ── seed ────────────────────────────────────────────────────────────────

export function seed(): Data {
	const labels: Label[] = [
		{ id: 1, name: "Project", type: "string", color: "blue", values: [], freeform: true, valueColors: true },
		{ id: 2, name: "isPersonal", type: "bool", color: "violet", values: [], freeform: false },
		{
			id: 3,
			name: "Priority",
			type: "string",
			color: "orange",
			values: [
				{ text: "High", color: "red" },
				{ text: "Medium", color: "amber" },
				{ text: "Low", color: "sky" },
			],
			freeform: false,
			shades: "strongest-first",
		},
		{
			id: 4,
			name: "Status",
			type: "string",
			color: "emerald",
			values: [
				{ text: "Todo", color: "sky" },
				{ text: "In progress", color: "violet" },
				{ text: "Blocked", color: "rose" },
			],
			freeform: false,
			valueColors: true,
		},
	];
	return {
		schema: SCHEMA,
		nextTaskId: 1,
		nextLabelId: labels.length + 1,
		nextUpdateId: 1,
		nextSeriesId: 1,
		tasks: [],
		series: [],
		filters: defaultFilters({ labels }),
		subtasks: "off",
		stall: { ...DEFAULT_STALL },
		dueSoon: { ...DEFAULT_DUE_SOON },
		labels,
		relationTypes: [
			{ ...builtInType("parent"), use: USES.parent },
			{ id: "relatedTo", name: "Related to", inverse: "Related to", use: USES.relatedTo },
			{ id: "supersedes", name: "Supersedes", inverse: "Superseded by", use: USES.supersedes },
			{ ...builtInType("blocks"), use: USES.blocks },
		],
		order: { inbox: [], todo: [], working: [] },
	};
}

// ── due dates ───────────────────────────────────────────────────────────

const DUE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2}))?$/;

/** Normalizes typed input ("2026-11-20", "2026-11-20 9:30") to the stored form, or undefined for blank. */
export function parseDue(input: string): string | undefined {
	const text = input.trim();
	if (!text) return undefined;
	const m = DUE.exec(text) ?? fail("Use a date like 2026-11-20, optionally with a time: 2026-11-20 14:30.");
	const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map((v) => (v === undefined ? undefined : Number(v)));
	const date = new Date(y!, mo! - 1, d!);
	if (date.getFullYear() !== y || date.getMonth() !== mo! - 1 || date.getDate() !== d) fail(`${text} is not a real date.`);
	if (h !== undefined && (h > 23 || mi! > 59)) fail(`${text} has an invalid time.`);
	const day = `${m[1]}-${m[2]}-${m[3]}`;
	return h === undefined ? day : `${day}T${String(h).padStart(2, "0")}:${m[5]}`;
}

/** The moment a task becomes overdue: its time, or the end of its day when it has none. */
export function dueAt(due: string): number {
	const [day, time] = due.split("T");
	const [y, mo, d] = day!.split("-").map(Number);
	if (!time) return new Date(y!, mo! - 1, d! + 1).getTime() - 1;
	const [h, mi] = time.split(":").map(Number);
	return new Date(y!, mo! - 1, d!, h, mi).getTime();
}


// ── labels ──────────────────────────────────────────────────────────────

/**
 * A value as the label editor sends it: `from` is its text when the editor opened (absent for
 * a new value), so a changed text is a rename; `color` is kept, or one is picked when absent.
 */
export type LabelValueInput = { text: string; color?: string; from?: string };

export type LabelInput = {
	name: string;
	type: LabelType;
	color: string;
	values: LabelValueInput[];
	freeform: boolean;
	valueColors?: boolean;
	shades?: string;
	/** Copies into new subtasks (default on). */
	copySubtasks?: boolean;
	/** Copies into a series' next occurrence (default on). */
	copySeries?: boolean;
};

const isHue = (c: unknown): c is Hue => (HUES as readonly unknown[]).includes(c);

/** The color for one more value of `values`: one they use least (see `leastUsedHue`). */
export const nextValueColor = (values: readonly LabelValue[], random?: () => number) => leastUsedHue(values.map((v) => v.color), random);

/** A checked label, and the renames to apply to tasks (old text → new text). */
function checkLabel(data: Data, input: LabelInput, id?: number, random?: () => number): { label: Omit<Label, "id">; renames: Map<string, string> } {
	const name = input.name.trim() || fail("A label needs a name.");
	if (data.labels.some((l) => l.id !== id && l.name.toLowerCase() === name.toLowerCase())) fail(`There is already a label named ${name}.`);
	if (input.type !== "string" && input.type !== "bool") fail("A label is either text or yes/no.");
	if (!isHue(input.color)) fail(`${input.color} is not a label color.`);
	if (input.shades && !(LABEL_SHADES as readonly string[]).includes(input.shades)) fail(`${input.shades} is not a way to shade values.`);
	const values: LabelValue[] = [];
	const renames = new Map<string, string>();
	if (input.type === "string")
		for (const v of input.values) {
			const text = v.text.trim();
			if (!text) continue;
			if (v.from !== undefined && v.from !== text) renames.set(v.from, text);
			// Renaming onto another value merges the two: the first keeps its place and color.
			if (values.some((x) => x.text === text)) continue;
			values.push({ text, color: isHue(v.color) ? v.color : nextValueColor(values, random) });
		}
	const string = input.type === "string";
	const valueColors = string && !!input.valueColors;
	// Shades need one color and at least two values to differ.
	const shades = string && !valueColors && values.length > 1 && input.shades ? (input.shades as LabelShades) : undefined;
	const noCopy = LABEL_COPIES.filter((k) => (k === "subtasks" ? input.copySubtasks : input.copySeries) === false);
	return {
		label: {
			name,
			type: input.type,
			color: input.color as Hue,
			values,
			freeform: string && input.freeform,
			...(valueColors && { valueColors: true as const }),
			...(shades && { shades }),
			...(noCopy.length && { noCopy }),
		},
		renames,
	};
}

const valueIndex = (label: Label, value: string | boolean) => (typeof value === "string" ? label.values.findIndex((v) => v.text === value) : -1);

/** A listed value's intensity, 0 (lightest) to 1 (the full color), when its label shades values. */
export function shadeOf(label: Label, value: string | boolean): number | undefined {
	if (!label.shades || label.valueColors) return undefined;
	const i = valueIndex(label, value);
	const n = label.values.length;
	if (i < 0 || n < 2) return undefined;
	const strength = 1 - i / (n - 1);
	return label.shades === "strongest-first" ? strength : 1 - strength;
}

/** The color a task's value is drawn in: its own with `valueColors`, else the label's. */
export function colorOf(label: Label, value: string | boolean): Hue {
	return (label.valueColors && label.values[valueIndex(label, value)]?.color) || label.color;
}

export function addLabel(data: Data, input: LabelInput, random?: () => number): Label {
	const { label: checked } = checkLabel(data, input, undefined, random);
	const label = { id: data.nextLabelId++, ...checked };
	data.labels.push(label);
	return label;
}

/**
 * Edits a label. Renamed values are renamed on the tasks that carry them (renaming onto another
 * value merges them); values no longer listed are removed from tasks, as is everything when the
 * label becomes yes/no.
 */
export function updateLabel(data: Data, id: number, input: LabelInput, now: number, random?: () => number): Label {
	const label = findLabel(data, id);
	const { label: checked, renames } = checkLabel(data, input, id, random);
	delete label.shades;
	delete label.valueColors;
	delete label.noCopy;
	Object.assign(label, checked);
	for (const task of data.tasks) {
		const value = task.labels[id];
		if (value === undefined) continue;
		const renamed = typeof value === "string" ? renames.get(value) : undefined;
		if (renamed !== undefined) {
			task.labels[id] = renamed;
			task.updated = now;
		}
		if (!listed(label, task.labels[id]!)) {
			delete task.labels[id];
			task.updated = now;
		}
	}
	return label;
}

/**
 * What saving a label edit would take off tasks: how many tasks lose their value, and which
 * values (a value removed from the list, a rename onto a value that then leaves, or every value
 * when a text label becomes yes/no). Nothing when the edit would be refused anyway.
 */
export function labelLosses(data: Data, id: number, input: LabelInput): { tasks: number; values: string[] } {
	const label = data.labels.find((l) => l.id === id);
	if (!label) return { tasks: 0, values: [] };
	const after = structuredClone(data);
	try {
		updateLabel(after, id, input, 0, () => 0);
	} catch (e) {
		if (e instanceof InvalidInput) return { tasks: 0, values: [] };
		throw e;
	}
	const values = new Set<string>();
	let tasks = 0;
	data.tasks.forEach((task, i) => {
		const was = task.labels[id];
		if (was === undefined || after.tasks[i]!.labels[id] !== undefined) return;
		tasks++;
		values.add(was === true ? label.name : String(was));
	});
	return { tasks, values: [...values] };
}

/** How many tasks carry each of a label's values (all tasks, archived too). */
export function valueCounts(data: Data, label: Label): Map<string, number> {
	const counts = new Map<string, number>();
	for (const t of data.tasks) {
		const v = t.labels[label.id];
		if (typeof v === "string") counts.set(v, (counts.get(v) ?? 0) + 1);
	}
	return counts;
}

export function deleteLabel(data: Data, id: number, now: number) {
	findLabel(data, id);
	data.labels = data.labels.filter((l) => l.id !== id);
	for (const task of data.tasks)
		if (id in task.labels) {
			delete task.labels[id];
			task.updated = now;
		}
}

export const findLabel = (data: Data, id: number) => data.labels.find((l) => l.id === id) ?? fail(`Label ${id} no longer exists.`);

/** A value the label has: yes for yes/no labels, a listed value for text labels. */
const listed = (label: Label, value: string | boolean) => (label.type === "bool" ? value === true : valueIndex(label, value) >= 0);
/** A value a task may be given: a listed one, or any text when tasks can add values. */
const allowed = (label: Label, value: string | boolean) => listed(label, value) || (label.type === "string" && label.freeform && typeof value === "string" && value !== "");

/** Typed values new to their label join its list, each with a color of its own. */
function rememberValues(data: Data, labels: Task["labels"], random?: () => number) {
	for (const [id, value] of Object.entries(labels)) {
		const label = data.labels.find((l) => String(l.id) === id);
		if (label && typeof value === "string" && !listed(label, value)) label.values.push({ text: value, color: nextValueColor(label.values, random) });
	}
}

// ── tasks ───────────────────────────────────────────────────────────────

/**
 * A subject a task is about: `provider` is the plugin that provides `subjects` (World), `id` its id
 * there, `type` its type there when the provider names one (thing, arrangement, event).
 */
export type About = {
	provider: string;
	id: string;
	name: string;
	type?: string;
	/** What the subject's state does to the task (the SDK's `LinkPolicy`, links.ts); absent: nothing. */
	policy?: LinkPolicy;
	/** What the policy last did and saw (the SDK's `LinkMemory`), kept for the next reconcile; only with `policy`. */
	memory?: LinkMemory;
};
/** A subject to set a task about: `policy` sets the link's policy (`null` removes it); left out, the link keeps the one it has. */
export type AboutInput = Omit<About, "policy" | "memory"> & { policy?: LinkPolicy | null };
/** The most subjects one task is about. */
export const MAX_ABOUT = 50;
/** The key a subject goes by in OnTrack's fields: its provider and its id there. */
export const aboutKey = (a: Pick<About, "provider" | "id">) => `${a.provider}:${a.id}`;
/** What World calls something that happened, from `subjects` 1.6. */
export const EVENT_TYPE = "event";
/** Its name before `subjects` 1.6 (World 0.4 and older): read as `event` wherever OnTrack meets it, in answers and in kept tasks. */
export const OLD_EVENT_TYPE = "happening";
/** A subject's type as OnTrack keeps it: `happening` is `event`. */
export const subjectType = (type: string) => (type === OLD_EVENT_TYPE ? EVENT_TYPE : type);

const validAbout = (a: unknown): a is About => {
	const x = a as About;
	return !!x && typeof x.provider === "string" && /^[a-z0-9.-]{1,64}$/.test(x.provider) && typeof x.id === "string" && x.id.length > 0 && x.id.length <= 64 && typeof x.name === "string" && (x.type === undefined || (typeof x.type === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(x.type)));
};

/**
 * Sets what a task is about (each subject once, at most `MAX_ABOUT`), or nothing. A name is
 * trimmed and kept as the provider last gave it, so the task still reads when the provider isn't there.
 */
export function setAbout(data: Data, id: number, about: AboutInput[], now: number): Task {
	const task = findTask(data, id);
	if (!about.every(validAbout)) fail("That isn't something a task can be about.");
	for (const a of about) {
		const problem = a.policy ? linkPolicyProblem(a.policy) : undefined;
		if (problem) fail(`${a.name || `#${a.id}`}'s link policy isn't valid: ${problem}.`);
	}
	const had = new Map((task.about ?? []).map((a) => [aboutKey(a), a]));
	const seen = new Set<string>();
	const next = about
		.filter((a) => !seen.has(aboutKey(a)) && seen.add(aboutKey(a)))
		.map((a): About => {
			// A link keeps its policy and memory unless the input sets the policy.
			const was = had.get(aboutKey(a));
			const policy = a.policy === undefined ? was?.policy : (a.policy ?? undefined);
			const memory = policy ? was?.memory : undefined;
			return { provider: a.provider, id: a.id, name: a.name.replace(/\s+/g, " ").trim().slice(0, 200) || `#${a.id}`, ...(a.type && { type: subjectType(a.type) }), ...(policy && { policy: structuredClone(policy) }), ...(memory && Object.keys(memory).length && { memory }) };
		});
	if (next.length > MAX_ABOUT) fail(`A task can be connected to at most ${MAX_ABOUT} things in World.`);
	const same = JSON.stringify(next) === JSON.stringify(task.about ?? []);
	if (next.length) task.about = next;
	else delete task.about;
	if (!same) task.updated = now;
	return task;
}

/**
 * Sets the policy of a task's link to a subject (`aboutKey`), or with `null` removes it. The
 * memory stays: `reconcile` reads a changed due rule as the person's choice and applies it again,
 * and still knows what the policy itself closed.
 */
export function setLinkPolicy(data: Data, id: number, key: string, policy: LinkPolicy | null, now: number): Task {
	const task = findTask(data, id);
	const link = task.about?.find((a) => aboutKey(a) === key) ?? fail(`#${id} is no longer connected to that.`);
	if (policy) {
		const problem = linkPolicyProblem(policy);
		if (problem) fail(`That link policy isn't valid: ${problem}.`);
	}
	const empty = !policy || !Object.keys(policy).length;
	if (JSON.stringify(empty ? undefined : policy) === JSON.stringify(link.policy)) return task;
	if (empty) {
		delete link.policy;
		delete link.memory;
	} else link.policy = structuredClone(policy);
	task.updated = now;
	return task;
}

/**
 * Sets a task's due date to `date` (`YYYY-MM-DD`) for a link's policy, keeping the time of day it
 * had. Not real work on it (it isn't touched): like a typed date it's announced and reminded of again.
 */
export function setDueFromLink(data: Data, id: number, date: string, now: number): Task {
	const task = findTask(data, id);
	if (!isLocalDate(date)) fail("A due date is YYYY-MM-DD.");
	const due = task.due?.includes("T") ? `${date}${task.due.slice(10)}` : date;
	if (due === task.due) return task;
	task.due = due;
	delete task.dueAnnounced;
	delete task.dueRemindedAt;
	task.dueSince = now;
	task.updated = now;
	return task;
}

/**
 * A note OnTrack writes itself (a link's reason lines): an update without an author that doesn't
 * count as work on the task, so it neither stalls nor resumes it.
 */
export function addNote(data: Data, taskId: number, text: string, now: number, by?: string): Update {
	const task = findTask(data, taskId);
	const update: Update = { id: data.nextUpdateId++, added: now, updated: now, text: checkText(text), ...(by && { by }) };
	task.updates.push(update);
	task.updated = now;
	return update;
}

export type TaskInput = { name: string; due: string; desc: string; labels: Record<string, string | boolean> };

function checkTask(data: Data, input: TaskInput): Pick<Task, "name" | "due" | "desc" | "labels"> {
	const name = input.name.trim() || fail("A task needs a name.");
	const labels: Task["labels"] = {};
	for (const [key, raw] of Object.entries(input.labels)) {
		const label = findLabel(data, Number(key));
		const value = typeof raw === "string" ? raw.trim() : raw;
		if (value === "" || value === false) continue;
		if (!allowed(label, value)) fail(`${String(value)} is not a value of ${label.name}.`);
		labels[label.id] = value;
	}
	return { name, due: parseDue(input.due), desc: input.desc, labels };
}

export function addTask(data: Data, input: TaskInput, now: number, random?: () => number): Task {
	const checked = checkTask(data, input);
	rememberValues(data, checked.labels, random);
	const task: Task = {
		id: data.nextTaskId++,
		created: now,
		updated: now,
		relations: [],
		...checked,
		state: "inbox",
		archived: false,
		unread: false,
		sessions: [],
		updates: [],
	};
	if (task.due === undefined) delete task.due;
	data.tasks.push(task);
	// New tasks go on top of the Inbox, above the ones already arranged.
	data.order.inbox.unshift(task.id);
	return task;
}

/** The most subtasks one add makes: a longer paste adds its first ones. */
export const MAX_SUBTASKS_AT_ONCE = 50;

/** A line of a pasted or written list, as a subtask: its name, how deep it nests, and whether it was ticked (`[x]`). */
export type SubtaskLine = { name: string; depth: number; ticked?: boolean };

/**
 * Reads a list as subtasks, one per line: bullets, numbers and checkboxes (`- `, `* `, `• `,
 * `1. `, `2) `, `[ ]`, `[x]`) come off, blank lines are skipped, and a line indented further than
 * the one above goes one level under it (a tab counts as four spaces). Going back out returns to
 * the level whose indent it matches, or the nearest shallower one.
 */
export function subtaskLines(text: string): SubtaskLine[] {
	const out: SubtaskLine[] = [];
	// The indents of the levels open above the current line, outermost first.
	const levels: number[] = [];
	for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
		const indent = (raw.match(/^[ \t]*/)![0] ?? "").replace(/\t/g, "    ").length;
		let rest = raw.trim();
		rest = rest.replace(/^(?:[-*+•–](?:\s+|$)|\d{1,3}[.)](?:\s+|$))/, "");
		const box = rest.match(/^\[( |x|X)\]\s*/);
		if (box) rest = rest.slice(box[0].length);
		const name = rest.trim();
		if (!name) continue;
		while (levels.length && indent < levels.at(-1)!) levels.pop();
		if (!levels.length) levels.push(indent);
		else if (indent > levels.at(-1)!) {
			// One level under the line above, however far in it is.
			if (levels.length > out.at(-1)!.depth) levels.push(indent);
		}
		const depth = Math.min(levels.length - 1, out.length ? out.at(-1)!.depth + 1 : 0);
		out.push({ name, depth, ...(box && box[1] !== " " && { ticked: true }) });
	}
	return out;
}

/**
 * Why a pasted line starts left out, if it does: it was ticked (`[x]`, done already), an open
 * subtask of the parent has its name, or it's the list's title (the first of several lines,
 * named as the parent or ending in a colon, with the others under it or beside it).
 */
export function leftOutWhy(data: Data, parentId: number, lines: SubtaskLine[], i: number): string | undefined {
	const line = lines[i]!;
	if (line.ticked) return "Ticked";
	const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
	const open = data.tasks.filter((t) => t.state !== "settled" && !t.archived && parentOf(data, t.id) === parentId);
	if (open.some((t) => norm(t.name) === norm(line.name))) return "Already there";
	if (i === 0 && lines.length > 1 && line.depth === 0 && (/:$/.test(line.name) || norm(line.name) === norm(findTask(data, parentId).name))) return "The list's title";
	return undefined;
}

/**
 * The lines kept once those at `out` are left out: a kept line under a left-out one moves up to
 * the nearest kept line above it at a lower depth (or the top level).
 */
export function keptLines(lines: SubtaskLine[], out: ReadonlySet<number>): SubtaskLine[] {
	const kept: SubtaskLine[] = [];
	// The original depths of the kept lines open above: a kept line nests under as many of them.
	const above: number[] = [];
	lines.forEach((line, i) => {
		while (above.length && above.at(-1)! >= line.depth) above.pop();
		if (out.has(i)) return;
		kept.push({ ...line, depth: above.length });
		above.push(line.depth);
	});
	return kept;
}

/**
 * Adds `lines` as subtasks of `parentId`, nested as their depths say (each one under the nearest
 * line above that's one level out), in order. Each starts in the Inbox, on top, in the lines'
 * order, with the parent's labels that copy into subtasks. Returns the new tasks.
 */
export function addSubtasks(data: Data, parentId: number, lines: SubtaskLine[], now: number): Task[] {
	const parent = findTask(data, parentId);
	findRelationType(data, "parent");
	if (!lines.length) fail("Write a subtask's name.");
	if (lines.length > MAX_SUBTASKS_AT_ONCE) fail(`Add at most ${MAX_SUBTASKS_AT_ONCE} subtasks at once.`);
	// The parent's labels that copy into subtasks (a label deleted meanwhile is just left off).
	const labels = copiedLabels(data, parent.labels, "subtasks");
	const made: Task[] = [];
	// The task made last at each depth: a deeper line goes under the one a level out.
	const chain: number[] = [parent.id];
	for (const line of lines) {
		const depth = Math.max(0, Math.min(line.depth, chain.length - 1));
		const task = addTask(data, { name: line.name, due: "", desc: "", labels: { ...labels } }, now);
		setParent(data, task.id, chain[depth]!, now);
		chain.length = depth + 1;
		chain.push(task.id);
		made.push(task);
	}
	// addTask put each on top of the Inbox, so the last line is first: put them in the lines' order.
	const ids = new Set(made.map((t) => t.id));
	data.order.inbox = [...made.map((t) => t.id), ...data.order.inbox.filter((id) => !ids.has(id))];
	return made;
}

export function updateTask(data: Data, id: number, input: TaskInput, now: number, random?: () => number): Task {
	const task = findTask(data, id);
	const next = checkTask(data, input);
	rememberValues(data, next.labels, random);
	const was = task.due;
	// Real work on it, unlike a label change: it keeps the task from stalling.
	if (next.name !== task.name || next.desc !== task.desc || next.due !== task.due) task.touched = now;
	Object.assign(task, next, { updated: now });
	if (next.due === undefined) delete task.due;
	// A new due date is announced again when it arrives, and reminded of again as it nears.
	if (task.dueAnnounced !== task.due) delete task.dueAnnounced;
	if (next.due !== was) {
		delete task.dueRemindedAt;
		if (task.due) task.dueSince = now;
		else delete task.dueSince;
	}
	return task;
}

/**
 * Sets how long before its due date a task starts warning (1 hour to 30 days), or with `null`
 * goes back to the automatic window. A new warning time is reminded of afresh.
 */
export function setWarnBefore(data: Data, id: number, minutes: number | null, now: number): Task {
	const task = findTask(data, id);
	if (minutes === null) delete task.warnBefore;
	else if (!minutesOk(minutes, 60, MAX_STALL_MINUTES)) fail("A task warns 1 hour to 30 days before it's due.");
	else task.warnBefore = minutes;
	delete task.dueRemindedAt;
	task.updated = now;
	return task;
}

/** Deletes a task and every relation pointing at it. */
export function deleteTask(data: Data, id: number, now: number) {
	findTask(data, id);
	data.tasks = data.tasks.filter((t) => t.id !== id);
	for (const key of ["inbox", "todo", "working"] as const) data.order[key] = data.order[key].filter((x) => x !== id);
	for (const task of data.tasks) {
		const kept = task.relations.filter((r) => r.task !== id);
		if (kept.length !== task.relations.length) {
			task.relations = kept;
			task.updated = now;
		}
	}
	// A series goes with its last occurrence.
	data.series = data.series.filter((s) => data.tasks.some((t) => t.series?.id === s.id));
}

export const findTask = (data: Data, id: number) => data.tasks.find((t) => t.id === id) ?? fail(`Task #${id} no longer exists.`);

// ── updates ─────────────────────────────────────────────────────────────

/** A minute's grace for clocks and for times picked to the minute. */
const SKEW = 60_000;

const checkText = (text: string) => (text.trim() ? text.replace(/\s+$/, "") : fail("Write what happened first."));

/** Adds a progress note to a task, as of now. */
export function addUpdate(data: Data, taskId: number, text: string, now: number): Update {
	const task = findTask(data, taskId);
	const update: Update = { id: data.nextUpdateId++, added: now, updated: now, text: checkText(text) };
	task.updates.push(update);
	task.updated = task.touched = now;
	return update;
}

export const findUpdate = (task: Task, id: number) => task.updates.find((u) => u.id === id) ?? fail("That update no longer exists.");

/**
 * Edits a note. `added`/`updated` correct its times; left out, `added` stays and `updated`
 * becomes now when the text changed. Neither can be in the future, nor last updated before added.
 */
export function editUpdate(data: Data, taskId: number, id: number, input: { text: string; added?: number; updated?: number }, now: number): Update {
	const task = findTask(data, taskId);
	const update = findUpdate(task, id);
	const text = checkText(input.text);
	const added = input.added ?? update.added;
	const updated = input.updated ?? (text !== update.text ? now : Math.max(update.updated, added));
	if (added > now + SKEW || updated > now + SKEW) fail("An update can't be from the future.");
	if (updated < added) fail("Last updated can't be before it was added.");
	if (text !== update.text) task.touched = now;
	Object.assign(update, { text, added, updated });
	task.updated = now;
	return update;
}

export function deleteUpdate(data: Data, taskId: number, id: number, now: number) {
	const task = findTask(data, taskId);
	findUpdate(task, id);
	task.updates = task.updates.filter((u) => u.id !== id);
	task.updated = now;
}

/**
 * Signs what one change made: the updates added since `before` and the work sessions started
 * since `since` get `by`. A task or update brought back by Undo keeps who made it.
 */
export function sign(data: Data, before: Data, by: string, since: number) {
	const had = new Map(before.tasks.map((t) => [t.id, t.sessions.length]));
	for (const t of data.tasks) {
		for (const u of t.updates) if (u.id >= before.nextUpdateId) u.by = by;
		t.sessions.forEach((s, i) => {
			if (i >= (had.get(t.id) ?? 0) && s.start >= since) s.by = by;
		});
	}
}

/** Newest first: by when they were added, then by when they were written. */
export const updatesOf = (task: Task) => [...task.updates].sort((a, b) => b.added - a.added || b.id - a.id);

/** Epoch ms → the local `YYYY-MM-DDTHH:MM` a datetime field shows. */
export function toLocalInput(ms: number) {
	const d = new Date(ms);
	const p = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * A datetime field's value → epoch ms. Unchanged (`was` shows the same minute) keeps `was`
 * exactly; a date alone keeps `was`'s time of day. Blank is refused: `what` names the field.
 */
export function fromLocalInput(value: string, was: number, what: string): number {
	if (value === toLocalInput(was)) return was;
	const local = parseDue(value) ?? fail(`${what} needs a date and time.`);
	const [day, time] = local.split("T");
	const [y, mo, d] = day!.split("-").map(Number);
	const at = new Date(was);
	const [h, mi] = time ? time.split(":").map(Number) : [at.getHours(), at.getMinutes()];
	return new Date(y!, mo! - 1, d!, h, mi).getTime();
}

// ── relations ───────────────────────────────────────────────────────────

/**
 * Relates two tasks. `inverse` records it from the other side ("Parent of #7" is stored on #7 as
 * "Child of" this task) so each relation exists exactly once. A type's limits hold from both
 * sides (a task has one Parent): one more is refused, naming the one it has, and never replaces
 * it (`setParent`, the tree's own moves, does).
 */
export function relate(data: Data, from: number, type: string, to: number, inverse: boolean, now: number) {
	findRelationType(data, type);
	if (from === to) fail("A task can't be related to itself.");
	const [holder, target] = inverse ? [findTask(data, to), findTask(data, from)] : [findTask(data, from), findTask(data, to)];
	// The same relation again, from either task: one that reads the same both ways is the same from the other side too.
	const kind = findRelationType(data, type);
	const between = relationsOf(data, holder.id).filter((r) => r.task === target.id && r.type === type);
	if (between.some((r) => !r.inverse) || (between.length && kind.inverse === kind.name)) fail("These tasks are already related that way.");
	if (type !== "parent" && between.length) fail(`These tasks are already related the other way round (${kind.name}: #${target.id} ${target.name} → #${holder.id} ${holder.name}). Remove that relation first.`);
	// A full side is refused, never replaced: the person or agent removes the one it has first.
	for (const [task, inv] of [[holder, false], [target, true]] as const) {
		const has = takesOne(kind, inv) ? partnersOf(data, kind, task.id, inv)[0] : undefined;
		if (has === undefined) continue;
		const other = taskById(data, has);
		const called = calledFrom(kind, inv);
		fail(`#${task.id} ${task.name} already has its ${called}, #${has}${other ? ` ${other.name}` : ""}: a task has one. Remove that relation first, then add this one.`);
	}
	if (type === "parent") {
		if (wouldCycle(data, holder.id, target.id)) fail(`That would make a task its own ancestor: #${target.id} ${target.name} is under #${holder.id} ${holder.name}.`);
		noNestedRepeats(data, holder.id, target.id);
	}
	if (type === "blocks") {
		const chain = needsPath(data, holder.id, target.id);
		if (chain) fail(`That would make a loop, where none could come first: ${[target.id, ...chain].map((id) => `#${id}`).join(" needs ")}.`);
		// Another need: having started it anyway was about the ones it had.
		delete target.anyway;
	}
	holder.relations.push({ task: target.id, type });
	holder.updated = target.updated = now;
	// A new subtask is work on its parent.
	if (type === "parent") target.touched = now;
}

/**
 * The first repeating task at `id` or above it (its parent, theirs…) or below it (its subtasks,
 * theirs…). Subtasks are copied with each occurrence of their parent, so repeats never nest.
 */
export function repeatingIn(data: Data, id: number, where: "above" | "below"): Task | undefined {
	const seen = new Set<number>();
	const walk = (at: number): Task | undefined => {
		if (seen.has(at)) return undefined;
		seen.add(at);
		const task = taskById(data, at);
		if (!task) return undefined;
		if (task.series) return task;
		if (where === "above") {
			const up = parentOf(data, at);
			return up === undefined ? undefined : walk(up);
		}
		for (const child of childrenOf(data, at)) {
			const found = walk(child.id);
			if (found) return found;
		}
		return undefined;
	};
	return walk(id);
}

/** Refuses making `child` a subtask of `parent` when a repeating task would end up under another. */
function noNestedRepeats(data: Data, child: number, parent: number) {
	const below = repeatingIn(data, child, "below");
	const above = below && repeatingIn(data, parent, "above");
	if (below && above) fail(`#${below.id} and #${above.id} both repeat: subtasks repeat with their parent, so one can't sit under the other.`);
}

export function unrelate(data: Data, holder: number, type: string, target: number, now: number) {
	const task = findTask(data, holder);
	const kept = task.relations.filter((r) => !(r.task === target && r.type === type));
	if (kept.length === task.relations.length) fail("That relation no longer exists.");
	task.relations = kept;
	task.updated = now;
	const other = data.tasks.find((t) => t.id === target);
	if (other) other.updated = now;
}

/** A read-only copy's lookups: tasks by id, each task's parent and its children (in table order). */
type Index = { byId: Map<number, Task>; parent: Map<number, number>; children: Map<number, Task[]> };
const indexes = new WeakMap<Data, Index>();

/**
 * Marks `data` as read-only from here on, as a render's copy is, so the lookups by id and in the
 * subtask tree (`taskById`, `parentOf`, `childrenOf`) use an index instead of scanning every task:
 * drawing a thousand tasks otherwise takes seconds. Pass a fresh object (`{ ...stored }`), never
 * one that gets changed afterwards, since the index isn't updated.
 */
export function forReading(data: Data): Data {
	const byId = new Map(data.tasks.map((t) => [t.id, t]));
	const parent = new Map<number, number>();
	const children = new Map<number, Task[]>();
	for (const t of data.tasks) {
		const p = t.relations.find((r) => r.type === "parent")?.task;
		if (p === undefined || !byId.has(p)) continue;
		parent.set(t.id, p);
		children.set(p, [...(children.get(p) ?? []), t]);
	}
	indexes.set(data, { byId, parent, children });
	return data;
}

/** Whether `data` is a read-only copy (`forReading`), which lookups may be kept for. */
export const isReading = (data: Data) => indexes.has(data);

/** The task with this id, if it still exists. */
export const taskById = (data: Data, id: number): Task | undefined => indexes.get(data)?.byId.get(id) ?? data.tasks.find((t) => t.id === id);

/** A task's parent (the first Parent relation it holds), when that task still exists. */
export function parentOf(data: Data, id: number): number | undefined {
	const index = indexes.get(data);
	if (index) return index.parent.get(id);
	const p = data.tasks.find((t) => t.id === id)?.relations.find((r) => r.type === "parent")?.task;
	return p !== undefined && data.tasks.some((t) => t.id === p) ? p : undefined;
}

/** The tasks whose parent is `id`, in table order. */
export function childrenOf(data: Data, id: number): Task[] {
	const index = indexes.get(data);
	if (index) return index.children.get(id) ?? [];
	return data.tasks.filter((t) => parentOf(data, t.id) === id);
}

/**
 * Every task under `id`, at every level, as the table nests them: each subtask (in table order)
 * followed by its own, `depth` 0 for the subtasks themselves.
 */
export function descendantsOf(data: Data, id: number): { task: Task; depth: number }[] {
	const out: { task: Task; depth: number }[] = [];
	const walk = (parent: number, depth: number) => {
		for (const task of childrenOf(data, parent)) {
			out.push({ task, depth });
			walk(task.id, depth + 1);
		}
	};
	walk(id, 0);
	return out;
}

/**
 * What deleting the tasks in `ids` takes with it: their updates, and the relations that go with
 * them, each counted once. A Parent link to one of them isn't counted: it is a subtask, which
 * either goes too or stays without a parent, and is told apart.
 */
export function deletedWith(data: Data, ids: ReadonlySet<number>): { updates: number; relations: number } {
	let updates = 0;
	let relations = 0;
	for (const t of data.tasks) {
		if (ids.has(t.id)) updates += t.updates.length;
		for (const r of t.relations) if ((ids.has(t.id) || ids.has(r.task)) && !(r.type === "parent" && ids.has(r.task)) && data.tasks.some((x) => x.id === r.task)) relations++;
	}
	return { updates, relations };
}

/**
 * Makes `parent` the task's one parent (null: none), replacing any it had. Refuses a cycle, as
 * relating does.
 */
export function setParent(data: Data, id: number, parent: number | null, now: number) {
	const task = findTask(data, id);
	if (parent !== null) {
		findRelationType(data, "parent");
		findTask(data, parent);
		if (parent === id) fail("A task can't be its own subtask.");
		if (wouldCycle(data, id, parent)) fail("That would make a task its own ancestor.");
		noNestedRepeats(data, id, parent);
	}
	const had = task.relations.filter((r) => r.type === "parent").map((r) => r.task);
	task.relations = task.relations.filter((r) => r.type !== "parent");
	if (parent !== null) task.relations.push({ task: parent, type: "parent" });
	task.updated = now;
	if (parent !== null) findTask(data, parent).touched = now;
	for (const other of [...had, parent]) {
		const t = data.tasks.find((x) => x.id === other);
		if (t) t.updated = now;
	}
}

/** How task `from` comes to need `to`, as the chain of ids from one to the other; undefined when it doesn't. */
function needsPath(data: Data, from: number, to: number): number[] | undefined {
	const needs = neededBy(data);
	const seen = new Set<number>();
	const walk = (id: number): number[] | undefined => {
		if (id === to) return [id];
		if (seen.has(id)) return undefined;
		seen.add(id);
		for (const n of needs.get(id) ?? []) {
			const rest = walk(n);
			if (rest) return [id, ...rest];
		}
		return undefined;
	};
	return walk(from);
}

/** Task → the tasks it needs, settled ones too. */
function neededBy(data: Data): Map<number, number[]> {
	const out = new Map<number, number[]>();
	for (const t of data.tasks) for (const r of t.relations) if (r.type === "blocks") out.set(r.task, [...(out.get(r.task) ?? []), t.id]);
	return out;
}

/**
 * Tasks further along `id`'s needs: everything it needs, directly or not, or with `inverse`
 * everything that needs it. Relating one of them the other way round would make a loop.
 */
export function needsLineage(data: Data, id: number, inverse: boolean): Set<number> {
	const needs = inverse ? new Map(data.tasks.map((t) => [t.id, t.relations.filter((r) => r.type === "blocks").map((r) => r.task)])) : neededBy(data);
	const out = new Set<number>();
	const walk = (at: number) => {
		for (const n of needs.get(at) ?? [])
			if (!out.has(n)) {
				out.add(n);
				walk(n);
			}
	};
	walk(id);
	return out;
}

function wouldCycle(data: Data, child: number, parent: number) {
	const seen = new Set<number>();
	for (let at: number | undefined = parent; at !== undefined && !seen.has(at); ) {
		if (at === child) return true;
		seen.add(at);
		at = data.tasks.find((t) => t.id === at)?.relations.find((r) => r.type === "parent")?.task;
	}
	return false;
}

/** A relation as seen from one task: its holder, type, which way it reads and what this task calls the other (`label`). */
export type SeenRelation = { holder: number; task: number; type: string; label: string; inverse: boolean };

/** Every relation touching a task, outgoing first, each named from this task's side. */
export function relationsOf(data: Data, id: number): SeenRelation[] {
	const names = new Map(data.relationTypes.map((t) => [t.id, t]));
	const shown = (type: string, inverse: boolean) => {
		const t = names.get(type);
		return t ? calledFrom(t, inverse) : type;
	};
	const out: SeenRelation[] = (data.tasks.find((t) => t.id === id)?.relations ?? []).map((r) => ({
		holder: id,
		task: r.task,
		type: r.type,
		label: shown(r.type, false),
		inverse: false,
	}));
	for (const t of data.tasks)
		for (const r of t.relations)
			if (r.task === id) out.push({ holder: t.id, task: t.id, type: r.type, label: shown(r.type, true), inverse: true });
	return out;
}

export const findRelationType = (data: Data, id: string) =>
	data.relationTypes.find((t) => t.id === id) ?? fail(`Relation type ${id} no longer exists.`);

/**
 * The tasks `id` is related to under `type`: those it holds the relation to, or with `inverse`
 * those holding it to `id`. A type that reads the same both ways counts both.
 */
export function partnersOf(data: Data, type: RelationType, id: number, inverse: boolean): number[] {
	const both = readsBothWays(type);
	const out: number[] = [];
	if (!inverse || both) for (const r of taskById(data, id)?.relations ?? []) if (r.type === type.id) out.push(r.task);
	if (inverse || both) for (const t of data.tasks) for (const r of t.relations) if (r.type === type.id && r.task === id) out.push(t.id);
	return out;
}

/** A relation type as the person edits it: both names, what each task calls the other, when to use it and the limits. */
export type RelationTypeInput = {
	id?: string;
	name: string;
	inverse: string;
	called?: string;
	inverseCalled?: string;
	use?: string;
	one?: boolean;
	inverseOne?: boolean;
	/** It reads the same both ways: `inverse` and its settings are ignored. Also when `inverse` is empty. */
	both?: boolean;
};

/** A task over a tightened limit: the tasks it's related to that way, of which it keeps one (`keep`'s choice by `key`). */
export type RelationConflict = { key: string; task: number; inverse: boolean; partners: number[] };

/** The relation type an input saves as, checked; `id` is the input's (empty for a new one). */
function relationTypeOf(input: RelationTypeInput): RelationType {
	const name = input.name.trim() || fail("A relation type needs a name.");
	const both = !!input.both || !input.inverse.trim() || input.inverse.trim() === name;
	const builtIn = BUILT_IN_RELATIONS.find((t) => t.id === input.id);
	if (builtIn && both) fail(`${builtIn.name} is built in: it reads differently from each task.`);
	const text = (v?: string) => v?.trim() || undefined;
	const out: RelationType = { id: input.id ?? "", name, inverse: both ? name : input.inverse.trim() };
	const extra: Partial<RelationType> = {
		called: text(input.called),
		inverseCalled: both ? undefined : text(input.inverseCalled),
		use: text(input.use),
		// Built-in types keep their limits: Parent's one is what makes a tree.
		one: (builtIn ? builtIn.one : input.one) || undefined,
		inverseOne: (builtIn ? builtIn.inverseOne : !both && input.inverseOne) || undefined,
	};
	for (const [k, v] of Object.entries(extra)) if (v !== undefined) (out as Record<string, unknown>)[k] = v;
	return out;
}

/** The tasks a relation type's input would put over its limits, as relations stand: each keeps one when saved. */
export function relationConflicts(data: Data, input: RelationTypeInput): RelationConflict[] {
	if (!input.id || !data.relationTypes.some((t) => t.id === input.id)) return [];
	let type: RelationType;
	try {
		type = relationTypeOf(input);
	} catch {
		return [];
	}
	type.id = input.id;
	const out: RelationConflict[] = [];
	for (const inverse of readsBothWays(type) ? [false] : [false, true]) {
		if (!takesOne(type, inverse)) continue;
		for (const t of data.tasks) {
			const partners = partnersOf(data, type, t.id, inverse);
			if (partners.length > 1) out.push({ key: `${inverse ? "in" : "out"}-${t.id}`, task: t.id, inverse, partners });
		}
	}
	return out;
}

/**
 * Adds a relation type or saves one's changes. Tightening a limit removes the relations that
 * break it: each task over it keeps the one `keep` names by its conflict's key (else its first),
 * and loses the rest. Returns the type and how many relations went.
 */
export function saveRelationType(data: Data, input: RelationTypeInput, now: number, keep: Record<string, number> = {}): { type: RelationType; removed: number } {
	const next = relationTypeOf(input);
	if (input.id) {
		const type = findRelationType(data, input.id);
		const conflicts = relationConflicts(data, input);
		const drop = (holder: number, target: number) => {
			const task = taskById(data, holder);
			if (!task || !task.relations.some((r) => r.type === type.id && r.task === target)) return 0;
			task.relations = task.relations.filter((r) => !(r.type === type.id && r.task === target));
			task.updated = now;
			const other = taskById(data, target);
			if (other) other.updated = now;
			return 1;
		};
		let removed = 0;
		for (const c of conflicts) {
			const kept = c.partners.includes(keep[c.key]!) ? keep[c.key]! : c.partners[0];
			for (const p of c.partners) {
				if (p === kept) continue;
				// Reading the same both ways, either task may hold it.
				removed += c.inverse ? drop(p, c.task) : drop(c.task, p) || (readsBothWays(type) ? drop(p, c.task) : 0);
			}
		}
		for (const k of ["called", "inverseCalled", "use", "one", "inverseOne"] as const) delete type[k];
		Object.assign(type, { ...next, id: type.id });
		return { type, removed };
	}
	const base = next.name.toLowerCase().replace(/[^a-z0-9]+(.)?/g, (_, c: string | undefined) => (c ?? "").toUpperCase()) || "relation";
	let id = base;
	for (let n = 2; data.relationTypes.some((t) => t.id === id); n++) id = `${base}${n}`;
	const type = { ...next, id };
	data.relationTypes.push(type);
	return { type, removed: 0 };
}

/** When to use each relation type a new data file starts with. */
const USES: Record<string, string> = {
	parent: "Use when this task is one step of a bigger task.",
	relatedTo: "Use when the tasks are connected but neither depends on the other.",
	supersedes: "Use when this task replaces the other one, which no longer needs doing.",
	blocks: "Use when the other task can't start until this one is done.",
};

/**
 * Relation types the plugin itself relies on, by id: Child of (id `parent`) makes subtasks, Needs
 * (id `blocks`) marks a task unread once everything it needs is settled. They can be renamed but
 * never deleted, and their limits are fixed; a data file without one gets it back on load (`parseData`).
 */
export const BUILT_IN_RELATIONS: readonly (RelationType & { role: string })[] = [
	{ id: "parent", name: "Child of", inverse: "Parent of", called: "Parent", inverseCalled: "Children", one: true, role: "Makes subtasks" },
	{ id: "blocks", name: "Needed for", inverse: "Needs", role: "A task comes back once everything it needs is settled" },
];
/** A built-in relation type as data stores it, under its own names. */
function builtInType(id: string): RelationType {
	const { role, ...type } = BUILT_IN_RELATIONS.find((t) => t.id === id)!;
	return { ...type };
}
export const isBuiltInRelation = (id: string) => BUILT_IN_RELATIONS.some((t) => t.id === id);

export function deleteRelationType(data: Data, id: string) {
	const type = findRelationType(data, id);
	if (isBuiltInRelation(id)) fail(`${type.name} is built in: rename it, but it can't be deleted.`);
	const used = data.tasks.filter((t) => t.relations.some((r) => r.type === id)).length;
	if (used) fail(`${used} task${used === 1 ? " uses" : "s use"} this relation type. Remove those relations first.`);
	data.relationTypes = data.relationTypes.filter((t) => t.id !== id);
}

/** A stored relation type's extras made sound: texts or nothing, limits true or nothing, the built-in limits fixed. */
function repairRelationType(t: RelationType) {
	const loose = t as Record<string, unknown>;
	for (const k of ["called", "inverseCalled", "use"] as const) if (typeof loose[k] !== "string" || !(loose[k] as string).trim()) delete t[k];
	for (const k of ["one", "inverseOne"] as const) if (loose[k] !== true) delete t[k];
	const builtIn = BUILT_IN_RELATIONS.find((b) => b.id === t.id);
	if (builtIn)
		for (const k of ["one", "inverseOne"] as const) {
			if (builtIn[k]) t[k] = true;
			else delete t[k];
		}
	if (readsBothWays(t)) {
		delete t.inverseCalled;
		delete t.inverseOne;
	}
}

// ── stalling ────────────────────────────────────────────────────────────

const whole = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN);
const minutesOk = (m: number, lo: number, hi: number) => Number.isInteger(m) && m >= lo && m <= hi;

/**
 * Changes stalling settings, one or several at a time, checking them together: a task stalls
 * after 2 minutes to 30 days, turns amber earlier (at least a minute), and is reminded every
 * minute to 30 days, or never (`remindEvery` null).
 */
export function setStall(data: Data, input: Partial<Record<keyof StallSettings, unknown>>): StallSettings {
	const next = { ...data.stall };
	for (const [key, raw] of Object.entries(input) as [keyof StallSettings, unknown][]) {
		if (key === "on" || key === "weekends") next[key] = raw === true;
		else if (key === "after" || key === "warnAfter") next[key] = whole(raw);
		else if (key === "remindEvery") next.remindEvery = raw === null || raw === "" ? null : whole(raw);
	}
	if (!minutesOk(next.after, 2, MAX_STALL_MINUTES)) fail("A task stalls after 2 minutes to 30 days.");
	if (!minutesOk(next.warnAfter, 1, MAX_STALL_MINUTES)) fail("Rows turn amber after at least a minute.");
	if (next.warnAfter >= next.after) fail("Rows turn amber before tasks stall: make amber earlier first, then stall sooner.");
	if (next.remindEvery !== null && !minutesOk(next.remindEvery, 1, MAX_STALL_MINUTES)) fail("Remind every minute to 30 days, or never.");
	data.stall = next;
	return next;
}

/**
 * Changes due-date reminder settings, one or several at a time: reminders start 1 hour to 30 days
 * before a task is due and repeat every minute to 30 days, or never (`remindEvery` null).
 */
export function setDueSoon(data: Data, input: Partial<Record<keyof DueSoonSettings, unknown>>): DueSoonSettings {
	const next = { ...data.dueSoon };
	for (const [key, raw] of Object.entries(input) as [keyof DueSoonSettings, unknown][]) {
		if (key === "on") next.on = raw === true;
		else if (key === "before") next.before = whole(raw);
		else if (key === "remindEvery") next.remindEvery = raw === null || raw === "" ? null : whole(raw);
	}
	if (!minutesOk(next.before, 60, MAX_STALL_MINUTES)) fail("Reminders start 1 hour to 30 days before a task is due.");
	if (next.remindEvery !== null && !minutesOk(next.remindEvery, 1, MAX_STALL_MINUTES)) fail("Remind every minute to 30 days, or never.");
	data.dueSoon = next;
	return next;
}

/** Due-date reminder settings as stored: each one missing or out of range falls back to its default. */
function repairDueSoon(value: unknown): DueSoonSettings {
	const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
	const d = DEFAULT_DUE_SOON;
	return {
		on: typeof v.on === "boolean" ? v.on : d.on,
		before: typeof v.before === "number" && minutesOk(v.before, 60, MAX_STALL_MINUTES) ? v.before : d.before,
		remindEvery: v.remindEvery === null ? null : typeof v.remindEvery === "number" && minutesOk(v.remindEvery, 1, MAX_STALL_MINUTES) ? v.remindEvery : d.remindEvery,
	};
}

/**
 * Stalling settings as stored: each one that's missing or out of range falls back to its
 * default, and amber that wouldn't come before the stall moves to two thirds of it.
 */
function repairStall(value: unknown): StallSettings {
	const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
	const d = DEFAULT_STALL;
	const after = typeof v.after === "number" && minutesOk(v.after, 2, MAX_STALL_MINUTES) ? v.after : d.after;
	const warn = typeof v.warnAfter === "number" && minutesOk(v.warnAfter, 1, after - 1) ? v.warnAfter : d.warnAfter < after ? d.warnAfter : Math.max(1, Math.floor((after * 2) / 3));
	const remind = v.remindEvery === null ? null : typeof v.remindEvery === "number" && minutesOk(v.remindEvery, 1, MAX_STALL_MINUTES) ? v.remindEvery : d.remindEvery;
	return { on: typeof v.on === "boolean" ? v.on : d.on, after, warnAfter: warn, remindEvery: remind, weekends: typeof v.weekends === "boolean" ? v.weekends : d.weekends };
}

/** The start of real work on a task as far as its history tells: its last session or update. */
export function lastWork(task: Pick<Task, "sessions" | "updates">): number | undefined {
	const times = [...task.sessions.map((s) => s.start), ...task.updates.flatMap((u) => [u.added, u.updated])];
	return times.length ? Math.max(...times) : undefined;
}

// ── loading ─────────────────────────────────────────────────────────────

/** A stored series as written: a valid rule, dates and numbers. */
function validSeries(v: Series): boolean {
	return (
		!!v &&
		typeof v === "object" &&
		Number.isInteger(v.id) &&
		(v.from === "immediate" ? v.rule === undefined && !v.due && v.lead === 0 && v.next === undefined && (v.ended === undefined || isLocalDate(v.ended, false)) : (v.from === "schedule" || v.from === "settled") && isRecurrence(v.rule) && v.ended === undefined) &&
		(v.moved === undefined || (Array.isArray(v.moved) && v.moved.every((m) => Number.isInteger(m)))) &&
		typeof v.due === "boolean" &&
		Number.isInteger(v.lead) &&
		v.lead >= 0 &&
		isLocalDate(v.anchor, true) &&
		(v.next === undefined || isLocalDate(v.next, true)) &&
		Number.isInteger(v.last) &&
		v.last >= 1
	);
}

/**
 * The series and their occurrences hold together: every occurrence names a series that exists,
 * with a number it gave out, no two the same; series left without an occurrence are dropped.
 */
function checkSeries(d: Data) {
	if (!Array.isArray(d.series) || !Number.isInteger(d.nextSeriesId) || d.series.some((s) => !validSeries(s) || s.id >= d.nextSeriesId)) fail("The data file is damaged.");
	if (new Set(d.series.map((s) => s.id)).size !== d.series.length) fail("The data file is damaged.");
	const numbers = new Set<string>();
	for (const t of d.tasks) {
		const o = t.series;
		if (o === undefined) continue;
		const s = d.series.find((x) => x.id === o?.id);
		if (!s || !Number.isInteger(o.n) || o.n < 1 || o.n > s.last || !isLocalDate(o.date, true) || numbers.has(`${o.id}:${o.n}`)) fail("The data file is damaged.");
		numbers.add(`${o.id}:${o.n}`);
	}
	d.series = d.series.filter((s) => d.tasks.some((t) => t.series?.id === s.id));
	// Moving open subtasks on needs settling to count from.
	for (const s of d.series) if (s.subtasks !== undefined && s.subtasks !== "none" && s.subtasks !== "open") delete s.subtasks;
}

/** Checks a parsed data file's shape, so a damaged file fails loudly instead of half-loading. */
export function parseData(value: unknown): Data {
	const d = value as Data;
	if (!d || typeof d !== "object" || d.schema !== SCHEMA) fail(`Unsupported data schema ${String((d as Data | undefined)?.schema)}.`);
	if (!Array.isArray(d.tasks) || !Array.isArray(d.labels) || !Array.isArray(d.relationTypes)) fail("The data file is damaged.");
	if (!Number.isInteger(d.nextTaskId) || !Number.isInteger(d.nextLabelId) || !Number.isInteger(d.nextUpdateId)) fail("The data file is damaged.");
	if (d.tasks.some((t) => !Array.isArray(t?.updates))) fail("The data file is damaged.");
	if (d.tasks.some((t) => t.watch !== undefined && (typeof t.watch?.since !== "number" || !Number.isInteger(t.watch.checks)))) fail("The data file is damaged.");
	checkSeries(d);
	if (!d.order || !Array.isArray(d.order.inbox) || !Array.isArray(d.order.todo) || !Array.isArray(d.order.working)) fail("The data file is damaged.");
	if (d.labels.some((l) => !Array.isArray(l?.values) || l.values.some((v) => typeof v?.text !== "string" || !isHue(v.color)))) fail("The data file is damaged.");
	// Which new tasks a label doesn't copy into: repaired, not refused (absent copies into both).
	for (const l of d.labels) {
		if (l.noCopy === undefined) continue;
		const kept = LABEL_COPIES.filter((k) => Array.isArray(l.noCopy) && l.noCopy.includes(k));
		if (kept.length) l.noCopy = kept;
		else delete l.noCopy;
	}
	if (!Array.isArray(d.filters) || !SUBTASK_MODES.includes(d.subtasks)) fail("The data file is damaged.");
	// The filter row follows the labels (it's repaired, not refused), as do stalling settings.
	d.filters = normalizeFilters(d);
	d.stall = repairStall(d.stall);
	d.dueSoon = repairDueSoon(d.dueSoon);
	for (const t of d.tasks) {
		// What it's about: repaired, not refused (a damaged entry goes). A subject kept as a
		// `happening` (World before subjects 1.6) is an `event`, saved so with the next change.
		if (t.about !== undefined) {
			const kept = Array.isArray(t.about) ? t.about.filter(validAbout).slice(0, MAX_ABOUT).map((a) => (a.type === OLD_EVENT_TYPE ? { ...a, type: EVENT_TYPE } : a)) : [];
			// A link's policy and memory: a damaged one goes (the link stays), memory only with a policy.
			for (const a of kept) {
				if (a.policy !== undefined && linkPolicyProblem(a.policy)) delete a.policy;
				if (a.memory !== undefined && (!a.policy || linkMemoryProblem(a.memory))) delete a.memory;
			}
			if (kept.length) t.about = kept;
			else delete t.about;
		}
		if (t.outcome !== undefined && (t.state !== "settled" || !SETTLED_OUTCOMES.includes(t.outcome))) delete t.outcome;
		if (t.warnBefore !== undefined && !minutesOk(t.warnBefore, 60, MAX_STALL_MINUTES)) delete t.warnBefore;
		if (t.dueSince !== undefined && typeof t.dueSince !== "number") delete t.dueSince;
		// Who wrote an update: repaired, not refused (a damaged one says nobody).
		for (const u of t.updates) if (u.by !== undefined && !(typeof u.by === "string" && u.by.trim())) delete u.by;
	}
	// Built-in relation types deleted before they were locked come back, under their own names.
	for (const t of BUILT_IN_RELATIONS) if (!d.relationTypes.some((x) => x.id === t.id)) d.relationTypes.push(builtInType(t.id));
	for (const t of d.relationTypes) repairRelationType(t);
	return d;
}

/**
 * Schema 1 → 2: tasks get a lifecycle. Tasks whose Status was Done become settled (Settled now
 * means done); everything else waits in the Inbox in ID order, nothing pinned or unread.
 */
export function upgrade1to2(old: any): any {
	if (!old || old.schema !== 1 || !Array.isArray(old.tasks)) fail("Expected schema 1 data.");
	const status = (old.labels as Label[]).find((l) => l.name.toLowerCase() === "status");
	const tasks: Omit<Task, "updates">[] = (old.tasks as Task[]).map((t) => {
		const value = status ? t.labels[status.id] : undefined;
		const done = typeof value === "string" && value.toLowerCase() === "done";
		return { ...t, state: done ? "settled" : "inbox", ...(done && { settledAt: t.updated }), pinned: false, archived: false, unread: false, sessions: [] };
	});
	return {
		...old,
		schema: 2,
		tasks,
		order: { pinned: [], inbox: tasks.filter((t) => t.state === "inbox").map((t) => t.id), working: [] },
	};
}

/** Schema 2 → 3: tasks get progress notes (updates), none yet. */
export function upgrade2to3(old: any): any {
	if (!old || old.schema !== 2 || !Array.isArray(old.tasks)) fail("Expected schema 2 data.");
	return { ...old, schema: 3, nextUpdateId: 1, tasks: old.tasks.map((t: Task) => ({ ...t, updates: [] })) };
}

/**
 * Schema 3 → 4: tasks can be watched (state `watching`, `watch`; no task is yet), and pinning
 * is gone. Pins become a yes/no label "Pinned" (made only when some task was pinned, or reused
 * when a yes/no label of that name exists), so nothing is lost and it can be filtered by.
 */
export function upgrade3to4(old: any): any {
	if (!old || old.schema !== 3 || !Array.isArray(old.tasks)) fail("Expected schema 3 data.");
	const { pinned: _order, ...order } = old.order ?? {};
	let labels: Label[] = old.labels;
	let nextLabelId: number = old.nextLabelId;
	let label: Label | undefined;
	if (old.tasks.some((t: any) => t.pinned)) {
		const named = (name: string) => labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
		label = named("Pinned")?.type === "bool" ? named("Pinned") : undefined;
		if (!label) {
			let name = "Pinned";
			for (let n = 2; named(name); n++) name = `Pinned ${n}`;
			label = { id: nextLabelId++, name, type: "bool", color: "amber", values: [], freeform: false };
			labels = [...labels, label];
		}
	}
	const tasks = old.tasks.map(({ pinned, ...t }: any) => (pinned && label ? { ...t, labels: { ...t.labels, [label.id]: true } } : t));
	return { ...old, schema: 4, nextLabelId, labels, tasks, order: { inbox: order.inbox ?? [], working: order.working ?? [] } };
}

/**
 * Schema 4 → 5: a text label's values become one list with a color each. Listed values get
 * colors the label uses least, in list order; values tasks typed into a free-text label join its
 * list after them (A–Z). Labels keep showing one color until the person chooses otherwise.
 */
export function upgrade4to5(old: any, random?: () => number): Omit<Data, "schema" | "filters"> & { schema: 5 } {
	if (!old || old.schema !== 4 || !Array.isArray(old.tasks) || !Array.isArray(old.labels)) fail("Expected schema 4 data.");
	const labels: Label[] = old.labels.map((l: any) => {
		const values: LabelValue[] = [];
		const add = (text: string, color?: unknown) => !values.some((v) => v.text === text) && values.push({ text, color: isHue(color) ? color : nextValueColor(values, random) });
		if (l.type === "string") {
			for (const v of l.values ?? []) {
				// Retry-safe: values already in the new shape keep their colors.
				const text = typeof v === "string" ? v.trim() : typeof v?.text === "string" ? v.text.trim() : "";
				if (text) add(text, v?.color);
			}
			const typed = old.tasks.map((t: any) => t.labels?.[l.id]).filter((v: unknown): v is string => typeof v === "string" && v !== "");
			for (const v of [...new Set<string>(typed)].sort((a, b) => a.localeCompare(b))) add(v);
		}
		return { ...l, values };
	});
	return { ...old, schema: 5, labels };
}

/**
 * Schema 5 → 6: the Tasks toolbar's filter row is saved (Status grouping and showing Ongoing,
 * as the list looked; Due and each label after it), and archived tasks remember when they were
 * archived (taken as their last change), so the Archived group can show newest first.
 */
export function upgrade5to6(old: any): Omit<Data, "schema" | "subtasks"> & { schema: 6 } {
	if (!old || old.schema !== 5 || !Array.isArray(old.tasks) || !Array.isArray(old.labels)) fail("Expected schema 5 data.");
	const tasks = old.tasks.map((t: any) => (t.archived && t.archivedAt === undefined ? { ...t, archivedAt: t.updated } : t));
	return { ...old, schema: 6, tasks, filters: normalizeFilters({ labels: old.labels, filters: old.filters }) };
}

/** Schema 6 → 7: how subtasks show is saved; it starts Off, as the list looked. */
export function upgrade6to7(old: any): Omit<Data, "schema" | "stall"> & { schema: 7 } {
	if (!old || old.schema !== 6 || !Array.isArray(old.tasks)) fail("Expected schema 6 data.");
	return { ...old, schema: 7, subtasks: SUBTASK_MODES.includes(old.subtasks) ? old.subtasks : "off" };
}

/**
 * Schema 7 → 8: tasks you're working on can stall. Stalling starts on with its defaults; each
 * task in Working on was last touched at its latest work session or update, so one untouched for
 * long stalls at the next reminder time. A Workflow filter showing Working on shows Stalled too.
 */
export function upgrade7to8(old: any): Omit<Data, "schema" | "dueSoon"> & { schema: 8 } {
	if (!old || old.schema !== 7 || !Array.isArray(old.tasks)) fail("Expected schema 7 data.");
	const tasks = old.tasks.map((t: Task) => {
		if (t.state !== "working" || t.touched !== undefined) return t;
		const at = lastWork(t);
		return at === undefined ? t : { ...t, touched: at };
	});
	const filters = Array.isArray(old.filters)
		? old.filters.map((f: FilterSetting) => {
				if (f?.id !== "status" || !Array.isArray(f.selected) || !f.selected.includes("working") || f.selected.includes("stalled")) return f;
				const selected = [...f.selected];
				selected.splice(selected.indexOf("working") + 1, 0, "stalled");
				return { ...f, selected };
			})
		: old.filters;
	return { ...old, schema: 8, tasks, filters, stall: repairStall(old.stall) };
}

/**
 * Schema 8 → 9: To do joins the states, between the Inbox and Working on. Nothing moves: To do's
 * order starts empty. Every task outside the Inbox counts as accepted (you took it on), so a
 * schedule ending or reopening brings it to To do; Inbox tasks wait for you to review them. A
 * stored Workflow selection showing the Inbox or Working on shows To do too. Due-date reminders
 * start with their defaults.
 */
export function upgrade8to9(old: any): Omit<Data, "schema"> & { schema: 9 } {
	if (!old || old.schema !== 8 || !Array.isArray(old.tasks)) fail("Expected schema 8 data.");
	const tasks = old.tasks.map((t: Task) => (t.state === "inbox" || (t.state as string) === "todo" ? t : { ...t, accepted: true as const }));
	const filters = Array.isArray(old.filters)
		? old.filters.map((f: FilterSetting) => {
				const workflow = f?.id === "workflow-state" || f?.id === "status";
				if (!workflow || !Array.isArray(f.selected) || f.selected.includes("todo") || !(f.selected.includes("inbox") || f.selected.includes("working"))) return f;
				const selected = [...f.selected];
				const at = selected.indexOf("inbox");
				selected.splice(at < 0 ? selected.indexOf("working") : at + 1, 0, "todo");
				return { ...f, selected };
			})
		: old.filters;
	return { ...old, schema: 9, tasks, filters, order: { inbox: old.order?.inbox ?? [], todo: old.order?.todo ?? [], working: old.order?.working ?? [] }, dueSoon: repairDueSoon(old.dueSoon) };
}

/**
 * Schema 9 → 10: tasks can repeat (`repeat`; none does yet), and the built-in relation Previous /
 * Next chains a series' copies. Made when missing; a type of that id already there is kept.
 */
export function upgrade9to10(old: any): any {
	if (!old || old.schema !== 9 || !Array.isArray(old.tasks) || !Array.isArray(old.relationTypes)) fail("Expected schema 9 data.");
	const relationTypes = old.relationTypes.some((t: RelationType) => t.id === "previous") ? old.relationTypes : [...old.relationTypes, { id: "previous", name: "Previous", inverse: "Next" }];
	return { ...old, schema: 10, relationTypes };
}

/**
 * The key a local date compares by: a date alone is its day's start.
 */
const dateKey = (date: string) => (date.length > 10 ? date : `${date}T00:00`);

/** A local date (`YYYY-MM-DD`, maybe with a time) moved by whole days, keeping its time. */
export function shiftDate(date: string, days: number): string {
	const [y, m, d] = date.slice(0, 10).split("-").map(Number);
	const t = new Date(Date.UTC(y!, m! - 1, d! + days));
	const p = (n: number) => String(n).padStart(2, "0");
	return `${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())}${date.slice(10)}`;
}

/**
 * A rule's first date counted from `anchor` (whose time every date keeps) after `after`, and on or
 * after `notBefore` (a local day) when given, within the rule's end: `until`, or `count`
 * occurrences by number (`last` already given out). None when the rule has no dates left.
 */
export function ruleDateAfter(rule: Recurrence, anchor: string, last: number, after: string, notBefore?: string): string | undefined {
	const { count, ...open } = rule;
	if (count !== undefined && last >= count) return undefined;
	const floor = notBefore ? `${shiftDate(notBefore.slice(0, 10), -1)}T23:59` : undefined;
	const from = floor && dateKey(floor) > dateKey(after) ? floor : after;
	return occurrences(open, anchor, { after: from, limit: 1 })[0];
}

/**
 * Schema 10 → 11: a repeating task's rule moves to a series of its own (`series`), which every
 * copy names with its number and date; the Previous / Next relations that chained the copies go
 * (the type too, unless other relations use it). A series whose newest copy had no next copy
 * left, or none to come, ends after its newest copy (`until`), so its rule can be changed again.
 */
export function upgrade10to11(old: any): any {
	if (!old || old.schema !== 10 || !Array.isArray(old.tasks) || !Array.isArray(old.relationTypes)) fail("Expected schema 10 data.");
	type OldRepeat = { rule: Recurrence; from: Series["from"]; due: boolean; lead: number; anchor: string; date: string; series: number; n: number; next?: number; ended?: true };
	const tasks: any[] = old.tasks.map((t: any) => ({ ...t, relations: [...(t.relations ?? [])] }));
	const groups = new Map<number, any[]>();
	for (const t of tasks) if (t.repeat) groups.set(t.repeat.series, [...(groups.get(t.repeat.series) ?? []), t]);
	const series: Series[] = [];
	let nextSeriesId = 1;
	const members = new Map<number, number>();
	for (const copies of groups.values()) {
		copies.sort((a, b) => a.repeat.n - b.repeat.n || a.id - b.id);
		const newest = copies[copies.length - 1];
		const r: OldRepeat = newest.repeat;
		const id = nextSeriesId++;
		let n = 0;
		for (const t of copies) {
			n = Math.max(n + 1, t.repeat.n);
			members.set(t.id, id);
			t.series = { id, n, date: t.repeat.date };
		}
		const broken = r.next !== undefined || r.ended;
		const rule: Recurrence = broken ? { ...r.rule, until: r.date.slice(0, 10) } : r.rule;
		if (broken && rule.count !== undefined) delete rule.count;
		const s: Series = { id, rule, from: r.from, due: r.due, lead: r.lead, anchor: r.anchor, last: n };
		if (!broken && r.from === "schedule") {
			const next = ruleDateAfter(rule, s.anchor, s.last, r.date);
			if (next) s.next = next;
		}
		series.push(s);
	}
	for (const t of tasks) {
		delete t.repeat;
		const mine = members.get(t.id);
		t.relations = t.relations.filter((r: Relation) => !(r.type === "previous" && mine !== undefined && members.get(r.task) === mine));
	}
	const stillUsed = tasks.some((t) => t.relations.some((r: Relation) => r.type === "previous"));
	const relationTypes = stillUsed ? old.relationTypes : old.relationTypes.filter((t: RelationType) => t.id !== "previous");
	return { ...old, schema: 11, tasks, relationTypes, series, nextSeriesId };
}

/**
 * Schema 11 → 12: the built-in `blocks` relation reads Needs / Needed for, which stays true once
 * what's needed is settled. Only a type still named the old defaults (Blocks / Blocked by) is
 * renamed; one renamed by hand keeps its names.
 */
export function upgrade11to12(old: any): any {
	if (!old || old.schema !== 11 || !Array.isArray(old.relationTypes)) fail("Expected schema 11 data.");
	const relationTypes = old.relationTypes.map((t: RelationType) => (t.id === "blocks" && t.name === "Blocks" && t.inverse === "Blocked by" ? { ...t, name: "Needed for", inverse: "Needs" } : t));
	return { ...old, schema: 12, relationTypes };
}

/** Whether schema 12 data still has the built-in parent type under its old default names. */
export const oldParentNames = (old: any) => Array.isArray(old?.relationTypes) && old.relationTypes.some((t: RelationType) => t.id === "parent" && t.name === "Parent" && t.inverse === "Child");

/**
 * Schema 12 → 13: relation types read from the task holding them, say what each task calls the
 * other, when to use them and how many each task takes. The built-in parent type, under its old
 * default names (Parent / Child), becomes Child of / Parent of, its tasks still called Parent and
 * Children; renamed by hand it keeps its names (a Child side still reads Children). It takes one
 * Parent, as before; every other type stays unlimited.
 */
export function upgrade12to13(old: any): Omit<Data, "schema"> & { schema: 13 } {
	if (!old || old.schema !== 12 || !Array.isArray(old.relationTypes)) fail("Expected schema 12 data.");
	const relationTypes = old.relationTypes.map((t: RelationType): RelationType => {
		if (t.id !== "parent") return t;
		if (t.name === "Parent" && t.inverse === "Child") return { ...t, name: "Child of", inverse: "Parent of", called: "Parent", inverseCalled: "Children", one: true };
		return { ...t, ...(t.inverse === "Child" && { inverseCalled: "Children" }), one: true };
	});
	return { ...old, schema: 13 as const, relationTypes };
}

/**
 * Schema 13 → 14: a series can repeat as soon as its newest occurrence is settled, without a
 * rule, and move open subtasks on. Nothing stored changes: older OnTrack refuses such a series, so
 * the schema says which can read it.
 */
export function upgrade13to14(old: any): Data {
	if (!old || old.schema !== 13) fail("Expected schema 13 data.");
	return { ...old, schema: 14 as const } as unknown as Data;
}

/**
 * Schema 14 → 15: a task can say what it's about (`about`, subjects of the `subjects` service).
 * Nothing stored changes: older OnTrack would drop what tasks are about, so the schema says which
 * can keep it.
 */
export function upgrade14to15(old: any): Data {
	if (!old || old.schema !== 14) fail("Expected schema 14 data.");
	return { ...old, schema: 15 as const } as unknown as Data;
}

/**
 * Schema 15 → 16: updates say who wrote them (`by`), and work sessions name who worked them.
 * Nothing stored changes: older OnTrack would drop who wrote an update, so the schema says which
 * can keep it. Earlier updates say nobody, and earlier sessions stay the person's.
 */
export function upgrade15to16(old: any): Data {
	if (!old || old.schema !== 15) fail("Expected schema 15 data.");
	return { ...old, schema: 16 as const } as unknown as Data;
}

/**
 * Schema 16 → 17: a task's World connection can hold a link policy and its memory (`About.policy`,
 * `About.memory`), and a settled task how it ended (`Task.outcome`). Nothing stored changes: older
 * OnTrack would drop a link's policy when the connection is edited, so the schema says which can keep it.
 */
export function upgrade16to17(old: any): Data {
	if (!old || old.schema !== 16) fail("Expected schema 16 data.");
	return { ...old, schema: SCHEMA };
}
