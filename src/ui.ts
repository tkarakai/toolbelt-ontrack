// Builds OnTrack's surfaces from the data and the plugin's view state. Pure: given the same
// state and clock it returns the same trees, which the tests rely on.
import { asset, describeRecurrence, lazyPane, typed, HUES, LINE_LIMITS, search, type Line, type LineAction, type Recurrence, type Segment, type TagCatalog, type TagValueDetail, type Action, type Cell, type Dialog as DialogNode, type Facts, type Filter, type Hue, type Node, type OptionItem, type Row, type Section, type Tag, type TagKey, type TagValue, type TextStyle, type TextValue, type LinkPolicy } from "@toolbelt/sdk";
import { appearsAt, deleteNeeds, endsWithArchive, autoWarnWindow, warnsAt, freesItsDate, goesBack, itsTime, localStamp, newestOf, occurrencesOf, seriesOf, upcoming, cadenceLabel, defaultCheck, dueWarning, duration, homeOf, inSection, nextOnSchedule, refusal, remindsAt, snoozeChoices, span, stallsAt, stallWarning, STATES, timeBy, timeSpent, TRANSITIONS, untouched, WEEKLY, workingSince, type SectionId } from "./lifecycle";
import { DUE, DUE_BUCKETS, PROGRESSING_STATES, dropTarget, labelFilterId, stateOf, filterValues, forest, groupedLevels, groupTasks, placement, statusOf, type TreeNode, levelsOf, MAX_LEVELS, NO_VALUE, ONGOING, passes, STATUS, STATUS_LABELS, valueOf, type FilterSetting, filterRow, type RowView, type GroupLook, type Looks, type StatusValue } from "./display";
import { dayOf, yearOf, fullDate, monthDay, monthYear, stampText, timeOf, timeOfDay, weekdayDate, weekdayDateNear } from "./formats";
import type { Meaning } from "./meaning";
import { facetsLine, facetsText, hasStatus, normalPolicy, OUTCOME_LABELS, policyWords, PRESET_CHOICES, presetChoices, presetOf, STATUS_WORDS } from "./links";
import { linkSource, NO_CHOICE, seenOf, choosesSubjects, NEW_STATES, subjectsOpen, labelFilterOptions, leadChoices, leadsReadAs, recordable, REPEAT_AT_ONCE, REPEAT_CHOICES, showsAbout, subjectCatalogs, subjectKeys, subjectTags, SUBTASK_OPTIONS, taskFacts, ui, waitingOn, type DrawerFacts, type Offers, type RowExtras } from "./declared";
export { type Offers } from "./declared";
import { allUnder, arrange, WAITING_LAYERS, waitingIn, type Arranged } from "./waiting";
import { needsLineage, aboutKey, BUILT_IN_RELATIONS, shiftDate, ME, MAX_STALL_MINUTES, calledFrom, readsBothWays, relationConflicts, takesOne, type RelationType, type RelationTypeInput, childrenOf, colorOf, copiesInto, deletedWith, descendantsOf, forReading, dueAt, labelLosses, isBuiltInRelation, nextValueColor, parentOf, type SeenRelation, type SubtaskMode, relationsOf, shadeOf, taskById, toLocalInput, updatesOf, valueCounts, type Cadence, type Data, type Label, type LabelInput, type LabelType, type Series, type Task, type TaskInput, type Update, type Watch, keptLines, leftOutWhy, MAX_SUBTASKS_AT_ONCE, type SubtaskLine } from "./model";

export type Dialog =
	| { kind: "task"; id?: number; draft: TaskInput; start?: NewTaskStart; repeat?: RepeatDraft; error?: string }
	| { kind: "relate"; from: number; type: string; to: string; error?: string }
	| SnoozeDialog
	| WatchDialog
	| DeleteDialog
	| { kind: "label"; id?: number; draft: LabelDraft; error?: string }
	| { kind: "relationType"; id?: string; draft: RelationTypeDraft; keep: Record<string, number>; error?: string }
	| { kind: "updates"; id: number; draft: string; editing?: UpdateDraft; resume?: boolean; error?: string }
	| LinkDialog
	| SubtasksDialog;

/** A World connection's link policy as its dialog holds it until Save: task `id`'s link to subject `key` (`aboutKey`). */
/**
 * A link's policy being edited: `saved` as it was when the dialog opened, `custom` once the person
 * chose Custom, so its details show whatever they match.
 */
export type LinkDialog = { kind: "link"; id: number; key: string; draft: LinkPolicy; saved?: LinkPolicy; custom?: true; error?: string };

/**
 * A pasted list's look before its lines become subtasks of task `id`: `lines` as read (at most
 * `MAX_SUBTASKS_AT_ONCE`; `more` counts the ones past that, left off), and `out`, the indexes
 * left out (some start so: `leftOutWhy`).
 */
export type SubtasksDialog = { kind: "subtasks"; id: number; lines: SubtaskLine[]; out: number[]; more: number; error?: string };

/**
 * A relation type as its dialog holds it until Save: one sentence from each task ("This task →
 * Child of → one other task, called Parent"), when to use it, and whether it reads the same both
 * ways. `keep`, beside it in the dialog, is which relation each task over a tightened limit keeps.
 */
export type RelationTypeDraft = { name: string; inverse: string; called: string; inverseCalled: string; use: string; one: boolean; inverseOne: boolean; both: boolean };
export const relationTypeDraft = (t?: RelationType): RelationTypeDraft => ({
	name: t?.name ?? "",
	inverse: t && !readsBothWays(t) ? t.inverse : "",
	called: t?.called ?? "",
	inverseCalled: t?.inverseCalled ?? "",
	use: t?.use ?? "",
	one: !!t?.one,
	inverseOne: !!t?.inverseOne,
	both: !!t && readsBothWays(t),
});
export const relationTypeInput = (id: string | undefined, d: RelationTypeDraft): RelationTypeInput => ({ ...(id && { id }), ...d, inverse: d.both ? "" : d.inverse });

/**
 * What a new task starts with besides its fields: its workflow state and relations, as the
 * Related field holds them (key: a relation type's id, `~` before it for its inverse; value:
 * `#<id> <name>`). `from`: the task whose drawer started it (New task in its Related picker),
 * which stays selected after Save.
 */
/** Where a new task starts: its state, relations, the task it was started from, and what in World it's connected to (World connection's values). */
export type NewTaskStart = { state: Task["state"]; related: TagValue[]; from?: number; about?: TagValue[] };
export const newTaskStart = (): NewTaskStart => ({ state: "inbox", related: [] });

/**
 * New task from a group's + (`new-task-in`): the state and label values the group stands for,
 * read from its innermost section's id as a drop into it reads them (`dropTarget`). Progressing
 * means Working on; a state New task can't start in (Stalled, Archived) stays the Inbox, and a
 * label's No group and the due date buckets leave their field empty.
 */
export function groupStart(data: Pick<Data, "labels">, groups: readonly string[]): { start: NewTaskStart; labels: Task["labels"] } {
	const start = newTaskStart();
	const labels: Task["labels"] = {};
	const section = groups.at(-1);
	for (const [id, value] of section === undefined ? [] : dropTarget(section)) {
		if (id === STATUS) {
			const state = stateOf(value);
			if (state && NEW_STATES.some((s) => s.value === state)) start.state = state;
			continue;
		}
		const label = data.labels.find((l) => labelFilterId(l) === id);
		if (label && value !== NO_VALUE) labels[label.id] = label.type === "bool" ? true : value;
	}
	return { start, labels };
}

/**
 * A repeat as the New task and Edit dialogs hold it until Save: the rule (null: doesn't repeat,
 * or, with `from` `immediate`, as soon as it's settled), what it counts from, how early
 * occurrences appear, in minutes, and what becomes of the subtasks. A task's is its series'.
 */
export type RepeatDraft = { rule: Recurrence | null; from: Series["from"]; lead: number; subtasks: "copy" | "none" | "open" };
export function repeatDraft(data?: Data, task?: Task): RepeatDraft {
	const s = data && task ? seriesOf(data, task) : undefined;
	return s ? { rule: s.rule ?? null, from: s.from, lead: s.lead, subtasks: s.subtasks ?? "copy" } : { rule: null, from: "schedule", lead: 0, subtasks: "copy" };
}
/** Whether a draft repeats at all: a rule, or as soon as it's settled. */
export const draftRepeats = (r: RepeatDraft) => !!r.rule || r.from === "immediate";
/** The Repeats field's value for a draft: its rule, `immediate`, or null. */
export { REPEAT_AT_ONCE };
export const repeatValue = (r: RepeatDraft): Recurrence | typeof REPEAT_AT_ONCE | null => (r.from === "immediate" ? REPEAT_AT_ONCE : r.rule);
/**
 * A draft with the Repeats field's new value: a rule, null, or As soon as I settle it, which
 * starts moving open subtasks on when it didn't repeat before (a list).
 */
export function draftWithRepeat(r: RepeatDraft, value: unknown): RepeatDraft {
	if (value === REPEAT_AT_ONCE) return { ...r, rule: null, from: "immediate", lead: 0, subtasks: draftRepeats(r) ? r.subtasks : "open" };
	const from = r.from === "immediate" ? "schedule" : r.from;
	return { ...r, rule: (value || null) as Recurrence | null, from };
}

/** The Appears field's choices: the usual ones, and any other lead a series already has. */
const leadOptions = (data: Pick<Data, "series"> | undefined) => leadChoices(data, leadLabel).map((l) => ({ value: String(l.value), label: l.label }));
const leadLabel = (lead: number) => `${span(lead * 60_000)} before`;
leadsReadAs(leadLabel);

/**
 * What the declared repeat fields (form `task` in the drawer, `task-draft` in the dialogs) hold
 * and how they are drawn: the rule (the `recurrence` field, its preview counted from `anchor`),
 * and once there is one, what it counts from, for occurrences with due dates how early they
 * appear, and whether they copy the subtasks. On an occurrence they're its series' (`shared`),
 * the same on every one of them, which `description` says. Which of them show is the holder's
 * facts' (`repeatFacts`).
 */
export function repeatDrawn(r: RepeatDraft, anchor: string | undefined, data?: Pick<Data, "series">, shared?: string) {
	return {
		values: { repeat: repeatValue(r), repeatFrom: r.from === "immediate" ? "schedule" : r.from, repeatLead: String(r.lead), repeatSubtasks: r.subtasks },
		fields: {
			repeat: { ...(anchor && { anchor }), ...(shared && { description: shared }) },
			repeatFrom: {
				indent: true,
				description: "On schedule: every date gets its occurrence, even while earlier ones are open. After I settle the last one: one at a time; settling dates the next, a full period on (every 3 months: 3 months after; every other Friday: the Friday two weeks on).",
			},
			repeatLead: { indent: true, options: leadOptions(data) },
			repeatSubtasks: {
				indent: true,
				description: "Copy all subtasks fresh: every occurrence gets the newest one's subtasks, unsettled. No subtasks: each one starts without any. Move open subtasks only: when the next one is made, what's still open moves to it and what's settled stays (a shopping list).",
			},
		},
	};
}
/** The facts the repeat fields' rules read: there is a rule, and its occurrences have due dates. */
export const repeatFacts = (r: RepeatDraft, due: boolean) => {
	const scheduled = !!r.rule && r.from !== "immediate";
	return { repeats: draftRepeats(r), scheduled, appears: scheduled && due };
};

/**
 * Where a task's repeat preview counts from: its series' newest occurrence (a new pattern counts
 * from there), else its due date or start.
 */
function repeatAnchor(data: Data, task: Task): string | undefined {
	const s = seriesOf(data, task);
	if (s) return newestOf(data, s.id).series!.date;
	return task.due ?? (task.state === "snoozed" && task.snoozedUntil ? localStamp(task.snoozedUntil, true) : undefined);
}

/** What the Repeats field says on an occurrence: it's the series' rule, the same on all of them. */
function sharedNote(data: Data, task: Task): string | undefined {
	const s = seriesOf(data, task);
	if (!s) return undefined;
	const count = occurrencesOf(data, s.id).length;
	return count === 1 ? "The series' rule. Changes apply to occurrences still to come." : `The rule of all ${count} occurrences in this series. Changes apply to occurrences still to come.`;
}

/** A local date as a month and day: "Dec 18" ("18 Dec"). */
const shortDay = monthDay;
/** A local date (its time left out) as a typed value ToolBelt writes: "Dec 18" ("18 Dec"). */
const dayValue = (date: string) => typed.date(date.slice(0, 10), "day");
/** A local date (its time left out) with its year, as a typed value: "Dec 18, 2026" ("18 Dec 2026"). */
const dateValue = (date: string) => typed.date(date.slice(0, 10));

/** A local date (maybe with a time) as a day, for series lines: "Mon, Dec 15, 2026" (`short`: "Dec 15, 2026"), in the region's order. */
export function occurrenceDate(date: string, short = false): string {
	return short ? fullDate(date) : weekdayDate(date, true);
}

/** Whether a rule gives more than one date in each of its periods (the 1st and the 15th, every Monday of December). */
function severalPerPeriod(rule: Recurrence): boolean {
	const days = rule.byDay ?? [];
	const setPos = rule.bySetPos?.length ?? 0;
	const perMonth = setPos ? setPos > 1 : (rule.byMonthDay?.length ?? 0) > 1 || days.length > 1 || days.some((d) => d.nth === undefined);
	return rule.freq === "yearly" ? (rule.byMonth?.length ?? 0) > 1 || perMonth : rule.freq === "monthly" && perMonth;
}

/**
 * The period an occurrence stands for, from the date it was made for (which never changes) in
 * the words of its rule: "2026" yearly, "Dec 2026" monthly, "Dec 7" for weeks and days (with the
 * year when it isn't `now`'s). A rule with several dates a period says the next finer one; an
 * occurrence that would read like another of its series says its full date (and its number,
 * failing that).
 */
export function occurrencePeriod(data: Data, task: Task, now: number): string | undefined {
	const s = seriesOf(data, task);
	if (!s || !task.series) return undefined;
	// No schedule, so no period: its number, which never changes (you may shop twice a day).
	if (!s.rule) return `No. ${task.series.n}`;
	const rule = s.rule;
	const year = yearOf(now);
	const level = rule.freq === "yearly" ? 0 : rule.freq === "monthly" ? 1 : 2;
	const fine = Math.min(2, level + (severalPerPeriod(rule) ? 1 : 0));
	const label = (date: string) => {
		const y = Number(date.slice(0, 4));
		if (fine === 0) return String(y);
		if (fine === 1) return monthYear(date);
		return y === year ? shortDay(date) : occurrenceDate(date, true);
	};
	const mine = label(task.series.date);
	const alike = occurrencesOf(data, s.id).filter((t) => t.id !== task.id && label(t.series!.date) === mine);
	if (!alike.length) return mine;
	const full = occurrenceDate(task.series.date, true);
	return alike.some((t) => occurrenceDate(t.series!.date, true) === full) ? `${full} · No. ${task.series.n}` : full;
}

/**
 * An occurrence's period as a quiet pill right after its name (`suffix`), its rule and number in
 * the tooltip: `{ suffix }` to spread into a cell or list item, empty for a plain task.
 */
export function periodSuffix(data: Data, task: Task, now: number): { suffix?: Tag } {
	const text = occurrencePeriod(data, task, now);
	if (!text) return {};
	const s = seriesOf(data, task)!;
	const tooltip = s.rule ? `${describeRecurrence(s.rule)} · occurrence ${task.series!.n}` : `Repeats as soon as it's settled · started ${shortDay(task.series!.date)}`;
	return { suffix: { text, icon: "repeat", tooltip } };
}

/**
 * What comes next in a task's series, in a line: "Next: due Mon, Dec 22, 2026, appearing Dec 15
 * at 9:00 AM", "Next: dated from when you settle #14", "Ended: the rule has no dates left".
 */
export function seriesNext(data: Data, task: Task, now: number): string | undefined {
	const s = seriesOf(data, task);
	if (!s) return undefined;
	const u = upcoming(data, s, now);
	if ("next" in u) return `Next: ${s.due ? "due " : ""}${occurrenceDate(u.next)}${s.due && s.lead ? `, appearing ${stamp(appearsAt(s, u.next), now)}` : ""}`;
	const which = (t: Task) => (t.id === task.id ? "this one" : `#${t.id}`);
	if ("waiting" in u) return s.from === "immediate" ? `Next: as soon as you settle ${which(u.waiting)}` : `Next: dated from when you settle ${which(u.waiting)}`;
	if (s.ended) return `Stopped on ${occurrenceDate(s.ended)}: nothing more comes`;
	return s.rule?.until ? `Ended on ${occurrenceDate(s.rule.until)}: no occurrences after that` : "Ended: the rule has no dates left";
}

/** What the Due field says on an occurrence: a series of one starts there; otherwise it moves only this one. */
function dueNote(data: Data, task: Task): string | undefined {
	const s = seriesOf(data, task);
	if (!s) return undefined;
	return s.last === 1 ? "Where the series starts: the schedule follows it." : "Moves only this occurrence; the schedule stays.";
}

/**
 * The drawer's Warn field, under Due while reminders are on and the task has a date and isn't
 * done: how long before its due date its title and due date turn amber. Automatic (none) is
 * halfway from when it got its date, at least Settings' Start reminding; it says when that is.
 */
function warnDrawn(data: Data, task: Task, now: number) {
	if (!data.dueSoon.on || !task.due || task.archived || task.state === "settled") return {};
	const at = warnsAt(data, task)!;
	const auto = task.warnBefore === undefined;
	const midnight = toLocalInput(at).endsWith("T00:00");
	const when = at <= now ? (dueAt(task.due) <= now ? "Overdue" : "Amber now") : `Amber from ${midnight ? friendlyDue(toLocalInput(at).split("T")[0]!, now) : moment(at, now)}`;
	return {
		min: 60,
		max: MAX_STALL_MINUTES,
		none: `Automatic (${span(autoWarnWindow(data, task) * 60_000)} before)`,
		presets: [{ value: null }, ...DUE_SOON_PRESETS.map((value) => ({ value }))],
		description: auto ? `${when} · halfway from when it got its date, at least ${span(data.dueSoon.before * 60_000)}` : when,
	};
}

/** Whether a task can be settled with its series stopped: an open occurrence of a series with more to come. */
export function canSettleStop(data: Data, task: Task, now: number): boolean {
	const s = seriesOf(data, task);
	return !!s && task.state !== "settled" && !task.archived && !("ended" in upcoming(data, s, now));
}

/**
 * The Schedule dialog (`snooze`): when the task comes back (a local datetime) and where to, To do
 * or the Inbox (`then`).
 */
export type SnoozeDialog = { kind: "snooze"; id: number; until: string; then: "todo" | "inbox"; error?: string };

/** A task as the Related field names it. */
export const relatedValue = (task: Pick<Task, "id" | "name">) => `#${task.id} ${task.name}`;
/** The task a Related value names, if any. */
export const relatedId = (value: string | undefined) => {
	const m = /^#(\d+)\b/.exec(value ?? "");
	return m ? Number(m[1]) : undefined;
};

/** The id of the page's task catalog (`ui.rich-tag-picker`), which the Related keys name. */
export const TASK_CATALOG = "tasks";

/** How many settled and archived tasks, the most recent, the Related pickers offer. */
export const CATALOG_CLOSED = 1000;

/**
 * Every task as the Related pickers draw it (`ui.rich-tag-picker`), in table order, sent once on
 * the page while a picker is on it: its state icon, id and name, its due date (red when overdue,
 * amber as it nears), its state and labels on the second line, and its description for the
 * search. Settled and archived tasks, which pile up, go with their icon, id, name and state only,
 * the most recent `CATALOG_CLOSED` of them. The pickers group them: open tasks first, then
 * settled, then archived. With `search` (Find by meaning can say something, meaning.ts), the pickers
 * also ask OnTrack for the tasks close in meaning to what the person types (`ui.tag-search`,
 * `pickerMeaning`).
 */
export function taskCatalog(data: Data, now: number, search = false): TagCatalog {
	const closed = data.tasks.filter((t) => t.archived || t.state === "settled");
	const dropped = new Set(closed.length > CATALOG_CLOSED ? closed.sort((a, b) => closedAt(b) - closedAt(a) || b.id - a.id).slice(CATALOG_CLOSED).map((t) => t.id) : []);
	const details = Object.fromEntries(
		tableOrder(data).filter((t) => !dropped.has(t.id)).map((t) => {
			if (t.archived || t.state === "settled")
				return [relatedValue(t), { title: t.name, prefix: { text: `#${t.id}` }, icon: t.archived ? "archive" : STATE_ICONS[t.state], ...(!t.archived && { iconTone: "success" as const }), sub: stateLabel(data, t, now), group: t.archived ? "archived" : "settled" } satisfies TagValueDetail];
			const dueColor = dueTone(data, t, now);
			const tone = t.state === "working" ? ("info" as const) : t.state === "stalled" ? ("warning" as const) : undefined;
			const detail: TagValueDetail = {
				title: t.name,
				prefix: { text: `#${t.id}` },
				icon: STATE_ICONS[t.state],
				...(tone && { iconTone: tone }),
				...(t.due && { meta: friendlyDue(t.due, now), ...(dueColor && dueColor !== "muted" && { metaTone: dueColor }) }),
				sub: stateLabel(data, t, now),
				...(tags(data, t).length && { tags: tags(data, t) }),
				group: "open",
				...(t.desc.trim() && { search: t.desc.slice(0, 400) }),
			};
			return [relatedValue(t), detail];
		}),
	);
	return { details, groups: [{ id: "open", label: "Open" }, { id: "settled", label: "Settled" }, { id: "archived", label: "Archived" }], ...(search && { search: true }) };
}

