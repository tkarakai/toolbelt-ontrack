// Per-record history: what each change did, row by row, in the words OnTrack's screens use, and
// how to put one change back. Pure, like the model: `changes` compares the data before and after
// an event (so every write reports what it really did, side effects included), and
// `revertChange` puts one record's change back on the data, refusing when the row moved on since.
// Rows are named as the screens name them: a task by its id ("12"), a label `l<id>`, a relation
// type `r<id>`. ToolBelt records the drawer's and the Stalling card's form fields itself.
import type { RecordChange, RevertRecord } from "@toolbelt/sdk";
import { STATUS_LABELS } from "./display";
import * as life from "./lifecycle";
import * as model from "./model";
import { InvalidInput, type Data, type Label, type Task } from "./model";
import { relationLimits, stamp, stateLabel } from "./ui";
import { normalPolicy, policyWords } from "./links";

/** A label's settings a record can put back, in the order they're reported. */
const LABEL_PROPS = ["name", "values", "valueColors", "color", "shades", "freeform", "type"] as const;
type LabelProp = (typeof LABEL_PROPS)[number];

/**
 * What `onRevert` gets back (`RecordChange.revert`): the value before (`was`) and after (`is`), so
 * a revert can tell whether the row is still as the change left it.
 */
export type Revert =
	| { t: "workflow"; was: life.Workflow; is: life.Workflow }
	| { t: "archived"; was: boolean; is: boolean }
	| { t: "field"; field: "name" | "due" | "desc"; was: string; is: string }
	| { t: "label"; label: number; was: string | boolean | null; is: string | boolean | null }
	| { t: "update"; update: number; was: string; is: string }
	| { t: "labelDef"; label: number; prop: LabelProp; was: unknown; is: unknown };

const fail = (message: string): never => {
	throw new InvalidInput(message);
};

/** Text on one line, or "—" for nothing. */
const line = (text: string) => text.replace(/\s+/g, " ").trim() || "—";
const yesNo = (on: boolean | undefined) => (on ? "Yes" : "No");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A due date as a moment, not relative to today ("Mon, Dec 1" or "Mon, Dec 1 · 9:00 AM"): records are read later. */
export function dueText(due: string | undefined): string {
	if (!due) return "No due date";
	const [day, time] = due.split("T") as [string, string?];
	const [y, mo, d] = day.split("-").map(Number);
	const date = new Date(y!, mo! - 1, d!);
	const name = date.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
	if (!time) return name;
	const [h, mi] = time.split(":").map(Number);
	return `${name} · ${new Date(2000, 0, 1, h, mi).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
}

/**
 * A task's repeat as the person reads it, its series' rule: "Yearly on December 10 · appears 7 days
 * early", "Weekly · starts without subtasks", "Doesn't repeat". A rule changed from one occurrence shows on every one of them.
 */
function repeatText(data: Data, task: Task): string {
	const s = life.seriesOf(data, task);
	if (!s) return "Doesn't repeat";
	return [life.repeatWords(s), s.from === "settled" ? "after the last one is settled" : undefined, s.due && s.lead ? `appears ${life.span(s.lead * 60_000)} early` : undefined, s.subtasks === "none" ? "starts without subtasks" : s.subtasks === "open" ? "moves open subtasks on" : undefined].filter(Boolean).join(" · ");
}

/** A task's value of a label as the person reads it: the text, "Yes", or "—". */
const valueText = (value: string | boolean | undefined) => (value === undefined || value === false || value === "" ? "—" : value === true ? "Yes" : value);

/** "#7 Write docs", from whichever data still has it. */
const taskName = (id: number, ...datas: Data[]) => {
	for (const d of datas) {
		const t = d.tasks.find((x) => x.id === id);
		if (t) return `#${id} ${t.name}`;
	}
	return `#${id}`;
};

