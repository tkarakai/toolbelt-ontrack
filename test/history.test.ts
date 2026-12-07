// Per-record history: what each write reports, row by row, what the person can revert, the
// refusals when a row moved on or is gone, and the drawer's History section (ui.history).
import { afterEach, expect, test } from "bun:test";
import { PERSON, type PluginMessage, type RecordChange } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { addTask, seed, type Data } from "../src/model";
import { ontrack } from "../src/plugin";
import { dueText } from "../src/records";
import { stamp } from "../src/ui";

const START = new Date(2026, 10, 14, 12, 0).getTime();
const MINUTE = 60_000;
let clock = START;
let host: ReturnType<typeof fakeHost> | undefined;
afterEach(() => {
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	host?.close();
	host = undefined;
	clock = START;
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

const CAPS = ["ui.core", "ui.action-key", "lifecycle", "ui.split-action", "ui.rich-fields", "ui.row-select", "ui.row-reorder", "ui.modifier-keys", "ui.timeline", "ui.row-pane", "ui.composer", "navigate"];

/** Inbox: Fix login bug (#3), Reply to Anna (#2), Write spec (#1); #1 and #2 are High priority, #3 Low. */
function fixture() {
	const d = seed();
	for (const [name, priority] of [["Write spec", "High"], ["Reply to Anna", "High"], ["Fix login bug", "Low"]] as const) addTask(d, { name, due: "", desc: "", labels: { 3: priority } }, START);
	return d;
}

async function start(caps = [...CAPS, "ui.history"], initial: Data = fixture()) {
	const saved: Data[] = [];
	host = fakeHost(ontrack({ load: () => structuredClone(initial), save: (d) => saved.push(structuredClone(d)), now: () => clock }));
	await host.hello(caps);
	for (const surface of ["screen:tasks", "screen:labels", "quick"]) await host.open(surface);
	return { task: (id: number) => saved.at(-1)!.tasks.find((t) => t.id === id), data: () => saved.at(-1)! };
}

const event = (name: string, payload?: unknown, surface = "screen:tasks") => host!.event(surface, name, payload);
/** Reverts a record as ToolBelt does: the record as reported, with the action that made it. */
const revert = (name: string, r: RecordChange, surface = "screen:tasks") => host!.revert({ ...r, kind: r.kind ?? "change", name, surface, revert: r.revert });
/** Reverts a whole change as ToolBelt does: its records newest first. */
async function revertAll(name: string, records: RecordChange[], surface = "screen:tasks") {
	const out = [];
	for (const r of [...records].reverse()) out.push(await revert(name, r, surface));
	return out;
}
/** Records without their revert payloads, for comparing what the person reads. */
const shown = (records: RecordChange[]) => records.map(({ revert: _, ...r }) => r);
const tree = (surface: string): any =>
	(host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === surface && m.instance === PERSON).at(-1) as any)?.tree;
const pane = (rowId: string): any[] => tree("screen:tasks").children[0].rows.find((r: any) => r.id === rowId).pane;

test("a workflow move records the Workflow field, reverts, and its revert reverts too", async () => {
	const { task } = await start();
	expect(host!.revertible("work")).toBe(true);
	const r = await event("work", { rowId: "1" });
	const working = `Working on · since ${stamp(START, START)}`;
	expect(shown(r.records)).toEqual([{ row: "1", field: "Workflow", from: "Inbox", to: working }]);
	expect(r.records[0]!.revert).toBeDefined();

	clock += MINUTE;
	const back = await revert("work", r.records[0]!);
	expect(back.handled).toBe(true);
	expect(shown(back.records)).toEqual([{ row: "1", field: "Workflow", from: working, to: "Inbox" }]);
	expect(task(1)!.state).toBe("inbox");
	expect(task(1)!.sessions.at(-1)!.end).toBe(clock);

	// The same record again: the task no longer shows its change.
	const again = await revert("work", r.records[0]!);
	expect(again.handled).toBe(false);
	expect(again.error).toBe("#1's Workflow changed again since.");

	// The revert's own record puts the move back.
	clock += MINUTE;
	const redo = await revert("work", back.records[0]!);
	expect(redo.handled).toBe(true);
	expect(task(1)!.state).toBe("working");
});

test("a snooze records until when; reverting a wake whose snooze has ended is refused", async () => {
	const { task } = await start();
	const r = await event("snooze:tomorrow", { rowId: "2" });
	const until = task(2)!.snoozedUntil!;
	expect(shown(r.records)).toEqual([{ row: "2", field: "Workflow", from: "Inbox", to: `Scheduled until ${stamp(until, START)}` }]);
	const back = await revert("snooze:tomorrow", r.records[0]!);
	expect(back.handled).toBe(true);
	expect(task(2)!.state).toBe("inbox");
	expect(task(2)!.snoozedUntil).toBeUndefined();

	// Snoozed again, then woken by hand: reverting the wake snoozes it again until the same time…
	await event("snooze:tomorrow", { rowId: "2" });
	const wake = await event("wake", { rowId: "2" });
	expect(shown(wake.records)).toEqual([{ row: "2", field: "Workflow", from: `Scheduled until ${stamp(until, START)}`, to: "Inbox" }]);
	expect((await revert("wake", wake.records[0]!)).handled).toBe(true);
	expect(task(2)!.snoozedUntil).toBe(until);
	// …but not once that time has passed.
	const wakeAgain = await event("wake", { rowId: "2" });
	clock = until + MINUTE;
	const late = await revert("wake", wakeAgain.records[0]!);
	expect(late.handled).toBe(false);
	expect(late.error).toBe("Its snooze would have ended already: snooze it again (Z).");
});

test("the Edit dialog's Save records each field it changed, each revertible on its own", async () => {
	const { task } = await start();
	await event("edit", { rowId: "1" });
	await event("field", { form: "task-draft", field: "name", value: "Write the spec" });
	await event("field", { form: "task-draft", field: "due", value: "2026-11-20" });
	const r = await event("save");
	expect(shown(r.records)).toEqual([
		{ row: "1", field: "Name", from: "Write spec", to: "Write the spec" },
		{ row: "1", field: "Due", from: "No due date", to: dueText("2026-11-20") },
	]);
	expect((await revert("save", r.records[0]!)).handled).toBe(true);
	expect(task(1)!.name).toBe("Write spec");
	expect(task(1)!.due).toBe("2026-11-20");
	// Edited again since: the due date's record no longer applies.
	await event("edit", { rowId: "1" });
	await event("field", { form: "task-draft", field: "due", value: "2026-11-21" });
	await event("save");
	expect((await revert("save", r.records[1]!)).error).toBe("#1's Due changed again since.");
});

test("drawer fields are left to ToolBelt's own records; a Workflow choice that only opens a dialog isn't a change", async () => {
	await start();
	const named = await event("field", { form: "task", rowId: "1", field: "name", value: "Write the spec" });
	expect(named.handled).toBe(true);
	expect(named.records).toEqual([]);
	// Snoozed asks until when: nothing changed yet, so ToolBelt keeps no record of the field.
	const snooze = await event("field", { form: "task", rowId: "1", field: "state", value: "snoozed" });
	expect(snooze.handled).toBe(false);
	expect(tree("screen:tasks").dialog?.id).toBe("snooze");
	// ToolBelt reverting a Workflow edit back to Snoozed can't pick the time: refused with why.
	const instance = "toolbelt:revert:1";
	await host!.open("screen:tasks", instance);
	const refused = await host!.event("screen:tasks", "field", { form: "task", rowId: "2", field: "state", value: "snoozed" }, { instance, origin: "agent" });
	expect(refused.error).toBe("Schedule it again with Schedule… (Z): its old time isn't kept here.");
});

test("a label edit records one change per task it touched and the label's own; reverting the whole edit puts both back", async () => {
	const { task, data } = await start();
	await event("edit-label", { rowId: "l3" }, "screen:labels");
	await event("field", { form: "label-values", field: "values", value: [{ key: "v:High", text: "Top", color: "red" }, { key: "v:Medium", text: "Medium", color: "amber" }, { key: "v:Low", text: "Low", color: "sky" }] }, "screen:labels");
	const r = await event("save", undefined, "screen:labels");
	expect(shown(r.records)).toEqual([
		{ row: "1", field: "Priority", from: "High", to: "Top" },
		{ row: "2", field: "Priority", from: "High", to: "Top" },
		{ row: "l3", field: "Values", from: "High, Medium, Low", to: "Top, Medium, Low" },
	]);
	// A task's value alone can't go back while the label lacks it.
	expect((await revert("save", r.records[0]!, "screen:labels")).error).toBe("High is not a value of Priority.");
	const results = await revertAll("save", r.records, "screen:labels");
	expect(results.map((x) => x.handled)).toEqual([true, true, true]);
	expect(data().labels.find((l) => l.id === 3)!.values.map((v) => v.text)).toEqual(["High", "Medium", "Low"]);
	expect([task(1)!.labels[3], task(2)!.labels[3], task(3)!.labels[3]]).toEqual(["High", "High", "Low"]);
});

test("archiving records the move and the flag; reverting it as a whole brings the task back to work", async () => {
	const { task } = await start();
	await event("work", { rowId: "1" });
	clock += MINUTE;
	const r = await event("archive", { rowId: "1" });
	expect(shown(r.records)).toEqual([
		{ row: "1", field: "Workflow", from: `Working on · since ${stamp(START, START)}`, to: "To do" },
		{ row: "1", field: "Archived", from: "No", to: "Yes" },
	]);
	clock += MINUTE;
	expect((await revertAll("archive", r.records)).map((x) => x.handled)).toEqual([true, true]);
	expect(task(1)!.archived).toBe(false);
	expect(task(1)!.state).toBe("working");
});

test("accepting records the move into To do; reverting it puts the task back in the Inbox, not accepted", async () => {
	const { task } = await start();
	const r = await event("accept", { rowId: "2" });
	expect(shown(r.records)).toEqual([{ row: "2", field: "Workflow", from: "Inbox", to: "To do" }]);
	expect(task(2)).toMatchObject({ state: "todo", accepted: true });
	clock += MINUTE;
	expect((await revert("accept", r.records[0]!)).handled).toBe(true);
	expect(task(2)!.state).toBe("inbox");
	expect(task(2)!.accepted).toBeUndefined();
});

test("writes that can't be reverted report records without a way back", async () => {
	const { task } = await start();
	expect(shown((await event("mark-unread", { rowId: "1" })).records)).toEqual([{ row: "1", field: "Unread", from: "No", to: "Yes" }]);
	const update = await event("add-update", { rowId: "1", text: "Sent the draft\n\nto Anna" });
	expect(update.records).toEqual([{ row: "1", field: "Update", from: "—", to: "Sent the draft to Anna" }]);
	expect((await event("up", { rowId: "1" })).records).toEqual([{ row: "1", field: "Position", from: "3 of 3 in Inbox", to: "2 of 3 in Inbox" }]);
	expect((await event("quick-task", { text: "Call the bank" }, "quick")).records).toEqual([{ row: "4", kind: "add", to: "#4 Call the bank" }]);
	// Undo is a change too, recorded as what it put back.
	const snooze = await event("snooze:tomorrow", { rowId: "3" });
	const undo = await event("undo", { token: (snooze.toasts.at(-1) as any).action.payload.token });
	expect(undo.records).toEqual([{ row: "3", field: "Workflow", from: snooze.records[0]!.to!, to: "Inbox" }]);
	expect(task(3)!.state).toBe("inbox");
});

test("a revert is refused once the task is gone", async () => {
	await start();
	const r = await event("settle", { rowId: "2" });
	const del = await event("delete", { rowId: "2" });
	expect(del.records).toEqual([{ row: "2", kind: "remove", from: "#2 Reply to Anna" }]);
	const refused = await revert("settle", r.records[0]!);
	expect(refused.handled).toBe(false);
	expect(refused.error).toBe("#2 no longer exists.");
});

test("the drawer has a History section only where ToolBelt offers the history element", async () => {
	await start(CAPS);
	expect(pane("1").some((n) => n.id === "history")).toBe(false);
	host!.close();
	await start();
	// Closed, it says when the task last changed; the timeline ends where the task was created.
	expect(pane("1").at(-1)).toEqual({
		type: "card",
		id: "history",
		title: "History",
		collapsible: true,
		description: "Last updated",
		descriptionAt: START,
		children: [{ type: "history", row: "1", empty: "No changes recorded yet.", created: START }],
	});
});

test("a relation is recorded on both tasks, as each reads it", async () => {
	await start();
	// #2 shows above #1 in the Inbox: ⌥→ makes #1 its subtask.
	const r = await event("indent", { rowId: "1", target: "2" });
	expect(r.records).toEqual([
		{ row: "1", field: "Parent", from: "—", to: "#2 Reply to Anna" },
		{ row: "2", field: "Child", from: "—", to: "#1 Write spec" },
	]);
});

test("a relation added with the drawer's Add relationship is recorded on both tasks", async () => {
	await start();
	// ToolBelt records a field only when the plugin reports nothing: the other task's record means this task's is ours too.
	const r = await event("field", { form: "task-related", field: "related", value: [{ key: "blocks", value: "#3 Fix login bug" }], rowId: "1" });
	expect(r.records).toEqual([
		{ row: "1", field: "Needed for", from: "—", to: "#3 Fix login bug" },
		{ row: "3", field: "Needs", from: "—", to: "#1 Write spec" },
	]);
});

test("making a text label yes/no records the lost values; reverting the whole edit brings them back", async () => {
	const { task, data } = await start();
	await event("edit-label", { rowId: "l3" }, "screen:labels");
	await event("field", { form: "label", field: "type", value: "bool" }, "screen:labels");
	const r = await event("save", undefined, "screen:labels");
	expect(shown(r.records)).toEqual([
		{ row: "1", field: "Priority", from: "High", to: "—" },
		{ row: "2", field: "Priority", from: "High", to: "—" },
		{ row: "3", field: "Priority", from: "Low", to: "—" },
		{ row: "l3", field: "Values", from: "High, Medium, Low", to: "—" },
		{ row: "l3", field: "Intensity", from: "Strongest first, then lighter", to: "The same for every value" },
		{ row: "l3", field: "Type", from: "Text", to: "Yes/no" },
	]);
	expect((await revertAll("save", r.records, "screen:labels")).map((x) => x.error ?? "ok")).toEqual(["ok", "ok", "ok", "ok", "ok", "ok"]);
	expect(data().labels.find((l) => l.id === 3)).toEqual(fixture().labels.find((l) => l.id === 3)!);
	expect([task(1)!.labels[3], task(2)!.labels[3], task(3)!.labels[3]]).toEqual(["High", "High", "Low"]);
});