/**
 * What a Related picker shows by meaning for what the person typed (`ui.tag-search`): the tasks its
 * meaning found, as the catalog names them, the closest first, at most `MEANING_SHOWN` (ToolBelt
 * leaves out those the words already found, and those the key can't take); or the line saying why
 * it can't find by meaning, as the Tasks screen's search says it. Null: nothing to add.
 */
export function pickerMeaning(data: Data, meaning: Meaning | undefined): { values: string[]; label: string; note?: string } | null {
	if (!meaning) return null;
	if ("hint" in meaning) return { values: [], label: MEANING_LABEL, note: meaning.hint };
	const values: string[] = [];
	for (const id of new Set(meaning.ids)) {
		const t = taskById(data, id);
		if (t) values.push(relatedValue(t));
		if (values.length >= MEANING_SHOWN) break;
	}
	return values.length ? { values, label: MEANING_LABEL } : null;
}

/** Why a Related key can't take a task it already holds, by key (the others say "Already related"). */
const ALREADY: Record<string, string> = { parent: "Already its parent", "~parent": "Already its subtask", "~blocks": "Already needed", blocks: "Already needs this" };

/** Tasks above or below `id` in the subtask tree. */
function lineage(data: Data, id: number, down: boolean): Set<number> {
	const out = new Set<number>();
	const step = (from: number) => {
		const next = down ? childrenOf(data, from).map((t) => t.id) : [parentOf(data, from)].filter((p): p is number => p !== undefined);
		for (const n of next) if (!out.has(n)) (out.add(n), step(n));
	};
	step(id);
	return out;
}

/**
 * What a Related key can't take for `task`, with why: what it already holds under that key, and,
 * for Parent, Child, Needs and Needed for, a task that would make a loop (one under it as its
 * parent, one above it as its subtask, one that needs it as its need).
 */
export function unavailableFor(data: Data, task: Task, key: string): Record<string, string> {
	// The catalog lists every task, this one too.
	const out: Record<string, string> = { [relatedValue(task)]: "This task" };
	const name = (id: number) => taskById(data, id);
	for (const e of relatedEntries(data, task.id)) if (e.value.key === key && e.value.value) out[e.value.value] = ALREADY[key] ?? "Already related";
	const loop = key === "parent" ? lineage(data, task.id, true) : key === "~parent" ? lineage(data, task.id, false) : key === "blocks" || key === "~blocks" ? needsLineage(data, task.id, key === "~blocks") : new Set<number>();
	for (const id of loop) {
		const t = name(id);
		if (t && out[relatedValue(t)] === undefined) out[relatedValue(t)] = key === "parent" ? "Under this task: would loop" : key === "~parent" ? "Above this task: would loop" : key === "blocks" ? "This task needs it: would loop" : "It needs this task: would loop";
	}
	// A task whose side of the relation takes one and has it: "Has its Parent".
	const type = data.relationTypes.find((t) => t.id === key.replace(/^~/, ""));
	const theirs = !key.startsWith("~");
	if (type && takesOne(type, theirs)) {
		const full = new Set<number>();
		for (const t of data.tasks)
			for (const r of t.relations)
				if (r.type === type.id) {
					if (!theirs || readsBothWays(type)) full.add(t.id);
					if (theirs || readsBothWays(type)) full.add(r.task);
				}
		for (const id of full) {
			const t = name(id);
			if (t && out[relatedValue(t)] === undefined) out[relatedValue(t)] = `Has its ${calledFrom(type, theirs)}`;
		}
	}
	return out;
}

/** How long apart two tasks were made, at most, to count as made together. */
const MADE_TOGETHER_MS = 10 * 60_000;

/**
 * The tasks worth suggesting for a Related key on `task`, best first, each with why: every open
 * task the key can take is scored on what points to it, and the best (at most five) scoring 3 or
 * more are suggested. Named in this task's description or an update (5); the same parent, for
 * Needs, Needed for and other types, or the current parent's parent, for Parent (3); due before
 * this task, for Needs, or after it, for Needed for (2); already having subtasks, for Parent, or
 * waiting in the Inbox with no parent, for Child (2); made within ten minutes of this task (2);
 * each shared label value (1). The reason is the strongest one or two.
 */
export function relationSuggestions(data: Data, task: Task, key: string, unavailable: Record<string, string>): { value: string; reason: string }[] {
	const text = task.desc.toLowerCase();
	const updates = task.updates.map((u) => u.text.toLowerCase());
	const parent = parentOf(data, task.id);
	const grand = parent === undefined ? undefined : parentOf(data, parent);
	const due = task.due ? dueAt(task.due) : undefined;
	const kids = (id: number) => childrenOf(data, id).length;
	const scored = tableOrder(data)
		.filter((t) => t.id !== task.id && !t.archived && t.state !== "settled" && unavailable[relatedValue(t)] === undefined)
		.map((t) => {
			const why: { score: number; text: string }[] = [];
			const mention = (s: string) => new RegExp(`#${t.id}\\b`).test(s) || (t.name.length >= 6 && s.includes(t.name.toLowerCase()));
			if (mention(text)) why.push({ score: 5, text: "Named in this description" });
			else if (updates.some(mention)) why.push({ score: 5, text: "Named in an update" });
			if (key === "parent") {
				if (grand !== undefined && t.id === grand) why.push({ score: 3, text: `Parent of #${parent}, its parent now` });
				if (kids(t.id)) why.push({ score: 2, text: `Has ${kids(t.id)} subtask${kids(t.id) === 1 ? "" : "s"}` });
			} else if (key === "~parent") {
				if (t.state === "inbox" && parentOf(data, t.id) === undefined) why.push({ score: 2, text: "In the Inbox, no parent" });
			} else if (parent !== undefined && parentOf(data, t.id) === parent) why.push({ score: 3, text: `Same parent, #${parent}` });
			if (due !== undefined && t.due) {
				if (key === "~blocks" && dueAt(t.due) < due) why.push({ score: 2, text: "Due before this" });
				if (key === "blocks" && dueAt(t.due) > due) why.push({ score: 2, text: "Due after this" });
			}
			if (Math.abs(t.created - task.created) <= MADE_TOGETHER_MS) why.push({ score: 2, text: t.created >= task.created ? "Added right after this one" : "Added right before this one" });
			for (const label of data.labels) {
				const v = task.labels[label.id];
				if (v !== undefined && t.labels[label.id] === v) why.push({ score: 1, text: `Shares ${v === true ? label.name : String(v)}` });
			}
			why.sort((a, b) => b.score - a.score);
			return { t, score: why.reduce((n, w) => n + w.score, 0), why };
		})
		.filter((x) => x.score >= 3);
	return scored
		.sort((a, b) => b.score - a.score)
		.slice(0, 5)
		.map(({ t, why }) => ({ value: relatedValue(t), reason: why.slice(0, 2).map((w) => w.text).join(" · ") }));
}

/**
 * Relation types as the Related field's keys, named as this task relates: each type, and its
 * inverse when it reads differently ("Parent of" for Child of). A side that takes one task (one
 * Parent) takes one value; the rest take several. Their
 * values are the page's task catalog's (`TASK_CATALOG`, `ui.catalog-values`): listing a
 * thousand tasks on each of seven keys would be most of what a screen can carry. With `task`
 * (the drawer's), each key also says what it suggests and what it can't take (itself among them).
 */
export function relatedKeys(data: Data, task?: Task): TagKey[] {
	const rich = (key: string): Pick<TagKey, "catalog" | "suggested" | "unavailable"> => {
		if (!task) return { catalog: TASK_CATALOG };
		const unavailable = unavailableFor(data, task, key);
		const suggested = relationSuggestions(data, task, key, unavailable);
		return { catalog: TASK_CATALOG, ...(suggested.length && { suggested }), ...(Object.keys(unavailable).length && { unavailable }) };
	};
	return data.relationTypes.flatMap((t): TagKey[] => [
		{ key: t.id, label: t.name, ...(!takesOne(t, false) && { multiple: true }), ...rich(t.id) },
		...(readsBothWays(t) ? [] : [{ key: `~${t.id}`, label: t.inverse, ...(!takesOne(t, true) && { multiple: true }), ...rich(`~${t.id}`) }]),
	]);
}

/**
 * The Related key that reads a relation from its other side: a task related under `key` to a new
 * one is, to the new task, under this key ("Needed for" ↔ "Needs", "Child of" ↔ "Parent of"; a type
 * that reads the same both ways keeps its key). Undefined for a key no relation type has.
 */
export function reverseRelatedKey(data: Data, key: string): string | undefined {
	const type = data.relationTypes.find((t) => t.id === key.replace(/^~/, ""));
	if (!type) return undefined;
	return key.startsWith("~") || type.inverse === type.name ? type.id : `~${type.id}`;
}

/**
 * A task's relations as the Related field shows them, each with the relation it stands for:
 * one it holds under its type's key, one held by the other task under the inverse's (`~type`;
 * the type's own when it reads the same both ways).
 */
export function relatedEntries(data: Data, id: number): { value: TagValue; relation: SeenRelation }[] {
	const types = new Map(data.relationTypes.map((t) => [t.id, t]));
	return relationsOf(data, id).flatMap((r) => {
		const other = taskById(data, r.task);
		if (!other) return [];
		const t = types.get(r.type);
		const key = r.inverse && t && t.inverse !== t.name ? `~${r.type}` : r.type;
		return [{ value: { key, value: relatedValue(other) }, relation: r }];
	});
}

/**
 * A label being edited. Each value has a key for the list editor: `v:` and its text when the
 * editor opened (kept in `from`, so a changed text is a rename), or `n:` and a number when added.
 */
export type LabelDraft = { name: string; type: LabelType; color: Hue; values: ValueDraft[]; freeform: boolean; valueColors: boolean; shades: string; copySubtasks: boolean; copySeries: boolean };
export type ValueDraft = { key: string; text: string; color: Hue; from?: string };

export function labelDraft(label?: Label): LabelDraft {
	if (!label) return { name: "", type: "string", color: "blue", values: [], freeform: false, valueColors: false, shades: "", copySubtasks: true, copySeries: true };
	return {
		name: label.name,
		type: label.type,
		color: label.color,
		values: label.values.map((v) => ({ key: `v:${v.text}`, text: v.text, color: v.color, from: v.text })),
		freeform: label.freeform,
		valueColors: !!label.valueColors,
		shades: label.shades ?? "",
		copySubtasks: copiesInto(label, "subtasks"),
		copySeries: copiesInto(label, "series"),
	};
}

/**
 * The values list editor's new state applied to the draft: known keys keep where they came
 * from. An item without a key (an agent sends the list as texts) is the draft's value with that
 * text, when no item claims it by key; otherwise it's new and gets a key, and a color when none
 * was given.
 */
export function applyValues(draft: LabelDraft, items: unknown, random?: () => number): void {
	if (!Array.isArray(items)) return;
	const known = new Map(draft.values.map((v) => [v.key, v]));
	const claimed = new Set((items as OptionItem[]).map((i) => i?.key).filter((k) => k !== undefined));
	const byText = new Map(draft.values.filter((v) => !claimed.has(v.key)).map((v) => [v.text, v]));
	let n = Math.max(0, ...draft.values.map((v) => (v.key.startsWith("n:") ? Number(v.key.slice(2)) : 0)));
	const values: ValueDraft[] = [];
	for (const item of items as OptionItem[]) {
		if (typeof item?.text !== "string") continue;
		const was = item.key === undefined ? byText.get(item.text) : known.get(item.key);
		if (item.key === undefined) byText.delete(item.text);
		const color = (HUES as readonly unknown[]).includes(item.color) ? item.color! : (was?.color ?? nextValueColor(values, random));
		values.push({ key: was?.key ?? `n:${++n}`, text: item.text, color, ...(was?.from !== undefined && { from: was.from }) });
	}
	draft.values = values;
}

export const labelInput = (d: LabelDraft): LabelInput => ({ ...d, values: d.values.map(({ text, color, from }) => ({ text, color, from })) });

/**
 * An update being edited in the Updates dialog: its text and times as the fields show them.
 * `closeAfter`: opened from the details drawer to edit just this one, so saving closes.
 */
export type UpdateDraft = { update: number; text: string; added: string; updated: string; closeAfter?: boolean };

export const updateDraft = (u: Update, closeAfter?: boolean): UpdateDraft => ({ update: u.id, text: u.text, added: toLocalInput(u.added), updated: toLocalInput(u.updated), ...(closeAfter && { closeAfter }) });

/**
 * What a screen shows beyond the data: the viewer's search, filter selections, arrangement and
 * Subtasks choice (Toolbelt keeps one view per viewer: every person's screen shares one, each
 * agent has its own) and the dialog open in that viewer's instance.
 */
/**
 * `history`: the host fills a `history` node (`ui.history`), so the drawer shows the task's records.
 * `createRelated`: the host offers a `tags` field's `create` (`ui.tag-create`), so the drawer's
 * Related picker can start a new related task.
 */
export type View = RowView & { search: string; subtasks?: SubtaskMode; dialog?: Dialog; history?: boolean; createRelated?: boolean; allSeries?: number[]; /** Settled and archived tasks shown past the most recent `SETTLED_SHOWN` (Older's button). */ older?: number; /** What Find by meaning offers for the search (meaning.ts). */ meaning?: Meaning; /** Whether the Related pickers ask Find by meaning too (`ui.tag-search`). */ meaningSearch?: boolean; /** Whether group headers add a task to their group (`ui.group-add`). */ groupAdd?: boolean; /** Whether pills naming needed tasks go to them (`ui.cell-tag-open`). */ needLinks?: boolean; /** A task gone to that this view doesn't list: it shows in a section of its own. */ peek?: number };

/**
 * The Watch dialog's fields as shown: who it waits on, a `repeat` choice (see `REPEATS`) and the
 * next check-in as a local datetime. `nextSet`: the person picked the date, so changing the
 * repeat no longer moves it.
 */
export type WatchDialog = { kind: "watch"; id: number; on: string; repeat: string; next: string; nextSet?: boolean; note: string; checkIn?: boolean; error?: string };

/** How often to check in, as the Watch dialog offers it. `once` and `none` have no cadence. */
const CADENCES: Record<string, Cadence> = { week: WEEKLY, "2weeks": { n: 2, unit: "week" }, month: { n: 1, unit: "month" }, "3months": { n: 3, unit: "month" }, day: { n: 1, unit: "day" } };
export const REPEATS: { id: string; label: string; every?: Cadence }[] = REPEAT_CHOICES.map((c) => ({ id: c.value, label: c.label, ...(CADENCES[c.value] && { every: CADENCES[c.value] }) }));

const repeatOf = (w: Watch | undefined) => {
	if (!w) return "week";
	if (!w.every) return w.next === undefined ? "none" : "once";
	return REPEATS.find((r) => r.every?.n === w.every!.n && r.every.unit === w.every!.unit)?.id ?? "week";
};

/**
 * The Watch dialog for a task: a new watch (weekly, a week from today at 9:00), the watch of a
 * task in Watching, or (`checkIn`) a task a check-in brought back: watching it again proposes
 * the next date on its schedule and takes a note for the check.
 */
export function watchDialog(task: Task, now: number): WatchDialog {
	const w = task.watch;
	const repeat = repeatOf(w);
	const checkIn = !!w && task.state !== "watching";
	const upcoming = !checkIn && w?.next !== undefined && w.next > now ? w.next : undefined;
	const next = upcoming ?? (checkIn ? nextOnSchedule(task, now) : undefined) ?? defaultCheck(now, REPEATS.find((r) => r.id === repeat)?.every);
	return { kind: "watch", id: task.id, on: w?.on ?? "", repeat, next: toLocalInput(next), note: "", ...(upcoming !== undefined && { nextSet: true }), ...(checkIn && { checkIn }) };
}

/** Check-in quick picks: tomorrow, in 3 days, a week, 2 weeks, a month (each at 9:00). */
function checkPresets(now: number) {
	const d = new Date(now);
	const day = (days: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 9, 0).getTime();
	return [
		{ label: `Tomorrow ${timeOfDay(9, 0)}`, value: toLocalInput(day(1)) },
		{ label: "In 3 days", value: toLocalInput(day(3)) },
		{ label: "In a week", value: toLocalInput(day(7)) },
		{ label: "In 2 weeks", value: toLocalInput(day(14)) },
		{ label: "In a month", value: toLocalInput(defaultCheck(now, { n: 1, unit: "month" })) },
	];
}

/** A new repeat choice; the next check-in follows it unless the person picked one. */
export function setRepeat(dialog: WatchDialog, repeat: string, now: number) {
	dialog.repeat = repeat;
	if (!dialog.nextSet) dialog.next = toLocalInput(defaultCheck(now, REPEATS.find((r) => r.id === repeat)?.every));
}

const NONE = "__none";

// ── shared helpers ──────────────────────────────────────────────────────

/** The task's labels as colored pills, in label order. Yes/no labels show their name. */
export function tags(data: Data, task: Task, labels: Label[] = data.labels): Tag[] {
	return labels.flatMap((label) => {
		const value = task.labels[label.id];
		if (value === undefined) return [];
		return [{ text: value === true ? label.name : String(value), color: colorOf(label, value), tooltip: value === true ? undefined : label.name, shade: shadeOf(label, value) }];
	});
}

/**
 * What a group's header already says about its tasks (each grouping filter's value along the
 * section id), so a row in it doesn't repeat it as a pill.
 */
const groupSays = (group: string | undefined) => (group ? dropTarget(group) : new Map<string, string>());

/** The task's state as a pill (Archived for an archived one), styled like its group header. */
const stateTag = (task: Task): Tag => {
	const status = statusOf(task);
	if (status === "settled" && task.outcome) return OUTCOME_TAGS[task.outcome];
	return { text: STATUS_LABELS[status], icon: status === "archived" ? "archive" : STATE_ICONS[task.state] };
};

/** A settled task that ended otherwise than done says so in a pill, in Settled too: Failed in red, Canceled muted. */
const OUTCOME_TAGS: Record<NonNullable<Task["outcome"]>, Tag> = {
	failed: { text: "Failed", icon: "circle-x", color: "danger" },
	canceled: { text: "Canceled", icon: "ban", color: "muted" },
};

/**
 * A row's pills: its state unless the group already says it, then its labels except those the
 * group already says (a task following its parent may differ from its group, and then says so).
 * `always`: the state shows regardless (a context row, which is elsewhere because of it).
 */
function rowTags(data: Data, task: Task, says: Map<string, string>, now: number, always = false, needed?: number, links = false): Tag[] {
	const state = always || says.get(STATUS) !== statusOf(task) ? [stateTag(task)] : statusOf(task) === "settled" && task.outcome ? [OUTCOME_TAGS[task.outcome]] : [];
	const said = (label: Label) => says.get(`label:${label.id}`) === valueOf(data, `label:${label.id}`, task, now);
	return [...state, ...needTags(data, task, needed, links), ...tags(data, task, data.labels.filter((l) => !said(l)))];
}

/** How many needed tasks a row names, besides the one it's under; the rest are a count. */
const NEEDS_NAMED = 2;

/**
 * The open tasks a task needs, as pills: "Needs #12", "#40". A copy under one of them (`needed`)
 * names only the others, as its place says that one: "Also needs #40", "#44". Each of those carries its state's icon, which often says why it isn't done.
 * With `links` they go to their task when pressed, "also needs" standing before them as words.
 */
function needTags(data: Data, task: Task, needed: number | undefined, links: boolean): Tag[] {
	const w = waitingIn(data);
	const all = w.needs.get(task.id);
	const kind = data.relationTypes.find((t) => t.id === "blocks");
	if (!all || !kind) return [];
	const word = calledFrom(kind, true);
	const others = all.filter((n) => n.id !== needed);
	const named = others.slice(0, NEEDS_NAMED);
	const more = others.slice(NEEDS_NAMED);
	const also = `also ${word.charAt(0).toLowerCase()}${word.slice(1)}`;
	const lead = needed === undefined ? `${word} ` : links ? "" : `A${also.slice(1)} `;
	const tip = (n: Task) => `${word}: #${n.id} ${n.name} (${STATUS_LABELS[n.state]})`;
	return [
		...named.map((n, i) => ({ text: i ? `#${n.id}` : `${lead}#${n.id}`, icon: STATE_ICONS[n.state], tooltip: tip(n), ...(links && { value: String(n.id), ...(!i && needed !== undefined && { lead: also }) }) })),
		...(more.length ? [{ text: `+${more.length}`, tooltip: more.map(tip).join("\n") }] : []),
		...(w.looped.has(task.id) ? [{ text: "In a loop", color: "warning" as const, icon: "refresh-cw-off", tooltip: "What it needs comes round to needing it, so none of them can come first. Remove one of those relations." }] : []),
	];
}