/** A task's relations from its side, by relation type and direction, each the set of tasks. */
function relationSets(data: Data, id: number): Map<string, number[]> {
	const sets = new Map<string, number[]>();
	for (const r of model.relationsOf(data, id)) {
		const key = `${r.inverse ? "~" : ""}${r.type}`;
		sets.set(key, [...(sets.get(key) ?? []), r.task].sort((a, b) => a - b));
	}
	return sets;
}

/** What a task calls the other under a relation ("Parent", "Children", "Needs"…), from whichever data still has its type. */
const relationLabel = (key: string, ...datas: Data[]) => {
	const inverse = key.startsWith("~");
	const id = key.replace(/^~/, "");
	for (const d of datas) {
		const type = d.relationTypes.find((t) => t.id === id);
		if (type) return model.calledFrom(type, inverse);
	}
	return id;
};

/** Where a task stands in its arranged section: "2 of 5 in Working on". */
function position(data: Data, task: Task): string | undefined {
	if (task.archived || !life.arranged(task.state)) return undefined;
	const ids = life.inSection(data, task.state).map((t) => t.id);
	return `${ids.indexOf(task.id) + 1} of ${ids.length} in ${STATUS_LABELS[task.state]}`;
}

/** A task's own warning time, or Automatic. */
const warnText = (t: Task) => (t.warnBefore === undefined ? "Automatic" : `${life.span(t.warnBefore * 60_000)} before`);

/** What changed on one task, field by field (Workflow before Archived, so a revert unarchives first). */
function taskChanges(before: Data, after: Data, was: Task, task: Task, now: number, focus: boolean): RecordChange[] {
	const row = String(task.id);
	const out: RecordChange[] = [];
	const change = (field: string, from: string, to: string, revert?: Revert) => {
		if (from !== to) out.push({ row, field, from, to, ...(revert && { revert }) });
	};
	change("Workflow", stateLabel(before, was, now), stateLabel(after, task, now), { t: "workflow", was: life.workflowOf(was), is: life.workflowOf(task) });
	change("Archived", yesNo(was.archived), yesNo(task.archived), { t: "archived", was: was.archived, is: task.archived });
	change("Name", was.name, task.name, { t: "field", field: "name", was: was.name, is: task.name });
	change("Due", dueText(was.due), dueText(task.due), { t: "field", field: "due", was: was.due ?? "", is: task.due ?? "" });
	if (was.desc !== task.desc) change("Description", line(was.desc), line(task.desc), { t: "field", field: "desc", was: was.desc, is: task.desc });
	change("Repeats", repeatText(before, was), repeatText(after, task));
	change("Warn", warnText(was), warnText(task));
	// Each label on its own, under its name: a label edit can change many tasks one value at a time.
	for (const id of new Set([...Object.keys(was.labels), ...Object.keys(task.labels)])) {
		const from = was.labels[id];
		const to = task.labels[id];
		if (from === to) continue;
		const label = after.labels.find((l) => String(l.id) === id) ?? before.labels.find((l) => String(l.id) === id);
		change(label?.name ?? `Label ${id}`, valueText(from), valueText(to), { t: "label", label: Number(id), was: from ?? null, is: to ?? null });
	}
	const relWas = relationSets(before, task.id);
	const relIs = relationSets(after, task.id);
	for (const key of new Set([...relWas.keys(), ...relIs.keys()])) {
		const from = relWas.get(key) ?? [];
		const to = relIs.get(key) ?? [];
		if (JSON.stringify(from) === JSON.stringify(to)) continue;
		const names = (ids: number[]) => (ids.length ? ids.map((id) => taskName(id, after, before)).join(", ") : "—");
		change(relationLabel(key, after, before), names(from), names(to));
	}
	for (const u of task.updates) {
		const old = was.updates.find((x) => x.id === u.id);
		if (!old) change("Update", "—", line(u.text));
		else if (old.text !== u.text) change("Update", line(old.text), line(u.text), { t: "update", update: u.id, was: old.text, is: u.text });
		else if (old.added !== u.added) change("Update added", stamp(old.added, now), stamp(u.added, now));
	}
	for (const old of was.updates) if (!task.updates.some((u) => u.id === old.id)) change("Update", line(old.text), "—");
	// How it follows each World subject (its link policy), for links it has before and after.
	for (const a of task.about ?? []) {
		const old = was.about?.find((x) => model.aboutKey(x) === model.aboutKey(a));
		if (old && JSON.stringify(normalPolicy(old.policy)) !== JSON.stringify(normalPolicy(a.policy))) change(`Follows ${a.name}`, cap(policyWords(old.policy)), cap(policyWords(a.policy)));
	}
	// For the task the event named, when nothing above changed: reading it, or its place.
	if (focus && !out.length) {
		change("Unread", yesNo(was.unread), yesNo(task.unread));
		const from = position(before, was);
		const to = position(after, task);
		if (from && to) change("Position", from, to);
	}
	return out;
}

