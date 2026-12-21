// What an agent's run of an action would do, in OnTrack's words, before the person is asked to
// allow it (approval previews). Pure and side-effect free: each description runs the model's own
// functions on a copy of the data and compares, so it says what the event would really do (and
// declines with the model's message when the event would be refused). Marks point at what
// changes in the details ToolBelt keeps for View details: the drawer's Workflow field (form
// `task`, field `state`), a dialog's fields, or the task's row.
import { describeRecurrence, PREVIEW_LIMITS, SUMMARY_LIMITS, type PreviewMark, type PreviewResult, type PreviewSummary, type SummaryChip, type SummaryChoice, type SummaryRow } from "@toolbelt/sdk";
import { seenOf, targetOf } from "./declared";
import { normalPolicy, policyWords } from "./links";
import { STATUS_LABELS } from "./display";
import * as life from "./lifecycle";
import * as model from "./model";
import { InvalidInput, type Data, type Task, type TaskState } from "./model";
import { canSettleStop, deleteQuestions, draftRepeats, endedSeries, friendlyDue, periodSuffix, labelInput, newTaskStart, relationLimits, relationTypeInput, repeatDraft, REPEATS, relatedId, stateLabel, type Dialog, type RepeatDraft, type WatchDialog } from "./ui";

/** When a Schedule dialog's draft brings the task back (its date at 9:00 when it has no time). */
export function snoozeUntil(dialog: Extract<Dialog, { kind: "snooze" }>): number {
	const due = model.parseDue(dialog.until) ?? "";
	if (!due) throw new InvalidInput("Choose when it should come back.");
	return model.dueAt(due.includes("T") ? due : `${due}T09:00`);
}

/** The watch a Watch dialog's draft saves. */
export function watchInput(dialog: WatchDialog): life.WatchInput {
	const repeat = REPEATS.find((r) => r.id === dialog.repeat) ?? REPEATS[0]!;
	let next: number | undefined;
	if (repeat.id !== "none") {
		const due = model.parseDue(dialog.next) ?? "";
		if (!due) throw new InvalidInput("Choose when to check in, or No reminders.");
		next = model.dueAt(due.includes("T") ? due : `${due}T09:00`);
	}
	return { on: dialog.on, every: repeat.every, next, note: dialog.note };
}

/** The task a row event names: its `rowId` ("12"; Settings' rows have a letter first). */
export const rowTask = (payload: any) => Number(String(payload?.rowId ?? "").replace(/^[lr]/, ""));

