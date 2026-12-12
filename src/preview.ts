// What an agent's run of an action would do, in OnTrack's words, before the person is asked to
// allow it (approval previews). Pure and side-effect free: each description runs the model's own
// functions on a copy of the data and compares, so it says what the event would really do (and
// declines with the model's message when the event would be refused). Marks point at what
// changes in the details ToolBelt keeps for View details: the drawer's Workflow field (form
// `task`, field `state`), a dialog's fields, or the task's row.
import { describeRecurrence, PREVIEW_LIMITS, SUMMARY_LIMITS, type PreviewMark, type PreviewResult, type PreviewSummary, type SummaryChip, type SummaryRow } from "@toolbelt/sdk";
import { targetOf } from "./declarations";
import { STATUS_LABELS } from "./display";
import * as life from "./lifecycle";
import * as model from "./model";
import { InvalidInput, type Data, type Task, type TaskState } from "./model";
import { canSettleStop, friendlyDue, labelInput, newTaskStart, repeatDraft, REPEATS, relatedId, stateLabel, type Dialog, type RepeatDraft, type WatchDialog } from "./ui";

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
	}
	return lines.length ? `\n\n${bullets(lines)}` : "";
}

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
	return answer(`${MOVE_VERBS[name]!(ref(task))}: ${movement(task.state, to)}.${extra}${sideEffects(data, after, id, now)}`, [stateMark(data, after, id, now)]);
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
	const ends = life.occurrencesOf(data, s.id).length === 1 ? "It's the series' only occurrence, so it's a plain task again." : `The series (*${esc(describeRecurrence(s.rule))}*) ends with ${newest.id === id ? "this occurrence" : `its newest occurrence, ${ref(newest)}`}; its rule can be changed to go on later.`;
	return answer(`Settles ${ref(task)} and stops it repeating: ${movement(task.state, "settled")}. ${ends}${sideEffects(data, after, id, now)}`, [stateMark(data, after, id, now)]);
}

/** Scheduling until `until`, from the menu or the Schedule dialog (which may say where it comes back to). */
function describeSnooze(data: Data, id: number, until: number, now: number, accept?: boolean): PreviewResult {
	const task = model.findTask(data, id);
	const after = structuredClone(data);
	life.transition(after, id, "snoozed", { until, accept }, now);
	const home = life.homeOf(model.findTask(after, id)) === "todo" ? "To do" : "the Inbox";
	return answer(`Schedules ${ref(task)} until *${moment(until)}*: ${movement(task.state, "snoozed")}. It comes back to ${home} then, or sooner when its due date arrives.`, [stateMark(data, after, id, now)]);
}

/** Adding an update; on a stalled task it's the next step, back to Working on. */
function describeUpdate(data: Data, id: number, text: string, now: number): PreviewResult {
	const task = model.findTask(data, id);
	const after = structuredClone(data);
	model.addUpdate(after, id, text, now);
	const resumed = life.resumeTouched(after, now).includes(id);
	const lines = [`Adds an update to ${ref(task)}:`, quote(text.replace(/\s+$/, ""))];
	if (resumed) lines.push(`It's the stalled task's next step: ${movement("stalled", "working")}.`);
	return answer(lines.join("\n\n"), resumed ? [stateMark(data, after, id, now)] : []);
}

/** Deleting a task: its updates and relations go; its subtasks stay, at the top level. */
function describeDelete(data: Data, id: number, now: number): PreviewResult {
	const task = model.findTask(data, id);
	const lines = [`Deletes ${ref(task)} for good${task.updates.length ? `, with its ${plural(task.updates.length, "update")}` : ""}.`];
	const others = (ids: number[]) => ids.map((x) => data.tasks.find((t) => t.id === x)).filter((t): t is Task => !!t);
	const children = others(data.tasks.filter((t) => t.relations.some((r) => r.type === "parent" && r.task === id)).map((t) => t.id));
	const relations = model.relationsOf(data, id).filter((r) => !(r.type === "parent" && r.inverse));
	if (relations.length) {
		const named = relations.map((r) => {
			const other = data.tasks.find((t) => t.id === r.task);
			return `${esc(r.label)} ${other ? ref(other) : `#${r.task}`}`;
		});
		lines.push(`Its relations go too:\n\n${bullets(named)}`);
	}
	if (children.length) lines.push(`Its subtasks stay, without a parent:\n\n${bullets(children.map(ref))}`);
	const s = life.seriesOf(data, task);
	if (s) {
		const left = life.occurrencesOf(data, s.id).filter((t) => t.id !== id);
		lines.push(left.length ? `It's occurrence ${task.series!.n} of a repeating series (*${esc(describeRecurrence(s.rule))}*), which goes on: its other ${plural(left.length, "occurrence")} and its schedule stay.` : `It's the only occurrence of its repeating series (*${esc(describeRecurrence(s.rule))}*): the series and its rule go with it.`);
		const back = life.freesItsDate(data, task, now) ? life.deleteTask(structuredClone(data), id, now) : undefined;
		if (back) lines.push(`It was made ahead of its time, so its date comes round again: a fresh occurrence ${back.n}, copied from ${ref(left.at(-1)!)}, appears *${moment(life.appearsAt(s, back.date))}*. To keep it instead, use schedule-for-its-time (Schedule for its time).`);
	}
	return answer(lines.join("\n\n"), [{ kind: "remove", row: String(id) }]);
}

/** A task's labels as text: "Priority: High, Urgent". */
function labelsText(data: Data, labels: Task["labels"]) {
	const parts = data.labels.flatMap((l) => {
		const v = labels[l.id];
		return v === undefined || v === false || v === "" ? [] : [v === true ? l.name : `${l.name}: ${v}`];
	});
	return parts.join(", ");
}