/** A label's setting as the person reads it. */
function labelText(label: Label, prop: LabelProp): string {
	switch (prop) {
		case "name":
			return label.name;
		case "type":
			return label.type === "bool" ? "Yes/no" : "Text";
		case "values":
			return label.values.map((v) => (label.valueColors ? `${v.text} (${v.color})` : v.text)).join(", ") || "—";
		case "valueColors":
			return label.valueColors ? "Each value its own color" : "One color for every value";
		case "color":
			return cap(label.color);
		case "shades":
			return label.shades === "strongest-first" ? "Strongest first, then lighter" : label.shades === "lightest-first" ? "Lightest first, then stronger" : "The same for every value";
		case "freeform":
			return yesNo(label.freeform);
	}
}
const LABEL_FIELDS: Record<LabelProp, string> = { name: "Name", type: "Type", values: "Values", valueColors: "Colors", color: "Color", shades: "Intensity", freeform: "Allow free-form values" };
const labelValue = (label: Label, prop: LabelProp) => structuredClone(label[prop]) ?? null;

/**
 * Every row an event changed, from the data before it to the data after, one record per row and
 * field: tasks (added, removed, and each field), then labels and relation types in Settings.
 * `focus` is the task the event named: when nothing else of it changed, its read state and place
 * are recorded (Mark unread, Move up). Clock-driven fields (touched, reminders) and side effects
 * that only mark other tasks unread are left out. Records carry `revert` for what `revertChange`
 * can put back; the caller drops it for actions not declared `revertible: true`.
 */
export function changes(before: Data, after: Data, now: number, focus?: number): RecordChange[] {
	const out: RecordChange[] = [];
	const old = new Map(before.tasks.map((t) => [t.id, t]));
	for (const task of after.tasks) {
		const was = old.get(task.id);
		if (!was) out.push({ row: String(task.id), kind: "add", to: `#${task.id} ${task.name}` });
		else out.push(...taskChanges(before, after, was, task, now, focus === task.id));
	}
	for (const was of before.tasks) if (!after.tasks.some((t) => t.id === was.id)) out.push({ row: String(was.id), kind: "remove", from: `#${was.id} ${was.name}` });
	// Labels after their tasks: reverting a label edit as a whole puts the label back first, then its values on tasks.
	for (const label of after.labels) {
		const row = `l${label.id}`;
		const was = before.labels.find((l) => l.id === label.id);
		if (!was) {
			out.push({ row, kind: "add", to: label.name });
			continue;
		}
		for (const prop of LABEL_PROPS) {
			const from = labelValue(was, prop);
			const to = labelValue(label, prop);
			if (JSON.stringify(from) === JSON.stringify(to)) continue;
			let a = labelText(was, prop);
			let b = labelText(label, prop);
			// Only a value's color changed: say which colors.
			if (prop === "values" && a === b) (a = was.values.map((v) => `${v.text} (${v.color})`).join(", ")), (b = label.values.map((v) => `${v.text} (${v.color})`).join(", "));
			out.push({ row, field: LABEL_FIELDS[prop], from: a, to: b, revert: { t: "labelDef", label: label.id, prop, was: from, is: to } satisfies Revert });
		}
	}
	for (const was of before.labels) if (!after.labels.some((l) => l.id === was.id)) out.push({ row: `l${was.id}`, kind: "remove", from: was.name });
	for (const type of after.relationTypes) {
		const row = `r${type.id}`;
		const was = before.relationTypes.find((t) => t.id === type.id);
		if (!was) out.push({ row, kind: "add", to: type.name });
		else {
			if (was.name !== type.name) out.push({ row, field: "Name", from: was.name, to: type.name });
			if (was.inverse !== type.inverse) out.push({ row, field: "The other way", from: was.inverse, to: type.inverse });
			for (const [field, key] of [["Called on this task", "called"], ["Called on the other task", "inverseCalled"], ["When to use", "use"]] as const)
				if ((was[key] ?? "") !== (type[key] ?? "")) out.push({ row, field, from: was[key] ?? "", to: type[key] ?? "" });
			if (relationLimits(was) !== relationLimits(type)) out.push({ row, field: "How many", from: relationLimits(was), to: relationLimits(type) });
		}
	}
	for (const was of before.relationTypes) if (!after.relationTypes.some((t) => t.id === was.id)) out.push({ row: `r${was.id}`, kind: "remove", from: was.name });
	return out;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Puts one record's change back (the person's revert), through the model's own checks. Refuses
 * with a message the person reads when the row is gone, when it changed again since (it no longer
 * shows the record's `to`), or when the model refuses the value it had (a label value since
 * removed, a start date that has come).
 */