/** The description's first line as plain text. */
export const snippet = (markdown: string) =>
	markdown
		.split("\n")
		.find((l) => l.trim())
		?.replace(/^\s*(?:#+|>|[-*+]|\d+\.)\s+/, "")
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/[*_`~]/g, "")
		.trim() || undefined;

/** "1h 25m", "40m", "under a minute". */
export function spent(ms: number) {
	const minutes = Math.floor(ms / 60_000);
	if (minutes < 1) return "under a minute";
	const h = Math.floor(minutes / 60);
	return h ? `${h}h ${minutes % 60}m` : `${minutes}m`;
}

const taskName = (data: Data, id: number) => {
	const task = taskById(data, id);
	return task ? `#${id} ${task.name}` : `#${id}`;
};

/** Overdue: past due and still open (not settled or archived). */
export const isOverdue = (task: Task, now: number) => !!task.due && task.state !== "settled" && !task.archived && dueAt(task.due) < now;

/** The red dot an overdue task carries before its title (red too in the table), in the table. */
const overdueDot = (task: Task, now: number) => (isOverdue(task, now) ? { color: "danger" as const, label: "Overdue" } : undefined);

/** "Today", "Tomorrow", "Yesterday", "Fri, Nov 20" or "Fri, Nov 20, 2027", with the time after a dot. */
export function friendlyDue(due: string, now: number): string {
	const days = calendarDays(due, now);
	return dueDate(due, now, days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday" : undefined);
}

/**
 * A due date as a list item's meta, the way `friendlyDue` words it ("Today", "Fri, Nov 20 · 5:00 PM")
 * with the date a typed value ToolBelt writes by the person's preferences.
 */
export function dueValue(due: string, now: number): TextValue {
	const days = calendarDays(due, now);
	const near = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday" : undefined;
	const day = near ?? typed.date(due.slice(0, 10), Number(due.slice(0, 4)) === yearOf(now) ? "weekday" : "long");
	const time = timeOf(due);
	return time ? typed.text([day, ` · ${time}`]) : day;
}

/** A due date as a date, never Today or Tomorrow: "Thu, Dec 10", "Fri, Nov 20, 2027 · 5:00 PM". */
export const absoluteDue = (due: string, now: number) => dueDate(due, now);

function dueDate(due: string, now: number, name?: string): string {
	name ??= weekdayDateNear(due, now);
	const time = timeOf(due);
	return time ? `${name} · ${time}` : name;
}

/** Days on the calendar from today to a due date's day: 0 today, 1 tomorrow, -1 yesterday. */
function calendarDays(due: string, now: number): number {
	const [y, mo, d] = due.split("T")[0]!.split("-").map(Number);
	const today = new Date(now);
	return Math.round((new Date(y!, mo! - 1, d!).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000);
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;

/**
 * The time between today and a due date's day in the largest unit that reads well, never
 * rounded up: "3 days" (to 13), "2 weeks" (to 8), "4 months" (whole months on the calendar, to
 * 11), "1 year".
 */
function daysSpan(due: string, now: number): string {
	const days = Math.abs(calendarDays(due, now));
	if (days < 14) return plural(Math.max(1, days), "day");
	const [y, mo, d] = due.split("T")[0]!.split("-").map(Number);
	const t = new Date(now);
	const [a, b] = calendarDays(due, now) > 0 ? [[t.getFullYear(), t.getMonth() + 1, t.getDate()], [y!, mo!, d!]] : [[y!, mo!, d!], [t.getFullYear(), t.getMonth() + 1, t.getDate()]];
	const months = (b[0]! - a[0]!) * 12 + (b[1]! - a[1]!) - (b[2]! < a[2]! ? 1 : 0);
	return months < 2 ? plural(Math.floor(days / 7), "week") : months < 12 ? plural(months, "month") : plural(Math.floor(months / 12), "year");
}

/**
 * How far off a task's due date is, the Due cell's first line: "Today", "Tomorrow", "In 3 days",
 * "In 2 weeks", "In 4 months"; within a day of a set time, "In 5 hours" or "Within the hour".
 * Past it, "2 days overdue" while the task is open, "Yesterday" or "3 weeks ago" once it's done with.
 */
export function dueDistance(task: Task, now: number): string {
	const due = task.due!;
	const timed = due.includes("T");
	const ms = dueAt(due) - now;
	const days = calendarDays(due, now);
	const hours = Math.floor(Math.abs(ms) / 3_600_000);
	if (ms >= 0) {
		if (timed && ms < 86_400_000 && days === 0) return hours >= 1 ? `In ${plural(hours, "hour")}` : "Within the hour";
		return days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${daysSpan(due, now)}`;
	}
	if (isOverdue(task, now)) return timed && -ms < 86_400_000 ? (hours >= 1 ? `${plural(hours, "hour")} overdue` : "Just overdue") : `${daysSpan(due, now)} overdue`;
	return days === 0 ? "Earlier today" : days === -1 ? "Yesterday" : `${daysSpan(due, now)} ago`;
}

/**
 * The one color a task's title and Due cell share, always together: red once it's overdue, amber
 * while its due date nears (in any workflow state, until it's settled), dimmed when archived.
 */
export function dueTone(data: Data, task: Task, now: number): "danger" | "warning" | "muted" | undefined {
	if (task.archived) return "muted";
	if (isOverdue(task, now)) return "danger";
	if (dueWarning(data, task, now)) return "warning";
	return undefined;
}

/** An update's moment: "Nov 14, 9:30 AM", with the year when it isn't this year's. */
export const stamp = stampText;

/** What the plugin badge counts: open tasks that are unread or overdue. */
export const attention = (data: Data, now: number) => data.tasks.filter((t) => !t.archived && t.state !== "settled" && (t.unread || isOverdue(t, now))).length;

/** Whether the task matches the search (filters are `passes` in display.ts). */
function matches(data: Data, task: Task, s: ReturnType<typeof search>) {
	return s.test([`#${task.id}`, task.name, task.desc, task.watch?.on ?? "", ...task.updates.map((u) => u.text), ...tags(data, task).map((t) => t.text)]);
}

// ── actions ─────────────────────────────────────────────────────────────

/**
 * Every task action; each row offers the ones that fit its state (`actionsFor`). The state
 * machine: P starts work from the Inbox and To do and otherwise goes one step back (to To do, or
 * to the task's home from Scheduled, Watching and Settled); T accepts a task into To do and Back
 * to Inbox un-accepts it; Z, W and S put it in Scheduled, Watching or Settled (Z and W change the
 * time when it's there; Settle is one-way, and P reopens a settled task); ⇧P marks a task you're
 * working on stalled, and the next step (an update) brings it back. A archives, E edits, R
 * relates, U marks read.
 */
export function taskActions(now: number): Action[] {
	// Schedule…'s menu: the declared times that are still ahead.
	return ui.rowActions("tasks").map((a) => (a.id === "snooze" ? { ...a, menu: snoozeChoices(now).map((c) => ui.action(`snooze:${c.id}`, c.values)) } : a));
}

/** What `actionsFor` offers a task in `data`: Settle and stop repeating, Schedule for its time, and which Delete. */
export const taskOffers = (data: Data, task: Task, now: number): Offers => ({
	settleStop: canSettleStop(data, task, now),
	scheduleForItsTime: itsTime(data, task, now) !== undefined,
	freesDate: freesItsDate(data, task, now),
});

/**
 * The order a row lists its actions in: P's move first (start, or one step back), then its other
 * moves, then the rest. (The menu's own order and groups are the table's, from the declaration.)
 */
const ROW_ORDER = ["work", "resume", "done", "unstall", "wake", "unwatch", "reopen", "accept", "inbox", "snooze", "watch", "stall", "settle", "settle-stop", "schedule-for-its-time", "unarchive", "edit", "write-update", "relate", "connect", "follow-link", "mark-read", "mark-unread", "go-to-need", "up", "down", "archive", "delete", "delete-early", "indent", "outdent"];

/** What a task's drawer fields depend on: whether its due date warns, and its repeat. */
function fieldFacts(data: Data, task: Task): RowExtras {
	const r = repeatDraft(data, task);
	return { warns: data.dueSoon.on && !!task.due && !task.archived && task.state !== "settled", ...repeatFacts(r, !!(seriesOf(data, task)?.due ?? task.due)), subjects: showsAbout(task), recordable: recordable(task), worldLinks: listedLinks(task).length > 0, needs: waitingIn(data).needs.has(task.id), waiting: waitingIn(data).waits.has(task.id) };
}

/**
 * What a task's drawer holds, which its drawer's actions are on: updates (Edit, Delete), relations
 * (Remove relation), other tasks to go to (relations, or its series' occurrences), the series'
 * next occurrence when it is planned and listed (Make now), and a long series shown in part (Show
 * all) or whole (Show fewer). `whole`: the viewer chose Show all for its series.
 */
export function drawerFacts(data: Data, task: Task, now: number, whole = false): DrawerFacts {
	const keys = new Set(sectionKeys(data).map((k) => k.key));
	const related = relatedEntries(data, task.id).some((e) => keys.has(e.value.key));
	const s = seriesOf(data, task);
	if (!s) return { linked: related };
	const all = occurrencesOf(data, s.id);
	const long = all.length > SERIES_LISTED;
	const next = seriesWindow(all, task, whole).at(-1) === all.at(-1) ? nextItem(data, s, task, now) : undefined;
	return { linked: true, nextPlanned: !!next && "actions" in next, seriesCut: long && !whole, seriesWhole: long && whole };
}

/**
 * A task's facts (`taskFacts`), as `data` has them now; `tree` is where its row stands in its
 * group, `whole` whether the viewer's drawer shows all of its series.
 */
export const factsOf = (data: Data, task: Task, now: number, tree: Pick<RowExtras, "canIndent" | "canOutdent"> = {}, whole = false): Facts =>
	taskFacts(task, data.stall.on, taskOffers(data, task, now), { ...tree, ...fieldFacts(data, task) }, drawerFacts(data, task, now, whole));

/**
 * The action ids a task with these facts offers: the declared ones whose rule they pass, in
 * `ROW_ORDER`.
 */
export function actionsFor(facts: Facts): string[] {
	return ui.offers("tasks", facts).sort((a, b) => ROW_ORDER.indexOf(a) - ROW_ORDER.indexOf(b));
}

// ── tasks screen ────────────────────────────────────────────────────────

/**
 * OnTrack's own icon per state and group (`assets/state-*.svg`, the Hairline set: thin, quiet
 * strokes), used wherever a state shows: section and group headers, drop
 * targets, the Idle column's warning, and the watch mark. Actions keep lucide icons.
 */
export const STATE_ICONS = {
	inbox: asset("state-inbox"),
	todo: asset("state-todo"),
	progressing: asset("state-progressing"),
	working: asset("state-working"),
	stalled: asset("state-stalled"),
	snoozed: asset("state-snoozed"),
	watching: asset("state-watching"),
	settled: asset("state-settled"),
};

/**
 * How each group looks and takes drops. Status groups are the states' sections, as before:
 * Progressing holds To do, Working on, Scheduled, Watching and Stalled (a drop on it starts work), Settled starts
 * collapsed, and Archived, the last, starts collapsed and dimmed. A drop into a label's group sets
 * that value (into its No group clears it); into Today or No date sets or clears the due date.
 * Every group whose state a new task can start in has a + on its header that opens New task with
 * the group's values (`groupStart`): not Stalled or Archived (nor the groups inside them).
 */
export const LOOKS: Looks = {
	status: (value) =>
		(({
			inbox: { label: "Inbox", icon: STATE_ICONS.inbox, empty: "Inbox zero", dropLabel: "Move to Inbox", dropIcon: STATE_ICONS.inbox },
			todo: { label: "To do", icon: STATE_ICONS.todo, empty: "Nothing accepted and waiting", dropLabel: "Move to To do", dropIcon: STATE_ICONS.todo },
			progressing: { label: "Progressing", icon: STATE_ICONS.progressing, dropLabel: "Start working on it", dropIcon: STATE_ICONS.working },
			working: { label: "Working on", icon: STATE_ICONS.working, empty: "Nothing you're working on", dropLabel: "Start working on it", dropIcon: STATE_ICONS.working },
			stalled: { label: "Stalled", icon: STATE_ICONS.stalled, empty: "Nothing stalled", order: "fixed", dropLabel: "Mark stalled", dropIcon: STATE_ICONS.stalled, add: false },
			snoozed: { label: "Scheduled", icon: STATE_ICONS.snoozed, empty: "Nothing scheduled", order: "fixed", dropLabel: "Schedule…", dropIcon: STATE_ICONS.snoozed },
			watching: { label: "Watching", icon: STATE_ICONS.watching, empty: "Nothing to watch", order: "fixed", dropLabel: "Watch…", dropIcon: STATE_ICONS.watching },
			settled: { label: "Settled", icon: STATE_ICONS.settled, empty: "Nothing settled yet", collapsed: true, order: "fixed", dropLabel: "Settle", dropIcon: STATE_ICONS.settled },
			archived: { label: "Archived", icon: "archive", collapsed: true, muted: true, order: "fixed", dropLabel: "Archive", dropIcon: "archive", add: false },
		}) satisfies Record<StatusValue | "progressing", GroupLook>)[value],
	due: (bucket) => {
		const label = DUE_BUCKETS.find((b) => b.id === bucket)!.label;
		const icon = { overdue: "alarm-clock", today: "calendar-check", next6: "calendar-days", later: "calendar", past: "history", none: "calendar-off" }[bucket];
		// Only Today and No date name one due date a drop can set.
		if (bucket === "today") return { label, icon, order: "fixed", dropLabel: "Due today", dropIcon: icon };
		if (bucket === "none") return { label, icon, order: "fixed", dropLabel: "Clear the due date", dropIcon: icon };
		return { label, icon, order: false };
	},
	label: (label, value) => {
		const none = value === NO_VALUE;
		const name = label.type === "bool" ? (none ? `Not ${label.name}` : label.name) : none ? `No ${label.name}` : value;
		// The value as its pill, the way rows show it, so it reads the same in the header.
const pill = none ? undefined : label.type === "bool" ? { color: label.color } : { color: colorOf(label, value), shade: shadeOf(label, value) };
return { label: name, ...(pill && { pill }), order: "fixed", dropLabel: none ? `Clear ${label.name}` : label.type === "bool" ? label.name : `${label.name}: ${value}`, dropIcon: label.type === "bool" ? "toggle-left" : "tag" };
	},
};

/** Every task in table order: each state's in its own order, then archived ones, newest first. */
const HOME_ORDER: SectionId[] = ["inbox", "todo", "working", "snoozed", "watching", "stalled", "settled"];
export const tableOrder = (data: Data) => [...HOME_ORDER.flatMap((id) => inSection(data, id)), ...data.tasks.filter((t) => t.archived).sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0) || b.id - a.id)];

/**
 * The due date: the day ("Dec 28", "Today, 5:00 PM", the year when it isn't this one's), how far
 * off it is under it ("In 3 days", "1 day overdue"), in the title's color (`dueTone`): red once
 * overdue, amber while it nears, until the task is settled. The day comes first because it is
 * what a phone keeps when the column folds into the row's second line ("Due Dec 28"), and a date
 * gone by while the task is open says so there too ("Due Dec 26 · overdue", "2 days ago" under
 * it). The folded value keeps the cell's color (ToolBelt 0.51.0; older hosts write it uncolored),
 * and "· overdue" stays so the line says it without color too, and to a screen reader. Yesterday
 * and Today keep their names, which read as late enough beside the row's red dot and title.
 */
function dueCell(data: Data, task: Task, now: number): Cell {
	if (!task.due) return null;
	const due = task.due;
	const tone = dueTone(data, task, now);
	const days = calendarDays(due, now);
	const near = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday" : undefined;
	const time = timeOf(due);
	const style = Number(due.slice(0, 4)) === yearOf(now) ? "day" : "medium";
	const icon = tone === "danger" ? "alarm-clock" : tone === "warning" ? "calendar-clock" : undefined;
	// Overdue for days: the date alone (its time no longer matters) and how long ago.
	if (!near && isOverdue(task, now)) return { text: typed.text([typed.date(due.slice(0, 10), style), " · overdue"]), sub: `${daysSpan(due, now)} ago`, tone, icon };
	// A date is a typed value: ToolBelt writes it by the person's preferences, and agents read it unmistakably.
	const day = typed.date(due, style);
	const distance = dueDistance(task, now);
	const text = near ? (time ? `${near}, ${time}` : near) : day;
	// Under Today or Tomorrow, the distance when it says more ("In 5 hours"), else the date with its weekday.
	const sub = !near ? distance : distance !== near ? distance : typed.date(due.slice(0, 10), "weekday");
	return { text, sub, tone, icon };
}

/** "Waiting on Cobra team · 3 weeks · next check Thu, Dec 10, 9:00 AM · every week · checked 2×": a watched task's second line. */
export function watchLine(w: Watch, now: number) {
	return [
		w.on ? `Waiting on ${w.on}` : "Watching",
		duration(now - w.since),
		w.next !== undefined ? `next check ${moment(w.next, now)}` : undefined,
		w.every ? cadenceLabel(w.every).toLowerCase() : w.next === undefined ? "no reminders" : undefined,
		w.checks ? `checked ${w.checks}×` : undefined,
	]
		.filter(Boolean)
		.join(" · ");
}

/** "Untouched 6 days · stalled 3×": a stalled task's second line. */
export function stallLine(data: Data, task: Task, now: number) {
	const n = task.stalls ?? 0;
	return [`Untouched ${span(untouched(data, task, now))}`, n > 1 ? `stalled ${n}×` : undefined].filter(Boolean).join(" · ");
}

/**
 * How long a task has sat since real work on it, in words that keep for an hour (the plugin
 * redraws on the hour): "under an hour", "5 hours", "3 days", "2 weeks".
 */
export const idleText = (ms: number) => (ms < 3_600_000 ? "under an hour" : ms < 86_400_000 ? span(ms) : duration(ms));

/**
 * The Idle for column (key `idle`): how long since real work on the task (its `touched`, else when it was made),
 * one meaning on every open row. Working on and Stalled count the way stalling does (weekends
 * as set) and turn amber with the stalled icon once it's time to warn; Scheduled and Watching
 * are waiting on purpose, so theirs is muted. Settled and archived tasks have none.
 */
function idleCell(data: Data, task: Task, now: number): Cell {
	if (task.archived || task.state === "settled") return null;
	if (task.state === "working" || task.state === "stalled") {
		const warn = task.state === "stalled" || stallWarning(data, task, now);
		return { text: idleText(untouched(data, task, now)), ...(warn && { tone: "warning" as const, icon: STATE_ICONS.stalled }) };
	}
	const text = idleText(Math.max(0, now - (task.touched ?? task.created)));
	return task.state === "snoozed" || task.state === "watching" ? { text, tone: "muted" } : text;
}

/** A moment in a row's second line: "today, 9:00 AM", "Mon, Dec 14, 9:00 AM". */
const moment = (ms: number, now: number) => friendlyDue(toLocalInput(ms), now).replace(" · ", ", ").replace(/^(Today|Tomorrow|Yesterday)/, (w) => w.toLowerCase());

/** Why a World link's policy last moved the task (settled it, reopened it), while it stays where that put it. */
export const movedByLink = (task: Task) => (task.cameBack?.by && !task.archived ? task.cameBack : undefined);
/** A reason line without the verb its row already says: "Settled: Rent succeeded" → "Rent succeeded". */
const withoutVerb = (reason: string) => reason.replace(/^(?:Settled|Failed|Canceled|Reopened): /, "");

/**
 * A row's second line: why it's unread; a watched task's watch; a stalled one's stall; else the
 * moment its state turns on (back from Scheduled, working since, settled) before the
 * description's first line.
 */
/** When a settled task settled, in its row: "Settled today, 3:05 PM"; just the moment when its Failed or Canceled pill says how. */
function settledWhen(task: Task, at: number, now: number): string {
	const when = moment(at, now);
	return task.outcome && OUTCOME_TAGS[task.outcome] ? when.charAt(0).toUpperCase() + when.slice(1) : `Settled ${when}`;
}

function rowSub(task: Task, now: number): string | undefined {
	if (task.unread && task.unreadReason) return task.unreadReason;
	// Moved by what it follows in World: why, until it moves again ("Settled today, 3:05 PM · Rent, Dec 2026 succeeded (World: Paid)").
	const moved = movedByLink(task);
	if (moved && task.state === "settled" && task.settledAt) return `${settledWhen(task, task.settledAt, now)} · ${withoutVerb(moved.reason)}`;
	if (moved && (task.state === "inbox" || task.state === "todo")) return `${moved.reason} · ${moment(moved.at, now)}`;
	if (task.state === "watching" && task.watch) return watchLine(task.watch, now);
	const n = task.stalls ?? 0;
	if (task.state === "stalled" && !task.archived) return [task.stalledAt ? `Stalled since ${moment(task.stalledAt, now)}` : "Stalled", n > 1 ? `stalled ${n}×` : undefined].filter(Boolean).join(" · ");
	const since = workingSince(task);
	const state =
		task.archived ? undefined
		: task.state === "snoozed" && task.snoozedUntil ? `Back ${moment(task.snoozedUntil, now)}`
		: since ? `Working since ${moment(since, now)}`
		: task.state === "settled" && task.settledAt ? settledWhen(task, task.settledAt, now)
		: undefined;
	return [state, snippet(task.desc)].filter(Boolean).join(" · ") || undefined;
}

/**
 * A task's row in its group; an overdue one carries a red dot, one brought back by a check-in an
 * eye mark, and an archived one, wherever it shows, an archive mark and dimmed text.
 */
function taskRow(data: Data, task: Task, now: number, po: PaneOptions, group?: string, tree?: RowTree, says: Map<string, string> = groupSays(group)): Row {
	const pills = rowTags(data, task, says, now, false, tree?.needed, po.needLinks);
	// What Go to needed task asks about, when it needs several: on a copy, the others (the one it's
	// under is right above). With one it just goes there (the host asks even about a single target).
	const all = waitingIn(data).needs.get(task.id);
	const needs = all && all.length > 1 ? all.filter((n) => n.id !== tree?.needed) : undefined;
	const marks = [
		// An archived task outside Archived says so; its Archived pill does when it has one.
		...(task.archived && says.get(STATUS) !== "archived" && !pills.some((p) => p.icon === "archive") ? [{ icon: "archive", tooltip: "Archived" }] : []),
		...(task.watch && task.state !== "watching" ? [{ icon: STATE_ICONS.watching, tooltip: task.watch.on ? `Watching: waiting on ${task.watch.on}` : "Watching" }] : []),
		// Settled or reopened by what it follows in World: a link mark, its reason in the tooltip.
		...(movedByLink(task) ? [{ icon: "link-2", tooltip: movedByLink(task)!.reason }] : []),
	];
	const sub = rowSub(task, now);
	const facts = factsOf(data, task, now, { canIndent: !!tree?.under, canOutdent: !!tree && !tree.flat && parentOf(data, task.id) !== undefined }, !!task.series && !!po.allSeries?.has(task.series.id));
	return {
		id: String(task.id),
		facts,
		group,
		unread: task.unread || undefined,
		// Overdue: a red dot beside the unread one, before the title, so titles line up.
		dot: overdueDot(task, now),
		// The first cell titles the details drawer.
		cells: {
			name: {
				text: task.name,
				// Its id, as a quiet pill in front of the title.
				prefix: { text: `#${task.id}` },
				// The Due cell's color, always both together.
				tone: dueTone(data, task, now),
				// A repeating task's period, right after its name.
				...periodSuffix(data, task, now),
				tags: [
					// Its state and labels, except what its group's header already says.
					...pills,
					...kidsTag(data, task),
				],
				sub,
				marks: marks.length ? marks : undefined,
			},
			due: dueCell(data, task, now),
			idle: idleCell(data, task, now),
		},
		// Built only for the rows Toolbelt asks for (`ui.lazy-panes`): the selected ones and those beside them.
		pane: lazyPane(() => drawerFor(data, task, now, po, facts)),
		// Exactly what its facts call for (the declaration's rules).
		actions: actionsFor(facts),
		// Relations are removed from the Related field (its pills' ×).
		...((tree?.under || needs) && {
			targets: {
				...(tree?.under && { indent: [{ id: String(tree.under.id), label: `Under ${taskName(data, tree.under.id)}`, icon: "indent-increase" }] }),
				...(needs && { "go-to-need": needs.map((n) => ({ id: String(n.id), label: taskName(data, n.id), icon: STATE_ICONS[n.state] })) }),
			},
		}),
		...(tree?.children.length && { children: tree.children, open: true }),
	};
}

/** A parent's `settled/total` pill. */
function kidsTag(data: Data, task: Task): Tag[] {
	const kids = childrenOf(data, task.id);
	if (!kids.length) return [];
	const settled = kids.filter((t) => t.state === "settled" || t.archived).length;
	return [{ text: `${settled}/${kids.length}`, icon: "list-tree", tooltip: `${settled} of ${kids.length} subtask${kids.length === 1 ? "" : "s"} settled` }];
}

/** Where a row sits in its group's tree: the rows under it and the task above it (⌥→ goes under that one). */
type RowTree = { children: Row[]; under?: Task; /** the list isn't nesting subtasks: no moving it in or out */ flat?: boolean; /** it's a copy, under this task, which it needs */ needed?: number };

/** What `waitingRows` draws with: where the waiting tasks go, and whether a search is on (it opens their boxes). */
type WaitingView = { under: Arranged["under"]; searching: boolean };

/** What the list calls what waits on a task: what comes next. Its drawer keeps the relation's own names. */
const THEN = "Then";

/**
 * What waits on `task`, as the last row under it (none when nothing does): the heading of a box
 * (`Row.tray`), closed until opened, holding a copy of each. What waits on a copy is right under
 * it, each marked "Then", down to `WAITING_LAYERS`. Heading and copies are context rows, so they
 * aren't counted or dragged: the heading acts as `task`, a copy as the task it shows, like its
 * other copies. Ids are the way down to them (`n12@`, `c15@12`, `c18@12.15`), so they stay as the
 * task moves. The heading says when something in the box, at any depth, is overdue or nearly due.
 */
function waitingRows(data: Data, task: Task, real: Pick<Row, "facts" | "actions" | "pane" | "targets">, view: WaitingView, now: number, po: PaneOptions, says: Map<string, string>): Row[] {
	const held = view.under.get(task.id);
	if (!held?.length) return [];
	const copies = (of: Task, path: number[]): Row[] =>
		(path.length < WAITING_LAYERS ? (view.under.get(of.id) ?? []) : []).map((t) => {
			const at = [...path, of.id];
			const row = taskRow(data, t, now, po, undefined, { children: [], flat: true, needed: of.id }, says);
			const name = row.cells.name as Extract<Cell, { text: unknown }>;
			const children = copies(t, at);
			return {
				...row,
				id: `c${t.id}@${at.join(".")}`,
				context: String(t.id),
				// Its red name and date say it.
				dot: undefined,
				...(path.length && { cells: { ...row.cells, name: { ...name, prefix: { text: `#${t.id}`, lead: THEN } } } }),
				...(children.length && { children, open: true }),
			};
		});
	const tones = allUnder(view.under, task.id).map((t) => dueTone(data, t, now));
	const late = tones.filter((t) => t === "danger").length;
	const soon = tones.filter((t) => t === "warning").length;
	return [
		{
			id: `n${task.id}@${view.searching ? "?" : ""}`,
			tray: true,
			context: String(task.id),
			facts: real.facts,
			actions: real.actions,
			pane: real.pane,
			...(real.targets && { targets: real.targets }),
			cells: {
				name: {
					text: THEN,
					sub: countOf(held.length),
					...(late ? { suffix: { text: `${late} overdue`, color: "danger" as const } } : soon ? { suffix: { text: `${soon} due soon`, color: "warning" as const } } : {}),
				},
				// Blank, not a dash: it isn't a task without a due date.
				due: { text: "" },
				idle: { text: "" },
			},
			// A search found something in there.
			open: view.searching,
			children: copies(task, []),
		},
	];
}

const countOf = (n: number) => `${n} task${n === 1 ? "" : "s"}`;

/** A task's row with what waits on it under it, after its subtasks, and a pill that says so while the row is closed. */
function withWaiting(data: Data, task: Task, row: Row, view: WaitingView, now: number, po: PaneOptions, says: Map<string, string>): Row {
	const box = waitingRows(data, task, row, view, now, po, says);
	if (!box.length) return row;
	const n = view.under.get(task.id)!.length;
	const kind = data.relationTypes.find((t) => t.id === "blocks");
	const name = row.cells.name as Extract<Cell, { text: unknown }>;
	const pill: Tag = { text: `${THEN} ${n}`, icon: "corner-down-right", whenClosed: true, ...(kind && { tooltip: `${calledFrom(kind, false)} ${countOf(n)}` }) };
	return { ...row, cells: { ...row.cells, name: { ...name, tags: [...(name.tags ?? []), pill] } }, children: [...(row.children ?? []), ...box], open: true };
}

/**
 * A group's rows as a tree (subtasks on): each task under its parent, a parent that's elsewhere
 * shown dimmed for context (`Row.context`, its id `c<task>@<group>`) with its state pill. Nested
 * rows say what differs from their group (`key`): following its parent, a subtask's own state.
 */
function treeRows(data: Data, nodes: TreeNode[], group: string | undefined, now: number, po: PaneOptions, view: WaitingView, key = group): Row[] {
	const says = groupSays(key);
	return nodes.map((n, i) => {
		const children = treeRows(data, n.children, undefined, now, po, view, key);
		const under = i > 0 ? nodes[i - 1]!.task : undefined;
		if (!n.context) return withWaiting(data, n.task, taskRow(data, n.task, now, po, group, { children, under }, says), view, now, po, says);
		// A parent shown here for context acts as the task itself (`contextSelect`): the same
		// cells, actions and drawer, its events naming the task. Its state always shows: it's
		// why the parent isn't in this group.
		const real = taskRow(data, n.task, now, po, group, { children }, says);
		return {
			...real,
			id: `c${n.task.id}@${group ?? ""}`,
			context: String(n.task.id),
			cells: { ...real.cells, name: { ...(real.cells.name as Exclude<Cell, string | number | null>), tags: [...rowTags(data, n.task, says, now, true, undefined, po.needLinks), ...kidsTag(data, n.task)] } },
			children,
			open: true,
		};
	});
}

/**
 * The status picker's choices: where the task is now (with its moment), and where it can go.
 * Stalled is offered while stalling is on; from Stalled, Working on asks for the next step.
 */
function statusOptions(data: Data, task: Task, now: number) {
	const since = workingSince(task);
	const at = (ms: number) => stamp(ms, now);
	// Only the states `TRANSITIONS` allows from here, in list order, and the current one.
	const reachable = (value: string) => value === task.state || (TRANSITIONS[task.state].includes(value as Task["state"]) && !refusal(task, value as Task["state"]) && (value !== "stalled" || data.stall.on));
	return ([
		{ value: "inbox", label: "Inbox" },
		{ value: "todo", label: "To do" },
		{ value: "working", label: task.state === "working" && since ? `Working on · since ${at(since)}` : task.state === "stalled" ? "Working on · write the next step…" : "Working on" },
		{ value: "snoozed", label: task.state === "snoozed" && task.snoozedUntil ? `Scheduled until ${at(task.snoozedUntil)}` : "Schedule…" },
		{
			value: "watching",
			label: task.state === "watching" ? (task.watch?.next !== undefined ? `Watching · next check-in ${at(task.watch.next)}` : "Watching · no reminders") : "Watching…",
		},
		{ value: "stalled", label: task.state === "stalled" && task.stalledAt ? `Stalled since ${at(task.stalledAt)}` : "Stalled" },
		{ value: "settled", label: task.state === "settled" && task.settledAt ? `${task.outcome ? OUTCOME_LABELS[task.outcome] : "Settled"} ${at(task.settledAt)}` : "Settled" },
	] satisfies { value: (typeof STATES)[number]; label: string }[]).filter((o) => reachable(o.value));
}

/** The drawer's Workflow field's label for where the task is now ("Scheduled until Nov 30, 9:00 AM"). */
export const stateLabel = (data: Data, task: Task, now: number) => statusOptions(data, task, now).find((o) => o.value === task.state)?.label ?? task.state;

/**
 * Where a task stands on stalling, as a section of the drawer (drawn like Parent or Updates): a
 * stalled task's says how long it's been untouched (in amber), since when it's stalled, how many
 * times and the next reminder, then what gets it moving; a task you're working on that's turned
 * amber says when it will stall. The other ways out are the drawer's buttons.
 */
function stallCard(data: Data, task: Task, now: number): Node | undefined {
	if (task.archived) return undefined;
	const at = (ms: number) => stamp(ms, now);
	const idle = { label: "Untouched", value: span(untouched(data, task, now)), tone: "warning" as const };
	const hint = (text: string): Node => ({ type: "text", text, tone: "muted" });
	if (task.state === "stalled") {
		const n = task.stalls ?? 1;
		const reminder = remindsAt(data, task);
		return {
			type: "card",
			id: "stall",
			title: "Stalled",
			collapsible: true,
			open: true,
			description: `Untouched ${idle.value}${n > 1 ? ` · stalled ${n}×` : ""}`,
			descriptionTone: "warning",
			children: [
				{
					type: "details",
					items: [
						idle,
						...(task.stalledAt ? [{ label: "Since", value: at(task.stalledAt) }] : []),
						{ label: "Times stalled", value: n === 1 ? "First time" : `${n}` },
						{ label: "Next reminder", value: reminder ? at(reminder) : "Off" },
					],
				},
				hint("Write the next step (↵) to get back to it."),
			],
		};
	}
	const stalls = stallsAt(data, task);
	if (stalls === undefined || !stallWarning(data, task, now)) return undefined;
	return {
		type: "card",
		id: "stall",
		title: "Stalls soon",
		collapsible: true,
		open: true,
		description: `Stalls ${at(stalls)}`,
		descriptionTone: "warning",
		children: [{ type: "details", items: [idle, { label: "Stalls", value: at(stalls) }] }, hint("Add an update or edit it to keep it in Working on.")],
	};
}

/** A watched task's schedule, in full: who, since when, how often, next and last check. */
function watchFacts(task: Task, now: number) {
	const w = task.watch!;
	const at = (ms: number) => stamp(ms, now);
	return [
		w.on ? `Waiting on ${w.on} since ${at(w.since)}` : `Watching since ${at(w.since)}`,
		w.every ? cadenceLabel(w.every) : undefined,
		task.state === "watching" ? (w.next !== undefined ? `next check-in ${at(w.next)}` : "no reminders") : "check-in due",
		w.checked !== undefined ? `checked ${w.checks}×, last ${at(w.checked)}` : "not checked yet",
	]
		.filter(Boolean)
		.join(" · ");
}

/** Following a relation: an item of the drawer's relation lists goes to that task. */
const GO_TO_TASK: Action = ui.action("open-task");

/**
 * The list item id of a related task: `rel:<id>` in the Series section, and in a relation's
 * section `rel:<id>@<key>` (the Related key it's under), which Remove relation reads.
 */
export const relatedItemId = (id: number, key?: string) => (key === undefined ? `rel:${id}` : `rel:${id}@${key}`);
/** The task, and the Related key when it has one, that a list item id names. */
export function relatedItemRef(item: string): { id: number; key?: string } {
	const [, id, key] = /^rel:(\d+)(?:@(.+))?$/.exec(item) ?? [];
	return { id: id === undefined ? Number.NaN : Number(id), ...(key !== undefined && { key }) };
}

/** Removing a relation from its section: the row's button, or X on the selected row. */
const UNRELATE: Action[] = ui.itemActions("related");

const isDone = (t: Task) => t.state === "settled" || t.archived;

/**
 * How a related task stands, in the order a section lists them: settled (archived counts),
 * being worked on (Working on, Scheduled, Watching), stalled, overdue, not started.
 */
export type Standing = "settled" | "moving" | "stalled" | "overdue" | "waiting";
const STANDINGS: readonly Standing[] = ["settled", "moving", "stalled", "overdue", "waiting"];
export const standingOf = (t: Task, now: number): Standing =>
	isDone(t) ? "settled" : isOverdue(t, now) ? "overdue" : t.state === "stalled" ? "stalled" : t.state === "inbox" || t.state === "todo" ? "waiting" : "moving";
/** A standing's mark, in a section's bar and as its task's dot on the section's line. */
const SEGMENTS: Record<Standing, Segment> = { settled: { color: "success" }, moving: {}, stalled: { color: "warning" }, overdue: { color: "danger" }, waiting: { hollow: true } };

/** How late an overdue task is: "2d late", "5h late", "late". */
function lateBy(due: string, now: number): string {
	const ms = now - dueAt(due);
	const days = Math.floor(ms / 86_400_000);
	const hours = Math.floor(ms / 3_600_000);
	return days >= 1 ? `${days}d late` : hours >= 1 ? `${hours}h late` : "late";
}

/** "both", "all 3". */
const allOf = (n: number) => (n === 2 ? "both" : `all ${n}`);

/**
 * A relation's section in one line, for when it's closed: what its tasks add up to and, with
 * `tone`, whether that needs attention (`warning`) or is done (`success`). One task is named;
 * several are counted ("1 of 3 settled"), with the one most in trouble named after ("#38 is 2d
 * late", "+1 more" for the rest). Needs says Ready once all are settled; Needed for says how
 * many still wait on this task, how many of them on nothing else, and when one is due before it.
 */
export function relationSummary(data: Data, task: Task, key: string, tasks: Task[], now: number): { text: string; tone?: "warning" | "success" } {
	const n = tasks.length;
	const settled = tasks.filter(isDone).length;
	const named = (t: Task) => `#${t.id} ${t.name}`;
	// Trouble: overdue ones, the latest first, then stalled ones.
	const late = tasks.filter((t) => standingOf(t, now) === "overdue").sort((a, b) => dueAt(a.due!) - dueAt(b.due!));
	const troubled = [...late, ...tasks.filter((t) => standingOf(t, now) === "stalled")];
	const says = (t: Task) => (standingOf(t, now) === "overdue" ? lateBy(t.due!, now) : "stalled");
	const trouble = troubled.length ? (n === 1 ? says(troubled[0]!) : `#${troubled[0]!.id} is ${says(troubled[0]!)}${troubled.length > 1 ? `, +${troubled.length - 1} more` : ""}`) : undefined;
	const withTrouble = (text: string) => (trouble ? { text: `${text} · ${trouble}`, tone: "warning" as const } : { text });
	if (key === "~blocks" && settled === n) return { text: `Ready · ${n === 1 ? named(tasks[0]!) : `${allOf(n)} settled`}`, tone: "success" };
	if (key === "blocks" && !isDone(task)) {
		const waiting = tasks.filter((t) => !isDone(t));
		if (waiting.length) {
			// Waiting on nothing but this task: everything else it needs is settled.
			const only = waiting.filter((t) => data.tasks.every((b) => b.id === task.id || !b.relations.some((r) => r.type === "blocks" && r.task === t.id) || isDone(b))).length;
			const text = n === 1 ? `${named(tasks[0]!)} · waiting${only ? " only on this" : ""}` : `${waiting.length} waiting${only ? ` · ${only === waiting.length && only > 1 ? "all" : only} only on this` : ""}`;
			// One that's due before this task is: it can't be on time unless this is early.
			const first = task.due ? waiting.filter((t) => t.due && dueAt(t.due) < dueAt(task.due!)).sort((a, b) => dueAt(a.due!) - dueAt(b.due!))[0] : undefined;
			if (first) return { text: `${text} · ${n === 1 ? "" : `#${first.id} is `}due ${friendlyDue(first.due!, now)}, before this`, tone: "warning" };
			return withTrouble(text);
		}
	}
	if (n === 1) return withTrouble(named(tasks[0]!));
	if (settled === n) return { text: `${allOf(n).replace(/^./, (c) => c.toUpperCase())} settled`, tone: "success" };
	return withTrouble(`${settled} of ${n} settled`);
}

/** A relation section's card id, by its Related key: the built-in ones keep the ids they had. */
const SECTION_IDS: Record<string, string> = { parent: "rel-parent", "~parent": "rel-children", "~blocks": "rel-blocked-by", blocks: "rel-blocks" };
export const relationSectionId = (key: string) => SECTION_IDS[key] ?? `rel-${key}`;

/** The Related keys in the order their sections show: Parent, Children, Needs, Needed for, then the other types as Settings lists them. */
function sectionKeys(data: Data): { key: string; title: string }[] {
	const type = (id: string) => data.relationTypes.find((t) => t.id === id);
	const sides = (id: string): { key: string; title: string }[] => {
		const t = type(id);
		if (!t) return [];
		// Titled as this task calls the others: Parent, Children.
		const name = { key: t.id, title: calledFrom(t, false) };
		const inverse = { key: `~${t.id}`, title: calledFrom(t, true) };
		return readsBothWays(t) ? [name] : id === "blocks" ? [inverse, name] : [name, inverse];
	};
	return [...sides("parent"), ...sides("blocks"), ...data.relationTypes.filter((t) => !isBuiltInRelation(t.id)).flatMap((t) => sides(t.id))];
}

/**
 * A task's relations in the drawer: a section for each relation it has, as this task reads it
 * (Parent, Children, Needs, Needed for, then the other types), closed until the person opens it.
 * A closed section says how it stands: a bar with a mark per task (`SEGMENTS`) and a line of
 * words (`relationSummary`). Open, it lists its tasks as rich as their rows, grouped as the bar
 * is (settled, being worked on, stalled, overdue, not started; table order within each), each
 * one's dot on the section's line the color of its mark. A click goes to the task, its button
 * (or X) removes the relation, and the section's button adds one: it opens the Related field's
 * picker at this relation.
 */
export function relationCards(data: Data, task: Task, now: number): Node[] {
	const entries = relatedEntries(data, task.id);
	const order = tableOrder(data);
	return sectionKeys(data).flatMap(({ key, title }): Node[] => {
		const ids = new Set(entries.filter((e) => e.value.key === key).map((e) => e.relation.task));
		// Children shows with none yet too: its box is where subtasks are added.
		const children = key === "~parent";
		if (!ids.size && !children) return [];
		const listed = order.filter((t) => ids.has(t.id));
		const tasks = STANDINGS.flatMap((s) => listed.filter((t) => standingOf(t, now) === s));
		const summary = relationSummary(data, task, key, tasks, now);
		const id = relationSectionId(key);
		return [
			{
				type: "card",
				id,
				title,
				description: ids.size ? summary.text : "None yet",
				...(ids.size && summary.tone && { descriptionTone: summary.tone }),
				segments: tasks.map((t) => SEGMENTS[standingOf(t, now)]),
				collapsible: true,
				// Open to start with; then as the person leaves it.
				open: true,
				// The box that adds subtasks stays on top, open or closed, as Updates' does.
				...(children && { pinned: [subtaskComposer(title)] }),
				// A task has one parent, and nothing replaces it: its section offers no Add (remove it, then add another).
				// Filled (`primary`), so it can't pass for the section's chevron; its picker opens right here.
				...(key !== "parent" && { actions: [{ id: "add-related", label: `Add to ${title}…`, icon: "plus", primary: true, focus: "related", focusKey: key }] }),
				// No icons (the state pill says it); the section's line sets the rows in. Each row is an
				// item of the task's Related list (`of`), read by agents as "<section> → <task>".
				children: tasks.length ? [{ type: "list", id, of: "related", group: title, open: GO_TO_TASK, items: tasks.map((t) => ({ ...relatedItem(data, t, now), id: relatedItemId(t.id, key), railDot: SEGMENTS[standingOf(t, now)], /* the line's dot says it */ dot: undefined, actions: UNRELATE })) }] : [],
			},
		];
	});
}

/**
 * The Children section's box: a name and ↵ adds a subtask, and the box is ready for the next; a
 * pasted list (`lines`, ToolBelt's `ui.composer-lines`) adds one per line, after a look.
 */
function subtaskComposer(title: string): Node {
	return { type: "composer", id: SUBTASK_COMPOSER, single: true, lines: true, placeholder: `Add to ${title}… or paste a list`, action: ui.action("add-subtasks") };
}
export const SUBTASK_COMPOSER = "subtask";

/** A related task as a list item, with what its table row shows. */
function relatedItem(data: Data, t: Task, now: number) {
	const done = t.state === "settled" || t.archived;
	return {
		id: relatedItemId(t.id),
		title: t.name,
		prefix: { text: `#${t.id}` },
		...periodSuffix(data, t, now),
		tags: [stateTag(t), ...tags(data, t)],
		dot: overdueDot(t, now),
		unread: t.unread || undefined,
		...(dueTone(data, t, now) ? { titleStyle: { color: dueTone(data, t, now)! } } : done ? { titleStyle: { color: "muted" as const } } : {}),
		...(t.due ? { meta: dueValue(t.due, now) } : {}),
	};
}

/** How many occurrences a Series section lists before it offers Show all. */
export const SERIES_LISTED = 10;

/**
 * Which of a series' occurrences its section lists around `task`: all of them when they're few
 * (or `all`); otherwise the two before it, it, and those after it, `SERIES_LISTED` in all.
 */
export function seriesWindow(all: Task[], task: Task, whole = false): Task[] {
	if (whole || all.length <= SERIES_LISTED) return all;
	const at = Math.max(0, all.findIndex((t) => t.id === task.id));
	const start = Math.max(0, Math.min(at - 2, all.length - SERIES_LISTED));
	return all.slice(start, start + SERIES_LISTED);
}

/** Show all and Show fewer, in a long Series section's header. */
const SHOW_ALL_SERIES = (count: number): Action => ui.action("series-all", { count }, { showLabel: true });
const SHOW_FEWER_SERIES: Action = ui.action("series-fewer", undefined, { showLabel: true });

/** The planned next occurrence's button: makes it now, ahead of its date. */
const MAKE_NEXT: Action = ui.action("series-make-next");

/**
 * The date an occurrence was made for, with its due date when that moved apart, and when a
 * scheduled one comes back: "Dec 15, 2026 · due Dec 17, 2026", "Dec 20, 2028 · back Dec 20, 2027".
 */
function occurrenceMeta(data: Data, s: Series, t: Task): TextValue {
	const { date } = t.series!;
	if (s.from === "immediate") {
		// A list's trip: when it started, when it was settled and how much of it was.
		const kids = data.tasks.filter((k) => !k.archived && parentOf(data, k.id) === t.id);
		const done = kids.filter((k) => k.state === "settled").length;
		const settled = t.state === "settled" && t.settledAt !== undefined ? localStamp(t.settledAt, false) : undefined;
		const span = settled ? typed.text([dayValue(date), " – ", dayValue(settled)]) : typed.text(["started ", dayValue(date), t.state === "settled" ? "" : " · open"]);
		return kids.length && settled ? typed.text([span, ` · ${done} settled`]) : span;
	}
	const moved = s.due && t.due !== date ? (t.due ? [" · due ", dateValue(t.due)] : [" · no due date"]) : [];
	const back = t.state === "snoozed" && t.snoozedUntil !== undefined && !t.archived ? [" · back ", dateValue(localStamp(t.snoozedUntil, false))] : [];
	return typed.text([dateValue(date), ...moved, ...back]);
}

/**
 * The next occurrence as a planned (dashed) item at the end of the list: its number, the newest
 * one's name, its date (and when it appears), and Make now; or, counting from settling while the
 * newest is open, that settling it dates the next (no button). None once the series has ended.
 */
function nextItem(data: Data, s: Series, task: Task, now: number) {
	const u = upcoming(data, s, now);
	if ("ended" in u) return undefined;
	const newest = newestOf(data, s.id);
	// Planned: dashed, not there yet, its actions as buttons.
	const base = { id: "next", title: newest.name, number: `${s.last + 1}.`, planned: true };
	const which = u && "waiting" in u ? (u.waiting.id === task.id ? "this one" : `#${u.waiting.id}`) : "";
	if ("waiting" in u) return { ...base, meta: s.from === "immediate" ? `made as soon as you settle ${which}` : `dated when you settle ${which}` };
	// When it appears, without the year when that's the due date's.
	const shows = localStamp(appearsAt(s, u.next), false);
	const appears = s.due && s.lead ? [" · appears ", shows.slice(0, 4) === u.next.slice(0, 4) ? dayValue(shows) : dateValue(shows)] : [];
	return { ...base, meta: typed.text([s.due ? "due " : "on ", dateValue(u.next), ...appears]), actions: [MAKE_NEXT] };
}

/**
 * A repeating task's series in the drawer: its occurrences by number (each as rich as its row; a
 * click goes there), then the next one, planned (dashed), with Make now; or how the series ended.
 * The one shown here is `current` (its dot filled) and bold. A long series lists a window around
 * this one until the person asks for all of it (`whole`); the next shows when the newest does.
 */
export function seriesCard(data: Data, task: Task, now: number, whole = false): Node | undefined {
	const s = seriesOf(data, task);
	if (!s) return undefined;
	const all = occurrencesOf(data, s.id);
	const shown = seriesWindow(all, task, whole);
	const items = shown.map((t) => {
		const item = relatedItem(data, t, now);
		const here = t.id === task.id;
		const style: TextStyle | undefined = "titleStyle" in item ? item.titleStyle : undefined;
		// The one shown is `current`: its dot on the section's line is filled.
		// An overdue one's is red, in place of a dot of its own.
		return { ...item, dot: undefined, ...(isOverdue(t, now) && { railDot: SEGMENTS.overdue }), number: `${t.series!.n}.`, meta: occurrenceMeta(data, s, t), ...(here && { current: true, titleStyle: { ...style, bold: true } }) };
	});
	const next = shown.at(-1) === all.at(-1) ? nextItem(data, s, task, now) : undefined;
	const ended = "ended" in upcoming(data, s, now) ? seriesNext(data, task, now) : undefined;
	const long = all.length > SERIES_LISTED;
	return {
		type: "card",
		id: "series",
		title: "Series",
		collapsible: true,
		description: seriesSummary(data, s, task, now),
		...(long && { actions: [whole ? SHOW_FEWER_SERIES : SHOW_ALL_SERIES(all.length)] }),
		children: [{ type: "list", id: "series", open: GO_TO_TASK, items: next ? [...items, next] : items }, ...(ended ? [{ type: "text" as const, text: ended, tone: "muted" as const }] : [])],
	};
}

/**
 * A Series section in one line, for when it's closed: which one this is (out of the rule's
 * count, when it has one), then what comes next: "No. 3 of 10 · next Mon, Dec 14", "No. 4 · next
 * when #9 is settled", "No. 5 of 5 · ended".
 */
export function seriesSummary(data: Data, s: Series, task: Task, now: number): string {
	const n = task.series!.n;
	const which = s.rule?.count ? `No. ${n} of ${s.rule.count}` : `No. ${n}`;
	const u = upcoming(data, s, now);
	const settles = (t: Task) => (t.id === task.id ? "this one" : `#${t.id}`);
	const next =
		"ended" in u ? "ended" : "waiting" in u ? (s.from === "immediate" ? `next as soon as you settle ${settles(u.waiting)}` : `next when ${settles(u.waiting)} is settled`) : `next ${friendlyDue(u.next, now).replace(/^(Today|Tomorrow|Yesterday)/, (w) => w.toLowerCase())}`;
	return `${which} · ${next}`;
}

/** Whether the task dialog's repeat makes occurrences with due dates: its series' choice, else whether it has a due date. */
function dialogDue(data: Data, id: number | undefined, due: string): boolean {
	const task = id === undefined ? undefined : taskById(data, id);
	const s = task ? seriesOf(data, task) : undefined;
	return s ? s.due : !!due;
}

/**
 * One quiet line of facts under the properties, when there are any: archived, time spent. Time
 * an agent worked says so: `2h 30m worked by Claude Code in 3 sessions`, or, shared,
 * `3h 10m worked in 4 sessions: you 40m, Claude Code 2h 30m`.
 */
function factsLine(task: Task, now: number) {
	const worked = timeSpent(task, now);
	const sessions = `${task.sessions.length} session${task.sessions.length === 1 ? "" : "s"}`;
	const by = [...timeBy(task, now)];
	const time = !worked
		? undefined
		: by.length > 1
			? `${spent(worked)} worked in ${sessions}: ${by.map(([who, ms]) => `${who === ME ? "you" : who} ${spent(ms)}`).join(", ")}`
			: by[0]![0] === ME
				? `${spent(worked)} worked in ${sessions}`
				: `${spent(worked)} worked by ${by[0]![0]} in ${sessions}`;
	return [task.archived ? "Archived" : undefined, time].filter(Boolean).join(" · ") || undefined;
}

/** Who made something, as the drawer names them: You, or an agent by its name. */
const whoName = (by: string) => (by === ME ? "You" : by);

/** An update as a timeline entry, with who wrote it when that's known. */
const updateEntry = (u: Update) => ({ id: String(u.id), at: u.added, edited: u.updated, text: u.text, ...(u.by && { author: whoName(u.by) }) });

/** The drawer's Add relationship form: only the Related field's button, above the relation sections. */
export const RELATED_FORM = "task-related";

/**
 * Add relationship: the Related field as one filled button of its own (it `adds` to the Related list, so `ui.form` draws it `addOnly`; `add`), left
 * on its line just above the relation sections. Picking a relation, then a task, relates them;
 * the relation shows in its section below. A section's own + opens the same picker there.
 */
function relatedForm(data: Data, task: Task): Node[] {
	return [ui.form(RELATED_FORM, { appearance: "inline", values: { related: [] }, fields: { related: { label: "", keys: relatedKeys(data, task), add: { label: "Add relationship", primary: true } } } })];
}

/**
 * The Updates section: the composer stays on top whether it's open or closed (`pinned`), so ↵ on
 * a task can always write one; the timeline opens and closes under it. Closed, it says how many
 * there are and when the latest was written.
 */
function updatesCard(task: Task): Node {
	const updates = updatesOf(task);
	return {
		type: "card",
		id: "updates",
		title: "Updates",
		collapsible: true,
		open: true,
		description: updates.length ? `${updates.length} update${updates.length === 1 ? "" : "s"} · latest` : "None yet",
		...(updates.length && { descriptionAt: updates[0]!.added }),
		pinned: [{ type: "composer", id: "update", placeholder: "Add an update… Markdown works", action: ui.action("add-update") }],
		children: [
			{
				type: "timeline",
				id: "updates",
				of: "updates",
				entries: updates.map(updateEntry),
				edit: ui.action("edit-update-text"),
				actions: [{ id: "edit-update", label: "Change times…", icon: "clock" }, ui.action("delete-update")],
				empty: { title: "No updates yet", description: "Press ↵ on a task to write one.", icon: "history" },
			},
		],
	};
}

/**
 * The drawer's first line: what's new while the task is unread, then, once read, why its last
 * move brought it back (and how long ago) until it moves again. A stalled task's card says it all.
 */
export function whyHere(task: Task, now: number): Node[] {
	if (task.state === "stalled") return [];
	if (task.unread && task.unreadReason) return [{ type: "text", text: `New · ${task.unreadReason}`, tone: "info" }];
	const back = task.cameBack;
	if (!back || task.archived || (task.state !== "inbox" && task.state !== "todo" && !(task.state === "settled" && back.by))) return [];
	const ago = now - back.at < 86_400_000 ? "today" : `${duration(now - back.at)} ago`;
	return [{ type: "text", text: `${back.reason} · ${ago}`, tone: "muted" }];
}

/**
 * The task's details drawer, edited in place: its name with the description set in under it,
 * then the rest of its properties as a sheet, then its sections, each closed until opened and
 * summed up in its header: the series, stalling, the relations (under Add relationship), and
 * the updates, whose composer stays open (↵ on the task lands there). Each field saves on its
 * own; nothing is repeated from elsewhere in the drawer.
 */
export function taskPane(data: Data, task: Task, now: number, facts: Facts = factsOf(data, task, now)): Node[] {
	const repeat = repeatDrawn(repeatDraft(data, task), repeatAnchor(data, task), data, sharedNote(data, task));
	return [
		// A stalled task's card says it all; others say what's new, else why the task is back.
		...whyHere(task, now),
		// The declared fields, those the task's facts call for; here is only how they are drawn.
		ui.form("task", {
			appearance: "inline",
			facts,
			values: { name: task.name, description: task.desc, due: task.due ?? "", warnBefore: task.warnBefore ?? null, ...repeat.values, labels: toTagValues(task.labels), about: subjectTags(task.about) },
			fields: {
				name: { heading: true, note: [`#${task.id}`, occurrencePeriod(data, task, now)].filter(Boolean).join(" · ↻ "), placeholder: "What needs doing" },
				// Right under the name, set in (`indent`): what the task is about.
				description: { label: "", markdown: true, rows: 6, placeholder: "Add a description… Markdown works", indent: true },
				// The person's: agents move a task with its actions.
				...(task.archived ? {} : { state: { type: "select", label: "Workflow", value: task.state, options: statusOptions(data, task, now) } }),
				due: { label: isOverdue(task, now) ? "Overdue" : "Due", placeholder: "No due date", ...(dueNote(data, task) && { description: dueNote(data, task) }) },
				// How early it turns amber: automatic, or the task's own.
				warnBefore: warnDrawn(data, task, now),
				// Its series' rule (or none yet): the same on every occurrence, edited from any of them.
				...repeat.fields,
				labels: { keys: tagKeys(data) },
				// First its type, then which: several of each, drawn as World draws them.
				...(showsAbout(task) && { about: { keys: subjectKeys(), ...(subjectsOpen() && { open: ui.action("open-connection") }) } }),
			},
		}),
		...(task.watch && task.state !== "settled" ? [{ type: "text" as const, text: watchFacts(task, now), tone: "muted" as const }] : []),
		...(factsLine(task, now) ? [{ type: "text" as const, text: factsLine(task, now)!, tone: "muted" as const }] : []),
		// How it follows what it's about in World: each subject's state and its link's policy.
		...linksCard(task, now),
		...(seriesCard(data, task, now) ? [seriesCard(data, task, now)!] : []),
		// Stalled, or about to: a section of its own, before the relations.
		...(stallCard(data, task, now) ? [stallCard(data, task, now)!] : []),
		// Add relationship, then a section per relation: closed, a bar and a line say how it stands.
		...relatedForm(data, task),
		...relationCards(data, task, now),
		updatesCard(task),
	];
}

/** The list item id of a task's link to a subject (`aboutKey`), and back. */
export const linkItemId = (key: string) => `link:${key}`;
export const linkKeyOf = (item: string) => (item.startsWith("link:") ? item.slice(5) : item);
/** A subject's status as a pill: open in the default color, done green, failed red, canceled muted. */
const STATUS_TONES = { open: "default", succeeded: "success", failed: "danger", canceled: "muted" } as const;

/**
 * Follows World: a section listing each subject the task is connected to that has a link policy
 * or a state to show, with that state in a line ("due Jan 1 · €1,200 of €2,000 paid"), its
 * status and what its link does as pills. Its How it follows… button (E) opens its link policy.
 */
export function linksCard(task: Task, now: number): Node[] {
	const today = dayOf(now);
	const links = listedLinks(task).map((a) => {
		const seen = seenOf(a);
		const facets = seen?.facets;
		const preset = presetOf(a.policy, facets, a.type);
		const status = facets?.status?.state;
		const gone = !status && facets?.existence === "deleted";
		// Its state (dates written by ToolBelt), and for a policy of its own what it does.
		const state = facetsText(facets, today, !gone) || (facets ? "" : `No word from ${linkSource()} yet`);
		const custom = preset === "custom" ? policyWords(a.policy, facets) : "";
		return {
			id: linkItemId(aboutKey(a)),
			title: seen?.title || a.name,
			...((state || custom) && { subtitle: state && custom ? typed.text([state, " — ", custom]) : state || custom }),
			tags: [
				...(status ? [{ text: STATUS_WORDS[status]!, color: STATUS_TONES[status] }] : gone ? [{ text: "Deleted", color: "danger" as const }] : []),
				{ text: PRESET_CHOICES.find((c) => c.value === preset)!.label, icon: preset === "off" ? "link-2-off" : "link-2", tooltip: policyWords(a.policy, facets) },
			],
			actions: ui.itemActions("links"),
		};
	});
	if (!links.length) return [];
	const following = (task.about ?? []).filter((a) => a.policy && presetOf(a.policy, seenOf(a)?.facets, a.type) !== "off").length;
	return [
		{
			type: "card",
			id: "links",
			title: `Follows ${linkSource()}`,
			description: following ? `${following === 1 ? "1 link changes" : `${following} links change`} this task` : "Nothing here changes with it",
			collapsible: true,
			open: true,
			children: [{ type: "list", id: "links", of: "links", items: links }],
		},
	];
}

/** A task's World links the Follows World section lists: those with a policy, or whose subject has a state to show. */
export function listedLinks(task: Task) {
	return (task.about ?? []).filter((a) => {
		const facets = seenOf(a)?.facets;
		return !!a.policy || !!(facets && (facets.status || facets.dates?.length || facets.phase || facets.progress || facets.conditions?.length || facets.existence === "deleted"));
	});
}

/** The dialog title of a link's policy: "How #12 follows Rent, Jan 2027". */
const linkTitle = (data: Data, dialog: LinkDialog) => {
	const a = taskById(data, dialog.id)?.about?.find((x) => aboutKey(x) === dialog.key);
	return `How #${dialog.id} follows ${(a && (seenOf(a)?.title || a.name)) ?? "it"}`;
};

/**
 * A link's policy: a preset first (cards: Follow it, Settle when it's done, Only its date, Don't
 * follow, Custom), then its details, those the subject has (its outcome, its life, its dates and
 * conditions), each a switch or a choice.
 */
function linkDialog(data: Data, dialog: LinkDialog, now: number): DialogNode {
	const task = taskById(data, dialog.id);
	const a = task?.about?.find((x) => aboutKey(x) === dialog.key);
	const seen = a && seenOf(a);
	const facets = seen?.facets;
	const p = normalPolicy(dialog.draft);
	const facts = {
		status: hasStatus(facets, a?.type) || !!p.outcomes,
		// A switch the saved policy uses stays while the person turns it off and on.
		phase: !!facets?.phase || !!p.cancelWhen?.includes("ended") || !!dialog.saved?.cancelWhen?.includes("ended"),
		dates: !!facets?.dates?.length || !!p.due,
		follows: !!p.due,
		conditions: !!facets?.conditions?.length || !!p.condition,
	};
	const has = (o: string) => !!p.outcomes?.includes(o as never);
	const cancels = (c: string) => !!p.cancelWhen?.includes(c as never);
	const today = dayOf(now);
	const line = facetsLine(facets, today);
	// Plain choices first; the details only under Custom.
	const preset = dialog.custom ? "custom" : presetOf(p, facets, a?.type);
	const withCustom = { ...facts, custom: preset === "custom" };
	return ui.dialog("link", {
		values: { title: linkTitle(data, dialog) },
		facts: withCustom,
		description: `${line ? `Now: ${line}. ` : ""}Each change it makes comes with a note in the task's updates; what you change by hand stays.`,
		submit: { label: "Save" },
		children: [
			...error(dialog.error),
			ui.form("link-policy", {
				facts: withCustom,
				values: {
					preset,
					succeeded: has("succeeded"),
					failed: has("failed"),
					canceled: has("canceled"),
					archived: cancels("archived"),
					deleted: cancels("deleted"),
					ended: cancels("ended"),
					due: p.due?.date ?? NO_CHOICE,
					daysBefore: String(p.due?.daysBefore ?? 0),
					condition: p.condition ?? NO_CHOICE,
					mirror: !!p.mirror,
				},
				fields: { preset: { appearance: "cards", options: presetChoices(facets, a?.type, today) } },
			}),
		],
	});
}

/**
 * The drawer's History section, last: the task's changes, newest first, which ToolBelt fills
 * (and offers Revert on) from its per-record history, ending where the task was created. Closed,
 * it says when the task last changed. Rows are named by the task id, as records are.
 */
export const historyCard = (task: Task): Node => ({
	type: "card",
	id: "history",
	title: "History",
	collapsible: true,
	description: "Last updated",
	descriptionAt: task.updated,
	children: [{ type: "history", row: String(task.id), empty: "No changes recorded yet.", created: task.created }],
});

/** New task, under the drawer's Related picker (`ui.tag-create`): a task related to this one, from what was typed. */
export const NEW_RELATED: Action = { id: "new-related", label: "New task", icon: "plus" };

/**
 * What the drawer adds for the viewer: New task under the Related picker (`ui.tag-create`), the
 * History section (`ui.history`), and the whole series where they chose Show all.
 */
export type PaneOptions = { /** Pills naming needed tasks are links. */ needLinks?: boolean; createRelated?: boolean; history?: boolean; allSeries?: ReadonlySet<number> };

/** A task's whole drawer, as the viewer's options have it (`taskPane` with what they add). */
export function drawerFor(data: Data, task: Task, now: number, po: PaneOptions = {}, facts?: Facts): Node[] {
	let pane = taskPane(data, task, now, facts);
	if (po.createRelated)
		pane = pane.map((n) => (n.type === "form" && n.id === RELATED_FORM ? { ...n, fields: n.fields.map((f) => (f.type === "tags" && f.id === "related" ? { ...f, create: NEW_RELATED } : f)) } : n));
	if (po.history) pane = [...pane, historyCard(task)];
	if (task.series && po.allSeries?.has(task.series.id)) pane = pane.map((n) => (n.type === "card" && n.id === "series" ? seriesCard(data, task, now, true)! : n));
	return pane;
}

/** "Grouping goes 10 levels deep at most": why a filter can't start grouping now. */
const DEPTH_LIMIT = `Grouping goes ${MAX_LEVELS} levels deep at most`;

/** One filter of the toolbar row, with counts of the tasks the other filters and the search leave. */
function filterNode(data: Data, f: FilterSetting, pool: Task[], now: number): Filter {
	const counts = new Map<string, number>();
	for (const t of pool) {
		if (!passes(data, t, now, f.id)) continue;
		const v = valueOf(data, f.id, t, now);
		counts.set(v, (counts.get(v) ?? 0) + 1);
	}
	const values = filterValues(data, f.id);
	const grouping = { group: f.group, ...(!f.group && groupedLevels(data.filters) + levelsOf(f.id) > MAX_LEVELS && { groupDisabled: DEPTH_LIMIT }) };
	if (f.id === STATUS)
		// Its menu follows the list: the Inbox, Progressing's states under their heading, then Settled and Archived.
		return ui.filter("tasks", STATUS, { icon: "list-checks", options: Object.fromEntries(values.map((v) => [v, { count: counts.get(v) ?? 0, ...(PROGRESSING_STATES.includes(v as StatusValue) && { section: "Progressing" }) }])), selected: f.selected, default: { values: [...ONGOING], label: "Ongoing" }, ...grouping });
	if (f.id === DUE)
		return ui.filter("tasks", DUE, { icon: "calendar", options: Object.fromEntries(values.map((v) => [v, { count: counts.get(v) ?? 0 }])), selected: f.selected, ...grouping });
	const label = data.labels.find((l) => `label:${l.id}` === f.id)!;
	return {
		id: f.id,
		label: label.name,
		icon: label.type === "bool" ? "toggle-left" : "tag",
		// A label's filter is the person's own: its choices are the "label-filters" vocabulary's.
		options: labelFilterOptions(data, label).map((o) => ({
			...o,
			...(o.value !== NO_VALUE && { dot: label.type === "bool" ? label.color : colorOf(label, o.value) }),
			count: counts.get(o.value) ?? 0,
		})),
		selected: f.selected,
		...grouping,
	};
}

/** How many settled and archived tasks the list shows at first, most recent first; Older's button shows this many more each time. */
export const SETTLED_SHOWN = 100;
/**
 * The most tasks the list shows: settled and archived ones fill what the open ones leave. A row
 * is some 35 of the 50,000 values a screen can carry, and the task catalog and open drawers need
 * room too. Search and filters reach the rest.
 */
export const LISTED_MAX = 700;
/** Copies of waiting tasks a list may always add, however many tasks it lists; past the room left, they stay in their sections. */
const COPIES_MIN = 100;
/** The section that says how many settled and archived tasks the list leaves out, and shows more. */
export const OLDER_SECTION = "older";

/** When a settled or archived task went out of the way. */
const closedAt = (t: Task) => (t.archived ? (t.archivedAt ?? t.updated) : (t.settledAt ?? t.updated));

/**
 * The tasks to list, with at most `limit` settled or archived ones, the most recent: a long
 * history of finished tasks would make the screen too big to show (and slow on a phone). The
 * rest are `older`, newest first.
 */
export function recentClosed(tasks: Task[], limit: number): { shown: Task[]; older: Task[] } {
	const closed = tasks.filter((t) => t.archived || t.state === "settled").sort((a, b) => closedAt(b) - closedAt(a) || b.id - a.id);
	if (closed.length <= limit) return { shown: tasks, older: [] };
	const left = new Set(closed.slice(limit).map((t) => t.id));
	return { shown: tasks.filter((t) => !left.has(t.id)), older: closed.slice(limit) };
}

/**
 * Older: the settled and archived tasks left out, and the button that shows `room` more of them;
 * none when the list is full (`LISTED_MAX`), when it says how to find them instead.
 */
function olderSection(older: Task[], room: number): Section {
	const archived = older.filter((t) => t.archived).length;
	const settled = older.length - archived;
	const what = [settled && `${settled} settled`, archived && `${archived} archived`].filter(Boolean).join(" and ");
	const more = Math.min(SETTLED_SHOWN, older.length, room);
	return {
		id: OLDER_SECTION,
		label: "Older",
		icon: "history",
		empty: `${what} task${older.length === 1 ? "" : "s"} not listed, the oldest ones${more ? "" : ". Search or filter to find them"}`,
		...(more > 0 && { more: ui.action("show-older", { count: more }) }),
		order: false,
		add: false,
	};
}

/** The section of tasks found by meaning, after the ones the search's words found. */
export const MEANING_SECTION = "meaning";
/** What the tasks found by meaning are headed, on the Tasks screen and in the Related pickers. */
export const MEANING_LABEL = "By meaning";
/**
 * The most tasks listed by meaning. The closest in meaning isn't always close enough (a search
 * with no task about it still has a closest one), so they come after the words' matches, the
 * closest first, and the list stops at a screenful.
 */
export const MEANING_SHOWN = 20;

/**
 * The tasks close to the search in meaning that its words didn't find, the closest first, that
 * pass the filters: at most `MEANING_SHOWN`.
 */
function byMeaning(data: Data, meaning: Meaning | undefined, byWords: Set<number>, now: number): Task[] {
	if (!meaning || !("ids" in meaning)) return [];
	const out: Task[] = [];
	for (const id of new Set(meaning.ids)) {
		const t = taskById(data, id);
		if (t && !byWords.has(id) && passes(data, t, now)) out.push(t);
		if (out.length >= MEANING_SHOWN) break;
	}
	return out;
}

/**
 * By meaning: what the search's words didn't find but its meaning did, or a line saying why it can't
 * find by meaning (not allowed, or the provider finding by words only) and where to fix it.
 */
function meaningSection(hint?: string): Section {
	return { id: MEANING_SECTION, label: MEANING_LABEL, icon: "sparkles", order: false, add: false, ...(hint && { empty: hint }) };
}

/** The section of a task the person went to that the search, filters or list's length leave out. */
export const PEEK_SECTION = "peek";

/** `view.peek`'s row, unless the list already has the task (or a copy of it). */
function peekRow(data: Data, view: View, rows: Row[], now: number, po: PaneOptions): Row | undefined {
	const t = view.peek === undefined ? undefined : taskById(data, view.peek);
	const listed = (of: Row[]): boolean => of.some((r) => r.id === String(t!.id) || r.id.startsWith(`c${t!.id}@`) || listed(r.children ?? []));
	return t && !listed(rows) ? taskRow(data, t, now, po, PEEK_SECTION) : undefined;
}

export function tasksScreen(stored: Data, view: View, now: number): Node {
	// The viewer's filter row and Subtasks choice stand in for the stored ones.
	// A copy only read while drawn, so lookups by id and in the subtask tree use an index.
	const data: Data = forReading({ ...stored, filters: filterRow(stored, view), subtasks: view.subtasks ?? stored.subtasks });
	const s = search(view.search);
	// The search narrows everything, the filters' counts included.
	const pool = tableOrder(data).filter((t) => matches(data, t, s));
	// Settled and archived tasks pile up: the most recent show, the rest wait in Older, and no
	// more than the open tasks leave room for.
	const passing = pool.filter((t) => passes(data, t, now));
	const room = Math.max(0, LISTED_MAX - passing.filter((t) => !t.archived && t.state !== "settled").length);
	const limit = Math.min(SETTLED_SHOWN + (view.older ?? 0), room);
	const { shown, older } = recentClosed(passing, limit);
	// What the words didn't find but the meaning did, after the words' matches (meaning.ts).
	const meant = byMeaning(data, view.meaning, new Set(pool.map((t) => t.id)), now);
	const hint = view.meaning && "hint" in view.meaning ? view.meaning.hint : undefined;
	const mode = data.subtasks;
	// Tasks that wait on one they need show under it, as copies, instead of in their own section.
	const searching = !!view.search.trim();
	const { own, under } = arrange(shown, waitingIn(data), searching, Math.max(COPIES_MIN, LISTED_MAX - shown.length));
	const waiting: WaitingView = { under, searching };
	const { sections, groupOf } = groupTasks(data, own, now, LOOKS, placement(data, own, mode));
	let rows: Row[];
	const po: PaneOptions = { needLinks: view.needLinks, createRelated: view.createRelated, history: view.history, ...(view.allSeries?.length && { allSeries: new Set(view.allSeries) }) };
	if (mode === "off")
		rows = own.map((t) => {
			const group = groupOf.get(t.id);
			return withWaiting(data, t, taskRow(data, t, now, po, group), waiting, now, po, groupSays(group));
		});
	else {
		// Each group's tasks (in table order) as a tree.
		const groups = new Map<string, Task[]>();
		for (const t of own) {
			const key = groupOf.get(t.id) ?? "";
			groups.set(key, [...(groups.get(key) ?? []), t]);
		}
		rows = [...groups].flatMap(([key, tasks]) => treeRows(data, forest(data, tasks), key || undefined, now, po, waiting));
	}
	rows.push(...meant.map((t) => taskRow(data, t, now, po, MEANING_SECTION)));
	const peek = peekRow(data, view, rows, now, po);
	if (peek) rows.push(peek);
	// The hint (why the search finds by words only) shows in its own section beside the words'
	// matches, and in the empty list's text when there are none.
	const tail = [...(meant.length || (hint && rows.length) ? [meaningSection(meant.length ? undefined : hint)] : []), ...(older.length ? [olderSection(older, room - limit)] : []), ...(peek ? [{ id: PEEK_SECTION, label: "Hidden in this view", icon: "list-filter", order: false, add: false } satisfies Section] : [])];
	const filters = data.filters.map((f) => filterNode(data, f, pool, now));
	return {
		type: "page",
		search: { placeholder: "Search tasks" },
		highlight: s.highlight(),
		filters,
		controls: [{ type: "choice", id: "subtasks", label: "Subtasks", icon: "list-tree", value: mode, options: SUBTASK_OPTIONS }],
		actions: ui.toolbar("tasks"),
		children: [
			{
				type: "table",
				id: "tasks",
				columns: [
					// The first column titles the details drawer, so it's the name.
					{ key: "name", title: "Task", grow: true },
					// Wide enough for "Dec 26, 2025 · overdue"; on a phone it folds into the row's second line ("Due Dec 28") rather than going.
					{ key: "due", title: "Due", width: 200, priority: 2, fold: true },
					{ key: "idle", title: "Idle for", width: 120, priority: 3 },
				],
				appearance: "document",
				...(sections.length && { sections, reorder: true }),
				// A + on each group's header: New task with the group's values (`new-task-in`).
				...(view.needLinks && { tagOpen: ui.action("open-need") }),
				...(sections.length && view.groupAdd && { groupAdd: ui.action("new-task-in") }),
				...(tail.length && { sections: [...sections, ...tail] }),
				...(mode !== "off" && { reorder: true, reorderOnto: "Make it a subtask" }),
				// Copies (a parent standing in another group, a task under what it needs) act as their task.
				contextSelect: true,
				// Kept for older hosts; ToolBelt 0.18 shows the row's actions in the drawer's dock.
				paneButtons: true,
				selectEvents: true,
				// ↵ on a task writes an update in its drawer.
				enter: "write-update",
				rows,
				actions: taskActions(now),
				empty: data.tasks.length
						? { title: "No matching tasks", description: hint ? `Change the search or filters. ${hint}.` : "Change the search or filters.", icon: "search-x" }
						: { title: "No tasks yet", description: "Create one with New task (N).", icon: "list-checks" },
			},
		],
		dialog: view.dialog && ["task", "relate", "snooze", "watch", "updates", "delete", "subtasks", "link"].includes(view.dialog.kind) ? dialogNode(data, view.dialog, now) : undefined,
		// Every task once, for the Related pickers on every row and in the New task dialog.
		// What in World tasks can be connected to, one catalog per type, for World connection.
		...pageCatalogs({ ...(data.relationTypes.length && { [TASK_CATALOG]: taskCatalog(data, now, view.meaningSearch) }), ...subjectCatalogs() }),
	};
}

/** A page's tag catalogs, when it has any. */
const pageCatalogs = (catalogs: Record<string, TagCatalog>): { tagCatalogs?: Record<string, TagCatalog> } => (Object.keys(catalogs).length ? { tagCatalogs: catalogs } : {});

// ── settings screen ─────────────────────────────────────────────────────

const DAY = 1440;
/** Quick picks for the stalling durations, in minutes; each field offers those that fit it. */
const STALL_PRESETS = [30, 60, 4 * 60, DAY, 2 * DAY, 3 * DAY, 7 * DAY];

/**
 * Settings' Stalling section, one form (Toolbelt draws it as its own card): whether tasks stall,
 * after how long, when rows turn amber (always sooner, so its longest choice is just under the
 * stall), how often a stalled task reminds you, and whether weekends count. Durations are edited
 * as days, hours and minutes; each change saves on its own (`setStall`).
 */
export function stallForm(data: Data): Node {
	const s = data.stall;
	const fits = (max: number) => STALL_PRESETS.filter((m) => m <= max).map((value) => ({ value }));
	return ui.form("stall", {
		title: "Stalling",
		description: "Tasks you chose to work on but stopped touching.",
		facts: settingsFacts(data),
		values: { on: s.on, after: s.after, warnAfter: s.warnAfter, remindEvery: s.remindEvery, weekends: s.weekends },
		fields: {
			on: { description: "A task in Working on with no update or edit for a while moves to Stalled, unread. Writing its next step brings it back." },
			after: { min: 2, max: MAX_STALL_MINUTES, presets: fits(MAX_STALL_MINUTES) },
			warnAfter: { min: 1, max: s.after - 1, presets: fits(s.after - 1), description: "Its row says how long it's been untouched, in amber, before it stalls." },
			remindEvery: { min: 1, max: MAX_STALL_MINUTES, presets: [{ value: null }, ...fits(MAX_STALL_MINUTES)], description: "While a task stays stalled, it's marked unread again." },
			weekends: { description: "Off: time on Saturdays and Sundays doesn't count." },
		},
	});
}

/** The Settings page's facts: which of its forms' fields show. */
const settingsFacts = (data: Data) => ({ stalling: data.stall.on, reminders: data.dueSoon.on });

/** Quick picks for when due-date reminders start, in minutes. */
const DUE_SOON_PRESETS = [60, 4 * 60, DAY, 2 * DAY, 3 * DAY, 7 * DAY, 14 * DAY];

/**
 * Settings' Due dates section, next to Stalling: whether tasks not started yet (in the Inbox or To
 * do) remind you as their due date nears, how long before, and how often until it's due. Each
 * change saves on its own (`setDueSoon`).
 */
export function dueSoonForm(data: Data): Node {
	const s = data.dueSoon;
	return ui.form("dueSoon", {
		title: "Due dates",
		description: "Tasks you haven't started as their due date nears.",
		facts: settingsFacts(data),
		values: { on: s.on, before: s.before, remindEvery: s.remindEvery },
		fields: {
			on: { description: "As its due date nears, an open task's title and due date turn amber until it's settled, and one in the Inbox or To do is marked unread, saying how soon." },
			before: { min: 60, max: MAX_STALL_MINUTES, presets: DUE_SOON_PRESETS.map((value) => ({ value })), description: "At least this long before it's due. A task you've had longer warns from halfway between when it got its date and the date (up to 30 days); a task's Warn field sets its own. For a date without a time, counted in days from the start of that day." },
			remindEvery: { min: 1, max: MAX_STALL_MINUTES, presets: [{ value: null }, ...STALL_PRESETS.map((value) => ({ value }))], description: "Until it's due or you start it. Never: only the first reminder." },
		},
	});
}

/** Labels and relation types, each table with its own New button above it; then Stalling and Due dates. */
export function settingsScreen(data: Data, view: View, now: number): Node {
	const uses = (label: Label) => data.tasks.filter((t) => t.labels[label.id] !== undefined).length;
	return {
		type: "page",
		facts: settingsFacts(data),
		summary: `${data.labels.length} labels · ${data.relationTypes.length} relation types`,
		children: [
			{
				type: "card",
				id: "labels",
				title: "Labels",
				description: "Colored attributes a task can carry, one value each.",
				actions: [ui.action("new-label")],
				children: [
					{
						type: "table",
						id: "labels",
						columns: [
							{ key: "name", title: "Label", grow: true },
							{ key: "type", title: "Type", width: 90 },
							{ key: "values", title: "Values", grow: 2, minWidth: 160 },
							{ key: "uses", title: "Tasks", align: "right", width: 70 },
						],
						rows: data.labels.map((label) => ({
							id: `l${label.id}`,
							cells: {
								name: { text: label.name, dot: label.valueColors ? "rainbow" : label.color },
								type: label.type === "bool" ? "Yes/no" : label.freeform ? "Free text" : "Lookup",
								values: label.values.length
									? { text: "", tags: label.values.map((v) => ({ text: v.text, color: colorOf(label, v.text), shade: shadeOf(label, v.text) })), sub: label.freeform ? "and any text" : undefined }
									: { text: label.type === "bool" ? "—" : label.freeform ? "any text" : "none yet", tone: "muted" },
								uses: uses(label),
							},
						})),
						actions: ui.rowActions("labels"),
						empty: { title: "No labels", description: "Create one with New label.", icon: "tag" },
					},
				],
			},
			{
				type: "card",
				id: "relation-types",
				title: "Relation types",
				description: "How one task can relate to another, read from both sides.",
				actions: [ui.action("new-relation-type")],
				children: [
					{
						type: "table",
						id: "relation-types",
						columns: [
							{ key: "name", title: "This task…", grow: true },
							{ key: "inverse", title: "…and back", grow: true },
							{ key: "limit", title: "How many", width: 170 },
							{ key: "uses", title: "Uses", align: "right", width: 70 },
						],
						rows: data.relationTypes.map((t) =>
							// Built-in types drive behavior: renamed, never deleted (the declared rule on Delete).
							ui.row("relation-types", {
								id: `r${t.id}`,
								facts: { builtIn: isBuiltInRelation(t.id) },
								cells: {
									name: { text: t.name, sub: relationTypeSub(t), ...(isBuiltInRelation(t.id) && { marks: [{ icon: "lock", tooltip: "Built in: it can be renamed, not deleted, and its limits are fixed" }] }) },
									inverse: readsBothWays(t) ? { text: "The same both ways" } : { text: t.inverse, ...(t.inverseCalled && { sub: `Shown as ${t.inverseCalled}` }) },
									limit: limitCell(t),
									uses: data.tasks.reduce((n, task) => n + task.relations.filter((r) => r.type === t.id).length, 0),
								},
							}),
						),
						actions: ui.rowActions("relation-types"),
						empty: { title: "No relation types", icon: "link" },
					},
				],
			},
			stallForm(data),
			dueSoonForm(data),
		],
		dialog: view.dialog && ["label", "relationType"].includes(view.dialog.kind) ? dialogNode(data, view.dialog, now) : undefined,
	};
}

/** A relation type's second line in Settings: what a built-in one does or when to use it, and what this task calls the other. */
const relationTypeSub = (t: RelationType) => [BUILT_IN_RELATIONS.find((b) => b.id === t.id)?.role ?? t.use, t.called && `Shown as ${t.called}`].filter(Boolean).join(" · ") || undefined;

/** How many tasks each side of a relation type takes: "Child of one · Parent of many". */
/** The same in Settings' How many column, one side per line. */
const limitCell = (t: RelationType): Cell => {
	const [text, sub] = relationLimits(t).split(" · ");
	return { text: text!, ...(sub && { sub }) };
};

export const relationLimits = (t: Pick<RelationType, "name" | "inverse" | "one" | "inverseOne">) =>
	readsBothWays(t) ? `${t.name} ${t.one ? "one" : "many"}` : `${t.name} ${t.one ? "one" : "many"} · ${t.inverse} ${t.inverseOne ? "one" : "many"}`;

// ── dialogs ─────────────────────────────────────────────────────────────

/**
 * Labels as the pill editor's keys: yes/no labels are flags, text labels pick from their values
 * (free-text ones take any text too), drawn in their shades or their own colors (those keys
 * have no color of their own, so the picker shows them a rainbow dot).
 */
export function tagKeys(data: Data): TagKey[] {
	return data.labels.map((l) => {
		if (l.type === "bool") return { key: String(l.id), label: l.name, color: l.color, flag: true };
		const shades = Object.fromEntries(l.values.flatMap((v) => { const shade = shadeOf(l, v.text); return shade === undefined ? [] : [[v.text, shade]]; }));
		return {
			key: String(l.id),
			label: l.name,
			...(!l.valueColors && { color: l.color }),
			values: l.values.map((v) => v.text),
			freeform: l.freeform,
			...(Object.keys(shades).length && { shades }),
			...(l.valueColors && { colors: Object.fromEntries(l.values.map((v) => [v.text, v.color])) }),
		};
	});
}

export const toTagValues = (labels: Task["labels"]): TagValue[] =>
	Object.entries(labels).map(([key, value]) => (value === true ? { key } : { key, value: String(value) }));

export const fromTagValues = (values: TagValue[]): Task["labels"] => Object.fromEntries(values.map((v) => [v.key, v.value === undefined ? true : v.value]));

export const fieldValue = (value: unknown) => (value === NONE ? "" : value);

const save: Action = { id: "save", label: "Save", primary: true };
const error = (text?: string): Node[] => (text ? [{ type: "text", text, tone: "danger" }] : []);

/**
 * The Schedule dialog for a task: its current start while scheduled, else tomorrow at 9:00, and
 * coming back to its home (`then`, To do once it's accepted) unless told otherwise.
 */
/**
 * Delete's dialog on task `id`. `subtasks`: every task under it goes too (Delete them too) or not
 * (Keep them); `stop`: the series it's the open one of stops (or starts a fresh one). Undefined
 * until picked: neither has a default.
 */
export type DeleteDialog = { kind: "delete"; id: number; subtasks?: boolean; stop?: boolean; error?: string };

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * What Delete takes, in a line or two: the task (and with `subtasks`, every task under it), their
 * updates and relations, and what happens to its series. What happens to its subtasks is the
 * choice under it, which says so itself.
 */
export function deleteSays(data: Data, task: Task, subtasks: boolean | undefined, now: number): string {
	const under = descendantsOf(data, task.id);
	const gone = new Set([task.id, ...(subtasks ? under.map((u) => u.task.id) : [])]);
	const { updates, relations } = deletedWith(data, gone);
	const parts = [updates && count(updates, "update"), relations && count(relations, "relation")].filter(Boolean).join(" and ");
	const lines =
		subtasks && under.length
			? [`#${task.id} and the ${under.length === 1 ? "task" : `${under.length} tasks`} under it go for good${parts ? `, with their ${parts}` : ""}.`]
			: [`#${task.id} goes for good${parts ? `, with its ${parts}` : ""}.`];
	// Under it, a series whose every occurrence goes ends with them.
	const ended = subtasks ? endedSeries(data, gone, task) : [];
	if (ended.length) lines.push(ended.length === 1 ? `The repeat of #${ended[0]!.id} goes with it.` : `The repeats of ${ended.map((t) => `#${t.id}`).join(", ")} go with it.`);
	const s = seriesOf(data, task);
	if (s) {
		const others = occurrencesOf(data, s.id).length - 1;
		if (!others) lines.push("It's its series' only occurrence: the series and its rule go too.");
		// The open one of a list: the question under this says what becomes of its series.
		else if (endsWithArchive(data, task)) lines.push(`Its ${count(others, "settled occurrence")} stay.`);
		else if (freesItsDate(data, task, now)) lines.push("Its date hasn't come yet, so a fresh occurrence, copied from the one before, comes then with this number. To keep this one, use Schedule for its time.");
		else lines.push(`Its series goes on: the other ${count(others, "occurrence")} and the schedule stay.`);
	}
	return lines.join(" ");
}

/** The tasks under `task` in `gone` whose series goes with them: every occurrence of it is in `gone`. */
export function endedSeries(data: Data, gone: ReadonlySet<number>, task: Task): Task[] {
	return descendantsOf(data, task.id)
		.map((u) => u.task)
		.filter((t) => gone.has(t.id) && t.series && occurrencesOf(data, t.series.id).every((o) => gone.has(o.id)));
}

/** Ids as a sentence names them: "#44", "#44 and #45", "#44, #45 and #46". */
const idsSaid = (tasks: Task[]) => {
	const ids = tasks.map((t) => `#${t.id}`);
	return ids.length < 2 ? ids.join("") : `${ids.slice(0, -1).join(", ")} and ${ids.at(-1)}`;
};

/**
 * Delete's questions as the dialog asks them, with each answer's label and what it does: what
 * happens to the tasks under `task` (when it has any), and whether the series it's the open one of
 * goes on (when it repeats as soon as it's settled and has occurrences before it). The approval of
 * an agent's Delete says them in the same words.
 */
export function deleteQuestions(data: Data, task: Task, now?: number): { under?: { question: string; keep: { label: string; description: string }; delete: { label: string; description: string } }; series?: { question: string; fresh: { label: string; description: string }; stop: { label: string; description: string } } } {
	const under = descendantsOf(data, task.id);
	const them = under.length === 1 ? "it" : "them";
	const says = underChoices(data, task, now);
	const s = seriesOf(data, task);
	const before = s && endsWithArchive(data, task) ? occurrencesOf(data, s.id).at(-2) : undefined;
	return {
		...(under.length && {
			under: {
				question: `#${task.id} has ${count(under.length, "task")} under it. What happens to ${them}?`,
				keep: { label: `Keep ${them}`, description: says.keep },
				delete: { label: `Delete ${them} too`, description: says.delete },
			},
		}),
		...(s &&
			before && {
				series: {
					question: `#${task.id} is the open one of a series that makes the next as soon as it's settled. What then?`,
					fresh: { label: "Start a fresh one", description: `A fresh No. ${s.last + 1} takes its place at once, copied from #${before.id}.` },
					stop: { label: "Stop repeating", description: `#${before.id} stays the last one; the settled ones stay a series.` },
				},
			}),
	};
}

/** What each answer to Delete's question about the tasks under `task` does, as its card says it. */
export function underChoices(data: Data, task: Task, now?: number): { keep: string; delete: string } {
	const under = descendantsOf(data, task.id);
	const back = now === undefined ? undefined : goesBack(data, task, now);
	const kids = childrenOf(data, task.id).filter((t) => !back?.ids.includes(t.id));
	const deeper = under.length > kids.length + (back?.ids.length ?? 0);
	const named = kids.length <= 3 ? idsSaid(kids) : `Its ${kids.length} subtasks`;
	const backSaid = back && `${back.ids.length === 1 ? "Its open subtask goes" : `Its ${back.ids.length} open subtasks go`} back to #${back.to}`;
	const keep = kids.length ? `${named} ${kids.length === 1 ? "moves" : "move"} to the top level` : undefined;
	return {
		keep: `${[backSaid, backSaid && keep ? keep.charAt(0).toLowerCase() + keep.slice(1) : keep].filter(Boolean).join("; ")}${deeper ? "; theirs stay under them" : ""}.`,
		delete: under.length === 1 ? `It goes with #${task.id}: 2 tasks in all.` : `${under.length === 2 ? "Both" : `All ${under.length}`} go with #${task.id}${deeper ? ", at every level" : ""}: ${under.length + 1} tasks in all.`,
	};
}

/** What new subtasks of `parent` take from it: the labels it has that copy into subtasks, by name ("" when none). */
function subtaskLabels(data: Data, parent: Task): string {
	const names = data.labels.filter((l) => parent.labels[l.id] !== undefined && copiesInto(l, "subtasks")).map((l) => l.name);
	if (!names.length) return "";
	return ` with #${parent.id}'s ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]}`;
}

/**
 * A pasted list, before its lines become subtasks: the task they go under, drawn to stand out as
 * Delete draws its task, and the lines nested as they'll be, each with Leave out (or Put back).
 * Some start left out, saying why: ticked already, an open subtask has the name, the list's title.
 * The button counts what it adds.
 */
export function subtasksDialog(data: Data, dialog: SubtasksDialog, now: number): DialogNode {
	const parent = taskById(data, dialog.id);
	if (!parent) return { id: "subtasks", title: "Add subtasks", actions: [{ id: "add-listed", label: "Add", primary: true, disabled: true }], children: error(`#${dialog.id} no longer exists.`) };
	const out = new Set(dialog.out);
	const adds = keptLines(dialog.lines, out).length;
	return {
		id: "subtasks",
		title: "Add these as subtasks?",
		actions: [{ id: "add-listed", label: adds === 1 ? "Add 1 subtask" : `Add ${adds} subtasks`, primary: true, disabled: adds === 0 }],
		children: [
			...error(dialog.error),
			{ type: "list", id: "subtasks-parent", appearance: "subject", items: [{ ...relatedItem(data, parent, now), id: `t${parent.id}` }] },
			{ type: "text", text: `Each starts in the Inbox${subtaskLabels(data, parent)}. A line left out takes nothing with it: the lines under it move up.` },
			{
				type: "card",
				id: "subtasks-lines",
				boxed: true,
				title: count(dialog.lines.length, "line"),
				children: [
					{
						type: "list",
						id: "subtasks-lines",
						items: dialog.lines.map((line, i) => {
							const left = out.has(i);
							const why = left ? (leftOutWhy(data, dialog.id, dialog.lines, i) ?? "Left out") : undefined;
							return {
								id: `l${i}`,
								title: line.name,
								...(line.depth > 0 && { number: `${"\u2003".repeat(line.depth - 1)}↳` }),
								...(why && { meta: why, titleStyle: { color: "muted" as const } }),
								actions: [left ? SUBTASK_PUT_BACK : SUBTASK_LEAVE_OUT],
							};
						}),
					},
				],
			},
			...(dialog.more ? [{ type: "text" as const, text: `Only the first ${MAX_SUBTASKS_AT_ONCE} lines can be added at once: ${count(dialog.more, "more line")} left off.`, tone: "warning" as const }] : []),
		],
	};
}
const SUBTASK_LEAVE_OUT: Action = { id: "subtask-leave-out", label: "Leave out", icon: "minus", key: "x" };
const SUBTASK_PUT_BACK: Action = { id: "subtask-put-back", label: "Put back", icon: "plus", key: "x" };

/**
 * Delete: the task it deletes, drawn to stand out (`appearance: "subject"`) as its row shows it
 * (its id before the title, an occurrence's period after it), what goes with it, and when it has
 * subtasks, the question what happens to them, answered by two cards that each say what they do
 * (Keep them, or Delete them too; neither picked at first), and every task under it, nested as in
 * the table, in a frame titled for them, each saying what will happen to it once one is picked.
 * The open one of a series that repeats as soon as it's settled asks too, with neither picked.
 * Delete waits for every question to be answered.
 * A long tree scrolls with the dialog's body; the title and buttons stay.
 */
function deleteDialog(data: Data, dialog: DeleteDialog, now: number): DialogNode {
	const task = taskById(data, dialog.id);
	if (!task) return ui.dialog("delete", { facts: { branch: false }, submit: { disabled: true }, children: error(`#${dialog.id} no longer exists.`) });
	const under = descendantsOf(data, task.id);
	const on = dialog.subtasks === true && under.length > 0;
	const picked = dialog.subtasks !== undefined;
	const asks = deleteQuestions(data, task, now);
	const back = goesBack(data, task, now);
	// The open one of a series that repeats as soon as it's settled: does the series go on?
	const atOnce = asks.series !== undefined;
	const series: Node[] = asks.series
		? [
				ui.form("delete-series", {
					facts: { atOnce: true },
					values: { then: dialog.stop === undefined ? "" : dialog.stop ? "stop" : "fresh" },
					fields: {
						then: {
							label: asks.series.question,
							appearance: "cards",
							options: [
								{ value: "fresh", ...asks.series.fresh },
								{ value: "stop", ...asks.series.stop },
							],
						},
					},
				}),
			]
		: [];
	const tree: Node[] = under.length
		? [
				ui.form("delete", {
					facts: { branch: true },
					values: { subtasks: picked ? (on ? "delete" : "keep") : "" },
					fields: {
						subtasks: {
							label: asks.under!.question,
							appearance: "cards",
							options: [
								{ value: "keep", ...asks.under!.keep },
								{ value: "delete", ...asks.under!.delete, tone: "danger" },
							],
						},
					},
				}),
				// The tasks the question is about, framed and titled for what they are; red once they go.
				{
					type: "card",
					id: "delete-under",
					// A box in the dialog, not a section: the tasks read as one thing.
					boxed: true,
					title: `${count(under.length, "task")} under it`,
					...(on && { tone: "danger" as const }),
					children: [
						{
							type: "list",
							id: "delete-under-tasks",
							items: under.map(({ task: t, depth }) => ({
								id: `u${t.id}`,
								title: t.name,
								// Named as in the table: its id before the title, an occurrence's period after it.
								prefix: { text: `#${t.id}` },
								...periodSuffix(data, t, now),
								// Nested as in the table: each level a step further in.
								...(depth > 0 && { number: `${"\u2003".repeat(depth - 1)}↳` }),
								// What will happen once Delete is pressed: nothing has happened yet, and nothing is said before a pick.
								...(picked && { meta: on ? "Will be deleted" : depth === 0 && back?.ids.includes(t.id) ? `Will go back to #${back.to}` : depth === 0 ? "Will move to the top level" : `Will stay under #${parentOf(data, t.id)}` }),
								...(on && { titleStyle: { color: "danger" as const } }),
							})),
						},
					],
				},
			]
		: [];
	return ui.dialog("delete", {
		facts: { branch: under.length > 0, atOnce },
		submit: { label: on ? (under.length === 1 ? "Delete task and subtask" : "Delete task and subtasks") : "Delete task", tone: "destructive", icon: "trash-2", disabled: deleteNeeds(data, task.id, dialog) !== undefined },
		children: [
			...error(dialog.error),
			{ type: "list", id: "delete-task", appearance: "subject", items: [{ ...relatedItem(data, task, now), id: `t${task.id}` }] },
			{ type: "text", text: deleteSays(data, task, on, now) },
			...series,
			...tree,
		],
	});
}

export function snoozeDialog(task: Task, now: number, then: "todo" | "inbox" = homeOf(task)): SnoozeDialog {
	const until = task.state === "snoozed" && task.snoozedUntil && task.snoozedUntil > now ? toLocalInput(task.snoozedUntil) : defaultSnooze(now);
	return { kind: "snooze", id: task.id, until, then };
}

/** Start dates ahead of a due date, while they're still ahead: the day before, 3 days and a week before, at 9:00. */
function beforeDue(due: string | undefined, now: number) {
	if (!due) return [];
	const [y, m, d] = due.slice(0, 10).split("-").map(Number);
	return [
		{ label: "Day before due", days: 1 },
		{ label: "3 days before due", days: 3 },
		{ label: "1 week before due", days: 7 },
	]
		.map((p) => ({ label: p.label, at: new Date(y!, m! - 1, d! - p.days, 9, 0).getTime() }))
		.filter((p) => p.at > now)
		.map((p) => ({ label: p.label, value: toLocalInput(p.at) }));
}

/** The default custom snooze: tomorrow at 9:00, local time. */
export function defaultSnooze(now: number) {
	return `${shiftDate(dayOf(now), 1)}T09:00`;
}

function dialogNode(data: Data, dialog: Dialog, now: number): DialogNode {
	switch (dialog.kind) {
		case "task": {
			const d = dialog.draft;
			const error_ = error(dialog.error);
			const repeat = dialog.repeat ? repeatDrawn(dialog.repeat, d.due || undefined, data) : undefined;
			const facts = { ...repeatFacts(dialog.repeat ?? repeatDraft(), dialogDue(data, dialog.id, d.due)), ...(!dialog.id && choosesSubjects() && { subjects: true }) };
			const drawn = {
				name: { placeholder: "What needs doing" },
				due: { placeholder: "No due date", description: "Optional. Without a time, it's due at the end of the day." },
				...repeat?.fields,
				labels: { keys: tagKeys(data) },
				desc: { markdown: true, rows: 8, placeholder: "Markdown: # heading, **bold**, - list, [link](https://…)" },
			};
			const values = { name: d.name, due: d.due, ...repeat?.values, labels: toTagValues(d.labels), desc: d.desc };
			if (dialog.id) {
				// Edit: the person's dialog (agents set a task's fields in its drawer), with the draft's
				// fields but its Workflow and Related, which the drawer and the task's actions change.
				const form = ui.form("task-draft", { facts, values, fields: drawn });
				return { id: "task-edit", title: "Edit task", wide: true, resizable: true, actions: [save], children: [...error_, { ...form, fields: form.fields.filter((f) => f.id !== "state" && f.id !== "related" && f.id !== "about" && (dialog.repeat || !f.id.startsWith("repeat"))) }] };
			}
			// A new task can start anywhere in the workflow and with relations, as the drawer sets them.
			const start = dialog.start ?? newTaskStart();
			return ui.dialog("task", {
				facts,
				wide: true,
				resizable: true,
				submit: { label: "Save" },
				children: [
					...error_,
					// Not `task`: that's the drawer's form, which saves as it changes.
					ui.form("task-draft", {
						facts,
						values: { ...values, state: start.state, related: start.related, about: start.about ?? [] },
						fields: { ...drawn, ...(choosesSubjects() && { about: { keys: subjectKeys() } }), state: { description: start.state === "snoozed" || start.state === "watching" ? "Saving asks when to bring it back." : undefined }, related: { keys: relatedKeys(data) } },
					}),
				],
			});
		}
		case "relate": {
			const others = data.tasks.filter((t) => t.id !== dialog.from);
			return {
				id: "relate",
				title: `Relate ${taskName(data, dialog.from)}`,
				actions: [{ ...save, label: "Relate", disabled: !dialog.to }],
				children: [
					...error(dialog.error),
					{
						type: "form",
						id: "relate",
						fields: [
							{
								type: "select",
								id: "type",
								label: "Relation",
								description: "As it will read on this task: Parent, Child, Needs…",
								value: dialog.type,
								options: data.relationTypes.flatMap((t) =>
									t.inverse === t.name ? [{ value: t.id, label: t.name }] : [{ value: t.id, label: t.name }, { value: `~${t.id}`, label: t.inverse }],
								),
							},
							{
								type: "combobox",
								id: "to",
								label: "Task",
								value: dialog.to,
								placeholder: others.length ? "Choose a task" : "No other tasks",
								options: others.map((t) => ({ value: String(t.id), label: t.name, sub: `#${t.id}${t.state === "settled" ? " · settled" : ""}` })),
							},
						],
					},
				],
			};
		}
		case "snooze": {
			const choices = snoozeChoices(now);
			const due = taskById(data, dialog.id)?.due;
			return ui.dialog("snooze", {
				values: { task: taskName(data, dialog.id) },
				description: `Out of sight until then. It comes back to the top of ${dialog.then === "todo" ? "To do" : "the Inbox"}, marked unread; its due date arriving brings it back sooner.`,
				submit: { label: "Schedule", disabled: !dialog.until },
				children: [
					...error(dialog.error),
					ui.form("snooze", {
						values: { until: dialog.until, then: dialog.then },
						fields: { until: { placeholder: "Pick when it comes back", presets: [...choices.map((c) => ({ label: c.label, value: toLocalInput(c.until) })), ...beforeDue(due, now)], description: "A date alone means 9:00 that day." } },
					}),
				],
			});
		}
		case "watch": {
			const repeat = REPEATS.find((r) => r.id === dialog.repeat);
			const known = waitingOn(data);
			const facts = { reminders: dialog.repeat !== "none", checkIn: !!dialog.checkIn };
			return ui.dialog("watch", {
				values: { title: dialog.checkIn ? `Check in · ${taskName(data, dialog.id)}` : `Watch ${taskName(data, dialog.id)}` },
				facts,
				description: dialog.checkIn
					? "Still waiting? It goes back to Watching until the next check-in, proposed on its schedule. The check is logged as an update."
					: "Out of your hands for now. At each check-in it comes back to the top of To do, unread, saying why; W sends it back here, P starts working on it.",
				submit: { label: dialog.checkIn ? "Keep watching" : "Watch" },
				children: [
					...error(dialog.error),
					ui.form("watch", {
						facts,
						values: { on: dialog.on, repeat: dialog.repeat, next: dialog.next, note: dialog.note },
						fields: {
							on: { placeholder: "Who or what (optional)", options: known.map((v) => ({ value: v, label: v })) },
							next: {
								label: dialog.checkIn ? "Next check-in" : repeat?.every ? "First check-in" : "Check in on",
								placeholder: "Pick when to check in",
								presets: checkPresets(now),
								description: repeat?.every ? `Then ${cadenceLabel(repeat.every).toLowerCase()}, on the same day and time. A date alone means 9:00.` : "A date alone means 9:00 that day.",
							},
							note: { markdown: true, rows: 3, placeholder: "Optional. Saved with the check in the updates." },
						},
					}),
				],
			});
		}
		case "label":
			return labelDialog(data, dialog);
		case "updates":
			return updatesDialog(data, dialog);
		case "subtasks":
			return subtasksDialog(data, dialog, now);
		case "delete":
			return deleteDialog(data, dialog, now);
		case "relationType":
			return relationTypeDialog(data, dialog);
		case "link":
			return linkDialog(data, dialog, now);
	}
}

/**
 * A task's updates: a composer (or the update being edited) above the timeline, newest first.
 * ⌘↵ adds or saves, E edits the focused update, ⌫ deletes it. The composer's field id changes
 * with every added update so it mounts fresh, empty and focused.
 */
function updatesDialog(data: Data, dialog: Extract<Dialog, { kind: "updates" }>): DialogNode {
	const task = taskById(data, dialog.id);
	const list = task ? updatesOf(task) : [];
	const e = dialog.editing;
	// On a stalled task, the next update is its next step, and saving it brings the task back.
	const resume = !e && !!dialog.resume;
	const form: Node = e
		? {
				type: "form",
				id: "update-edit",
				fields: [
					{ type: "textarea", id: `edit-text-${e.update}`, label: "Update", value: e.text, markdown: true, rows: 5, autofocus: true },
					{ type: "datetime", id: "edit-added", label: "Added", value: e.added, placeholder: "Pick a date and time" },
					{ type: "datetime", id: "edit-updated", label: "Last updated", value: e.updated, placeholder: "Pick a date and time", description: "Moves to now by itself when you change the text, unless you set it here." },
				],
			}
		: {
				type: "form",
				id: "update-new",
				fields: [
					{
						type: "textarea",
						id: `text-${data.nextUpdateId}`,
						label: "Update",
						value: dialog.draft,
						markdown: true,
						rows: 4,
						autofocus: true,
						placeholder: resume ? "Next: …" : "What changed? Markdown works: **bold**, - lists, [links](https://…)",
					},
				],
			};
	return {
		id: "updates",
		title: e ? `Edit update · ${taskName(data, dialog.id)}` : resume ? `Next step · ${taskName(data, dialog.id)}` : `Updates · ${taskName(data, dialog.id)}`,
		description: e
			? undefined
			: resume
				? "What's the smallest next step? Saving it moves the task back to Working on."
				: "Newest first. ⌘↵ adds it. Tab to the list, then E edits and ⌫ deletes.",
		wide: true,
		resizable: true,
		actions: e
			? [
					{ id: "update-back", label: e.closeAfter ? "Discard" : "Back to updates", icon: "arrow-left" },
					{ id: "save", label: "Save update", primary: true },
				]
			: [{ id: "save", label: resume ? "Back to work" : "Add update", primary: true, icon: resume ? "play" : "message-square-plus" }],
		children: [
			...error(dialog.error),
			form,
			{
				type: "timeline",
				id: "updates",
				entries: list.map(updateEntry),
				actions: [
					{ id: "edit-update", label: "Edit", icon: "pencil", key: "e" },
					{ id: "delete-update", label: "Delete", icon: "trash-2", tone: "destructive", confirm: "Delete this update?" },
				],
				selected: e ? String(e.update) : undefined,
				empty: { title: "No updates yet", description: "Record progress as it happens. The newest update comes first.", icon: "history" },
			},
		],
	};
}

// ── lines ───────────────────────────────────────────────────────────────

/** The latest update's first line, for a line's facts, after the agent's name when an agent wrote it. */
const latestUpdate = (t: Task) => {
	const u = updatesOf(t)[0];
	const text = u && snippet(u.text);
	return text && u.by && u.by !== ME ? `${u.by}: ${text}` : text;
};

/** "Due yesterday", "Due today · 5:00 PM", "Due Fri, Nov 20": a due date as a line's reason. */
const dueLine = (due: string, now: number) => `Due ${friendlyDue(due, now).replace(/^(Today|Tomorrow|Yesterday)/, (w) => w.toLowerCase())}`;

/**
 * A line's buttons, by the task's state: its main move first, then Settle and Until tomorrow.
 * Each is a move that happens in place and offers Undo, but the two that ask something first
 * (`leaves`): a stalled task's next step and watching a task again after its check-in, which
 * open their box on the Tasks screen.
 */
function lineActions(t: Task): LineAction[] {
	const settle = { id: "settle", label: "Settle" };
	const tomorrow = { id: "snooze:tomorrow", label: "Until tomorrow" };
	if (t.state === "working") return [{ id: "done", label: "Done for now" }, settle, tomorrow];
	if (t.state === "stalled") return [{ id: "resume", label: "Write the next step", leaves: true }, settle, tomorrow];
	const work = { id: "work", label: "Work" };
	// Back from Watching for its check-in: watching it again says you're still waiting.
	return t.watch ? [work, { id: "watch", label: "Keep watching", leaves: true }, settle] : [work, settle, tomorrow];
}

/**
 * OnTrack's lines in ToolBelt's menu bar popover: the tasks in the Inbox, To do, Working on and
 * Stalled that need a look, most pressing first, `LINE_LIMITS.lines` at most. Overdue tasks are
 * `late` since their due time, longest overdue first; tasks due later today are `soon`, at
 * their time when they have one; the other unread tasks say why they came back (`later`, or
 * `late` when that is "Due now"), in the table's order. Scheduled and Watching tasks have no
 * line, though the badge counts them: they're out of the way until their time, which is what a
 * line's Until tomorrow asks for. A line's id is its task's row id on the Tasks screen.
 */
export function taskLines(data: Data, now: number): Line[] {
	const today = dayOf(now);
	const open = (["inbox", "todo", "working", "stalled"] as const).flatMap((s) => inSection(data, s));
	const ranks = { waiting: 0, late: 0, soon: 1, later: 2 } as const;
	return open
		.flatMap((t, index) => {
			const overdue = isOverdue(t, now);
			const dueToday = !overdue && !!t.due && t.due.slice(0, 10) === today;
			if (!overdue && !dueToday && !t.unread) return [];
			const why = t.unread ? t.unreadReason : undefined;
			const due = overdue || dueToday ? dueLine(t.due!, now) : undefined;
			// "Due now": its time came this minute, before it counts as overdue.
			const dueNow = !overdue && !!why?.startsWith("Due now");
			const urgency: Line["urgency"] = overdue || dueNow ? "late" : dueToday ? "soon" : "later";
			const at = overdue || (dueToday && t.due!.includes("T")) ? dueAt(t.due!) : undefined;
			const labels = tags(data, t).map((tag) => tag.text);
			const since = workingSince(t);
			const note = snippet(t.desc);
			const update = latestUpdate(t);
			const period = occurrencePeriod(data, t, now);
			const facts = [
				...(t.due ? [{ label: "Due", value: friendlyDue(t.due, now) }] : []),
				{ label: "Status", value: since ? `${STATUS_LABELS.working} · ${spent(now - since)}` : STATUS_LABELS[t.state] },
				...(labels.length ? [{ label: "Labels", value: labels.join(" · ") }] : []),
				...(t.watch?.on ? [{ label: "Waiting on", value: t.watch.on }] : []),
				...(period ? [{ label: "Repeats", value: period }] : []),
				...(update ? [{ label: "Latest update", value: update }] : []),
			];
			const line: Line = {
				id: String(t.id),
				title: t.name,
				// The due date first; what else brought it back after it, unless that is the due date too.
				reason: dueNow ? why : [due, why && !(due && why.startsWith("Due")) ? why : undefined].filter(Boolean).join(" · ") || "Unread",
				urgency,
				...(at !== undefined && { at }),
				...(labels[0] && { tag: labels[0] }),
				detail: { ...(note && { note }), facts },
				actions: lineActions(t),
			};
			return [{ line, rank: ranks[urgency], when: t.due && (overdue || dueToday) ? dueAt(t.due) : Infinity, index }];
		})
		.sort((a, b) => a.rank - b.rank || a.when - b.when || a.index - b.index)
		.slice(0, LINE_LIMITS.lines)
		.map((x) => x.line);
}

/**
 * The label editor, in four parts: what it is (name, type), its values (a list to add to,
 * rename, reorder and recolor; whether tasks can add more), how it's colored (one color,
 * optionally shaded, or each value its own) and which new tasks it copies into (subtasks, a
 * series' next occurrence). Settings that don't apply are left out.
 */
function labelDialog(data: Data, dialog: Extract<Dialog, { kind: "label" }>): DialogNode {
	const d = dialog.draft;
	const label = dialog.id ? data.labels.find((l) => l.id === dialog.id) : undefined;
	const counts = label ? valueCounts(data, label) : new Map<string, number>();
	// Saving an edit that takes values off tasks asks first (and still offers Undo): the Save that asks is an action of its own.
	const lost = label ? labelLosses(data, label.id, labelInput(d)) : { tasks: 0, values: [] };
	const facts = labelFacts(data, dialog);
	const question = `${lost.tasks === 1 ? "1 task loses its" : `${lost.tasks} tasks lose their`} ${label?.name ?? ""} value (${lost.values.slice(0, 5).join(", ")}${lost.values.length > 5 ? ", …" : ""}). Save anyway?`;
	return ui.dialog("label", {
		values: { title: label ? `Edit ${label.name}` : "New label" },
		facts,
		submit: { label: "Save", ...(lost.tasks && { confirm: question }) },
		children: [
			...error(dialog.error),
			// Text or Yes/no: two short, exclusive choices, side by side (a dropdown on older hosts).
			ui.form("label", { values: { name: d.name, type: d.type }, fields: { name: { placeholder: "Priority" }, type: { appearance: "segmented" } } }),
			...(d.type === "string"
				? [
						ui.form("label-values", {
							facts,
							values: { values: d.values.map((v) => ({ key: v.key, text: v.text, ...(d.valueColors && { color: v.color }), ...(label && { count: counts.get(v.from ?? "") ?? 0 }) })), freeform: d.freeform },
							fields: {
								values: { colors: d.valueColors, reorder: true, placeholder: "Add value", ...(label && { description: "Renaming a value renames it on its tasks; removing one takes it off them." }) },
								freeform: { description: "Tasks can use new values, which join the list." },
							},
						}),
					]
				: []),
			ui.form("label-color", {
				facts,
				values: { valueColors: d.valueColors ? "each" : "one", color: d.color, shades: d.shades || NONE },
				fields: {
					valueColors: { ...(d.valueColors && { description: "Change a value's color with its dot. New values get the color the label uses least." }) },
					color: { label: d.type === "string" ? "Label color" : "Color" },
					shades: { description: "Shades the values in list order (High · Medium · Low)." },
				},
			}),
			ui.form("label-copy", {
				values: { copySubtasks: d.copySubtasks, copySeries: d.copySeries },
				fields: {
					copySubtasks: { description: "A subtask added under a task with this label gets its value too." },
					copySeries: { description: "A repeating task's next occurrence, and its subtasks, keep the value the one before had." },
				},
			}),
		],
	});
}

/** The label editor's facts: which of its settings apply to the draft, and whether saving it takes values off tasks. */
export function labelFacts(data: Data, dialog: Extract<Dialog, { kind: "label" }>): Facts {
	const d = dialog.draft;
	const text = d.type === "string";
	const loses = dialog.id !== undefined && data.labels.some((l) => l.id === dialog.id) && labelLosses(data, dialog.id, labelInput(d)).tasks > 0;
	return { text, ownColors: text && d.valueColors, several: d.values.length > 1, loses };
}

/** How many, as the count selects hold it. */
const COUNT = (one: boolean) => (one ? "one" : "many");

/**
 * The relation type editor: one sentence from each task, top to bottom (how this task relates,
 * to how many, what it calls the other one), When to use, Reads the same both ways (which leaves
 * out the other task's sentence), and what it will read like. A built-in type's limits are fixed
 * and said instead. Tightening a limit that tasks are over lists them, each choosing the relation
 * it keeps; Save removes the rest.
 */
function relationTypeDialog(data: Data, dialog: Extract<Dialog, { kind: "relationType" }>): DialogNode {
	const d = dialog.draft;
	const builtIn = BUILT_IN_RELATIONS.find((b) => b.id === dialog.id);
	const facts = relationTypeFacts(dialog);
	const conflicts = relationConflicts(data, relationTypeInput(dialog.id, d));
	const names = draftNames(d);
	const ref = (id: number) => {
		const t = taskById(data, id);
		return t ? `#${t.id} ${t.name}` : `#${id}`;
	};
	const removed = conflicts.reduce((n, c) => n + c.partners.length - 1, 0);
	return ui.dialog("relationType", {
		values: { title: dialog.id ? "Edit relation type" : "New relation type" },
		facts,
		submit: { label: removed ? `Save and remove ${plural(removed, "relation")}` : "Save" },
		children: [
			...error(dialog.error),
			// What the type will read like, first and apart from the fields, in a tinted box: the
			// sentences the fields below make, changing as they're filled in.
			{ type: "card", id: "relationType-example", title: "How it reads", tone: "info", boxed: true, children: [{ type: "markdown", text: relationTypeExample(d) }] },
			ui.form("relationType", {
				facts,
				title: "This task",
				values: { name: d.name, one: COUNT(d.one), called: d.called, use: d.use, both: d.both },
				fields: {
					name: { placeholder: "Child of", description: "How this task relates to the other one, read from this task." },
					// Many or One, side by side.
					one: { appearance: "segmented", ...(d.both && { description: "One: tasks pair up, each related this way to one other at most." }) },
					called: { placeholder: d.one ? "Parent" : "Parents", description: `Optional. What this task calls the other ${d.one ? "one" : "ones"}. Empty: the name.` },
					use: { placeholder: "Use when this task is one step of a bigger task.", description: "Optional. Shown when choosing a relation, and read by agents." },
					both: { description: "Like Related to: one name, the same from either task." },
				},
			}),
			// Its declaration shows it only while the type reads differently each way.
			...(d.both
				? []
				: [
						ui.form("relationType-other", {
							facts,
							title: "The other task",
							values: { inverse: d.inverse, inverseOne: COUNT(d.inverseOne), inverseCalled: d.inverseCalled },
							fields: {
								inverse: { placeholder: "Parent of", description: "How the other task relates back to this one." },
								inverseOne: { appearance: "segmented" },
								inverseCalled: { placeholder: d.inverseOne ? "Child" : "Children", description: `Optional. What the other task calls ${d.inverseOne ? "this one" : "these"}. Empty: the name.` },
							},
						}),
					]),
			...(builtIn ? [{ type: "text" as const, text: `Built in: ${relationLimits({ ...names, one: builtIn.one, inverseOne: builtIn.inverseOne })}. Its names can change, not its limits.` }] : []),
			...(conflicts.length
				? [
						{
							type: "form" as const,
							id: "relationType-keep",
							title: "Over the new limit",
							description: `${plural(conflicts.length, "task")} ${conflicts.length === 1 ? "has" : "have"} more than the new limit. Choose the relation each keeps: Save removes the other ${plural(removed, "relation")}.`,
							fields: conflicts.map((c) => ({
								type: "select" as const,
								id: c.key,
								label: `${ref(c.task)} keeps${(c.inverse ? names.inverseCalled : names.called) ? ` its ${c.inverse ? names.inverseCalled : names.called}` : ""}`,
								value: String(c.partners.includes(dialog.keep[c.key]!) ? dialog.keep[c.key] : c.partners[0]),
								options: c.partners.map((p) => ({ value: String(p), label: ref(p) })),
							})),
						},
					]
				: []),
		],
	});
}

/** A draft's names as a relation type's, for wording: "…" for one not given yet. */
const draftNames = (d: RelationTypeDraft): Pick<RelationType, "name" | "inverse" | "called" | "inverseCalled" | "one" | "inverseOne"> => {
	const name = d.name.trim() || "…";
	return {
		name,
		inverse: d.both ? name : d.inverse.trim() || "…",
		...(d.called.trim() && { called: d.called.trim() }),
		...(!d.both && d.inverseCalled.trim() && { inverseCalled: d.inverseCalled.trim() }),
		...(d.one && { one: true as const }),
		...(!d.both && d.inverseOne && { inverseOne: true as const }),
	};
};

/** The relation type editor's facts: whether it reads the same both ways, and whether it's built in (its limits fixed). */
export const relationTypeFacts = (dialog: Extract<Dialog, { kind: "relationType" }>): Facts => ({ both: dialog.draft.both, builtIn: !!dialog.id && isBuiltInRelation(dialog.id) });

/**
 * What a relation type will read like, with example tasks, and its limits: "**#23** Child of
 * **#12** (its Parent) · **#12** Parent of **#23**, #24 (its Children)".
 */
export function relationTypeExample(d: RelationTypeDraft): string {
	const t = { id: "", ...draftNames(d) };
	const md = (s: string) => s.replace(/[\\*_`[\]<>#]/g, "\\$&");
	const its = (inverse: boolean) => {
		const called = calledFrom(t, inverse);
		return called === (inverse ? t.inverse : t.name) ? "" : ` (its ${md(called)})`;
	};
	const lines = [`**#23** ${md(t.name)} **#12**${d.one ? "" : ", **#13**"}${its(false)}`];
	if (!d.both) lines.push(`**#12** ${md(t.inverse)} **#23**${d.inverseOne ? "" : ", **#24**"}${its(true)}`);
	const limits = d.both
		? d.one
			? "Each task is related this way to one other at most."
			: "Any number of tasks."
		: [d.one && `${md(t.name)}: one task at most.`, d.inverseOne && `${md(t.inverse)}: one task at most.`].filter(Boolean).join(" ") || "Any number of tasks each way.";
	return [...lines, limits].join("\n\n");
}