/** A due date as the drawer shows it, or "none". */
const dueText = (due: string | undefined, now: number) => (due ? friendlyDue(due, now) : "none");

/**
 * A dialog's repeat in words: "Weekly on Friday, counted from when it's settled, appears 1 day
 * early, each one starts without subtasks", or "doesn't repeat". How early counts only with due dates.
 */
function repeatText(r: RepeatDraft | undefined, due: boolean): string {
	if (!r?.rule) return "doesn't repeat";
	return [
		describeRecurrence(r.rule),
		r.from === "settled" ? "counted from when it's settled" : undefined,
		due && r.lead ? `appears ${life.span(r.lead * 60_000)} early` : undefined,
		r.subtasks === "none" ? "each one starts without subtasks" : undefined,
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
	if (!lines.length) return answer(`Saves ${ref(task)} unchanged.`);
	return answer(`Saves ${ref(task)}:\n\n${bullets(lines)}`, marks);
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
	if (dialog.repeat?.rule) lines.push(`Repeats *${esc(repeatText(dialog.repeat, !!task.due))}*`);
	const repeats = dialog.repeat?.rule ? repeatText(dialog.repeat, !!task.due) : undefined;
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
		subjects: [{ title: fit(task.name), new: true, context: [stateChip(state), dueChip(task.due, now), ...tags, ...(dialog.repeat?.rule ? [{ text: fit(describeRecurrence(dialog.repeat.rule)), icon: "repeat" }] : []), ...relations].slice(0, SUMMARY_LIMITS.chips), details: [{ rows }] }],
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

/** The label editor's Save: what changes, and the tasks that lose a value (listed by value). */
function describeLabel(data: Data, dialog: Extract<Dialog, { kind: "label" }>): PreviewResult {
	const input = labelInput(dialog.draft);
	const after = structuredClone(data);
	if (!dialog.id) {
		const label = model.addLabel(after, input, () => 0);
		const values = label.type === "string" && label.values.length ? `, with the values ${label.values.map((v) => `*${esc(v.text)}*`).join(", ")}` : label.type === "bool" ? " (yes/no)" : "";
		return answer(`Adds the label **${esc(label.name)}**${values}.`);
	}
	const was = model.findLabel(data, dialog.id);
	const label = model.updateLabel(after, dialog.id, input, 0, () => 0);
	const lines: string[] = [];
	const marks: PreviewMark[] = [];
	if (was.name !== label.name) {
		lines.push(`Renamed from *${esc(was.name)}* to *${esc(label.name)}*`);
		marks.push({ kind: "change", form: "label", field: "name", from: was.name, to: label.name });
	}
	if (was.type !== label.type) {
		const type = (t: string) => (t === "bool" ? "Yes/no" : "Text");
		lines.push(`Becomes a ${label.type === "bool" ? "yes/no" : "text"} label`);
		marks.push({ kind: "change", form: "label", field: "type", from: type(was.type), to: type(label.type) });
	}
	const list = (l: model.Label) => l.values.map((v) => v.text).join(", ");
	if (label.type === "string" && list(was) !== list(label)) {
		const removed = was.values.filter((v) => !input.values.some((i) => (i.from ?? i.text) === v.text)).map((v) => v.text);
		const renamed = input.values.filter((i) => i.from !== undefined && i.from !== i.text).map((i) => `*${esc(i.from!)}* → *${esc(i.text)}*`);
		const added = input.values.filter((i) => i.from === undefined && !was.values.some((v) => v.text === i.text)).map((i) => i.text);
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
	return answer(text, marks);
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
	return answer(`${verb} ${ref(task)}: ${movement(task.state, "watching")}.\n\n${bullets(facts)}`, [stateMark(data, after, dialog.id, now)]);
}

/** A dialog's main button (`save`): what saving this instance's dialog would do. */
function describeSave(data: Data, dialog: Dialog | undefined, now: number): PreviewResult {
	if (!dialog) return { unavailable: "No dialog is open; read the screen again." };
	switch (dialog.kind) {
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
			return answer(`Relates ${ref(from)} to ${ref(to)}: ${ref(from)} *${esc((inverse ? type.inverse : type.name).toLowerCase())}* ${ref(to)}.`);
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
			return answer(lines.join("\n\n"));
		}
		case "label":
			return describeLabel(data, dialog);
		case "relationType": {
			const name = dialog.name.trim();
			const inverse = dialog.inverse.trim();
			const after = structuredClone(data);
			model.saveRelationType(after, { id: dialog.id, name: dialog.name, inverse: dialog.inverse });
			const both = inverse && inverse !== name ? ` (the other way: *${esc(inverse)}*)` : "";
			if (!dialog.id) return answer(`Adds the relation type *${esc(name)}*${both}.`);
			const was = model.findRelationType(data, dialog.id);
			return answer(`Saves the relation type *${esc(was.name)}* as *${esc(name)}*${both}.`);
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
			case "delete":
			case "delete-early":
				return describeDelete(data, rowTask(payload), now);
			case "schedule-for-its-time": {
				const task = model.findTask(data, rowTask(payload));
				const until = life.itsTime(data, task, now);
				if (until === undefined) return { unavailable: task.series ? "Its time has come already, or it can't be scheduled from here." : "It isn't repeating." };
				return describeSnooze(data, task.id, until, now);
			}
			case "settle-stop":
				return describeSettleStop(data, rowTask(payload), now);
			case "save":
				return describeSave(data, dialog, now);
		}
		return null;
	} catch (e) {
		if (e instanceof InvalidInput) return { unavailable: e.message };
		throw e;
	}
}