/** Text as Markdown shows it literally: no emphasis, code or links from a name. */
const esc = (s: string) => s.replace(/[\\`*_[\]<>]/g, "\\$&");
/** A task as the prose names it: **#12 Buy milk**. */
const ref = (task: Pick<Task, "id" | "name">) => `**#${task.id} ${esc(task.name)}**`;
/** "Mon, Nov 30, 9:00 AM": a concrete local moment. */
export const moment = (ms: number) => new Date(ms).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const stateName = (s: TaskState) => STATUS_LABELS[s];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Text quoted as a value: a code block whose fence no line of it can close. */
function quote(text: string, max = 1_200) {
	const shown = text.length > max ? `${text.slice(0, max - 1)}…` : text;
	const longest = Math.max(0, ...(shown.match(/`+/g) ?? []).map((m) => m.length));
	const fence = "`".repeat(Math.max(3, longest + 1));
	return `${fence}\n${shown}\n${fence}`;
}

/** At most `max` list lines, then how many more. */
function bullets(lines: string[], max = 12) {
	const shown = lines.slice(0, max).map((l) => `- ${l}`);
	if (lines.length > max) shown.push(`- and ${lines.length - max} more`);
	return shown.join("\n");
}

/** A summary's text within the host's limit (a description's, when `long`). */
const fit = (s: string, long = false) => {
	const max = long ? SUMMARY_LIMITS.long : SUMMARY_LIMITS.text;
	return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** The lucide icon of each workflow state on an approval's chips (the screen's own are plugin assets). */
const STATE_CHIP_ICONS: Record<TaskState, string> = { inbox: "inbox", todo: "circle-dot", working: "play", stalled: "pause", snoozed: "alarm-clock", watching: "eye", settled: "circle-check" };

/** A task's workflow state on a chip. */
const stateChip = (state: TaskState): SummaryChip => ({ text: stateName(state), icon: STATE_CHIP_ICONS[state] });

/** A task's due date on a chip: "Tomorrow", or "No due date". */
const dueChip = (due: string | undefined, now: number): SummaryChip => (due ? { text: fit(friendlyDue(due, now)), icon: "calendar" } : { text: "No due date", icon: "calendar", muted: true });

/** A task's labels on chips, each in its color: "Personal", "Project ToolBelt". */
function labelChips(data: Data, labels: Task["labels"]): SummaryChip[] {
	return data.labels.flatMap((l) => {
		const v = labels[l.id];
		if (v === undefined || v === false || v === "") return [];
		return [v === true ? { text: fit(l.name), color: model.colorOf(l, v) } : { label: fit(l.name), text: fit(v), color: model.colorOf(l, v) }];
	});
}

/** A preview within the host's limits: the prose cut to fit, at most so many marks; with its `summary` when there is one. */
function answer(text: string, marks: PreviewMark[] = [], summary?: PreviewSummary): PreviewResult {
	const value = (s?: string) => (s !== undefined && s.length > PREVIEW_LIMITS.value ? `${s.slice(0, PREVIEW_LIMITS.value - 1)}…` : s);
	const fitted = marks.slice(0, PREVIEW_LIMITS.marks).map((m) => ({ ...m, ...(m.from !== undefined && { from: value(m.from) }), ...(m.to !== undefined && { to: value(m.to) }) }));
	return { text: text.length > PREVIEW_LIMITS.text ? `${text.slice(0, PREVIEW_LIMITS.text - 1)}…` : text, ...(summary && { summary }), ...(fitted.length && { marks: fitted }) };
}

/** Markdown prose as plain words: its emphasis marks gone, its escapes undone. */
const plain = (s: string) => s.replace(/\\([\\`*_[\]<>])|\*+/g, (_, c) => c ?? "");

/** A relation as seen from a task, on a chip ("Child of #86 Costco Shopping"), with a key that names it. */
function relationChips(data: Data, id: number): { key: string; chip: SummaryChip }[] {
	return model.relationsOf(data, id).map((r) => {
		const other = data.tasks.find((t) => t.id === r.task);
		return { key: `${r.type}:${r.inverse}:${r.task}`, chip: { label: fit(r.label), text: fit(other ? `#${other.id} ${other.name}` : `#${r.task}`), icon: "link" } };
	});
}

/** A series' rule in words, capitalized: "Every week". */
const ruleText = (s: model.Series) => {
	const text = life.repeatWords(s);
	return fit(text.charAt(0).toUpperCase() + text.slice(1));
};

/** What of a task a change alters, so its chips can say so and its unchanged facts leave it out. */
type Altered = { state?: boolean; due?: boolean; desc?: boolean; repeat?: boolean; watch?: "change" | "remove"; labels: Map<string, "add" | "remove" | "change">; relations: Map<string, "add" | "remove"> };

/**
 * A task the change acts on, as it is now: its name and number, its facts on chips (those that
 * change marked) and, for the details, the facts that stay as they are.
 */
function subjectOf(data: Data, task: Task, now: number, altered: Altered = { labels: new Map(), relations: new Map() }, { children = true } = {}): PreviewSummary["subjects"][number] {
	const series = life.seriesOf(data, task);
	// Without `children`, its subtasks are left to what says what becomes of them (Delete's choice).
	const relations = relationChips(data, task.id).filter((r) => children || !r.key.startsWith("parent:true:"));
	const tags = data.labels.flatMap((l) => {
		const v = task.labels[l.id];
		if (v === undefined || v === false || v === "") return [];
		const chip: SummaryChip = v === true ? { text: fit(l.name), color: model.colorOf(l, v) } : { label: fit(l.name), text: fit(v), color: model.colorOf(l, v) };
		return [{ id: String(l.id), chip }];
	});
	const context: SummaryChip[] = [
		{ ...stateChip(task.state), ...(altered.state && { will: "change" as const }) },
		{ ...dueChip(task.due, now), ...(altered.due && { will: "change" as const }) },
		...tags.map((t) => ({ ...t.chip, ...(altered.labels.has(t.id) && { will: altered.labels.get(t.id) === "remove" ? ("remove" as const) : ("change" as const) }) })),
		...(series ? [{ text: ruleText(series), icon: "repeat", ...(altered.repeat && { will: "change" as const }) }] : []),
		...(task.watch && task.state === "watching" ? [{ text: fit(task.watch.on ? `Waiting on ${task.watch.on}` : "Watching"), icon: "eye", ...(altered.watch && { will: altered.watch }) }] : []),
		...relations.map((r) => ({ ...r.chip, ...(altered.relations.get(r.key) === "remove" && { will: "remove" as const }) })),
	].slice(0, SUMMARY_LIMITS.chips);
	const facts: SummaryRow[] = [];
	if (!altered.state) facts.push({ label: "Workflow", value: stateName(task.state) });
	if (!altered.due) facts.push(task.due ? { label: "Due", value: fit(friendlyDue(task.due, now)) } : { label: "Due", value: "None", muted: true });
	facts.push({ label: "Created", value: moment(task.created) });
	if (task.updates.length) facts.push({ label: "Updates", value: String(task.updates.length) });
	const details: NonNullable<PreviewSummary["subjects"][number]["details"]> = [{ title: "Task", rows: facts }];
	const kept = tags.filter((t) => !altered.labels.has(t.id));
	if (kept.length) details.push({ title: "Labels", rows: [{ value: fit(kept.map((t) => (t.chip.label ? `${t.chip.label}: ${t.chip.text}` : t.chip.text)).join(", ")), chips: kept.map((t) => t.chip).slice(0, SUMMARY_LIMITS.chips) }] });
	const others = relations.filter((r) => !altered.relations.has(r.key));
	if (others.length) details.push({ title: "Relations", rows: others.slice(0, SUMMARY_LIMITS.rows).map((r) => ({ label: r.chip.label, value: r.chip.text })) });
	if (series && !altered.repeat) details.push({ title: "Repeats", rows: [{ label: "Rule", value: ruleText(series) }, { label: "This one", value: `No. ${task.series!.n}` }] });
	if (task.desc.trim() && !altered.desc) details.push({ title: "Description", rows: [{ value: fit(task.desc, true), long: true }] });
	return { title: fit(task.name), ref: `#${task.id}`, context, details };
}

/**
 * What a change does to a task, read off the data before and after it: each field that differs
 * as a change (a new workflow state, a label added, a relation gone, an update written), and
 * which of the task's facts those are.
 */
function changesOf(before: Data, after: Data, id: number, now: number): { changes: PreviewSummary["changes"]; altered: Altered } {
	const was = model.findTask(before, id);
	const is = model.findTask(after, id);
	const changes: PreviewSummary["changes"] = [];
	const altered: Altered = { labels: new Map(), relations: new Map() };
	if (was.name !== is.name) changes.push({ field: "Name", kind: "set", from: fit(was.name), to: fit(is.name) });
	if (was.state !== is.state) {
		altered.state = true;
		changes.push({ field: "Workflow", kind: "set", from: stateName(was.state), to: stateName(is.state), icon: STATE_CHIP_ICONS[is.state] });
	}
	if (is.state === "snoozed" && is.snoozedUntil !== undefined && (was.state !== "snoozed" || was.snoozedUntil !== is.snoozedUntil))
		changes.push({ field: "Comes back", kind: "set", ...(was.state === "snoozed" && was.snoozedUntil !== undefined && { from: moment(was.snoozedUntil) }), to: moment(is.snoozedUntil), icon: "alarm-clock" });
	if (was.due !== is.due) {
		altered.due = true;
		changes.push({ field: "Due", kind: "set", from: was.due ? fit(friendlyDue(was.due, now)) : "None", to: is.due ? fit(friendlyDue(is.due, now)) : "None", icon: "calendar" });
	}
	const has = (v: string | boolean | undefined): v is string | true => v !== undefined && v !== false && v !== "";
	for (const l of after.labels) {
		const a = was.labels[l.id];
		const b = is.labels[l.id];
		if (a === b || (!has(a) && !has(b))) continue;
		const field = (v: string | true) => (v === true ? "Label" : fit(l.name));
		const text = (v: string | true) => fit(v === true ? l.name : v);
		if (!has(a)) changes.push({ field: field(b as string | true), kind: "add", to: text(b as string | true), color: model.colorOf(l, b as string | true) });
		else if (!has(b)) changes.push({ field: field(a), kind: "remove", to: text(a), color: model.colorOf(l, a) });
		else changes.push({ field: fit(l.name), kind: "set", from: text(a), to: text(b), color: model.colorOf(l, b) });
		if (has(a)) altered.labels.set(String(l.id), has(b) ? "change" : "remove");
	}
	const had = relationChips(before, id);
	const got = relationChips(after, id);
	for (const r of had)
		if (!got.some((g) => g.key === r.key)) {
			altered.relations.set(r.key, "remove");
			changes.push({ field: r.chip.label!, kind: "remove", to: r.chip.text, icon: "link" });
		}
	for (const r of got) if (!had.some((h) => h.key === r.key)) changes.push({ field: r.chip.label!, kind: "add", to: r.chip.text, icon: "link" });
	if (was.desc !== is.desc) {
		altered.desc = true;
		changes.push(is.desc.trim() ? { field: "Description", kind: "set", ...(was.desc.trim() && { from: fit(was.desc, true) }), to: fit(is.desc, true), long: true } : { field: "Description", kind: "remove", to: fit(was.desc, true), long: true });
	}
	for (const u of is.updates) {
		const old = was.updates.find((x) => x.id === u.id);
		if (!old) changes.push({ field: "Update", kind: "add", to: fit(u.text, true), long: true });
		else {
			if (old.text !== u.text) changes.push({ field: "Update", kind: "set", from: fit(old.text, true), to: fit(u.text, true), long: true });
			if (old.added !== u.added) changes.push({ field: "Added", kind: "set", from: moment(old.added), to: moment(u.added) });
		}
	}
	// A watch, while the task is watched: who it waits on and the next check-in.
	const watched = (t: Task) => (t.state === "watching" ? t.watch : undefined);
	const a = watched(was);
	const b = watched(is);
	if (b) {
		const check = (w: model.Watch) => (w.next === undefined ? "No reminders" : `${moment(w.next)}${w.every ? `, then ${life.cadenceLabel(w.every).toLowerCase()}` : ""}`);
		if ((a?.on ?? "") !== (b.on ?? "")) changes.push({ field: "Waiting on", kind: b.on ? "set" : "remove", ...(a?.on && b.on && { from: fit(a.on) }), to: fit(b.on || a!.on!), icon: "eye" });
		if (!a || check(a) !== check(b)) changes.push({ field: "Check-in", kind: "set", ...(a && { from: fit(check(a)) }), to: fit(check(b)), icon: "bell" });
		if (a) altered.watch = "change";
	} else if (was.watch && !is.watch) {
		altered.watch = "remove";
		changes.push({ field: "Watch", kind: "remove", to: fit(was.watch.on ? `Waiting on ${was.watch.on}` : "Watching"), icon: "eye" });
	}
	const rule = (d: Data, t: Task) => {
		const series = life.seriesOf(d, t);
		return series ? ruleText(series) : undefined;
	};
	const r0 = rule(before, was);
	const r1 = rule(after, is);
	if (r0 !== r1) {
		altered.repeat = true;
		changes.push(r1 ? { field: "Repeats", kind: r0 ? "set" : "add", ...(r0 && { from: r0 }), to: r1, icon: "repeat" } : { field: "Repeats", kind: "remove", to: r0!, icon: "repeat" });
	}
	return { changes: changes.slice(0, SUMMARY_LIMITS.changes), altered };
}

/** A change to one task, for the approval: its verb and icon, the task as it is, and what differs after. */
function taskSummary(verb: string, icon: string, before: Data, after: Data, id: number, now: number, more: { tone?: PreviewSummary["tone"]; scope?: string; extra?: PreviewSummary["changes"]; repeat?: boolean } = {}): PreviewSummary {
	const { changes, altered } = changesOf(before, after, id, now);
	if (more.repeat) altered.repeat = true;
	const all = [...changes, ...(more.extra ?? [])].slice(0, SUMMARY_LIMITS.changes);
	const tone = more.tone ?? (all.length && all.every((c) => c.kind === "add") ? "add" : all.length && all.every((c) => c.kind === "remove") ? "remove" : "change");
	return { verb, icon, tone, noun: "tasks", item: "task", subjects: [subjectOf(before, model.findTask(before, id), now, altered)], changes: all, ...(more.scope && { scope: fit(plain(more.scope)) }) };
}

/** The drawer's Workflow field changing, from its label before to its label after. */
const stateMark = (before: Data, after: Data, id: number, now: number): PreviewMark => ({
	kind: "change",
	row: String(id),
	form: "task",
	field: "state",
	from: stateLabel(before, model.findTask(before, id), now),
	to: stateLabel(after, model.findTask(after, id), now),
});

/** Where the task goes, as a sentence: "it moves from *Inbox* to *Scheduled*" or "it stays in *Scheduled*". */
const movement = (from: TaskState, to: TaskState) => (from === to ? `it stays in *${stateName(to)}*` : `it moves from *${stateName(from)}* to *${stateName(to)}*`);

/**
 * Other tasks the change brings to the person's attention (a settle making them ready), and the
 * occurrences it makes of a repeating task (one whose date came, and its subtasks).
 */
function sideEffects(before: Data, after: Data, id: number, now: number): string {
	const made = life.extendSeries(after, now);
	const lines = after.tasks
		.filter((t) => t.id !== id && !made.includes(t.id) && t.unread && !before.tasks.find((b) => b.id === t.id)?.unread)
		.map((t) => `${ref(t)} shows as new: *${esc(t.unreadReason ?? "")}*`);
	for (const copyId of made) {
		const copy = model.findTask(after, copyId);
		const facts = [copy.due ? `due *${esc(friendlyDue(copy.due, now))}*` : undefined, copy.state === "snoozed" && copy.snoozedUntil ? `out of sight until *${moment(copy.snoozedUntil)}*` : `in *${stateName(copy.state)}*`].filter(Boolean).join(", ");
		lines.push(`Makes occurrence ${copy.series?.n ?? ""} of its series, ${ref(copy)}: ${facts}`);
		const kids = after.tasks.filter((t) => !before.tasks.some((b) => b.id === t.id) && !made.includes(t.id) && model.parentOf(after, t.id) === copyId);
		if (kids.length) lines.push(`With ${plural(kids.length, "subtask")} copied under it: ${kids.map(ref).join(", ")}`);
		// What was left open on the one settled moves to it.
		const moved = after.tasks.filter((t) => before.tasks.some((b) => b.id === t.id) && model.parentOf(after, t.id) === copyId);
		if (moved.length) lines.push(`With ${plural(moved.length, "open subtask")} moved to it: ${moved.map(ref).join(", ")}`);
	}
	return lines.length ? `\n\n${bullets(lines)}` : "";
}

/** What `sideEffects` listed, as one plain sentence for a summary's scope, or none. */
function alsoDoes(effects: string): string | undefined {
	const lines = effects
		.split("\n")
		.filter((l) => l.startsWith("- "))
		.map((l) => l.slice(2));
	if (!lines.length) return undefined;
	return `${lines[0]}${lines.length > 1 ? `, and ${plural(lines.length - 1, "more thing")}` : ""}.`;
}

/** A move's verb on the approval, per action. */
const MOVE_TITLES: Record<string, string> = {
	work: "Start working",
	accept: "Accept into To do",
	inbox: "Send back to the Inbox",
	done: "Stop working for now",
	wake: "Bring back now",
	unwatch: "Stop watching",
	reopen: "Reopen",
	unstall: "Take out of Stalled",
	stall: "Mark stalled",
	settle: "Settle",
};

/** The sentence a move starts with, per action. */
const MOVE_VERBS: Record<string, (task: string) => string> = {
	work: (t) => `Starts working on ${t}`,
	accept: (t) => `Accepts ${t}`,
	inbox: (t) => `Sends ${t} back to the Inbox`,
	done: (t) => `Stops working on ${t} for now`,
	wake: (t) => `Brings ${t} back now`,
	unwatch: (t) => `Stops watching ${t}`,
	reopen: (t) => `Reopens ${t}`,
	unstall: (t) => `Takes ${t} out of Stalled`,
	stall: (t) => `Marks ${t} stalled`,
	settle: (t) => `Settles ${t}`,
};

/** A workflow move: the state machine's transition, run on a copy. */
function describeMove(data: Data, name: string, id: number, now: number): PreviewResult {
	const task = model.findTask(data, id);
	const to = targetOf(name, task);
	if (to === "working" && task.state === "stalled") return { unavailable: "It's stalled: writing its next step (resume, or add-update) brings it back to Working on." };
	if (to === "stalled" && !data.stall.on) return { unavailable: "Stalling is off in Settings." };
	const after = structuredClone(data);
	life.transition(after, id, to, {}, now);
	const extra = task.watch?.on && !model.findTask(after, id).watch ? ` Watching for ${esc(task.watch.on)} ends.` : "";
	// Once: listing them makes the occurrences on the copy.
	const effects = sideEffects(data, after, id, now);
	const summary = taskSummary(MOVE_TITLES[name]!, STATE_CHIP_ICONS[to], data, after, id, now, { scope: alsoDoes(effects) });
	return answer(`${MOVE_VERBS[name]!(ref(task))}: ${movement(task.state, to)}.${extra}${effects}`, [stateMark(data, after, id, now)], summary);
}

/** Settling an occurrence of a repeating task and stopping its series. */
function describeSettleStop(data: Data, id: number, now: number): PreviewResult {
	const task = model.findTask(data, id);
	const s = life.seriesOf(data, task);
	if (!s || !canSettleStop(data, task, now)) return { unavailable: s ? "Its series has nothing more to come." : "It isn't repeating." };
	const newest = life.newestOf(data, s.id);
	const after = structuredClone(data);
	life.setTaskRepeat(after, id, { rule: null }, now);
	life.transition(after, id, "settled", {}, now);
	const ends = life.occurrencesOf(data, s.id).length === 1 ? "It's the series' only occurrence, so it's a plain task again." : `The series (*${esc(life.repeatWords(s))}*) ends with ${newest.id === id ? "this occurrence" : `its newest occurrence, ${ref(newest)}`}; its rule can be changed to go on later.`;
	// Its rule stays on the series, so the summary says the repeat ends in a change of its own.
	const { changes } = changesOf(data, after, id, now);
	const stops = changes.some((c) => c.field === "Repeats") ? [] : [{ field: "Repeats", kind: "remove" as const, to: ruleText(s), icon: "repeat" }];
	const summary = taskSummary("Settle and stop repeating", "circle-check", data, after, id, now, { extra: stops, repeat: true, tone: "change", scope: ends });
	return answer(`Settles ${ref(task)} and stops it repeating: ${movement(task.state, "settled")}. ${ends}${sideEffects(data, after, id, now)}`, [stateMark(data, after, id, now)], summary);
}

/** Scheduling until `until`, from the menu or the Schedule dialog (which may say where it comes back to). */
function describeSnooze(data: Data, id: number, until: number, now: number, accept?: boolean): PreviewResult {
	const task = model.findTask(data, id);
	const after = structuredClone(data);
	life.transition(after, id, "snoozed", { until, accept }, now);
	const home = life.homeOf(model.findTask(after, id)) === "todo" ? "To do" : "the Inbox";
	const summary = taskSummary("Schedule", "alarm-clock", data, after, id, now, { scope: `It comes back to ${home} then, or sooner when its due date arrives.` });
	return answer(`Schedules ${ref(task)} until *${moment(until)}*: ${movement(task.state, "snoozed")}. It comes back to ${home} then, or sooner when its due date arrives.`, [stateMark(data, after, id, now)], summary);
}

/** Adding an update; on a stalled task it's the next step, back to Working on. */
function describeUpdate(data: Data, id: number, text: string, now: number): PreviewResult {
	const task = model.findTask(data, id);
	const after = structuredClone(data);
	model.addUpdate(after, id, text, now);
	const resumed = life.resumeTouched(after, now).includes(id);
	const lines = [`Adds an update to ${ref(task)}:`, quote(text.replace(/\s+$/, ""))];
	if (resumed) lines.push(`It's the stalled task's next step: ${movement("stalled", "working")}.`);
	// The clock's own moves (resumeTouched) are part of what the update does.
	const summary = taskSummary("Add an update", "message-square-plus", data, after, id, now, { tone: resumed ? "change" : "add" });
	return answer(lines.join("\n\n"), resumed ? [stateMark(data, after, id, now)] : [], summary);
}

/**
 * Adding subtasks: the task they go under as the subject, and the new ones nested under it as
 * the summary's choice, the way Delete nests the tasks that go. They start in the Inbox with its labels.
 */
function describeSubtasks(data: Data, id: number, lines: model.SubtaskLine[], now: number): PreviewResult {
	const task = model.findTask(data, id);
	model.addSubtasks(structuredClone(data), id, lines, now);
	const labels = labelsText(data, task.labels);
	const where = `in the Inbox${labels ? `, with its labels (${esc(labels)})` : ""}`;
	const lines_ = [`Adds ${plural(lines.length, "subtask")} under ${ref(task)}, ${where}:`, lines.map((l) => `${"  ".repeat(l.depth)}- ${esc(l.name)}`).join("\n")];
	const shown = lines.slice(0, SUMMARY_LIMITS.items);
	const choices: SummaryChoice[] = [
		{
			question: "Under it",
			answer: plural(lines.length, "new subtask"),
			description: fit(`They start ${where}.`),
			items: shown.map((l) => ({ title: fit(l.name), ...(l.depth && { depth: Math.min(l.depth, 32) }) })),
			...(lines.length > shown.length && { more: lines.length - shown.length }),
		},
	];
	const summary: PreviewSummary = { verb: lines.length === 1 ? "Add a subtask" : `Add ${plural(lines.length, "subtask")}`, icon: "list-plus", tone: "add", noun: "tasks", item: "task", subjects: [subjectOf(data, task, now, undefined, { children: false })], changes: [], choices };
	return answer(lines_.join("\n\n"), [], summary);
}

/**
 * Deleting a task: its updates and relations go. Its subtasks stay, at the top level, or with
 * `subtasks` every task under it goes too, with theirs. The summary names the task alone, with
 * the dialog's answers as its choices (the tasks under it nested under the first); the prose, for
 * agents, says everything.
 */
function describeDelete(data: Data, id: number, now: number, subtasks = false, stop = false): PreviewResult {
	const task = model.findTask(data, id);
	const under = model.descendantsOf(data, id);
	const branch = subtasks && under.length > 0;
	const gone = new Set([id, ...(branch ? under.map((u) => u.task.id) : [])]);
	const updates = branch ? model.deletedWith(data, gone).updates : task.updates.length;
	const lines = [
		branch
			? `Deletes ${ref(task)} and the ${plural(under.length, "task")} under it for good${updates ? `, with their ${plural(updates, "update")}` : ""}:\n\n${under.map((u) => `${"  ".repeat(u.depth)}- ${ref(u.task)}`).join("\n")}`
			: `Deletes ${ref(task)} for good${updates ? `, with its ${plural(updates, "update")}` : ""}.`,
	];
	const children = model.childrenOf(data, id);
	// Its relations to tasks that stay (in the branch, the ones of every task in it): a link inside
	// the branch goes with it unsaid, and its subtasks are told apart.
	const named = [id, ...(branch ? under.map((u) => u.task.id) : [])].flatMap((g) =>
		model
			.relationsOf(data, g)
			.filter((r) => !gone.has(r.task) && !(r.type === "parent" && r.inverse))
			.map((r) => {
				const other = data.tasks.find((t) => t.id === r.task);
				return `${g === id ? "" : `${ref(model.findTask(data, g))}: `}${esc(r.label)} ${other ? ref(other) : `#${r.task}`}`;
			}),
	);
	// What the approval's scope line says: not what its choices say already (the subtasks, the series going on).
	const scoped: string[] = [];
	const say = (line: string, scope = true) => (lines.push(line), scope && scoped.push(line));
	if (named.length) say(`Its relations go too:\n\n${bullets(named)}`);
	const back = branch ? undefined : life.goesBack(data, task, now);
	const back2 = back ? children.filter((t) => back.ids.includes(t.id)) : [];
	if (back2.length) say(`Its open subtasks go back to ${ref(model.findTask(data, back!.to))}, where they were before it was made:\n\n${bullets(back2.map(ref))}`, false);
	const stay = children.filter((t) => !back2.includes(t));
	if (!branch && stay.length) say(`Its subtasks stay, without a parent:\n\n${bullets(stay.map(ref))}`, false);
	const ended = branch ? endedSeries(data, gone, task) : [];
	if (ended.length) say(`Repeating series under it end with them: ${ended.map((t) => `${ref(t)} (*${esc(life.repeatWords(life.seriesOf(data, t)!))}*)`).join(", ")}.`);
	const s = life.seriesOf(data, task);
	if (s) {
		const left = life.occurrencesOf(data, s.id).filter((t) => t.id !== id);
		if (left.length && life.endsWithArchive(data, task))
			say(
				stop
					? `It's the open occurrence of a series that repeats as soon as it's settled; the series stops with ${ref(left.at(-1)!)}, and its ${plural(left.length, "occurrence")} stay a series.`
					: `It's the open occurrence of a series that repeats as soon as it's settled: a fresh occurrence ${s.last + 1} takes its place at once, copied from ${ref(left.at(-1)!)}.`,
				false,
			);
		else say(left.length ? `It's occurrence ${task.series!.n} of a repeating series (*${esc(life.repeatWords(s))}*), which goes on: its other ${plural(left.length, "occurrence")} and its schedule stay.` : `It's the only occurrence of its repeating series (*${esc(life.repeatWords(s))}*): the series and its rule go with it.`);
		const back = life.freesItsDate(data, task, now) ? life.deleteTask(structuredClone(data), id, now) : undefined;
		if (back) say(`It was made ahead of its time, so its date comes round again: a fresh occurrence ${back.n}, copied from ${ref(left.at(-1)!)}, appears *${moment(life.appearsAt(s, back.date))}*. To keep it instead, use schedule-for-its-time (Schedule for its time).`);
	}
	const scope = scoped.length ? plain(scoped[0]!.split("\n")[0]!.replace(/:$/, ".")) + (scoped.length > 1 ? ` And ${plural(scoped.length - 1, "more thing")} in the full text.` : "") : undefined;
	// The dialog's questions and the answers given, in its words: the tasks under it nested as in the table, red when they go.
	const asks = deleteQuestions(data, task, now);
	const choices: SummaryChoice[] = [];
	if (asks.under) {
		const shown = under.slice(0, SUMMARY_LIMITS.items);
		const answer = subtasks ? asks.under.delete : asks.under.keep;
		choices.push({
			question: fit(asks.under.question),
			answer: fit(answer.label),
			description: fit(answer.description),
			...(subtasks && { tone: "danger" as const }),
			items: shown.map((u) => ({ title: fit(u.task.name), ref: `#${u.task.id}`, ...(u.depth && { depth: Math.min(u.depth, 32) }), ...periodSuffix(data, u.task, now) })).map(({ suffix, ...item }) => ({ ...item, ...(suffix && { suffix: { text: fit(suffix.text), ...(suffix.icon && { icon: suffix.icon }) } }) })),
			...(under.length > shown.length && { more: under.length - shown.length }),
		});
	}
	if (asks.series) {
		const answer = stop ? asks.series.stop : asks.series.fresh;
		choices.push({ question: fit(asks.series.question), answer: fit(answer.label), description: fit(answer.description) });
	}
	const subjects = [subjectOf(data, task, now, undefined, { children: false })];
	const summary: PreviewSummary = { verb: branch ? `Delete ${plural(gone.size, "task")}` : "Delete", icon: "trash-2", tone: "danger", noun: "tasks", item: "task", subjects, changes: [], ...(scope && { scope: fit(scope) }), ...(choices.length && { choices }) };
	return answer(lines.join("\n\n"), [...gone].map((x) => ({ kind: "remove" as const, row: String(x) })), summary);
}

/** A task's labels as text: "Priority: High, Urgent". */
function labelsText(data: Data, labels: Task["labels"]) {
	const parts = data.labels.flatMap((l) => {
		const v = labels[l.id];
		return v === undefined || v === false || v === "" ? [] : [v === true ? l.name : `${l.name}: ${v}`];
	});
	return parts.join(", ");
}

/** Words starting with a capital: "Doesn't repeat". */
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A due date as the drawer shows it, or "none". */
const dueText = (due: string | undefined, now: number) => (due ? friendlyDue(due, now) : "none");

/**
 * A dialog's repeat in words: "Weekly on Friday, counted from when it's settled, appears 1 day
 * early, each one starts without subtasks", or "doesn't repeat". How early counts only with due dates.
 */
function repeatText(r: RepeatDraft | undefined, due: boolean): string {
	if (!r || !draftRepeats(r)) return "doesn't repeat";
	if (r.from === "immediate" || !r.rule) return ["as soon as it's settled", r.subtasks === "none" ? "each one starts without subtasks" : r.subtasks === "open" ? "its open subtasks move to the next" : undefined].filter(Boolean).join(", ");
	return [
		describeRecurrence(r.rule),
		r.from === "settled" ? "counted from when it's settled" : undefined,
		due && r.lead ? `appears ${life.span(r.lead * 60_000)} early` : undefined,
		r.subtasks === "none" ? "each one starts without subtasks" : r.subtasks === "open" ? "its open subtasks move to the next" : undefined,
	]
		.filter(Boolean)
		.join(", ");
}

/** The Edit dialog's Save: each field that changes, marked on the dialog's fields. */
function describeEdit(data: Data, dialog: Extract<Dialog, { kind: "task" }> & { id: number }, now: number): PreviewResult {
	const task = model.findTask(data, dialog.id);
	const after = structuredClone(data);
	const saved = model.updateTask(after, dialog.id, dialog.draft, now, () => 0);
	const lines: string[] = [];
	const marks: PreviewMark[] = [];
	const change = (field: string, label: string, from: string, to: string, text = `${label}: *${esc(from)}* → *${esc(to)}*`) => {
		if (from === to) return;
		lines.push(text);
		marks.push({ kind: "change", form: "task-draft", field, from, to });
	};
	change("name", "Name", task.name, saved.name);
	change("due", "Due", dueText(task.due, now), dueText(saved.due, now));
	change("labels", "Labels", labelsText(data, task.labels) || "none", labelsText(after, saved.labels) || "none");
	if (task.desc !== saved.desc) {
		lines.push(saved.desc.trim() ? "The description changes" : "The description is cleared");
		marks.push({ kind: "change", form: "task-draft", field: "desc" });
	}
	// The repeat is its series' (Save changes it when the draft differs; see saveRepeat).
	if (dialog.repeat) {
		const due = !!(life.seriesOf(data, task)?.due ?? saved.due);
		const was = repeatDraft(data, task);
		if (JSON.stringify(dialog.repeat) !== JSON.stringify(was)) change("repeat", "Repeats", repeatText(was, due), repeatText(dialog.repeat, due));
	}
	// The repeat is the series', saved apart from the task, so it's a change of its own here.
	const repeat = marks.find((m) => m.field === "repeat");
	const extra: PreviewSummary["changes"] = repeat ? [{ field: "Repeats", kind: "set", from: fit(sentence(repeat.from!)), to: fit(sentence(repeat.to!)), icon: "repeat" }] : [];
	const { changes } = changesOf(data, after, dialog.id, now);
	const all = [...changes, ...extra];
	const only = (test: (c: (typeof all)[number]) => boolean) => all.length > 0 && all.every(test);
	const isLabel = (c: (typeof all)[number]) => c.color !== undefined;
	const verb = !all.length
		? "Save unchanged"
		: only((c) => c.field === "Description")
			? "Edit the description"
			: only((c) => c.field === "Name")
				? "Rename"
				: only((c) => c.field === "Repeats")
					? "Change how it repeats"
					: only((c) => c.field === "Due")
						? "Change the due date"
						: only((c) => isLabel(c) && c.kind === "add")
							? all.length > 1 ? "Add labels" : "Add a label"
							: only((c) => isLabel(c) && c.kind === "remove")
								? all.length > 1 ? "Remove labels" : "Remove a label"
								: only(isLabel)
									? "Change its labels"
									: "Edit";
	const summary = taskSummary(verb, only(isLabel) ? "tag" : repeat && all.length === 1 ? "repeat" : "pencil", data, after, dialog.id, now, { extra, repeat: !!repeat, ...(repeat && { scope: "The repeat is shared by every occurrence of this task, this one and the ones to come." }) });
	if (!lines.length) return answer(`Saves ${ref(task)} unchanged.`, [], summary);
	return answer(`Saves ${ref(task)}:\n\n${bullets(lines)}`, marks, summary);
}

/**
 * The New task dialog's Save: the task as it's added, where it starts and its relations. Its
 * summary names the task without a number (it has none until it's made): its facts on chips, all
 * it will have in the details, and its description as what changes.
 */
function describeNewTask(data: Data, dialog: Extract<Dialog, { kind: "task" }>, now: number): PreviewResult {
	const start = dialog.start ?? newTaskStart();
	const after = structuredClone(data);
	const task = model.addTask(after, dialog.draft, now, () => 0);
	const lines: string[] = [];
	if (task.due) lines.push(`Due *${esc(friendlyDue(task.due, now))}*`);
	const labels = labelsText(after, task.labels);
	if (labels) lines.push(`Labels: *${esc(labels)}*`);
	// It starts where the dialog says; Scheduled and Watching ask when in a dialog of their own, from the Inbox.
	const state: TaskState = start.state === "snoozed" || start.state === "watching" ? "inbox" : start.state;
	const tags = labelChips(after, task.labels);
	const relations: SummaryChip[] = [];
	for (const r of start.related) {
		const to = relatedId(r.value);
		const other = to === undefined ? undefined : data.tasks.find((t) => t.id === to);
		if (!other) throw new InvalidInput("A related task no longer exists.");
		const type = data.relationTypes.find((t) => t.id === r.key.replace(/^~/, ""));
		const label = type ? (r.key.startsWith("~") ? type.inverse : type.name) : r.key;
		lines.push(`${esc(label)} ${ref(other)}`);
		relations.push({ label: fit(label), text: fit(`#${other.id} ${other.name}`), icon: "link" });
	}
	if (task.desc.trim()) lines.push("With a description");
	if (dialog.repeat && draftRepeats(dialog.repeat)) lines.push(`Repeats *${esc(repeatText(dialog.repeat, !!task.due))}*`);
	const repeats = dialog.repeat && draftRepeats(dialog.repeat) ? repeatText(dialog.repeat, !!task.due) : undefined;
	const rows: SummaryRow[] = [
		{ label: "Workflow", value: stateName(state) },
		task.due ? { label: "Due", value: fit(friendlyDue(task.due, now)) } : { label: "Due", value: "None", muted: true },
		tags.length ? { label: "Labels", value: fit(labels), chips: tags } : { label: "Labels", value: "None", muted: true },
		...relations.map((r) => ({ label: r.label, value: r.text })),
		...(repeats ? [{ label: "Repeats", value: fit(repeats.charAt(0).toUpperCase() + repeats.slice(1)) }] : []),
		...(task.desc.trim() ? [{ label: "Description", value: fit(task.desc, true), long: true }] : []),
	];
	const summary: PreviewSummary = {
		verb: "Create a task",
		icon: "plus",
		tone: "add",
		noun: "tasks",
		item: "task",
		subjects: [{ title: fit(task.name), new: true, context: [stateChip(state), dueChip(task.due, now), ...tags, ...(dialog.repeat && draftRepeats(dialog.repeat) ? [{ text: fit(life.repeatWords({ rule: dialog.repeat.rule ?? undefined })), icon: "repeat" }] : []), ...relations].slice(0, SUMMARY_LIMITS.chips), details: [{ rows }] }],
		changes: task.desc.trim() ? [{ field: "Description", kind: "set", to: fit(task.desc, true), long: true }] : [],
		...((start.state === "snoozed" || start.state === "watching") && { scope: `The ${start.state === "snoozed" ? "Schedule" : "Watch"} dialog then opens on it to choose when.` }),
	};
	const where =
		start.state === "inbox"
			? "to the Inbox"
			: start.state === "snoozed" || start.state === "watching"
				? `to the Inbox; the ${start.state === "snoozed" ? "Schedule" : "Watch"} dialog then opens on it to choose when`
				: `and moves it to *${stateName(start.state)}*`;
	return answer(`Adds ${ref(task)} ${where}.${lines.length ? `\n\n${bullets(lines)}` : ""}`, [], summary);
}

/** The label editor's copy switches: their field and the new tasks they're about. */
const COPY_FIELDS: Record<model.LabelCopy, { id: string; into: string }> = {
	subtasks: { id: "copySubtasks", into: "new subtasks" },
	series: { id: "copySeries", into: "the next task in a series" },
};

/** The new tasks a label doesn't copy into, as words ("" when it copies into both). */
const keptFrom = (label: model.Label) => model.LABEL_COPIES.filter((k) => !model.copiesInto(label, k)).map((k) => COPY_FIELDS[k].into).join(" or ");

/** What a label copies into, short enough for an approval row: Subtasks and series, Subtasks, Series or Neither. */
function copiesTo(label: model.Label): string {
	const sub = model.copiesInto(label, "subtasks");
	const series = model.copiesInto(label, "series");
	return sub && series ? "Subtasks and series" : sub ? "Subtasks" : series ? "Series" : "Neither";
}

/** The label editor's Save: what changes, and the tasks that lose a value (listed by value). */
function describeLabel(data: Data, dialog: Extract<Dialog, { kind: "label" }>): PreviewResult {
	const input = labelInput(dialog.draft);
	const after = structuredClone(data);
	if (!dialog.id) {
		const label = model.addLabel(after, input, () => 0);
		const values = label.type === "string" && label.values.length ? `, with the values ${label.values.map((v) => `*${esc(v.text)}*`).join(", ")}` : label.type === "bool" ? " (yes/no)" : "";
		const kinds: SummaryRow = label.type === "bool" ? { label: "Type", value: "Yes/no" } : { label: "Type", value: "Text" };
		const options: SummaryRow[] = label.type === "string" ? [label.values.length ? { label: "Values", value: fit(label.values.map((v) => v.text).join(", ")), chips: label.values.slice(0, SUMMARY_LIMITS.chips).map((v) => ({ text: fit(v.text), color: model.colorOf(label, v.text) })) } : { label: "Values", value: "Any text", muted: true }] : [];
		const kept = keptFrom(label);
		const copies: SummaryRow[] = kept ? [{ label: "Copies to", value: copiesTo(label) }] : [];
		return answer(`Adds the label **${esc(label.name)}**${values}.${kept ? ` It doesn't copy into ${kept}.` : ""}`, [], { verb: "Add a label", icon: "tag", tone: "add", noun: "labels", item: "label", subjects: [{ title: fit(label.name), new: true, details: [{ rows: [kinds, ...options, ...copies] }] }], changes: [] });
	}
	const was = model.findLabel(data, dialog.id);
	const label = model.updateLabel(after, dialog.id, input, 0, () => 0);
	const lines: string[] = [];
	const marks: PreviewMark[] = [];
	const edits: PreviewSummary["changes"] = [];
	if (was.name !== label.name) edits.push({ field: "Name", kind: "set", from: fit(was.name), to: fit(label.name) });
	if (was.type !== label.type) edits.push({ field: "Type", kind: "set", from: was.type === "bool" ? "Yes/no" : "Text", to: label.type === "bool" ? "Yes/no" : "Text" });
	if (was.name !== label.name) {
		lines.push(`Renamed from *${esc(was.name)}* to *${esc(label.name)}*`);
		marks.push({ kind: "change", form: "label", field: "name", from: was.name, to: label.name });
	}
	if (was.type !== label.type) {
		const type = (t: string) => (t === "bool" ? "Yes/no" : "Text");
		lines.push(`Becomes a ${label.type === "bool" ? "yes/no" : "text"} label`);
		marks.push({ kind: "change", form: "label", field: "type", from: type(was.type), to: type(label.type) });
	}
	for (const kind of model.LABEL_COPIES) {
		const before = model.copiesInto(was, kind);
		const next = model.copiesInto(label, kind);
		if (before === next) continue;
		const field = COPY_FIELDS[kind];
		lines.push(`${next ? "Copies" : "No longer copies"} into ${field.into}`);
		marks.push({ kind: "change", form: "label-copy", field: field.id, from: before ? "On" : "Off", to: next ? "On" : "Off" });
	}
	// One row for both switches: two would both read "Copies into…" where the summary cuts its labels short.
	if (copiesTo(was) !== copiesTo(label)) edits.push({ field: "Copies to", kind: "set", from: copiesTo(was), to: copiesTo(label) });
	const list = (l: model.Label) => l.values.map((v) => v.text).join(", ");
	if (label.type === "string" && list(was) !== list(label)) {
		const removed = was.values.filter((v) => !input.values.some((i) => (i.from ?? i.text) === v.text)).map((v) => v.text);
		const renamed = input.values.filter((i) => i.from !== undefined && i.from !== i.text).map((i) => `*${esc(i.from!)}* → *${esc(i.text)}*`);
		const added = input.values.filter((i) => i.from === undefined && !was.values.some((v) => v.text === i.text)).map((i) => i.text);
		for (const v of removed) edits.push({ field: "Value", kind: "remove", to: fit(v) });
		for (const i of input.values) if (i.from !== undefined && i.from !== i.text) edits.push({ field: "Value", kind: "set", from: fit(i.from), to: fit(i.text) });
		for (const v of added) edits.push({ field: "Value", kind: "add", to: fit(v) });
		if (removed.length) lines.push(`Removes ${removed.map((v) => `*${esc(v)}*`).join(", ")}`);
		if (renamed.length) lines.push(`Renames ${renamed.join(", ")}`);
		if (added.length) lines.push(`Adds ${added.map((v) => `*${esc(v)}*`).join(", ")}`);
		marks.push({ kind: "change", form: "label-values", field: "values", from: list(was) || "none", to: list(label) || "none" });
	}
	// The tasks that lose their value, by the value they had.
	const lost = new Map<string, Task[]>();
	data.tasks.forEach((task, i) => {
		const had = task.labels[dialog.id!];
		if (had === undefined || after.tasks[i]!.labels[dialog.id!] !== undefined) return;
		const value = had === true ? was.name : String(had);
		lost.set(value, [...(lost.get(value) ?? []), task]);
	});
	const count = [...lost.values()].reduce((n, l) => n + l.length, 0);
	let text = lines.length ? `Saves the label **${esc(was.name)}**:\n\n${bullets(lines)}` : `Saves the label **${esc(was.name)}** unchanged.`;
	if (count) {
		const groups = [...lost].map(([value, tasks]) => `*${esc(value)}*: ${tasks.slice(0, 8).map(ref).join(", ")}${tasks.length > 8 ? ` and ${tasks.length - 8} more` : ""}`);
		text += `\n\n${plural(count, "task loses its value", "tasks lose their value")}:\n\n${bullets(groups)}`;
	}
	const used = data.tasks.filter((t) => t.labels[dialog.id!] !== undefined && t.labels[dialog.id!] !== false).length;
	return answer(text, marks, {
		verb: edits.length ? "Edit a label" : "Save unchanged",
		icon: "tag",
		tone: count ? "danger" : "change",
		noun: "labels",
		item: "label",
		subjects: [{ title: fit(was.name), details: [{ rows: [{ label: "Used by", value: plural(used, "task") }] }] }],
		changes: edits.slice(0, SUMMARY_LIMITS.changes),
		...(count && { scope: `${plural(count, "task loses its value", "tasks lose their value")}. This can't be undone by renaming it back.` }),
	});
}

/** The Watch dialog's Save: who it waits on, the schedule, the next check-in. */
function describeWatch(data: Data, dialog: WatchDialog, now: number): PreviewResult {
	const task = model.findTask(data, dialog.id);
	const input = watchInput(dialog);
	const after = structuredClone(data);
	life.transition(after, dialog.id, "watching", { watch: input }, now);
	const repeat = REPEATS.find((r) => r.id === dialog.repeat) ?? REPEATS[0]!;
	const facts = [
		dialog.on.trim() ? `Waiting on *${esc(dialog.on.trim())}*` : undefined,
		repeat.id === "none" ? "No reminders" : `${repeat.label}; next check-in *${moment(input.next!)}*`,
		dialog.note.trim() ? `Note: *${esc(dialog.note.trim())}*` : undefined,
	].filter((x): x is string => !!x);
	const verb = dialog.checkIn ? "Keeps watching" : task.state === "watching" ? "Changes the watch on" : "Watches";
	const title = dialog.checkIn ? "Keep watching" : task.state === "watching" ? "Change the watch" : "Watch";
	const note = dialog.note.trim() ? [{ field: "Update", kind: "add" as const, to: fit(dialog.note.trim(), true), long: true }] : [];
	const summary = taskSummary(title, "eye", data, after, dialog.id, now, { tone: "change" });
	if (note.length && !summary.changes.some((c) => c.field === "Update")) summary.changes.push(...note);
	return answer(`${verb} ${ref(task)}: ${movement(task.state, "watching")}.\n\n${bullets(facts)}`, [stateMark(data, after, dialog.id, now)], summary);
}

/** A dialog's main button (`save`): what saving this instance's dialog would do. */
function describeSave(data: Data, dialog: Dialog | undefined, now: number): PreviewResult {
	if (!dialog) return { unavailable: "No dialog is open; read the screen again." };
	switch (dialog.kind) {
		case "delete":
			return { unavailable: "The Delete dialog's button is delete-task." };
		case "subtasks":
			return { unavailable: "A pasted list's dialog is the person's: add subtasks with add-subtasks and their names as text." };
		case "task":
			return dialog.id ? describeEdit(data, { ...dialog, id: dialog.id }, now) : describeNewTask(data, dialog, now);
		case "snooze":
			return describeSnooze(data, dialog.id, snoozeUntil(dialog), now, dialog.then === "todo");
		case "watch":
			return describeWatch(data, dialog, now);
		case "relate": {
			if (!dialog.to) throw new InvalidInput("Choose a task.");
			const from = model.findTask(data, dialog.from);
			const to = model.findTask(data, Number(dialog.to));
			const inverse = dialog.type.startsWith("~");
			const after = structuredClone(data);
			model.relate(after, dialog.from, dialog.type.replace(/^~/, ""), to.id, inverse, now);
			const type = model.findRelationType(data, dialog.type.replace(/^~/, ""));
			return answer(`Relates ${ref(from)} to ${ref(to)}: ${ref(from)} *${esc((inverse ? type.inverse : type.name).toLowerCase())}* ${ref(to)}.`, [], taskSummary("Add a relation", "link", data, after, from.id, now));
		}
		case "link": {
			const task = model.findTask(data, dialog.id);
			const link = task.about?.find((a) => model.aboutKey(a) === dialog.key);
			if (!link) throw new InvalidInput(`${ref(task)} is no longer connected to that.`);
			const after = structuredClone(data);
			const policy = normalPolicy(dialog.draft);
			model.setLinkPolicy(after, task.id, dialog.key, Object.keys(policy).length ? policy : null, now);
			const facets = seenOf(link)?.facets;
			return answer(
				`Changes how ${ref(task)} follows *${esc(link.name)}*: it ${policyWords(policy, facets)}. Until now it ${policyWords(link.policy, facets)}.`,
				[],
				taskSummary("Change how it follows", "link-2", data, after, task.id, now, { tone: "change" }),
			);
		}
		case "updates": {
			const e = dialog.editing;
			if (!e) return describeUpdate(data, dialog.id, dialog.draft, now);
			const task = model.findTask(data, dialog.id);
			const was = model.findUpdate(task, e.update);
			const after = structuredClone(data);
			const added = model.fromLocalInput(e.added, was.added, "Added");
			model.editUpdate(after, dialog.id, e.update, { text: e.text, added }, now);
			const lines = [`Changes an update on ${ref(task)}${added !== was.added ? `, now added *${moment(added)}*` : ""}.`];
			if (e.text.replace(/\s+$/, "") !== was.text) lines.push("Its text becomes:", quote(e.text.replace(/\s+$/, "")));
			return answer(lines.join("\n\n"), [], taskSummary("Edit an update", "pencil", data, after, dialog.id, now, { tone: "change" }));
		}
		case "label":
			return describeLabel(data, dialog);
		case "relationType": {
			const input = relationTypeInput(dialog.id, dialog.draft);
			const after = structuredClone(data);
			const { type, removed } = model.saveRelationType(after, input, now, dialog.keep);
			const both = model.readsBothWays(type);
			const way = both ? "" : ` (the other way: *${esc(type.inverse)}*)`;
			const limits = relationLimits(type);
			if (!dialog.id)
				return answer(`Adds the relation type *${esc(type.name)}*${way}: ${esc(limits)}.`, [], {
					verb: "Add a relation type",
					icon: "plus",
					tone: "add",
					noun: "relation types",
					item: "relation type",
					subjects: [
						{
							title: fit(type.name),
							new: true,
							details: [
								{
									rows: [
										{ label: "Reads", value: fit(type.name) },
										both ? { label: "The other way", value: "The same", muted: true } : { label: "The other way", value: fit(type.inverse) },
										{ label: "How many", value: fit(limits) },
										...(type.use ? [{ label: "When to use", value: fit(type.use) }] : []),
									],
								},
							],
						},
					],
					changes: [],
				});
			const was = model.findRelationType(data, dialog.id);
			const changes: PreviewSummary["changes"] = [];
			const set = (field: string, from: string | undefined, to: string | undefined) => {
				if ((from ?? "") !== (to ?? "")) changes.push({ field, kind: "set", from: fit(from || "—"), to: fit(to || "—") });
			};
			set("Name", was.name, type.name);
			set("The other way", model.readsBothWays(was) ? "The same" : was.inverse, both ? "The same" : type.inverse);
			set("Called on this task", was.called, type.called);
			set("Called on the other task", was.inverseCalled, type.inverseCalled);
			set("When to use", was.use, type.use);
			set("How many", relationLimits(was), limits);
			const uses = data.tasks.reduce((n, t) => n + t.relations.filter((r) => r.type === dialog.id).length, 0);
			const gone = removed ? ` and removes ${plural(removed, "relation")} over its new limit` : "";
			return answer(`Saves the relation type *${esc(was.name)}*${was.name !== type.name ? ` as *${esc(type.name)}*` : ""}${way}${gone}.`, [], {
				verb: changes.length ? (removed ? "Tighten a relation type" : "Change a relation type") : "Save unchanged",
				icon: "pencil",
				tone: removed ? "remove" : "change",
				noun: "relation types",
				item: "relation type",
				subjects: [{ title: fit(was.name), details: [{ rows: [{ label: "Used by", value: plural(uses, "relation") }, ...(removed ? [{ label: "Removes", value: plural(removed, "relation") }] : [])] }] }],
				changes,
			});
		}
	}
}

/**
 * OnTrack's description of an agent's event `name` with `payload`, given the data and the
 * acting instance's dialog. Never changes either: every outcome is computed on a copy. Declines
 * (`unavailable`) with the reason the event itself would give when it would be refused; null
 * for events it doesn't describe.
 */
export function describe(stored: Data, dialog: Dialog | undefined, name: string, payload: any, now: number): PreviewResult {
	// As the event would see it: the clock caught up first (a start date that has come since).
	const data = structuredClone(stored);
	life.tick(data, now);
	try {
		if (name.startsWith("snooze:")) {
			const choice = life.snoozeChoices(now).find((x) => `snooze:${x.id}` === name);
			if (!choice) return { unavailable: "That time has passed; read the screen again." };
			return describeSnooze(data, rowTask(payload), choice.until, now);
		}
		if (name in MOVE_VERBS) return describeMove(data, name, rowTask(payload), now);
		switch (name) {
			case "add-update":
				if (typeof payload?.text !== "string") return { unavailable: "There's no update text." };
				return describeUpdate(data, rowTask(payload), payload.text, now);
			case "add-subtasks":
				if (typeof payload?.text !== "string") return { unavailable: "There are no subtask names." };
				return describeSubtasks(data, rowTask(payload), model.subtaskLines(payload.text), now);
			case "delete-task":
				if (dialog?.kind !== "delete") return { unavailable: "The Delete dialog isn't open; read the screen again." };
				return describeDelete(data, dialog.id, now, dialog.subtasks, dialog.stop);
			case "schedule-for-its-time": {
				const task = model.findTask(data, rowTask(payload));
				const until = life.itsTime(data, task, now);
				if (until === undefined) return { unavailable: task.series ? "Its time has come already, or it can't be scheduled from here." : "It isn't repeating." };
				return describeSnooze(data, task.id, until, now);
			}
			case "settle-stop":
				return describeSettleStop(data, rowTask(payload), now);
			case "save":
			case "save-label":
			case "save-label-losing":
				return describeSave(data, dialog, now);
		}
		return null;
	} catch (e) {
		if (e instanceof InvalidInput) return { unavailable: e.message };
		throw e;
	}
}