export function revertChange(data: Data, record: Pick<RevertRecord, "row" | "field" | "revert">, now: number) {
	const r = record.revert as Revert | undefined;
	if (!r || typeof r !== "object" || typeof r.t !== "string") return fail("OnTrack can't put this change back.");
	const what = record.field ?? "it";
	if (r.t === "labelDef") {
		const label = data.labels.find((l) => l.id === r.label) ?? fail("That label no longer exists.");
		if (!same(label[r.prop], r.is)) return fail(`${label.name}'s ${what} changed again since.`);
		if (r.prop === "name" && data.labels.some((l) => l.id !== label.id && l.name.toLowerCase() === String(r.was).toLowerCase())) return fail(`There is already a label named ${String(r.was)}.`);
		if (r.was === null) delete (label as any)[r.prop];
		else (label as any)[r.prop] = structuredClone(r.was);
		return;
	}
	const id = Number(record.row);
	const task = data.tasks.find((t) => t.id === id) ?? fail(`#${record.row} no longer exists.`);
	const again = () => fail(`#${id}'s ${what} changed again since.`);
	const input = (): model.TaskInput => ({ name: task.name, due: task.due ?? "", desc: task.desc, labels: { ...task.labels } });
	switch (r.t) {
		case "workflow":
			if (!life.sameWorkflow(task, r.is)) again();
			life.restoreWorkflow(data, id, r.was, now);
			return;
		case "archived":
			if (task.archived !== r.is) again();
			if (r.was) life.archive(data, id, now);
			else life.unarchive(data, id, now);
			return;
		case "field": {
			const current = r.field === "due" ? (task.due ?? "") : task[r.field];
			if (current !== r.is) again();
			model.updateTask(data, id, { ...input(), [r.field]: r.was }, now);
			return;
		}
		case "label": {
			if ((task.labels[r.label] ?? null) !== r.is) again();
			if (!data.labels.some((l) => l.id === r.label)) fail("That label no longer exists.");
			const labels = { ...task.labels };
			if (r.was === null) delete labels[r.label];
			else labels[r.label] = r.was;
			model.updateTask(data, id, { ...input(), labels }, now);
			return;
		}
		case "update": {
			const update = task.updates.find((u) => u.id === r.update) ?? fail("That update no longer exists.");
			if (update.text !== r.is) again();
			model.editUpdate(data, id, update.id, { text: r.was }, now);
			return;
		}
	}
	return fail("OnTrack can't put this change back.");
}
