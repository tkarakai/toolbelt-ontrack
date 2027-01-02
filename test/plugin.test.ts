import { afterEach, expect, test } from "bun:test";
import { PERSON, type Node, type PluginMessage, type Recurrence } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { normalizeFilters } from "../src/display";
import { addTask, relate, seed, type Data } from "../src/model";
import { ui } from "../src/declared";
import { ontrack } from "../src/plugin";
import { friendlyDue, occurrenceDate, STATE_ICONS, underChoices } from "../src/ui";

/** The tests' wait before a selected task reads (the real one is READ_AFTER_MS). */
const READ_MS = 100;
const START = new Date(2026, 10, 14, 12, 0).getTime();
let clock = START;
let host: ReturnType<typeof fakeHost> | undefined;
afterEach(async () => {
	// Every screen rendered in a test used only declared actions and forms, and every message passed the host's checks.
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	await host?.close();
	host = undefined;
	clock = START;
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

const CAPS = ["agent.declared-map", "ui.core", "ui.action-key", "lifecycle", "ui.split-action", "ui.rich-fields", "ui.row-select", "ui.row-reorder", "ui.modifier-keys", "ui.timeline", "ui.row-pane", "ui.composer", "navigate", "move-on", "ui.lines", "agent.lists", "event.unchanged"];

async function start(initial: Data = seed(), more: string[] = []) {
	const saved: Data[] = [];
	host = fakeHost(ontrack({ load: () => structuredClone(initial), save: (d) => saved.push(structuredClone(d)), now: () => clock, readAfterMs: READ_MS }));
	await host.hello([...CAPS, ...more]);
	for (const surface of ["screen:tasks", "screen:labels"]) await host.open(surface);
	return { saved, event: (name: string, payload?: unknown, surface = "screen:tasks") => send(surface, name, payload) };
}

/** Sends the person's event (or, with `instance`, an agent's) and waits for its result. */
async function send(surface: string, name: string, payload?: unknown, instance: string = PERSON) {
	return host!.event(surface, name, payload, instance === PERSON ? {} : { instance, origin: "agent", agent: "Claude Code" });
}

let picks = 0;

async function until(check: () => boolean, ms = 2000) {
	const end = Date.now() + ms;
	while (!check()) {
		if (Date.now() > end) throw Error("timed out");
		await Bun.sleep(5);
	}
}

/** Selects a row the way Toolbelt does, without waiting for a reply (selecting renders nothing new). */
const pick = (rowId: string, instance: string = PERSON) =>
	host!.send({ type: "event", id: `pick${++picks}`, surface: "screen:tasks", instance, name: "select", payload: { table: "tasks", rowId }, origin: instance === PERSON ? "person" : "agent", ...(instance !== PERSON && { agent: "Claude Code" }) });

/** The latest tree of a surface's instance (the person's unless named). */
const tree = (surface: string, instance: string = PERSON): any =>
	(host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === surface && m.instance === instance).at(-1) as any)?.tree as Node;
const table = () => tree("screen:tasks").children[0];
const rows = () => table().rows as any[];
/** A task's line in ToolBelt's popover, as people see it. */
const line = (id: string) => host!.lines.find((l) => l.id === id);
/** A node of a row's details pane, by id (inside its sections too). */
const paneNode = (rowId: string, id: string): any => {
	const find = (nodes: any[]): any => nodes.map((n) => (n.id === id ? n : n.children ? find(n.children) : undefined)).find(Boolean);
	return find(rows().find((r) => r.id === rowId).pane);
};
/** A row's innermost group: its section, or the group inside Progressing (snoozed, watching). */
const groupOf = (r: any) => (Array.isArray(r.group) ? r.group.at(-1).id : r.group);
const bySection = () => Object.fromEntries(["inbox", "todo", "working", "stalled", "snoozed", "watching", "settled"].map((id) => [id, rows().filter((r) => groupOf(r) === id).map((r) => r.cells.name.text)]));
const lastBadge = () => host!.messages.filter((m) => m.type === "badge").at(-1);
const toasts = () => host!.messages.filter((m: any) => m.type === "toast") as any[];
/** What the latest Undo toast's button sends. */
const undoPayload = () => toasts().filter((t) => t.action?.id === "undo").at(-1).action.payload;

function fixture() {
	const d = seed();
	for (const name of ["Write spec", "Reply to Anna", "Fix login bug"]) addTask(d, { name, due: "", desc: "", labels: {} }, START);
	return d; // Inbox: Fix login bug (#3), Reply to Anna (#2), Write spec (#1)
}

test("creates a task with the rich fields and saves it on top of the Inbox", async () => {
	const { saved, event } = await start();
	expect(table().sections.map((s: any) => s.id)).toEqual(["inbox", "progressing", "settled"]);
	// Progressing holds one declared sub-section per state; Scheduled and Watching keep their own order.
	expect(table().sections[1].sections.map((s: any) => [s.id, s.label, s.order])).toEqual([
		["todo", "To do", undefined],
		["working", "Working on", undefined],
		["snoozed", "Scheduled", "fixed"],
		["watching", "Watching", "fixed"],
		["stalled", "Stalled", "fixed"],
	]);
	expect(table()).toMatchObject({ reorder: true, selectEvents: true, appearance: "document" });
	expect(tree("screen:tasks").actions).toEqual([expect.objectContaining({ id: "new-task", key: "n" })]);
	await event("new-task");
	const fields = tree("screen:tasks").dialog.children[0].fields;
	expect(fields.map((f: any) => [f.id, f.type])).toEqual([["name", "text"], ["state", "select"], ["due", "datetime"], ["repeat", "recurrence"], ["labels", "tags"], ["related", "tags"], ["desc", "textarea"]]);
	expect(fields[4].keys.map((k: any) => [k.label, !!k.flag])).toEqual([["Project", false], ["isPersonal", true], ["Priority", false], ["Status", false]]);
	await event("field", { form: "task-draft", field: "name", value: "Ship OnTrack" });
	await event("field", { form: "task-draft", field: "due", value: "2026-11-13" });
	await event("field", { form: "task-draft", field: "labels", value: [{ key: "3", value: "High" }, { key: "2" }] });
	await event("field", { form: "task-draft", field: "desc", value: "# Plan\n\n- ship" });
	await event("save", { dialog: "task" });
	expect(tree("screen:tasks").dialog).toBeUndefined();
	// The list lands on the new task.
	expect(host!.messages.filter((m: any) => m.type === "navigate").at(-1)).toMatchObject({ screen: "tasks", select: "1" });
	expect(saved.at(-1)!.tasks[0]).toMatchObject({ id: 1, name: "Ship OnTrack", due: "2026-11-13", desc: "# Plan\n\n- ship", labels: { 2: true, 3: "High" }, state: "inbox" });
	const row = rows()[0];
	expect(row).toMatchObject({ id: "1", group: "inbox" });
	expect(row.cells.name.tags).toEqual([
		{ text: "isPersonal", color: "violet", tooltip: undefined, shade: undefined },
		// Priority shades its values, strongest first: High is the full color.
		{ text: "High", color: "orange", tooltip: "Priority", shade: 1 },
	]);
	expect(row.cells.due.tone).toBe("danger");
	// The overdue dot sits in the row's leading slot, beside the unread dot, not before the title.
expect(row.dot).toEqual({ color: "danger", label: "Overdue" });
expect(row.cells.name.dot).toBeUndefined();
	expect(row.cells.name.tone).toBe("danger");
	// Overdue counts for the badge, and is a late line in the popover.
	expect(line("1")).toMatchObject({ title: "Ship OnTrack", reason: "Due yesterday", urgency: "late", tag: "isPersonal" });
	expect(lastBadge()).toEqual({ type: "badge", value: 1 });
});

test("start working, done for now, unread until opened", async () => {
	const { event } = await start(fixture());
	await event("work", { rowId: "2" });
	expect(bySection().working).toEqual(["Reply to Anna"]);
	expect(rows().find((r) => r.id === "2").actions).toContain("done");
	clock += 25 * 60_000;
	await event("done", { rowId: "2" });
	expect(bySection().todo[0]).toBe("Reply to Anna");
	const row = rows().find((r) => r.id === "2");
	expect(row).toMatchObject({ unread: true });
	expect(row.cells.name.sub).toBe("Back from Working on");
	expect(row.pane.find((n: any) => n.tone === "muted").text).toContain("25m worked in 1 session");
	expect(row.pane[0]).toMatchObject({ type: "text", text: "New · Back from Working on", tone: "info" });
	expect(lastBadge()).toEqual({ type: "badge", value: 1 });
	// It stays unread for a moment; moving on before then keeps it unread.
	pick("2");
	await Bun.sleep(READ_MS / 4);
	pick("1");
	await Bun.sleep(READ_MS * 2);
	expect(rows().find((r) => r.id === "2").unread).toBe(true);
	pick("2");
	await until(() => !rows().find((r) => r.id === "2").unread);
	expect(rows().find((r) => r.id === "2").unread).toBeUndefined();
	expect(lastBadge()).toEqual({ type: "badge", value: null });
});

test("drag between sections performs the matching transition", async () => {
	const { saved, event } = await start(fixture());
	await event("reorder", { table: "tasks", rowId: "1", section: "working", before: null });
	await event("reorder", { table: "tasks", rowId: "2", section: "settled", before: null });
	expect(bySection()).toEqual({ inbox: ["Fix login bug"], todo: [], working: ["Write spec"], stalled: [], watching: [], snoozed: [], settled: ["Reply to Anna"] });
	// Progressing has no tasks of its own: rows join the To do, Working on, Scheduled or Watching sub-section.
	expect(rows().find((r) => r.id === "1").group).toBe("working");
	expect(Object.keys(saved.at(-1)!.order)).toEqual(["inbox", "todo", "working"]);
	// Into To do and back to the Inbox by dragging.
	await event("reorder", { table: "tasks", rowId: "3", section: "todo", before: null });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 3)).toMatchObject({ state: "todo", accepted: true, unread: false });
	expect(saved.at(-1)!.order.todo).toEqual([3]);
	await event("reorder", { table: "tasks", rowId: "3", section: "inbox", before: null });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 3)).toMatchObject({ state: "inbox", unread: true, unreadReason: "Back from To do" });
	// Dropping into Scheduled asks when, as Z does; Settled can't be scheduled without P first.
	await event("reorder", { table: "tasks", rowId: "2", section: "snoozed", before: null });
	expect(toasts().at(-1)).toMatchObject({ text: "Reopen it first (P), then schedule it.", tone: "error" });
	await event("reorder", { table: "tasks", rowId: "3", section: "snoozed", before: null });
	expect(tree("screen:tasks").dialog).toMatchObject({ id: "snooze" });
});

test("snooze from the menu, wake on time unread, and the custom snooze dialog", async () => {
	const { event } = await start(fixture());
	const snooze = table().actions.find((a: any) => a.id === "snooze");
	expect(snooze.menu.map((a: any) => a.id)).toEqual(["snooze:3h", "snooze:evening", "snooze:tomorrow", "snooze:monday"]);
	await event("snooze:3h", { rowId: "1" });
	expect(bySection().snoozed).toEqual(["Write spec"]);
	expect(toasts().at(-1)).toMatchObject({ action: { id: "undo", label: "Undo" } });
	clock += 3 * 3_600_000;
	await event("search", { query: "" }); // any event looks at the clock
	expect(bySection().inbox[0]).toBe("Write spec");
	expect(rows().find((r) => r.id === "1")).toMatchObject({ unread: true });
	await event("snooze", { rowId: "2" });
	expect(tree("screen:tasks").dialog.children[0].fields[0]).toMatchObject({ type: "datetime", value: "2026-11-15T09:00" });
	await event("field", { form: "snooze", field: "until", value: "2026-11-16" });
	await event("save", { dialog: "snooze" });
	const row = rows().find((r) => r.id === "2");
	expect(groupOf(row)).toBe("snoozed");
	// When it comes back is on its second line, in words; Idle is muted while it waits on purpose.
	expect(row.cells.name.sub).toMatch(/^Back Mon, Nov 16, 9:00\sAM/);
	expect(row.cells.idle).toMatchObject({ tone: "muted" });
});

test("Schedule plans a start ahead of a due date: before-due picks, and Then says where it comes back", async () => {
	// START is Sat Nov 14 2026, 12:00. Property taxes are due Thu Dec 10.
	const { saved, event } = await start(fixture());
	await event("field", { form: "task", field: "due", value: "2026-12-10", rowId: "1" });
	await event("snooze", { rowId: "1" });
	let dialog = tree("screen:tasks").dialog;
	expect(dialog).toMatchObject({ id: "snooze", title: "Schedule #1 Write spec", actions: [expect.objectContaining({ label: "Schedule" })] });
	const [until, then] = dialog.children[0].fields;
	expect(until).toMatchObject({ id: "until", label: "Start on" });
	expect(until.presets.slice(-3)).toEqual([
		{ label: "Day before due", value: "2026-12-09T09:00" },
		{ label: "3 days before due", value: "2026-12-07T09:00" },
		{ label: "1 week before due", value: "2026-12-03T09:00" },
	]);
	// An Inbox task comes back to the Inbox unless you say you've taken it on.
	expect(then).toMatchObject({ id: "then", type: "select", value: "inbox" });
	await event("field", { form: "snooze", field: "until", value: "2026-12-03T09:00" });
	await event("field", { form: "snooze", field: "then", value: "todo" });
	expect(tree("screen:tasks").dialog.description).toContain("top of To do");
	await event("save", { dialog: "snooze" });
	expect(saved.at(-1)!.tasks[0]).toMatchObject({ state: "snoozed", accepted: true, snoozedUntil: new Date(2026, 11, 3, 9, 0).getTime() });
	expect(toasts().at(-1).text).toStartWith("Scheduled #1 until");
	// Its start date arrives: on top of To do, unread, saying when it's due.
	clock = new Date(2026, 11, 3, 9, 0).getTime();
	await event("search", { query: "" });
	expect(rows().find((r) => r.id === "1")).toMatchObject({ group: "todo", unread: true, cells: { name: { sub: "Start date arrived · due in 7 days" } } });
	// Z again starts from where it would come back to now: To do.
	await event("snooze", { rowId: "1" });
	expect(tree("screen:tasks").dialog.children[0].fields[1].value).toBe("todo");
	await event("dialog-close", { dialog: "snooze" });
	// New task straight into Schedule…: planning it, so it comes back to To do.
	await event("new-task");
	await event("field", { form: "task-draft", field: "name", value: "Renew passport" });
	await event("field", { form: "task-draft", field: "state", value: "snoozed" });
	await event("save", { dialog: "task" });
	dialog = tree("screen:tasks").dialog;
	expect(dialog.id).toBe("snooze");
	expect(dialog.children[0].fields[1].value).toBe("todo");
});

test("due dates near: the Due cell turns amber and the task is reminded, as Settings' Due dates section says", async () => {
	const { saved, event } = await start(fixture());
	const form = () => tree("screen:labels").children.find((c: any) => c.id === "dueSoon");
	expect(form()).toMatchObject({ type: "form", title: "Due dates" });
	expect(form().fields.map((f: any) => [f.id, f.value])).toEqual([["on", true], ["before", 3 * 1440], ["remindEvery", 1440]]);
	// Due Tue Nov 17 at 17:00: reminders start Sat Nov 14 at 17:00.
	await event("field", { form: "task", field: "due", value: "2026-11-17T17:00", rowId: "1" });
	expect(rows().find((r) => r.id === "1").cells.due.tone).toBeUndefined();
	clock = new Date(2026, 10, 14, 17, 0).getTime();
	await event("search", { query: "" });
	expect(rows().find((r) => r.id === "1")).toMatchObject({ unread: true, cells: { due: { tone: "warning", sub: "In 3 days" }, name: { tone: "warning", sub: "Due in 3 days · not started" } } });
	// Started, or moved anywhere else, it stays amber, title and Due together, until it's settled.
	await event("work", { rowId: "1" });
	expect(rows().find((r) => r.id === "1").cells).toMatchObject({ due: { tone: "warning" }, name: { tone: "warning" } });
	await event("done", { rowId: "1" });
	expect(rows().find((r) => r.id === "1").cells).toMatchObject({ due: { tone: "warning" }, name: { tone: "warning" } });
	// Settings change it at once; off, the rest of the section hides.
	await event("field", { form: "dueSoon", field: "before", value: 7 * 1440 }, "screen:labels");
	expect(saved.at(-1)!.dueSoon.before).toBe(7 * 1440);
	await event("field", { form: "dueSoon", field: "before", value: 10 }, "screen:labels");
	expect(toasts().at(-1)).toMatchObject({ text: "Reminders start 1 hour to 30 days before a task is due.", tone: "error" });
	await event("field", { form: "dueSoon", field: "remindEvery", value: null }, "screen:labels");
	expect(saved.at(-1)!.dueSoon.remindEvery).toBeNull();
	await event("field", { form: "dueSoon", field: "on", value: false }, "screen:labels");
	expect(form().fields.map((f: any) => f.id)).toEqual(["on"]);
	expect(rows().find((r) => r.id === "1").cells.due.tone).toBeUndefined();
});

test("the drawer's Warn field: automatic says when it turns amber; a task's own time wins and is recorded", async () => {
	const { saved, event } = await start(fixture());
	const warn = () => paneNode("1", "task").fields.find((f: any) => f.id === "warnBefore");
	expect(warn()).toBeUndefined();
	// Due Sat Nov 28, set two weeks ahead: amber for the last week.
	await event("field", { form: "task", field: "due", value: "2026-11-28", rowId: "1" });
	expect(warn()).toMatchObject({ type: "duration", label: "Warn", value: null, none: "Automatic (7 days before)" });
	expect(warn().description).toBe("Amber from Sat, Nov 21 · halfway from when it got its date, at least 3 days");
	await event("field", { form: "task", field: "warnBefore", value: 15 * 1440, rowId: "1" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)!.warnBefore).toBe(15 * 1440);
	expect(rows().find((r) => r.id === "1").cells).toMatchObject({ name: { tone: "warning" }, due: { tone: "warning", sub: "In 2 weeks" } });
	await event("field", { form: "task", field: "warnBefore", value: null, rowId: "1" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)!.warnBefore).toBeUndefined();
	expect(rows().find((r) => r.id === "1").cells.name.tone).toBeUndefined();
});

test("a repeating task: set in the drawer, its series shown on every occurrence, which are made when their date comes", async () => {
	// START is Sat Nov 14 2026, 12:00.
	const { saved, event } = await start(fixture());
	const field = (id: string, row = "1") => paneNode(row, "task").fields.find((f: any) => f.id === id);
	const task = (id: number) => saved.at(-1)!.tasks.find((t) => t.id === id)!;
	const series = () => saved.at(-1)!.series[0]!;
	await event("field", { form: "task", field: "due", value: "2026-12-10", rowId: "1" });
	expect(field("repeat")).toMatchObject({ type: "recurrence", value: null, anchor: "2026-12-10", none: "Doesn't repeat" });
	expect(field("repeatFrom")).toBeUndefined();
	const rule: Recurrence = { freq: "yearly", interval: 1, byMonth: [12], byMonthDay: [10] };
	const set = await event("field", { form: "task", field: "repeat", value: rule, rowId: "1" });
	// The rule is the field's own change, ToolBelt's to record: nothing else changed, nothing made.
	expect(set.records ?? []).toEqual([]);
	expect(saved.at(-1)!.tasks).toHaveLength(3);
	expect(task(1).series).toEqual({ id: 1, n: 1, date: "2026-12-10" });
	expect(series()).toMatchObject({ rule, due: true, lead: 0, next: "2027-12-10" });
	expect(field("repeat").description).toBe("The series' rule. Changes apply to occurrences still to come.");
	expect(field("repeatFrom")).toMatchObject({ value: "schedule" });
	expect(field("repeatLead").options.map((o: any) => o.label)).toEqual(["On its due date", "1 day before", "3 days before", "1 week before", "2 weeks before", "30 days before"]);
	await event("field", { form: "task", field: "repeatLead", value: String(7 * 1440), rowId: "1" });
	expect(series().lead).toBe(7 * 1440);
	// Subtasks are copied unless the series starts each one empty or moves the open ones on.
	expect(field("repeatSubtasks")).toMatchObject({ value: "copy", options: [{ value: "copy" }, { value: "none" }, { value: "open" }] });
	await event("field", { form: "task", field: "repeatSubtasks", value: "none", rowId: "1" });
	expect([series().subtasks, field("repeatSubtasks").value]).toEqual(["none", "none"]);
	await event("field", { form: "task", field: "repeatSubtasks", value: "copy", rowId: "1" });
	expect(series().subtasks).toBeUndefined();
	const row = (id = "1") => rows().find((r) => r.id === id);
	// Its period follows its name; the rule and number are the tooltip.
	expect(row().cells.name.marks).toBeUndefined();
	expect(row().cells.name.suffix).toEqual({ text: "2026", icon: "repeat", tooltip: "Yearly on December 10 · occurrence 1" });
	expect(row().actions).toContain("settle-stop");
	// The Series card, worded as the drawer words dates, in this machine's locale.
	const card = () => paneNode("1", "series");
	const lines = () => card().children.filter((n: any) => n.type === "text").map((n: any) => n.text);
	expect(card()).toMatchObject({ title: "Series", collapsible: true, description: `No. 1 · next ${friendlyDue("2027-12-10", clock)}` });
	// Its occurrences, numbered, then the next one, planned (dashed), with Make now.
	expect(card().children.map((n: any) => n.type)).toEqual(["list"]);
	expect(card().children[0].items.map((i: any) => [i.id, i.number, i.planned, i.meta, i.actions?.map((a: any) => a.id)])).toEqual([
		["rel:1", "1.", undefined, occurrenceDate("2026-12-10", true), undefined],
		["next", "2.", true, `due ${occurrenceDate("2027-12-10", true)} · appears ${new Date(2027, 11, 3).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`, ["series-make-next"]],
	]);
	expect(lines()).toEqual([]);
	// Settling makes nothing: next year's comes when its date does.
	const settled = await event("settle", { rowId: "1" });
	expect((settled.records ?? []).some((r: any) => r.kind === "add")).toBe(false);
	expect(saved.at(-1)!.tasks).toHaveLength(3);
	// Dec 3, 2027: it's made, in To do, recorded as added.
	clock = new Date(2027, 11, 3, 9, 30).getTime();
	await event("mark-read", { rowId: "2" });
	expect(task(4)).toMatchObject({ name: "Write spec", due: "2027-12-10", state: "todo", unread: true, series: { id: 1, n: 2, date: "2027-12-10" } });
	expect(task(4).relations).toEqual([]);
	// Both occurrences show the same rule and the same series, listed by number.
	expect(field("repeat", "4").value).toEqual(rule);
	expect(field("repeat", "4").description).toBe("The rule of all 2 occurrences in this series. Changes apply to occurrences still to come.");
	// The one shown is current (its dot filled) and bold.
	expect(paneNode("4", "series").children[0].items.slice(0, 2).map((i: any) => [i.id, i.number, i.current, i.meta, i.titleStyle?.bold])).toEqual([
		["rel:1", "1.", undefined, occurrenceDate("2026-12-10", true), undefined],
		["rel:4", "2.", true, occurrenceDate("2027-12-10", true), true],
	]);
	// Its sub-fields are indented under Repeats.
	expect([field("repeatFrom", "4").indent, field("repeatLead", "4").indent, field("repeatSubtasks", "4").indent]).toEqual([true, true, true]);
	// Clicking the one the drawer shows goes nowhere (no navigation, no complaint).
	const navigations = host!.messages.filter((m) => m.type === "navigate").length;
	const complaints = toasts().length;
	await event("open-task", { list: "series", item: "rel:4", rowId: "4" });
	expect([host!.messages.filter((m) => m.type === "navigate").length, toasts().length]).toEqual([navigations, complaints]);
	// Changed from the first occurrence, the rule changes on the second too: recorded there by us,
	// and so on the first too (ToolBelt records a field only when we report nothing).
	const rule15 = { ...rule, byMonthDay: [15] };
	const changed = await event("field", { form: "task", field: "repeat", value: rule15, rowId: "1" });
	expect(changed.records).toEqual([
		expect.objectContaining({ row: "1", field: "Repeats", to: "Yearly on December 15 · appears 7 days early" }),
		expect.objectContaining({ row: "4", field: "Repeats", to: "Yearly on December 15 · appears 7 days early" }),
	]);
	expect(series()).toMatchObject({ rule: rule15, anchor: "2027-12-10", next: "2027-12-15" });
	// Settle and stop repeating: settled, and the series ends with its newest occurrence.
	await event("settle-stop", { rowId: "4" });
	expect(task(4).state).toBe("settled");
	expect(series().rule).toEqual({ ...rule15, until: "2027-12-10" });
	expect(paneNode("1", "series").children.filter((n: any) => n.type === "text").map((n: any) => n.text).at(-1)).toBe(`Ended on ${occurrenceDate("2027-12-10")}: no occurrences after that`);
	expect(row("1").actions).not.toContain("settle-stop");
	// Deleting one leaves the other; deleting the last takes the series with it.
	await event("delete", { rowId: "4" });
	await event("delete-task", { dialog: "delete" });
	expect(saved.at(-1)!.series).toHaveLength(1);
	await event("delete", { rowId: "1" });
	await event("delete-task", { dialog: "delete" });
	expect(saved.at(-1)!.series).toEqual([]);
	expect(toasts().at(-1).text).toBe("Deleted #1 and its repeat");
});

test("repeating as soon as it's settled: picked in Repeats, settling makes the next with the open items, archiving stops it, Delete asks", async () => {
	const d = seed();
	const list = addTask(d, { name: "Groceries", due: "", desc: "", labels: {} }, START).id;
	for (const name of ["Milk", "Olive oil", "Dish soap"]) relate(d, addTask(d, { name, due: "", desc: "", labels: {} }, START).id, "parent", list, false, START);
	const { saved, event } = await start(d);
	const field = (id: string, row = "1") => paneNode(row, "task").fields.find((f: any) => f.id === id);
	const task = (id: number) => saved.at(-1)!.tasks.find((t) => t.id === id)!;
	const series = () => saved.at(-1)!.series[0]!;
	await event("accept", { rowId: "1" });
	// The choice is offered above the rules and picked by its value.
	expect(field("repeat").choices).toEqual([expect.objectContaining({ value: "immediate", label: "As soon as I settle it" })]);
	await event("field", { form: "task", field: "repeat", value: "immediate", rowId: "1" });
	expect(series()).toMatchObject({ from: "immediate", subtasks: "open", last: 1 });
	expect(series().rule).toBeUndefined();
	expect(field("repeat").value).toBe("immediate");
	// No schedule: Repeats from and Appears don't show; Subtasks offers moving the open ones.
	expect([field("repeatFrom"), field("repeatLead")]).toEqual([undefined, undefined]);
	expect(field("repeatSubtasks")).toMatchObject({ value: "open" });
	expect(field("repeatSubtasks").options.map((o: any) => o.value)).toEqual(["copy", "none", "open"]);
	const row = (id: string) => rows().find((r) => r.id === id);
	expect(row("1").cells.name.suffix).toMatchObject({ text: "No. 1", icon: "repeat" });
	// Milk is bought; settling the list makes No. 2 with what's left on it.
	await event("settle", { rowId: "2" });
	await event("settle", { rowId: "1" });
	expect(task(5)).toMatchObject({ name: "Groceries", state: "todo", series: { id: 1, n: 2 } });
	expect(task(5).unread).toBeFalsy();
	expect(toasts().at(-1).text).toBe("Settled #1 · Groceries No. 2 is ready in To do, with Olive oil and Dish soap");
	expect(row("5").cells.name.suffix).toMatchObject({ text: "No. 2" });
	expect(paneNode("5", "series").description).toContain("No. 2");
	// Undo takes back both: No. 2 goes and No. 1 is open again.
	await event("undo", undoPayload());
	expect(saved.at(-1)!.tasks.map((t) => t.id)).not.toContain(5);
	expect(task(1).state).toBe("todo");
	await event("settle", { rowId: "1" });
	// Deleting the open one asks what then, with neither answer picked: Delete waits for one.
	await event("delete", { rowId: "5" });
	const dialog = tree("screen:tasks").dialog;
	const then = dialog.children.flatMap((n: any) => n.fields ?? []).find((f: any) => f.id === "then");
	expect(then).toMatchObject({ value: "", appearance: "cards" });
	expect(dialog.actions.at(-1)).toMatchObject({ id: "delete-task", disabled: true });
	// It has its open items under it too: both questions wait for an answer.
	expect((await event("delete-task", { dialog: "delete" })).error).toBe("Pick what happens to the 2 tasks under it (keep or delete), and whether its series starts a fresh one or stops before deleting #5.");
	await event("field", { form: "delete-series", field: "then", value: "fresh" });
	expect(tree("screen:tasks").dialog.actions.at(-1).disabled).toBe(true);
	await event("field", { form: "delete", field: "subtasks", value: "keep" });
	expect(tree("screen:tasks").dialog.actions.at(-1).disabled).toBeFalsy();
	await event("dialog-close", { dialog: "delete" });
	// Archiving the open one stops the series.
	await event("archive", { rowId: "5" });
	expect(series().ended).toBeDefined();
	expect(toasts().at(-1).text).toContain("its series stops here");
});

test("a long series lists a window around the occurrence shown; Show all lists every one, in this view only", async () => {
	const { saved, event } = await start(fixture());
	await event("field", { form: "task", field: "repeat", value: { freq: "daily", interval: 1 }, rowId: "1" });
	// Two weeks on: occurrences 1 to 15.
	clock = new Date(2026, 10, 28, 12, 0).getTime();
	await event("mark-read", { rowId: "2" });
	expect(saved.at(-1)!.series[0]!.last).toBe(15);
	// A toast says what was made, with Show going to the newest.
	const newest = saved.at(-1)!.tasks.find((t) => t.series?.n === 15)!;
	expect(toasts().at(-1)).toMatchObject({ text: expect.stringContaining(`Repeats: made 14 occurrences of Write spec, the newest #${newest.id}`), action: { id: "go-to-task", label: "Show", payload: { id: newest.id } } });
	const navigations = host!.messages.filter((m: any) => m.type === "navigate").length;
	await event("go-to-task", { id: newest.id }, "toast");
	expect(host!.messages.filter((m: any) => m.type === "navigate").slice(navigations)).toEqual([expect.objectContaining({ screen: "tasks", select: String(newest.id) })]);
	const listed = (row: string) => paneNode(row, "series").children[0].items.filter((i: any) => !i.planned).map((i: any) => `No. ${i.number.replace(".", "")}`);
	const card = (row: string) => paneNode(row, "series");
	// Occurrence 1: it and the nine after it.
	expect(listed("1")).toEqual(["No. 1", "No. 2", "No. 3", "No. 4", "No. 5", "No. 6", "No. 7", "No. 8", "No. 9", "No. 10"]);
	expect(card("1").description).toMatch(/^No\. 1 · next /);
	expect(card("1").actions).toEqual([{ id: "series-all", label: "Show all 15", icon: "chevrons-up-down", showLabel: true }]);
	// Occurrence 8: the two before it, it, and those after, to the newest.
	const eighth = String(saved.at(-1)!.tasks.find((t) => t.series?.n === 8)!.id);
	expect(listed(eighth)).toEqual(["No. 6", "No. 7", "No. 8", "No. 9", "No. 10", "No. 11", "No. 12", "No. 13", "No. 14", "No. 15"]);
	await event("series-all", { rowId: "1" });
	expect(listed("1")).toHaveLength(15);
	expect(listed(eighth)).toHaveLength(15);
	expect(card("1").actions).toEqual([{ id: "series-fewer", label: "Show fewer", icon: "chevrons-down-up", showLabel: true }]);
	await event("series-fewer", { rowId: eighth });
	expect(listed("1")).toHaveLength(10);
	// Occurrence 15 lists the planned 16th; Make now makes it, ahead of its date, and offers Undo.
	const newestRow = String(newest.id);
	const planned = paneNode(newestRow, "series").children[0].items.at(-1);
	expect(planned).toMatchObject({ id: "next", number: "16.", planned: true, actions: [{ id: "series-make-next", label: "Make now" }] });
	const made = await event("series-make-next", { row: "next", rowId: newestRow });
	const sixteenth = saved.at(-1)!.tasks.find((t) => t.series?.n === 16)!;
	expect(sixteenth).toMatchObject({ state: "todo", unread: false, series: { n: 16, date: "2026-11-29" } });
	expect(made.records).toEqual(expect.arrayContaining([expect.objectContaining({ row: String(sixteenth.id), kind: "add" })]));
	expect(toasts().at(-1)).toMatchObject({ text: `Made #${sixteenth.id} Write spec (Nov 29) early, occurrence 16`, action: { id: "undo" } });
	expect(saved.at(-1)!.series[0]!.next).toBe("2026-11-30");
	await event("undo", undoPayload(), "toast");
	expect(saved.at(-1)!.tasks.some((t) => t.series?.n === 16)).toBe(false);
});

test("an occurrence made ahead of its time can be scheduled for its time; deleting it frees its date, and says so", async () => {
	// START is Sat Nov 14 2026, 12:00.
	const { saved, event } = await start(fixture());
	await event("field", { form: "task", field: "due", value: "2026-12-10", rowId: "1" });
	await event("field", { form: "task", field: "repeat", value: { freq: "yearly", interval: 1, byMonth: [12], byMonthDay: [10] }, rowId: "1" });
	// 2027's and 2028's, made now: #4 and #5.
	await event("series-make-next", { row: "next", rowId: "1" });
	await event("series-make-next", { row: "next", rowId: "1" });
	const series = () => saved.at(-1)!.series[0]!;
	const task = (id: number) => saved.at(-1)!.tasks.find((t) => t.id === id);
	const row = (id: string) => rows().find((r) => r.id === id);
	expect(series()).toMatchObject({ last: 3, next: "2029-12-10" });
	// Hide is offered on those made early, not on occurrence 1; only the newest's Delete asks differently.
	expect(row("1").actions).not.toContain("schedule-for-its-time");
	expect(row("4").actions).toEqual(expect.arrayContaining(["schedule-for-its-time", "delete"]));
	expect(row("5").actions).toEqual(expect.arrayContaining(["schedule-for-its-time", "delete-early"]));
	expect(row("5").actions).not.toContain("delete");
	expect(table().actions.find((a: any) => a.id === "delete-early")).toMatchObject({ label: "Delete", tone: "destructive" });
	// Schedule for its time: Scheduled until Dec 10, 2028 at 9:00, with Undo; the Series card says when it's back.
	await event("schedule-for-its-time", { rowId: "5" });
	expect(task(5)).toMatchObject({ state: "snoozed", snoozedUntil: new Date(2028, 11, 10, 9).getTime(), series: { n: 3, date: "2028-12-10" } });
	expect(toasts().at(-1)).toMatchObject({ text: expect.stringMatching(/^Scheduled #5 for its time, /), action: { id: "undo" } });
	expect(row("5").actions).not.toContain("schedule-for-its-time");
	const item = paneNode("1", "series").children[0].items.find((i: any) => i.id === "rel:5");
	expect(item.meta).toBe(`${occurrenceDate("2028-12-10", true)} · back ${occurrenceDate("2028-12-10", true)}`);
	// Deleting it instead: the series takes its number back, and the toast says when a fresh one comes.
	await event("delete-early", { rowId: "5" });
	await event("delete-task", { dialog: "delete" });
	expect(task(5)).toBeUndefined();
	expect(series()).toMatchObject({ last: 2, next: "2028-12-10" });
	expect(toasts().at(-1)).toMatchObject({ text: expect.stringMatching(/^Deleted #5 · its date comes round: a fresh occurrence 3 appears /), action: { id: "undo" } });
	expect(paneNode("1", "series").children[0].items.at(-1)).toMatchObject({ id: "next", number: "3.", planned: true });
	// Undo puts it back, as it was.
	await event("undo", undoPayload(), "toast");
	expect(task(5)).toMatchObject({ state: "snoozed", series: { n: 3 } });
	expect(series()).toMatchObject({ last: 3, next: "2029-12-10" });
	// Deleting one that isn't the newest is still a plain delete: its date is skipped.
	await event("delete", { rowId: "4" });
	await event("delete-task", { dialog: "delete" });
	expect(series()).toMatchObject({ last: 3, next: "2029-12-10" });
	expect(toasts().at(-1).text).toBe("Deleted #4");
});

test("New task can repeat from the start; the Edit dialog changes or stops its series' rule", async () => {
	const { saved, event } = await start(fixture());
	await event("new-task");
	const fields = () => tree("screen:tasks").dialog.children[0].fields;
	await event("field", { form: "task-draft", field: "name", value: "Weekly review" });
	await event("field", { form: "task-draft", field: "repeat", value: { freq: "weekly", interval: 1, byDay: [{ day: "fr" }] } });
	// No due date: no Appears.
	expect(fields().map((f: any) => f.id)).toEqual(["name", "state", "due", "repeat", "repeatFrom", "repeatSubtasks", "labels", "related", "desc"]);
	expect(fields().find((f: any) => f.id === "repeatSubtasks")).toMatchObject({ value: "copy", indent: true });
	// A shopping list: each week's starts empty.
	await event("field", { form: "task-draft", field: "repeatSubtasks", value: "none" });
	await event("save", { dialog: "task" });
	const added = saved.at(-1)!.tasks.at(-1)!;
	// Today (Sat Nov 14) is occurrence 1; Friday is next.
	expect(added).toMatchObject({ state: "inbox", series: { id: 1, n: 1, date: "2026-11-14" } });
	expect(saved.at(-1)!.series[0]).toMatchObject({ due: false, next: "2026-11-20", subtasks: "none" });
	await event("edit", { rowId: String(added.id) });
	expect(fields().find((f: any) => f.id === "repeat").value).toEqual({ freq: "weekly", interval: 1, byDay: [{ day: "fr" }] });
	expect(fields().find((f: any) => f.id === "repeatSubtasks").value).toBe("none");
	// Back to copying, from the Edit dialog.
	await event("field", { form: "task-draft", field: "repeatSubtasks", value: "copy" });
	await event("save", { dialog: "task" });
	expect(saved.at(-1)!.series[0]!.subtasks).toBeUndefined();
	await event("edit", { rowId: String(added.id) });
	await event("field", { form: "task-draft", field: "repeat", value: null });
	await event("save", { dialog: "task" });
	// A series of one, stopped: a plain task again.
	expect(saved.at(-1)!.tasks.find((t) => t.id === added.id)!.series).toBeUndefined();
	expect(saved.at(-1)!.series).toEqual([]);
});

/** #1 with two subtasks (#2, #3), each with its own (#4 and #5 under #2, #6 under #3); #7 is related to #1. */
function branch() {
	const d = seed();
	for (const name of ["Renew passport", "Fill in the form", "Pay the fee", "Find the old passport", "Get a witness", "Find the card", "Plan the trip"]) addTask(d, { name, due: "", desc: "", labels: {} }, START);
	const task = (id: number) => d.tasks.find((t) => t.id === id)!;
	for (const [child, parent] of [[2, 1], [3, 1], [4, 2], [5, 2], [6, 3]]) task(child).relations.push({ task: parent, type: "parent" });
	task(1).relations.push({ task: 7, type: "relatedTo" });
	task(1).updates.push({ id: 1, added: START, updated: START, text: "Booked the photo" });
	task(4).updates.push({ id: 2, added: START, updated: START, text: "Not in the drawer" });
	d.nextUpdateId = 3;
	return d;
}

test("Delete asks in a dialog: the task with its id pill, what goes, and nothing about subtasks it hasn't", async () => {
	const { saved, event } = await start(branch());
	await event("delete", { rowId: "7" });
	const dialog = tree("screen:tasks").dialog;
	expect(dialog).toMatchObject({ id: "delete", title: "Delete this task?" });
	// The task stands out, as what the dialog is about.
	expect(dialog.children[0]).toMatchObject({ type: "list", id: "delete-task", appearance: "subject", items: [{ title: "Plan the trip", prefix: { text: "#7" } }] });
	expect(dialog.children[1]).toEqual({ type: "text", text: "#7 goes for good, with its 1 relation." });
	// No subtasks: no question and no tree.
	expect(dialog.children).toHaveLength(2);
	expect(dialog.actions.at(-1)).toMatchObject({ id: "delete-task", label: "Delete task", tone: "destructive", primary: true });
	// Closing it deletes nothing.
	await event("dialog-close", { dialog: "delete" });
	expect(saved).toEqual([]);
	expect(tree("screen:tasks").dialog).toBeUndefined();
});

test("Delete can take every task under it: two cards say what each answer does, neither picked, the tree what happens to each task once one is, and the button what goes", async () => {
	const { saved, event } = await start(branch());
	await event("delete", { rowId: "1" });
	const dialog = () => tree("screen:tasks").dialog;
	const frame = () => dialog().children.find((n: any) => n.id === "delete-under");
	const items = () => frame().children.find((n: any) => n.id === "delete-under-tasks").items.map((i: any) => [i.number ?? "", i.prefix.text, i.title, i.meta]);
	expect(dialog().children[1].text).toBe("#1 goes for good, with its 1 update and 1 relation.");
	// A question, answered by cards that each say what they do; neither is picked: it has no default.
	expect(dialog().children[2]).toMatchObject({
		type: "form",
		id: "delete",
		fields: [
			{
				id: "subtasks",
				type: "select",
				appearance: "cards",
				value: "",
				label: "#1 has 5 tasks under it. What happens to them?",
				options: [
					{ value: "keep", label: "Keep them", description: "#2 and #3 move to the top level; theirs stay under them." },
					{ value: "delete", label: "Delete them too", description: "All 5 go with #1, at every level: 6 tasks in all.", tone: "danger" },
				],
			},
		],
	});
	// The tasks it asks about, in a frame titled for them.
	expect(frame()).toMatchObject({ type: "card", boxed: true, title: "5 tasks under it", children: [{ type: "list" }] });
	expect(frame().tone).toBeUndefined();
	// Nested as in the table; nothing said of what happens to them before a pick, and Delete waits for one.
	expect(items().map((i: any) => i[3])).toEqual(Array(5).fill(undefined));
	expect(dialog().actions.at(-1)).toMatchObject({ id: "delete-task", label: "Delete task", disabled: true });
	// Pressed anyway (an agent, an old host): refused, and nothing goes.
	expect((await event("delete-task", { dialog: "delete" })).error).toBe("Pick what happens to the 5 tasks under it (keep or delete) before deleting #1.");
	expect(saved).toEqual([]);
	await event("field", { form: "delete", field: "subtasks", value: "keep" });
	// Only the subtasks themselves lose their parent.
	expect(items()).toEqual([
		["", "#2", "Fill in the form", "Will move to the top level"],
		["↳", "#4", "Find the old passport", "Will stay under #2"],
		["↳", "#5", "Get a witness", "Will stay under #2"],
		["", "#3", "Pay the fee", "Will move to the top level"],
		["↳", "#6", "Find the card", "Will stay under #3"],
	]);
	expect(dialog().actions.at(-1)).toMatchObject({ id: "delete-task", label: "Delete task" });
	expect(dialog().actions.at(-1).disabled).toBeFalsy();
	await event("field", { form: "delete", field: "subtasks", value: "delete" });
	expect(dialog().children[2].fields[0].value).toBe("delete");
	expect(dialog().children[1].text).toBe("#1 and the 5 tasks under it go for good, with their 2 updates and 1 relation.");
	// Said of what Delete will do: nothing is gone until it's pressed. The frame turns red.
	expect(items().map((i: any) => i[3])).toEqual(Array(5).fill("Will be deleted"));
	expect(frame().tone).toBe("danger");
	expect(dialog().actions.at(-1)).toMatchObject({ id: "delete-task", label: "Delete task and subtasks" });
	await event("delete-task", { dialog: "delete" });
	expect(saved.at(-1)!.tasks.map((t) => t.id)).toEqual([7]);
	expect(saved.at(-1)!.tasks[0]!.relations).toEqual([]);
	expect(toasts().at(-1)).toMatchObject({ text: "Deleted #1 and the 5 tasks under it", action: { id: "undo" } });
	expect(tree("screen:tasks").dialog).toBeUndefined();
	// Undo brings the whole branch back.
	await event("undo", undoPayload(), "toast");
	expect(saved.at(-1)!.tasks.map((t) => t.id).sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
	// Kept, only the subtasks themselves come out from under it.
	await event("delete", { rowId: "1" });
	await event("field", { form: "delete", field: "subtasks", value: "keep" });
	await event("delete-task", { dialog: "delete" });
	const parents = Object.fromEntries(saved.at(-1)!.tasks.map((t) => [t.id, t.relations.find((r) => r.type === "parent")?.task ?? null]));
	expect(parents).toEqual({ 2: null, 3: null, 4: 2, 5: 2, 6: 3, 7: null });
	expect(toasts().at(-1).text).toBe("Deleted #1");
});

test("Delete asks about a lone task under it as it, and names four or more subtasks by their count", async () => {
	const { saved, event } = await start(branch());
	// #3 holds only #6.
	await event("delete", { rowId: "3" });
	const dialog = () => tree("screen:tasks").dialog;
	expect(dialog().children[2].fields[0]).toMatchObject({
		label: "#3 has 1 task under it. What happens to it?",
		options: [
			{ value: "keep", label: "Keep it", description: "#6 moves to the top level." },
			{ value: "delete", label: "Delete it too", description: "It goes with #3: 2 tasks in all." },
		],
	});
	expect(dialog().children[3].title).toBe("1 task under it");
	await event("field", { form: "delete", field: "subtasks", value: "delete" });
	expect(dialog().actions.at(-1).label).toBe("Delete task and subtask");
	await event("delete-task", { dialog: "delete" });
	expect(saved.at(-1)!.tasks.map((t) => t.id).sort()).toEqual([1, 2, 4, 5, 7]);
	// Four subtasks and none under them: named by their count, and no other level.
	const d = branch();
	for (const t of d.tasks) if (t.id >= 4) t.relations = t.relations.filter((r) => r.type !== "parent");
	for (const child of [4, 5, 6, 7]) d.tasks.find((t) => t.id === child)!.relations.push({ task: 2, type: "parent" });
	expect(underChoices(d, d.tasks.find((t) => t.id === 2)!)).toEqual({ keep: "Its 4 subtasks move to the top level.", delete: "All 4 go with #2: 5 tasks in all." });
});

test("Delete names an occurrence as the table does, its period in a pill after the title, in the tree too, and says what happens to its series", async () => {
	const { saved, event } = await start(branch());
	// #4, under #2 under #1, repeats every day.
	await event("field", { form: "task", field: "repeat", value: { freq: "daily", interval: 1 }, rowId: "4" });
	const occurrence = (id: number) => saved.at(-1)!.tasks.find((t) => t.id === id)!.series;
	expect(occurrence(4)).toMatchObject({ n: 1 });
	const period = { text: expect.stringMatching(/\S/), icon: "repeat", tooltip: "Every day · occurrence 1" };
	await event("delete", { rowId: "1" });
	const dialog = () => tree("screen:tasks").dialog;
	const under = () => dialog().children.find((n: any) => n.id === "delete-under").children[0].items;
	expect(under().find((i: any) => i.title === "Find the old passport")).toMatchObject({ prefix: { text: "#4" }, suffix: period });
	// The others aren't occurrences: no period.
	expect(under().find((i: any) => i.title === "Get a witness").suffix).toBeUndefined();
	// Its series goes only when the whole branch does.
	expect(dialog().children[1].text).not.toContain("repeat");
	await event("field", { form: "delete", field: "subtasks", value: "delete" });
	expect(dialog().children[1].text).toBe("#1 and the 5 tasks under it go for good, with their 2 updates and 1 relation. The repeat of #4 goes with it.");
	await event("dialog-close", { dialog: "delete" });
	// On the occurrence itself: the pill heads the dialog, and the line says the series goes.
	await event("delete", { rowId: "4" });
	expect(dialog().children[0].items[0]).toMatchObject({ title: "Find the old passport", prefix: { text: "#4" }, suffix: period });
	expect(dialog().children[1].text).toBe("#4 goes for good, with its 1 update and 1 relation. It's its series' only occurrence: the series and its rule go too.");
	await event("delete-task", { dialog: "delete" });
	expect(saved.at(-1)!.series).toEqual([]);
	expect(toasts().at(-1).text).toBe("Deleted #4 and its repeat");
});

test("Undo restores what settle, archive and delete changed, but only briefly", async () => {
	const { event } = await start(fixture());
	await event("settle", { rowId: "1" });
	expect(bySection().settled).toEqual(["Write spec"]);
	await event("undo", undoPayload(), "toast");
	expect(bySection().settled).toEqual([]);
	expect(bySection().inbox).toContain("Write spec");
	await event("delete", { rowId: "2" });
	await event("delete-task", { dialog: "delete" });
	clock += 9_000;
	await event("undo", undoPayload(), "toast");
	expect(toasts().at(-1)).toMatchObject({ text: "Too late to undo.", tone: "error" });
	expect(rows().some((r) => r.id === "2")).toBe(false);
	await event("archive", { rowId: "3" });
	expect(rows().some((r) => r.id === "3")).toBe(false);
	// Archived is a Status value: shown, it's the last group, collapsed and dimmed.
	await event("filter", { filter: "workflow-state", values: [] });
	expect(table().sections.at(-1)).toMatchObject({ id: "archived", label: "Archived", collapsed: true, muted: true });
	expect(rows().filter((r) => groupOf(r) === "archived").map((r) => [r.id, r.actions])).toEqual([["3", ["unarchive", "edit", "write-update", "delete"]]]);
	await event("unarchive", { rowId: "3" });
	expect(bySection().inbox[0]).toBe("Fix login bug");
});

test("move up and down with ⌥↑ / ⌥↓ actions", async () => {
	const { event } = await start(fixture());
	expect(table().actions.find((a: any) => a.id === "up").key).toBe("alt+up");
	await event("down", { rowId: "3" });
	expect(bySection().inbox).toEqual(["Reply to Anna", "Fix login bug", "Write spec"]);
	await event("up", { rowId: "1" });
	expect(bySection().inbox).toEqual(["Reply to Anna", "Write spec", "Fix login bug"]);
});

test("relates through the searchable task picker; settling a blocker marks the blocked task unread", async () => {
	const { event } = await start(fixture());
	await event("relate", { rowId: "1" });
	const picker = tree("screen:tasks").dialog.children[0].fields[1];
	expect(picker).toMatchObject({ type: "combobox", id: "to" });
	expect(picker.options.map((o: any) => o.value)).toEqual(["2", "3"]);
	await event("field", { form: "relate", field: "type", value: "blocks" });
	await event("field", { form: "relate", field: "to", value: "3" });
	await event("save", { dialog: "relate" });
	await event("settle", { rowId: "1" });
	expect(rows().find((r) => r.id === "3")).toMatchObject({ unread: true });
	expect(rows().find((r) => r.id === "3").cells.name.sub).toBe("Ready: #1 is settled, nothing it needs is open");
});

/** A field of the open label dialog, whichever of its forms holds it. */
const labelField = (id: string) => tree("screen:labels").dialog.children.flatMap((c: any) => c.fields ?? []).find((f: any) => f.id === id);

test("labels use the color field", async () => {
	const { saved, event } = await start();
	await event("new-label", undefined, "screen:labels");
	const color = labelField("color");
	expect(color).toMatchObject({ type: "color", value: "blue" });
	await event("field", { form: "label", field: "name", value: "Area" }, "screen:labels");
	await event("field", { form: "label-color", field: "color", value: "teal" }, "screen:labels");
	await event("save-label", { dialog: "label" }, "screen:labels");
	expect(saved.at(-1)!.labels.at(-1)).toMatchObject({ name: "Area", color: "teal" });
});

test("a label's type and a relation's counts are segmented controls where ToolBelt draws them, dropdowns elsewhere", async () => {
	const segmented = (form: string, id: string) => tree("screen:labels").dialog.children.find((c: any) => c.id === form).fields.find((f: any) => f.id === id).appearance;
	const { event } = await start(seed(), ["ui.segmented-field"]);
	await event("new-label", undefined, "screen:labels");
	expect(segmented("label", "type")).toBe("segmented");
	await event("new-relation-type", undefined, "screen:labels");
	expect([segmented("relationType", "one"), segmented("relationType-other", "inverseOne")]).toEqual(["segmented", "segmented"]);
	await host!.close();
	const older = await start();
	await older.event("new-label", undefined, "screen:labels");
	expect(segmented("label", "type")).toBeUndefined();
});

test("Settings has a New button above each table, and labels can shade their values", async () => {
	const { saved, event } = await start();
	const page = tree("screen:labels");
	expect(page.actions).toBeUndefined();
	expect(page.children.map((c: any) => [c.type, c.title, c.actions?.map((a: any) => a.id), c.children?.[0].id ?? c.id])).toEqual([
		["card", "Labels", ["new-label"], "labels"],
		["card", "Relation types", ["new-relation-type"], "relation-types"],
		["form", "Stalling", undefined, "stall"],
		["form", "Due dates", undefined, "dueSoon"],
	]);
	await event("new-label", undefined, "screen:labels");
	const shades = () => labelField("shades");
	// Intensity needs two values to shade.
	expect(shades()).toBeUndefined();
	await event("field", { form: "label", field: "name", value: "Effort" }, "screen:labels");
	await event("field", { form: "label-values", field: "values", value: [{ text: "S" }, { text: "M" }, { text: "L" }] }, "screen:labels");
	expect(shades()).toMatchObject({ type: "select", value: "__none" });
	await event("field", { form: "label-color", field: "shades", value: "lightest-first" }, "screen:labels");
	await event("save-label", { dialog: "label" }, "screen:labels");
	expect(saved.at(-1)!.labels.at(-1)).toMatchObject({ name: "Effort", shades: "lightest-first" });
	expect(saved.at(-1)!.labels.at(-1)!.values.map((v) => v.text)).toEqual(["S", "M", "L"]);
	const values = tree("screen:labels").children[0].children[0].rows.at(-1).cells.values.tags;
	expect(values.map((t: any) => [t.text, t.shade])).toEqual([["S", 0], ["M", 0.5], ["L", 1]]);
	// Back to one color.
	await event("edit-label", { rowId: `l${saved.at(-1)!.labels.at(-1)!.id}` }, "screen:labels");
	expect(shades().value).toBe("lightest-first");
	await event("field", { form: "label-color", field: "shades", value: "__none" }, "screen:labels");
	await event("save-label", { dialog: "label" }, "screen:labels");
	expect(saved.at(-1)!.labels.at(-1)!.shades).toBeUndefined();
});

test("values typed on a task join the label's list, with colors the editor and pills use", async () => {
	const { saved, event } = await start(fixture());
	await event("new-task");
	await event("field", { form: "task-draft", field: "name", value: "Plant" });
	await event("field", { form: "task-draft", field: "labels", value: [{ key: "1", value: "Garden" }] });
	await event("save", { dialog: "task" });
	const project = saved.at(-1)!.labels[0]!;
	expect(project.values.map((v) => v.text)).toEqual(["Garden"]);
	await event("new-task");
	const keys = tree("screen:tasks").dialog.children[0].fields.find((f: any) => f.id === "labels").keys;
	// Project colors each value; Priority shades one color.
	expect(keys.find((k: any) => k.label === "Project")).toMatchObject({ values: ["Garden"], freeform: true, colors: { Garden: project.values[0]!.color } });
	expect(keys.find((k: any) => k.label === "Priority")).toMatchObject({ values: ["High", "Medium", "Low"], shades: { High: 1, Medium: 0.5, Low: 0 } });
	expect(keys.find((k: any) => k.label === "Priority").colors).toBeUndefined();
	// A label coloring each value has no color of its own: the host shows it a rainbow dot.
	expect(keys.find((k: any) => k.label === "Project").color).toBeUndefined();
	expect(keys.find((k: any) => k.label === "Priority").color).toBeDefined();
	const plant = rows().find((r: any) => r.cells.name.text === "Plant");
	expect(plant.cells.name.tags).toEqual([{ text: "Garden", color: project.values[0]!.color, tooltip: "Project", shade: undefined }]);
});

test("the label editor renames, merges, recolors, reorders and removes values", async () => {
	const d = fixture();
	d.tasks[0]!.labels[3] = "High";
	addTask(d, { name: "Low one", due: "", desc: "", labels: { 3: "Low" } }, START);
	addTask(d, { name: "Medium one", due: "", desc: "", labels: { 3: "Medium" } }, START);
	const { saved, event } = await start(d);
	await event("edit-label", { rowId: "l3" }, "screen:labels");
	const list = () => labelField("values");
	// Counts are per value; dots show only with a color per value.
	expect(list()).toMatchObject({ type: "options", reorder: true, colors: false });
	expect(list().value.map((v: any) => [v.key, v.text, v.count, v.color])).toEqual([
		["v:High", "High", 1, undefined],
		["v:Medium", "Medium", 1, undefined],
		["v:Low", "Low", 1, undefined],
	]);
	await event("field", { form: "label-color", field: "valueColors", value: "each" }, "screen:labels");
	expect(list().colors).toBe(true);
	// Label color and Intensity only apply with one color.
	expect(labelField("shades")).toBeUndefined();
	expect(labelField("color")).toBeUndefined();
	expect(list().value.map((v: any) => v.color)).toEqual(["red", "amber", "sky"]);
	// Low → Urgent (moved to the top, recolored), Medium merged into High, a new value added.
	await event(
		"field",
		{ form: "label-values", field: "values", value: [{ key: "v:Low", text: "Urgent", color: "fuchsia" }, { key: "v:High", text: "High", color: "red" }, { key: "v:Medium", text: "High", color: "amber" }, { text: "Someday", color: "teal" }] },
		"screen:labels",
	);
	expect(list().value.map((v: any) => v.key)).toEqual(["v:Low", "v:High", "v:Medium", "n:1"]);
	// Renames and merges keep every task's value: Save doesn't ask.
	expect(tree("screen:labels").dialog.actions).toEqual([{ id: "save-label", label: "Save", primary: true }]);
	await event("save-label", { dialog: "label" }, "screen:labels");
	const after = saved.at(-1)!;
	const priority = after.labels.find((l) => l.id === 3)!;
	const labelRow = (id: string) => tree("screen:labels").children[0].children[0].rows.find((r: any) => r.id === id);
	expect(labelRow("l3").cells.name.dot).toBe("rainbow");
	expect(labelRow("l2").cells.name.dot).not.toBe("rainbow");
	expect(priority.values).toEqual([
		{ text: "Urgent", color: "fuchsia" },
		{ text: "High", color: "red" },
		{ text: "Someday", color: "teal" },
	]);
	expect(priority.valueColors).toBe(true);
	expect(after.tasks.map((t): unknown => t.labels[3])).toEqual(["High", undefined, undefined, "Urgent", "High"]);
	// Removing a value removes it from its tasks.
	await event("edit-label", { rowId: "l3" }, "screen:labels");
	await event("field", { form: "label-values", field: "values", value: list().value.filter((v: any) => v.text !== "Urgent") }, "screen:labels");
	// Taking a value off tasks asks first: Toolbelt confirms before Save is sent.
	// The Save that asks is an action of its own: one id asks always or never.
	expect(tree("screen:labels").dialog.actions).toEqual([{ id: "save-label-losing", label: "Save", confirm: "1 task loses its Priority value (Urgent). Save anyway?", primary: true }]);
	await event("save-label", { dialog: "label" }, "screen:labels");
	expect(saved.at(-1)!.tasks.some((t) => t.labels[3] === "Urgent")).toBe(true);
	expect(tree("screen:labels").dialog.id).toBe("label");
	await event("save-label-losing", { dialog: "label" }, "screen:labels");
	expect(saved.at(-1)!.tasks.map((t): unknown => t.labels[3])).toEqual(["High", undefined, undefined, undefined, "High"]);
	expect(toasts().at(-1)).toMatchObject({ text: "Saved Priority; 1 task lost its value", action: { id: "undo" } });
	await event("undo", undoPayload(), "toast");
	expect(saved.at(-1)!.tasks.map((t): unknown => t.labels[3])).toEqual(["High", undefined, undefined, "Urgent", "High"]);
});

test("updates: add several from the dialog, edit one with its times, delete with Undo", async () => {
	const { saved, event } = await start(fixture());
	const dialog = () => tree("screen:tasks").dialog;
	const composer = () => dialog().children.find((c: any) => c.type === "form");
	const timeline = () => dialog().children.find((c: any) => c.type === "timeline");
	expect(rows().find((r) => r.id === "2").actions).toContain("write-update");
	await event("write-update", { rowId: "2" });
	expect(dialog()).toMatchObject({ id: "updates", title: "Updates · #2 Reply to Anna" });
	expect(composer()).toMatchObject({ id: "update-new", fields: [{ type: "textarea", id: "text-1", markdown: true, autofocus: true, value: "" }] });
	expect(timeline()).toMatchObject({ entries: [], empty: { title: "No updates yet" } });
	// An empty update is refused in the dialog.
	await event("save", { dialog: "updates" });
	expect(dialog().children[0]).toMatchObject({ type: "text", tone: "danger", text: "Write what happened first." });
	await event("field", { form: "update-new", field: "text-1", value: "Called **Anna**" });
	await event("save", { dialog: "updates" });
	clock += 60 * 60_000;
	// The composer comes back empty under a new id, so it mounts fresh and focused.
	expect(composer().fields[0]).toMatchObject({ id: "text-2", value: "" });
	await event("field", { form: "update-new", field: "text-2", value: "Sent the draft" });
	await event("save", { dialog: "updates" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 2)!.updates.map((u) => u.text)).toEqual(["Called **Anna**", "Sent the draft"]);
	expect(timeline().entries.map((e: any) => [e.id, e.text])).toEqual([["2", "Sent the draft"], ["1", "Called **Anna**"]]);
	expect(timeline().actions.map((a: any) => [a.id, a.key, a.tone])).toEqual([["edit-update", "e", undefined], ["delete-update", undefined, "destructive"]]);
	// Search finds tasks by their updates.
	await event("search", { query: "draft" });
	expect(rows().map((r) => r.id)).toEqual(["2"]);
	await event("search", { query: "" });

	// E on an entry edits it in place, with both times.
	await event("edit-update", { timeline: "updates", entryId: "1" });
	expect(dialog()).toMatchObject({ title: "Edit update · #2 Reply to Anna", actions: [{ id: "update-back" }, { id: "save", label: "Save update" }] });
	expect(composer().fields.map((f: any) => [f.id, f.type])).toEqual([["edit-text-1", "textarea"], ["edit-added", "datetime"], ["edit-updated", "datetime"]]);
	expect(composer().fields[1].value).toBe("2026-11-14T12:00");
	expect(timeline().selected).toBe("1");
	clock += 60_000;
	await event("field", { form: "update-edit", field: "edit-text-1", value: "Called Anna twice" });
	await event("field", { form: "update-edit", field: "edit-added", value: "2026-11-14T09:15" });
	await event("save", { dialog: "updates" });
	let first = saved.at(-1)!.tasks.find((t) => t.id === 2)!.updates.find((u) => u.id === 1)!;
	expect(first).toMatchObject({ text: "Called Anna twice", added: new Date(2026, 10, 14, 9, 15).getTime(), updated: clock });
	expect(composer().id).toBe("update-new");
	// Times can't run backwards; the error shows in the dialog and nothing changes.
	await event("edit-update", { timeline: "updates", entryId: "1" });
	await event("field", { form: "update-edit", field: "edit-updated", value: "2026-11-14T08:00" });
	await event("save", { dialog: "updates" });
	expect(dialog().children[0]).toMatchObject({ type: "text", text: "Last updated can't be before it was added." });
	await event("update-back", { dialog: "updates" });
	expect(composer().id).toBe("update-new");

	// The drawer shows the updates newest first, under a composer that stays while the section is closed.
	const drawerUpdates = paneNode("2", "updates").children[0];
	expect(drawerUpdates.entries.map((e: any) => [e.id, e.text])).toEqual([["2", "Sent the draft"], ["1", "Called Anna twice"]]);
	expect(paneNode("2", "updates")).toMatchObject({ title: "Updates", collapsible: true, description: "2 updates · latest", descriptionAt: saved.at(-1)!.tasks.find((t) => t.id === 2)!.updates.find((u) => u.id === 2)!.added });
	expect(paneNode("2", "updates").pinned.map((n: any) => [n.type, n.id])).toEqual([["composer", "update"]]);
	await event("dialog-close", { dialog: "updates" });
	// Editing from the drawer closes when saved.
	await event("edit-update", { rowId: "2", target: "2" });
	expect(dialog().actions[0]).toMatchObject({ id: "update-back", label: "Discard" });
	await event("field", { form: "update-edit", field: "edit-text-2", value: "Sent the final draft" });
	await event("save", { dialog: "updates" });
	expect(dialog()).toBeUndefined();
	first = saved.at(-1)!.tasks.find((t) => t.id === 2)!.updates.find((u) => u.id === 2)!;
	expect(first.text).toBe("Sent the final draft");

	// Delete offers Undo.
	await event("delete-update", { rowId: "2", target: "2" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 2)!.updates.map((u) => u.id)).toEqual([1]);
	expect(toasts().at(-1)).toMatchObject({ text: "Deleted an update on #2", action: { id: "undo" } });
	await event("undo", undoPayload(), "toast");
	expect(saved.at(-1)!.tasks.find((t) => t.id === 2)!.updates.map((u) => u.id)).toEqual([1, 2]);
});

test("the due picker and snooze picker get placeholders and presets; descriptions render as Markdown", async () => {
	const d = fixture();
	d.tasks[0]!.desc = "# Plan\n\n- ship";
	const { event } = await start(d);
	await event("new-task");
	const due = tree("screen:tasks").dialog.children[0].fields.find((f: any) => f.id === "due");
	expect(due).toMatchObject({ type: "datetime", value: "", placeholder: "No due date" });
	await event("dialog-close", { dialog: "task" });
	await event("snooze", { rowId: "1" });
	const until = tree("screen:tasks").dialog.children[0].fields[0];
	// A host without preferences: the Mac's own clock, weeks from Monday.
	expect(until.presets.map((p: any) => p.label)).toEqual(["3 hours", "This evening", "Tomorrow 9:00 AM", "Next Monday 9:00 AM"]);
	expect(until.presets[2].value).toBe("2026-11-15T09:00");
	const desc = paneNode("1", "task").fields.find((f: any) => f.id === "description");
	expect(desc).toMatchObject({ type: "textarea", label: "", value: "# Plan\n\n- ship", markdown: true });
});

test("prepare is always ready because writes are synchronous", async () => {
	await start();
	host!.send({ type: "prepare", requestId: "p", reason: "upgrade" });
	await until(() => host!.messages.some((m) => m.type === "prepared"));
	expect(host!.messages.find((m) => m.type === "prepared")).toEqual({ type: "prepared", requestId: "p", ready: true });
});

test("the drawer edits a task in place: name, status, due, labels, description, updates", async () => {
	const { event, saved } = await start(fixture());
	const form = () => paneNode("1", "task");
	expect(form()).toMatchObject({ type: "form", appearance: "inline" });
	// The description right under the name, set in; Related is a form of its own (Add relationship).
	expect(form().fields.map((f: any) => f.id)).toEqual(["name", "description", "state", "due", "repeat", "labels"]);
	expect(form().fields[1]).toMatchObject({ label: "", indent: true });
	// The id sits above the title (and before it in the table).
	expect(form().fields[0].note).toBe("#1");
	expect(rows().find((r) => r.id === "1").cells.name.prefix).toEqual({ text: "#1" });
	expect(table().columns.map((c: any) => [c.key, c.title])).toEqual([["name", "Task"], ["due", "Due"], ["idle", "Idle for"]]);
	// No created/changed line: History says when it was created and last updated.
	const pane = rows().find((r) => r.id === "1").pane;
	expect(pane.some((n: any) => n.type === "text" && /^Created /.test(n.text))).toBe(false);
	// Every section opens and closes, and starts open: Children (where subtasks are added, so there with none) and Updates.
	expect(pane.filter((n: any) => n.type === "card").map((n: any) => [n.id, n.collapsible, n.open])).toEqual([["rel-children", true, true], ["updates", true, true]]);
	expect(table().enter).toBe("write-update");
	expect(table().actions.find((a: any) => a.id === "write-update").focus).toBe("update");

	await event("field", { form: "task", field: "name", value: "Call Anna back", rowId: "1" });
	await event("field", { form: "task", field: "due", value: "2026-11-20T17:00", rowId: "1" });
	await event("field", { form: "task", field: "description", value: "**Soon**", rowId: "1" });
	let task = saved.at(-1)!.tasks.find((t) => t.id === 1)!;
	expect([task.name, task.due, task.desc]).toEqual(["Call Anna back", "2026-11-20T17:00", "**Soon**"]);
	// The field's id before 0.18.1 still works (an agent's stale read).
	expect(await event("field", { form: "task", field: "desc", value: "**Sooner**", rowId: "1" })).not.toBe(false);
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)!.desc).toBe("**Sooner**");
	await event("field", { form: "task", field: "description", value: "**Soon**", rowId: "1" });
	// An empty name is refused, and the task stays as it was.
	await event("field", { form: "task", field: "name", value: " ", rowId: "1" });
	expect(toasts().at(-1)).toMatchObject({ text: "A task needs a name.", tone: "error" });

	// Status moves it through its lifecycle; Snooze asks until when; Settled offers Undo.
	await event("field", { form: "task", field: "state", value: "working", rowId: "1" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)!.state).toBe("working");
	expect(form().fields.find((f: any) => f.id === "state").options.find((o: any) => o.value === "working").label).toStartWith("Working on · since");
	await event("field", { form: "task", field: "state", value: "snoozed", rowId: "1" });
	expect(tree("screen:tasks").dialog.id).toBe("snooze");
	await event("dialog-close", { dialog: "snooze" });
	await event("field", { form: "task", field: "state", value: "settled", rowId: "1" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)!.state).toBe("settled");
	expect(toasts().at(-1)).toMatchObject({ text: "Settled #1", action: { id: "undo" } });
	// It was taken on: P reopens it into To do; the drawer can send it to the Inbox instead.
	expect(form().fields.find((f: any) => f.id === "state").options.map((o: any) => o.value)).toEqual(["inbox", "todo", "watching", "settled"]);
	await event("field", { form: "task", field: "state", value: "inbox", rowId: "1" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)!.state).toBe("inbox");

	// The composer adds updates straight away; editing one in place keeps its added time.
	await event("add-update", { rowId: "1", composer: "update", text: "Left a voicemail" });
	await event("add-update", { rowId: "1", composer: "update", text: "She called back" });
	expect(tree("screen:tasks").dialog).toBeUndefined();
	task = saved.at(-1)!.tasks.find((t) => t.id === 1)!;
	expect(task.updates.map((u) => u.text)).toEqual(["Left a voicemail", "She called back"]);
	await event("edit-update-text", { rowId: "1", timeline: "updates", entryId: String(task.updates[0]!.id), text: "Left two voicemails" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)!.updates[0]!.text).toBe("Left two voicemails");
	// Without the drawer, a row's Add update (write-update) opens the dialog.
	await event("write-update", { rowId: "1" });
	expect(tree("screen:tasks").dialog.id).toBe("updates");
});

test("updates and work sessions say who made them: you, or the agent by its name", async () => {
	const { saved, event } = await start(fixture());
	// Claude Code works on #2 for half an hour and writes an update; you stop it there (Done for now).
	await send("screen:tasks", "work", { rowId: "2" }, "agent:a");
	clock += 30 * 60_000;
	await send("screen:tasks", "add-update", { rowId: "2", text: "Drafted the reply" }, "agent:a");
	await event("done", { rowId: "2" });
	// Back in To do, unread: its line's latest update says who wrote it.
	expect(line("2")!.detail!.facts).toContainEqual({ label: "Latest update", value: "Claude Code: Drafted the reply" });
	expect(paneNode("2", "updates").children[0].entries.map((e: any) => [e.text, e.author])).toEqual([["Drafted the reply", "Claude Code"]]);
	expect(rows().find((r) => r.id === "2").pane.find((n: any) => n.tone === "muted").text).toContain("30m worked by Claude Code in 1 session");
	// You take it from there.
	await event("work", { rowId: "2" });
	clock += 10 * 60_000;
	await event("add-update", { rowId: "2", composer: "update", text: "Sent it" });
	const task = saved.at(-1)!.tasks.find((t) => t.id === 2)!;
	expect(task.updates.map((u) => [u.text, u.by])).toEqual([["Drafted the reply", "Claude Code"], ["Sent it", "me"]]);
	expect(task.sessions.map((s) => s.by)).toEqual(["Claude Code", "me"]);
	expect(paneNode("2", "updates").children[0].entries.map((e: any) => [e.text, e.author])).toEqual([["Sent it", "You"], ["Drafted the reply", "Claude Code"]]);
	expect(rows().find((r) => r.id === "2").pane.find((n: any) => n.tone === "muted").text).toContain("40m worked in 2 sessions: Claude Code 30m, you 10m");
});

test("Z asks how long; asked from the popover's lines, the dialog opens on the Tasks screen, on the task", async () => {
	const { event, saved } = await start(fixture());
	const asked = await event("snooze", { rowId: "1" }, "lines");
	expect(asked.navigations).toEqual([{ screen: "tasks", select: "1" }]);
	expect(tree("screen:tasks").dialog.children[0].fields[0]).toMatchObject({ id: "until", value: "2026-11-15T09:00" });
	await event("save", { dialog: "snooze" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)!.state).toBe("snoozed");
	// Z on a snoozed task changes the time, starting from the current one.
	await event("snooze", { rowId: "1" });
	expect(tree("screen:tasks").dialog.children[0].fields[0].value).toBe("2026-11-15T09:00");
});

test("watch a task, see it come back for its check-in with why, and watch it again from the window or its line", async () => {
	// START is Sat Nov 14 2026, 12:00.
	const { saved, event } = await start(fixture());
	const nov = (day: number, hour = 9) => new Date(2026, 10, day, hour, 0).getTime();
	expect(rows().find((r) => r.id === "1").actions).toContain("watch");
	expect(table().actions.find((a: any) => a.id === "watch")).toMatchObject({ key: "w" });
	await event("watch", { rowId: "1" });
	let dialog = tree("screen:tasks").dialog;
	expect(dialog.id).toBe("watch");
	let fields = dialog.children[0].fields;
	expect(fields.map((f: any) => [f.id, f.value])).toEqual([["on", ""], ["repeat", "week"], ["next", "2026-11-21T09:00"]]);
	expect(fields[0]).toMatchObject({ type: "combobox", freeform: true });
	// Changing the repeat moves the first check-in until it's picked by hand.
	await event("field", { form: "watch", field: "repeat", value: "month" });
	expect(tree("screen:tasks").dialog.children[0].fields[2].value).toBe("2026-12-14T09:00");
	await event("field", { form: "watch", field: "repeat", value: "none" });
	expect(tree("screen:tasks").dialog.children[0].fields.map((f: any) => f.id)).toEqual(["on", "repeat"]);
	await event("field", { form: "watch", field: "repeat", value: "week" });
	await event("field", { form: "watch", field: "next", value: "2026-11-20" });
	await event("field", { form: "watch", field: "repeat", value: "2weeks" });
	await event("field", { form: "watch", field: "on", value: "Cobra team" });
	await event("save", { dialog: "watch" });
	expect(tree("screen:tasks").dialog).toBeUndefined();
	expect(saved.at(-1)!.tasks[0]).toMatchObject({ state: "watching", watch: { on: "Cobra team", every: { n: 2, unit: "week" }, next: nov(20) } });
	expect(toasts().at(-1).text).toMatch(/^Watching #1 · next check-in /);
	let row = rows().find((r) => r.id === "1");
	expect(groupOf(row)).toBe("watching");
	expect(row.cells.name.sub).toMatch(/^Waiting on Cobra team · less than a day · next check Fri, Nov 20, 9:00\sAM · every 2 weeks$/);
	expect(row.cells.idle).toMatchObject({ text: "under an hour", tone: "muted" });
	// In Watching: P back to To do, W change the watch, S settle. No snooze, no straight back to the Inbox.
	expect(row.actions.slice(0, 3)).toEqual(["unwatch", "watch", "settle"]);
	expect(row.actions).not.toContain("snooze");
	// Changing the watch in Watching isn't a check: the same dialog, without a note.
	await event("watch", { rowId: "1" });
	dialog = tree("screen:tasks").dialog;
	expect(dialog.title).toBe("Watch #1 Write spec");
	expect(dialog.children[0].fields.map((f: any) => f.id)).toEqual(["on", "repeat", "next"]);
	await event("dialog-close", { dialog: "watch" });
	expect(tree("screen:tasks").summary).toBeUndefined();
	expect(paneNode("1", "task").fields.find((f: any) => f.id === "state").options.find((o: any) => o.value === "watching").label).toMatch(/^Watching · next check-in Nov 20/);

	// The check-in comes due: back on top of To do (it was taken on), unread, saying why.
	clock = nov(20);
	await event("search", { query: "" });
	row = rows().find((r) => r.id === "1");
	expect(row).toMatchObject({ group: "todo", unread: true });
	expect(row.cells.name.sub).toBe("Time to check in · waiting on Cobra team for 5 days · not checked yet · every 2 weeks");
	expect(row.cells.name.marks).toEqual([{ icon: STATE_ICONS.watching, tooltip: "Watching: waiting on Cobra team" }]);
	expect(lastBadge()).toMatchObject({ value: 1 });
	// Its line says why it came back, and offers to keep watching, which finishes on the Tasks screen.
	expect(line("1")).toMatchObject({ reason: "Time to check in · waiting on Cobra team for 5 days · not checked yet · every 2 weeks", urgency: "later" });
	expect(line("1")!.actions).toEqual([{ id: "work", label: "Work" }, { id: "watch", label: "Keep watching", leaves: true }, { id: "settle", label: "Settle" }]);
	expect(line("1")!.detail!.facts).toContainEqual({ label: "Waiting on", value: "Cobra team" });
	// Back in To do: no stop-watching; W watches it again.
	expect(row.actions.slice(0, 5)).toEqual(["work", "inbox", "snooze", "watch", "settle"]);

	// Keep watching on the line opens the Tasks screen on the task: a check-in, proposing the next
	// date on schedule (Dec 4, two weeks on), with a note.
	expect((await host!.line("1", "watch")).navigations).toEqual([{ screen: "tasks", select: "1" }]);
	dialog = tree("screen:tasks").dialog;
	expect(dialog).toMatchObject({ title: "Check in · #1 Write spec", actions: [expect.objectContaining({ label: "Keep watching" })] });
	expect(dialog.children[0].fields.map((f: any) => [f.id, f.value])).toEqual([["on", "Cobra team"], ["repeat", "2weeks"], ["next", "2026-12-04T09:00"], ["note", ""]]);
	await event("field", { form: "watch", field: "note", value: "Portal says pending." });
	await event("save", { dialog: "watch" });
	expect(saved.at(-1)!.tasks[0]).toMatchObject({ state: "watching", unread: false, watch: { next: nov(34), anchor: nov(20), checks: 1 } });
	expect(saved.at(-1)!.tasks[0]!.updates.at(-1)!.text).toBe("Checked in: still waiting on Cobra team.\n\nPortal says pending.");
	expect(toasts().at(-1)).toMatchObject({ text: expect.stringMatching(/^Still watching #1 · next check-in /), action: { id: "undo" } });

	// P in Watching: back to To do, an ordinary task again.
	await event("unwatch", { rowId: "1" });
	expect(saved.at(-1)!.tasks[0]).toMatchObject({ state: "todo" });
	expect(saved.at(-1)!.tasks[0]!.watch).toBeUndefined();
	expect(rows().find((r) => r.id === "1").group).toBe("todo");
	expect(saved.at(-1)!.tasks[0]).toMatchObject({ unread: true, unreadReason: "Back from Watching" });
	// The drawer's status and a drop into Watching open the Watch dialog too.
	await event("field", { form: "task", field: "state", value: "watching", rowId: "1" });
	expect(tree("screen:tasks").dialog.id).toBe("watch");
	await event("save", { dialog: "watch" });
	// A drop into the Watching sub-section asks the same.
	await event("reorder", { table: "tasks", rowId: "2", section: "watching", before: null });
	expect(tree("screen:tasks").dialog).toMatchObject({ id: "watch", title: "Watch #2 Reply to Anna" });
	await event("save", { dialog: "watch" });
	expect(saved.at(-1)!.tasks[1]).toMatchObject({ state: "watching", watch: { every: { n: 1, unit: "week" }, next: nov(27) } });
	expect(toasts().at(-1).text).toMatch(/^Watching #2 · next check-in /);
});


test("every entry point goes through the state machine: keys, drags, Status and their action lists", async () => {
	const { saved, event } = await start(fixture());
	const actions = (id: string) => rows().find((r) => r.id === id).actions as string[];
	const states = (id: string) => paneNode(id, "task").fields.find((f: any) => f.id === "state").options.map((o: any) => o.value);
	// Inbox: P work, T accept, Z, W, S; the Status picker offers the same states.
	expect(actions("1").slice(0, 5)).toEqual(["work", "accept", "snooze", "watch", "settle"]);
	expect(table().actions.find((a: any) => a.id === "accept")).toMatchObject({ key: "t" });
	expect(states("1")).toEqual(["inbox", "todo", "working", "snoozed", "watching", "settled"]);
	// Scheduled from the Inbox: P wakes it (to the Inbox), T accepts it, Z again, W, S; no Working on.
	await event("snooze:tomorrow", { rowId: "1" });
	expect(actions("1").slice(0, 5)).toEqual(["wake", "accept", "snooze", "watch", "settle"]);
	expect(states("1")).toEqual(["inbox", "todo", "snoozed", "watching", "settled"]);
	// A key, a drag or the Status picker can't jump from Snoozed to Working on.
	for (const send of [
		() => event("work", { rowId: "1" }),
		() => event("reorder", { table: "tasks", rowId: "1", section: "working", before: "2" }),
		() => event("field", { form: "task", field: "state", value: "working", rowId: "1" }),
	]) {
		await send();
		expect(toasts().at(-1)).toMatchObject({ text: "Bring it back to the Inbox first (P), then start working on it.", tone: "error" });
		expect(saved.at(-1)!.tasks[0]!.state).toBe("snoozed");
	}
	// P wakes it, unread; P again starts work.
	await event("wake", { rowId: "1" });
	expect(saved.at(-1)!.tasks[0]).toMatchObject({ state: "inbox", unread: true, unreadReason: "Back from Scheduled" });
	await event("work", { rowId: "1" });
	expect(saved.at(-1)!.tasks[0]).toMatchObject({ state: "working", unread: false, accepted: true });
	// Working on: P done for now (to To do), Back to Inbox, Z, W, ⇧P, S.
	expect(actions("1").slice(0, 6)).toEqual(["done", "inbox", "snooze", "watch", "stall", "settle"]);
	// Settled after it was taken on: P reopens it into To do; Back to Inbox; W watch; nothing else.
	await event("settle", { rowId: "1" });
	expect(actions("1").slice(0, 3)).toEqual(["reopen", "inbox", "watch"]);
	expect(actions("1")).not.toContain("snooze");
	expect(states("1")).toEqual(["inbox", "todo", "watching", "settled"]);
	await event("snooze", { rowId: "1" });
	expect(toasts().at(-1)).toMatchObject({ text: "Reopen it first (P), then schedule it.", tone: "error" });
	await event("reopen", { rowId: "1" });
	expect(saved.at(-1)!.tasks[0]).toMatchObject({ state: "todo", unread: true, unreadReason: "Reopened from Settled" });
	// To do: P starts work, Back to Inbox un-accepts.
	expect(actions("1").slice(0, 2)).toEqual(["work", "inbox"]);
	await event("inbox", { rowId: "1" });
	expect(saved.at(-1)!.tasks[0]).toMatchObject({ state: "inbox", unread: true, unreadReason: "Back from To do" });
	expect(saved.at(-1)!.tasks[0]!.accepted).toBeUndefined();
	await event("accept", { rowId: "1" });
	expect(saved.at(-1)!.tasks[0]).toMatchObject({ state: "todo", unread: false, accepted: true });
	expect(toasts().at(-1)).toMatchObject({ text: "#1 in To do", action: { id: "undo" } });
});

test("state icons are the plugin's own monochrome SVGs, declared in the manifest", async () => {
	const manifest = await Bun.file("toolbelt.json").json();
	expect(manifest.capabilities.required).toContain("assets");
	for (const [state, ref] of Object.entries(STATE_ICONS)) {
		const name = `state-${state}`;
		expect(ref).toEndWith(`/${name}`);
		const svg = await Bun.file(manifest.assets[name]).text();
		// Toolbelt tints an SVG with the text color only when it uses currentColor.
		expect(svg).toContain("currentColor");
		expect(svg).not.toMatch(/<script|<style|\bon\w+=|href=/i);
	}
});

test("every move offers Undo, whether by key or drag", async () => {
	const { event } = await start(fixture());
	await event("work", { rowId: "1" });
	// ⌘Z presses Undo while its toast shows (ui.toast-key).
	expect(toasts().at(-1)).toMatchObject({ text: "Working on #1", action: { id: "undo", key: "cmd+z" } });
	await event("undo", undoPayload(), "toast");
	expect(bySection().working).toEqual([]);
	// A drag into another section is the same move, with the same Undo.
	// A drop on the Progressing header itself starts work, as a drop into Working on does.
	await event("reorder", { table: "tasks", rowId: "2", section: "progressing", before: null });
	expect(toasts().at(-1)).toMatchObject({ text: "Working on #2", action: { id: "undo" } });
	await event("done", { rowId: "2" });
	expect(toasts().at(-1)).toMatchObject({ text: "#2 in To do", action: { id: "undo" } });
	await event("undo", undoPayload(), "toast");
	expect(bySection().working).toEqual(["Reply to Anna"]);
	await event("reorder", { table: "tasks", rowId: "2", section: "inbox", before: null });
	expect(toasts().at(-1)).toMatchObject({ text: "#2 back in the Inbox", action: { id: "undo" } });
	// Reordering within a section offers nothing.
	const count = toasts().length;
	await event("reorder", { table: "tasks", rowId: "1", section: "inbox", before: "3" });
	expect(toasts().length).toBe(count);
});

test("Undo reverts only its own change, and never discards a later one", async () => {
	const { saved, event } = await start(fixture());
	await event("settle", { rowId: "1" });
	const first = undoPayload();
	await event("settle", { rowId: "2" });
	// The first toast's Undo can't revert the second settle.
	await event("undo", first, "toast");
	expect(toasts().at(-1)).toMatchObject({ text: "Only the latest change can be undone.", tone: "error" });
	expect(bySection().settled).toHaveLength(2);
	await event("undo", undoPayload(), "toast");
	expect(bySection().settled).toEqual(["Write spec"]);
	// Undo is used up.
	await event("undo", first, "toast");
	expect(bySection().settled).toEqual(["Write spec"]);

	// A change after the settle withdraws its Undo, so the update isn't lost.
	await event("settle", { rowId: "3" });
	await event("add-update", { rowId: "2", text: "Called her" });
	await event("undo", undoPayload(), "toast");
	expect(toasts().at(-1)).toMatchObject({ tone: "error" });
	expect(bySection().settled).toContain("Fix login bug");
	expect(saved.at(-1)!.tasks.find((t) => t.id === 2)!.updates.map((u) => u.text)).toEqual(["Called her"]);
});

test("opening a task keeps the Undo, and Undo keeps it read", async () => {
	const d = fixture();
	d.tasks.find((t) => t.id === 2)!.unread = true;
	const { event } = await start(d);
	await event("settle", { rowId: "1" });
	pick("2");
	await until(() => !rows().find((r) => r.id === "2").unread);
	await event("undo", undoPayload(), "toast");
	expect(bySection().settled).toEqual([]);
	expect(rows().find((r) => r.id === "2").unread).toBeFalsy();
});

test("Undo lasts as long as its toast: eight seconds", async () => {
	const { event } = await start(fixture());
	await event("settle", { rowId: "1" });
	clock += 7_000;
	await event("undo", undoPayload(), "toast");
	expect(bySection().settled).toEqual([]);
});

test("removing a relation, a label or a relation type offers Undo", async () => {
	const { saved, event } = await start(fixture());
	await event("relate", { rowId: "1" });
	await event("field", { form: "relate", field: "type", value: "blocks" });
	await event("field", { form: "relate", field: "to", value: "3" });
	await event("save", { dialog: "relate" });
	const relations = () => saved.at(-1)!.tasks.find((t) => t.id === 1)!.relations ?? [];
	expect(relations()).toHaveLength(1);
	await event("unrelate", { list: "rel-blocks", item: "rel:3@blocks", rowId: "1" });
	expect(relations()).toHaveLength(0);
	expect(toasts().at(-1)).toMatchObject({ text: "Removed #3 from the relations of #1", action: { id: "undo" } });
	await event("undo", undoPayload(), "toast");
	expect(relations()).toHaveLength(1);

	const labels = saved.at(-1)!.labels.length;
	await event("delete-label", { rowId: "l1" }, "screen:labels");
	expect(saved.at(-1)!.labels).toHaveLength(labels - 1);
	expect(toasts().at(-1)).toMatchObject({ text: "Deleted the label “Project”", action: { id: "undo" } });
	await event("undo", undoPayload(), "toast");
	expect(saved.at(-1)!.labels).toHaveLength(labels);

	const types = saved.at(-1)!.relationTypes.length;
	await event("delete-relation-type", { rowId: "rsupersedes" }, "screen:labels");
	expect(saved.at(-1)!.relationTypes).toHaveLength(types - 1);
	expect(toasts().at(-1)).toMatchObject({ text: "Deleted the relation type “Supersedes”", action: { id: "undo" } });
	await event("undo", undoPayload(), "toast");
	expect(saved.at(-1)!.relationTypes).toHaveLength(types);
});

/** The latest view declaration of the Tasks screen: from the handshake, or sent again since. */
const declared = (): any => (host!.messages.filter((m: any) => m.type === "hello" || m.type === "declarations").at(-1) as any).declarations.views["screen:tasks"];

test("filters, search and grouping are the person's view: the SDK applies them, the data file keeps none, Undo stands", async () => {
	const { saved, event } = await start(fixture());
	await event("settle", { rowId: "1" });
	const writes = saved.length;
	await event("filter-arrange", { order: ["label:1", "workflow-state", "due"], grouped: ["label:1", "workflow-state"] });
	await event("filter", { filter: "workflow-state", values: ["inbox"] });
	await event("search", { query: "login" });
	// Toolbelt hears of each change, to save the person's view; nothing is written to the data file.
	expect(host!.messages.filter((m: any) => m.type === "view").at(-1)).toEqual({
		type: "view",
		surface: "screen:tasks",
		instance: PERSON,
		view: { search: "login", filters: { "workflow-state": ["inbox"] }, arrange: { order: ["label:1", "workflow-state", "due"], grouped: ["label:1", "workflow-state"] } },
	});
	expect(saved.length).toBe(writes);
	const page = tree("screen:tasks");
	expect(page.search.query).toBe("login");
	expect(page.filters.map((f: any) => [f.id, f.group, f.selected])).toEqual([
		["label:1", true, []],
		["workflow-state", true, ["inbox"]],
		["due", false, []],
		["label:2", false, []],
		["label:3", false, []],
		["label:4", false, []],
	]);
	expect(rows().map((r) => [r.id, r.group])).toEqual([["3", "l1=__none/inbox"]]);
	// Undo still reverts the settle, and keeps the view.
	await event("undo", undoPayload(), "toast");
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)!.state).toBe("inbox");
	expect(saved.at(-1)!.filters).toEqual(fixture().filters);
	expect(tree("screen:tasks").filters[0]).toMatchObject({ id: "label:1", group: true });
	expect(tree("screen:tasks").search.query).toBe("login");
});

test("an agent's instance renders with a view of its own and leaves the person's alone", async () => {
	const { event } = await start(fixture());
	await event("archive", { rowId: "1" });
	await event("new-task");
	host!.send({ type: "open", surface: "screen:tasks", instance: "agent:a", view: { search: "spec", filters: { "workflow-state": [] }, arrange: { order: ["workflow-state"], grouped: [] } } });
	await until(() => !!tree("screen:tasks", "agent:a"));
	const agent = () => tree("screen:tasks", "agent:a");
	expect(agent().search.query).toBe("spec");
	expect(agent().filters[0]).toMatchObject({ id: "workflow-state", group: false, selected: [] });
	// Ungrouped and showing Archived too: the archived #1 says so.
	expect(agent().children[0].sections).toBeUndefined();
	expect(agent().children[0].rows.map((r: any) => [r.id, r.cells.name.tags[0]?.text])).toEqual([["1", "Archived"]]);
	// The person's dialog stays on the person's screens.
	expect(agent().dialog).toBeUndefined();
	expect(tree("screen:tasks").dialog).toMatchObject({ id: "task" });
	// The person's view is as it was: Ongoing, grouped by Workflow, no search.
	expect(tree("screen:tasks").search.query).toBe("");
	expect(rows().map((r) => [r.id, r.group])).toEqual([["3", "inbox"], ["2", "inbox"]]);
	// Toolbelt sets the agent's view: it starts over from the declared defaults; the person's isn't touched.
	host!.send({ type: "view", surface: "screen:tasks", instance: "agent:a", view: { search: "fix" } });
	await until(() => agent().search.query === "fix");
	expect(agent().children[0].rows.map((r: any) => [r.id, r.group])).toEqual([["3", "inbox"]]);
	expect(host!.messages.some((m: any) => m.type === "view" && m.instance === PERSON)).toBe(false);
	// A data change reaches both; the agent closing leaves the person's screen working.
	await event("dialog-close", { dialog: "task" });
	await event("work", { rowId: "3" });
	expect(agent().children[0].rows.map((r: any) => [r.id, r.group])).toEqual([["3", "working"]]);
	host!.send({ type: "close", surface: "screen:tasks", instance: "agent:a" });
	await event("work", { rowId: "2" });
	expect(bySection().working).toEqual(["Reply to Anna", "Fix login bug"]);
});

test("labels added, deleted or brought back by Undo send the view declarations again", async () => {
	const { event } = await start(fixture());
	expect(Object.keys(declared().filters)).toEqual(["workflow-state", "due", "label:1", "label:2", "label:3", "label:4"]);
	const sent = () => host!.messages.filter((m: any) => m.type === "declarations").length;
	await event("new-label", undefined, "screen:labels");
	await event("field", { form: "label", field: "name", value: "Area" }, "screen:labels");
	// A draft declares nothing.
	expect(sent()).toBe(0);
	await event("save-label", { dialog: "label" }, "screen:labels");
	expect(sent()).toBe(1);
	expect(declared().filters["label:5"]).toEqual([]);
	expect(declared().arrange.order).toEqual(["workflow-state", "label:5", "due", "label:1", "label:2", "label:3", "label:4"]);
	// The person can filter by it right away.
	await event("filter", { filter: "label:5", values: ["__none"] });
	expect(tree("screen:tasks").filters.find((f: any) => f.id === "label:5").selected).toEqual(["__none"]);
	// Renaming changes no declaration; deleting takes the filter away.
	await event("edit-label", { rowId: "l5" }, "screen:labels");
	await event("field", { form: "label", field: "name", value: "Areas" }, "screen:labels");
	await event("save-label", { dialog: "label" }, "screen:labels");
	expect(sent()).toBe(1);
	expect(tree("screen:tasks").filters.find((f: any) => f.id === "label:5").label).toBe("Areas");
	await event("delete-label", { rowId: "l5" }, "screen:labels");
	expect(sent()).toBe(2);
	expect(declared().filters["label:5"]).toBeUndefined();
	expect(tree("screen:tasks").filters.some((f: any) => f.id === "label:5")).toBe(false);
	await event("undo", undoPayload(), "toast");
	expect(sent()).toBe(3);
	expect(declared().filters["label:5"]).toEqual([]);
	expect(tree("screen:tasks").filters.find((f: any) => f.id === "label:5").selected).toEqual([]);
});

test("upgrading keeps the filters and grouping a person had: views start from them", async () => {
	const d = fixture();
	d.tasks[0]!.labels[3] = "High";
	d.filters = normalizeFilters({ labels: d.labels, filters: [{ id: "label:3", group: true, selected: ["High"] }, { id: "workflow-state", group: true, selected: ["inbox"] }] });
	const { saved, event } = await start(d);
	expect(declared()).toMatchObject({ search: true, filters: { "label:3": ["High"], "workflow-state": ["inbox"], due: [] }, arrange: { grouped: ["label:3", "workflow-state"] } });
	expect(tree("screen:tasks").filters.slice(0, 2).map((f: any) => [f.id, f.group, f.selected])).toEqual([
		["label:3", true, ["High"]],
		["workflow-state", true, ["inbox"]],
	]);
	expect(rows().map((r) => [r.id, r.group])).toEqual([["1", "l3=High/inbox"]]);
	// Changes are the person's view now: the stored row stays where views start.
	await event("filter", { filter: "label:3", values: [] });
	await event("filter-arrange", { order: ["workflow-state", "label:3"], grouped: ["workflow-state"] });
	await event("work", { rowId: "2" });
	expect(saved.at(-1)!.filters).toEqual(d.filters);
	expect(declared().filters["label:3"]).toEqual(["High"]);
	expect(rows().map((r) => r.id)).toEqual(["3", "1"]);
});

test("a task the person searches or filters away before it reads stays unread", async () => {
	const { event } = await start(fixture());
	await event("work", { rowId: "2" });
	await event("done", { rowId: "2" });
	pick("2");
	await event("search", { query: "login" });
	await Bun.sleep(READ_MS * 2);
	await event("search", { query: "" });
	expect(rows().find((r) => r.id === "2").unread).toBe(true);
	// Still shown, it reads.
	pick("2");
	await event("filter", { filter: "due", values: ["none"] });
	await until(() => !rows().find((r) => r.id === "2").unread);
});

test("Workflow offers Archived and resets to Ongoing; Due and labels offer their buckets and No value", async () => {
	await start(fixture());
	const [status, due, project, personal] = tree("screen:tasks").filters;
	expect(status).toMatchObject({ id: "workflow-state", label: "Workflow", group: true, selected: ["inbox", "todo", "working", "snoozed", "watching", "stalled", "settled"], default: { label: "Ongoing" } });
	expect(status.options.map((o: any) => [o.label, o.count])).toEqual([["Inbox", 3], ["To do", 0], ["Working on", 0], ["Scheduled", 0], ["Watching", 0], ["Stalled", 0], ["Settled", 0], ["Archived", 0]]);
	expect(due.options.map((o: any) => o.label)).toEqual(["Overdue", "Today", "Next 6 days", "Later", "Past", "No date"]);
	expect(project.options.at(-1)).toMatchObject({ value: "__none", label: "No Project", count: 3 });
	expect(personal.options.map((o: any) => o.label)).toEqual(["Yes", "No"]);
});

test("a drag into a label's group sets the value, into Status groups moves too, and one Undo reverts both", async () => {
	const { event } = await start(fixture());
	await event("filter-arrange", { order: ["label:3", "workflow-state"], grouped: ["label:3", "workflow-state"] });
	// Only tasks' groups show; drag #1 from No Priority › Inbox into High › Working on.
	await event("reorder", { table: "tasks", rowId: "1", section: "l3=High/working", before: null });
	const row = () => rows().find((r) => r.id === "1");
	expect(row().group).toBe("l3=High/working");
	// The group's header says High and Working on: the row doesn't repeat them.
	expect(row().cells.name.tags).toEqual([]);
	expect(table().sections.map((s: any) => s.id)).toEqual(["l3=High", "l3=__none"]);
	await event("undo", undoPayload(), "toast");
	expect(row().group).toBe("l3=__none/inbox");
	expect(row().cells.name.tags).toEqual([]);
	// Grouped by Priority alone, each row says its state, as a pill before its labels.
	await event("filter-arrange", { order: ["label:3", "workflow-state"], grouped: ["label:3"] });
	expect(row().cells.name.tags).toEqual([{ text: "Inbox", icon: STATE_ICONS.inbox }]);
	await event("filter-arrange", { order: ["workflow-state", "label:3"], grouped: ["workflow-state"] });
	await event("reorder", { table: "tasks", rowId: "1", section: "inbox", before: null });
	expect(row().cells.name.tags).toEqual([]);
});

test("the drawer's Related field only adds relations; a section's row removes one, with Undo", async () => {
	const { event, saved } = await start(fixture());
	const related = () => paneNode("2", "task-related").fields.find((f: any) => f.id === "related");
	const section = (rowId: string, id: string) => rows().find((r) => r.id === rowId).pane.find((n: any) => n.id === id);
	// Only its Add button, a filled one of its own: no pills, whatever the task is related to.
	expect(related()).toMatchObject({ addOnly: true, value: [], label: "", add: { label: "Add relationship", primary: true } });
	expect(related().open).toBeUndefined();
	expect(related().keys.find((k: any) => k.key === "parent").unavailable["#2 Reply to Anna"]).toBe("This task");
	// Each pick arrives on its own and adds to what's there.
	await event("field", { form: "task-related", field: "related", value: [{ key: "parent", value: "#1 Write spec" }], rowId: "2" });
	await event("field", { form: "task-related", field: "related", value: [{ key: "relatedTo", value: "#3 Fix login bug" }], rowId: "2" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 2)!.relations).toEqual([{ task: 1, type: "parent" }, { task: 3, type: "relatedTo" }]);
	expect(related().value).toEqual([]);
	// Add relationship sits just above the first relation section.
	const pane = rows().find((r) => r.id === "2").pane;
	expect(pane.findIndex((n: any) => n.id === "task-related")).toBe(pane.findIndex((n: any) => String(n.id).startsWith("rel-")) - 1);
	// Every relation section starts open, the one just added to too.
	expect(section("2", "rel-relatedTo").open).toBe(true);
	expect(section("2", "rel-parent").open).toBe(true);
	// One it already has changes nothing, and says so.
	const writes = saved.length;
	expect(await event("field", { form: "task-related", field: "related", value: [{ key: "parent", value: "#1 Write spec" }], rowId: "2" })).toMatchObject({ handled: true, unchanged: true });
	expect(saved.length).toBe(writes);
	// A second parent is refused, naming the one it has: nothing replaces a relation.
	const second = await event("field", { form: "task-related", field: "related", value: [{ key: "parent", value: "#3 Fix login bug" }], rowId: "2" });
	expect(second.error).toBe("#2 Reply to Anna already has its Parent, #1 Write spec: a task has one. Remove that relation first, then add this one.");
	expect(saved.length).toBe(writes);
	// From the other side too: #2 can't become a child of #3 while it is #1's.
	expect((await event("field", { form: "task-related", field: "related", value: [{ key: "~parent", value: "#2 Reply to Anna" }], rowId: "3" })).error).toContain("#2 Reply to Anna already has its Parent, #1 Write spec");
	await event("field", { form: "task-related", field: "related", value: [{ key: "parent", value: "#1 Write spec" }], rowId: "2" });
	expect(section("2", "rel-parent").open).toBe(true);
	// #1 lists #2 under Children; removed from there, the relation #2 holds goes.
	expect(section("1", "rel-children").children[0].items.map((i: any) => i.id)).toEqual(["rel:2@~parent"]);
	await event("unrelate", { list: "rel-children", item: "rel:2@~parent", rowId: "1" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 2)!.relations).toEqual([{ task: 3, type: "relatedTo" }]);
	expect(section("1", "rel-children")).toMatchObject({ description: "None yet", children: [] });
	expect(toasts().at(-1)).toMatchObject({ text: "Removed #2 from the relations of #1", action: { id: "undo" } });
	await event("undo", undoPayload(), "toast");
	expect(saved.at(-1)!.tasks.find((t) => t.id === 2)!.relations).toEqual([{ task: 1, type: "parent" }, { task: 3, type: "relatedTo" }]);
	// A relation that's gone says so.
	await event("unrelate", { list: "rel-blocks", item: "rel:3@blocks", rowId: "1" });
	expect(toasts().at(-1)).toMatchObject({ text: "That relation no longer exists.", tone: "error" });
	// R goes to the Related field in the drawer.
	expect(table().actions.find((a: any) => a.id === "relate").focus).toBe("related");
});

test("the drawer has a section per relation, summarized while closed, and following a row selects that task", async () => {
	const d = family();
	d.tasks.find((t) => t.id === 3)!.relations.push({ task: 2, type: "blocks" });
	d.tasks.find((t) => t.id === 3)!.labels[3] = "High";
	const { event } = await start(d);
	const cards = (rowId: string) => rows().find((r) => r.id === rowId).pane.filter((n: any) => String(n.id).startsWith("rel-"));
	const [children] = cards("1");
	// Open to start with, with a mark per task and a line of words; its button adds to it.
	expect(children).toMatchObject({ id: "rel-children", title: "Children", description: "0 of 2 settled", collapsible: true, segments: [{}, { hollow: true }] });
	expect(children.open).toBe(true);
	expect(children.descriptionTone).toBeUndefined();
	expect(children.actions).toEqual([{ id: "add-related", label: "Add to Children…", icon: "plus", primary: true, focus: "related", focusKey: "~parent" }]);
	const kids = children.children[0];
	expect(kids).toMatchObject({ type: "list", open: { id: "open-task" } });
	expect(kids.inset).toBeUndefined();
	// Grouped as the bar is: the one being worked on, then the one not started.
	expect(kids.items.map((i: any) => i.id)).toEqual(["rel:3@~parent", "rel:2@~parent"]);
	expect(kids.items[0]).toMatchObject({ title: "Fix login bug", prefix: { text: "#3" }, tags: [{ text: "Working on" }, { text: "High" }], railDot: {}, actions: [{ id: "unrelate", label: "Remove relation", icon: "unlink", key: "x" }] });
	expect(kids.items[1].railDot).toEqual({ hollow: true });
	expect(kids.items[0].icon).toBeUndefined();
	expect(cards("3").map((c: any) => [c.title, c.description])).toEqual([["Parent", "#1 Write spec"], ["Children", "None yet"], ["Needed for", "#2 Reply to Anna · waiting only on this"]]);
	// A task has one parent and nothing replaces it: its section offers no Add.
	expect(cards("3")[0].actions).toBeUndefined();
	expect(cards("2").map((c: any) => [c.title, c.description])).toEqual([["Parent", "#1 Write spec"], ["Children", "None yet"], ["Needs", "#3 Fix login bug"]]);
	// Clicking a row goes to that task.
	await event("open-task", { list: "rel-parent", item: "rel:1@parent", rowId: "2" });
	expect(host!.messages.filter((m: any) => m.type === "navigate").at(-1)).toMatchObject({ screen: "tasks", select: "1" });
	// A section's Add button, where the Related field can't take it, opens the Relate dialog.
	await event("add-related", { rowId: "3" });
	expect(tree("screen:tasks").dialog).toMatchObject({ id: "relate" });
	await event("dialog-close");
	// Hidden by the search: it joins the list in a section of its own, its drawer open.
	const peeked = () => tree("screen:tasks").children[0].rows.filter((r: any) => r.group === "peek").map((r: any) => r.id);
	const sections = () => tree("screen:tasks").children[0].sections.map((s: any) => s.label);
	await event("search", { query: "login" });
	await event("open-task", { list: "rel-blocks", item: "rel:2@blocks", rowId: "3" });
	expect(host!.messages.filter((m: any) => m.type === "navigate").at(-1)).toMatchObject({ screen: "tasks", select: "2" });
	expect(peeked()).toEqual(["2"]);
	expect(sections().at(-1)).toBe("Hidden in this view");
	// The row left behind reports late; the section goes once the person was on the task and left it.
	for (const [id, left] of [["3", ["2"]], ["2", ["2"]], ["3", []]] as const) {
		pick(id);
		await Bun.sleep(5);
		expect(peeked()).toEqual([...left]);
	}
	expect(sections()).not.toContain("Hidden in this view");
	// A changed search or filter drops it too, but not one on the way there (the host clears the search).
	await event("open-task", { list: "rel-blocks", item: "rel:2@blocks", rowId: "3" });
	await event("search", { query: "logi" });
	expect(peeked()).toEqual(["2"]);
	pick("2");
	await event("search", { query: "log" });
	expect(peeked()).toEqual([]);
});

test("Parent and Needs show they're built in and offer no Delete", async () => {
	await start(fixture());
	const relRows = tree("screen:labels").children[1].children[0].rows;
	const parent = relRows.find((r: any) => r.id === "rparent");
	expect(parent.actions).toEqual(["edit-relation-type"]);
	expect(parent.cells.name.sub).toBe("Makes subtasks · Shown as Parent");
	expect(relRows.find((r: any) => r.id === "rrelatedTo").actions).toEqual(["edit-relation-type", "delete-relation-type"]);
});

test("a new task can start in any state and with relations", async () => {
	const { saved, event } = await start(fixture());
	await event("new-task");
	const field = (id: string) => tree("screen:tasks").dialog.children[0].fields.find((f: any) => f.id === id);
	expect(field("state").options.map((o: any) => o.value)).toEqual(["inbox", "todo", "working", "snoozed", "watching", "settled"]);
	// Each relation type and its inverse, as this task relates; one parent, several of the rest.
	expect(field("related").keys.slice(0, 2).map((k: any) => [k.key, k.label, !!k.multiple])).toEqual([["parent", "Child of", false], ["~parent", "Parent of", true]]);
	expect(field("related").keys[0].values).toContain("#2 Reply to Anna");
	await event("field", { form: "task-draft", field: "name", value: "Plan launch" });
	await event("field", { form: "task-draft", field: "state", value: "working" });
	await event("field", { form: "task-draft", field: "related", value: [{ key: "parent", value: "#1 Write spec" }, { key: "~parent", value: "#2 Reply to Anna" }, { key: "~parent", value: "#3 Fix login bug" }] });
	expect(field("related").value).toHaveLength(3);
	await event("save", { dialog: "task" });
	const d = saved.at(-1)!;
	const task = d.tasks.find((t) => t.name === "Plan launch")!;
	expect(task.state).toBe("working");
	expect(task.relations).toEqual([{ task: 1, type: "parent" }]);
	expect(d.tasks.filter((t) => t.relations.some((r) => r.type === "parent" && r.task === task.id)).map((t) => t.id).sort()).toEqual([2, 3]);
	// Snoozed asks when, on the new task.
	await event("new-task");
	await event("field", { form: "task-draft", field: "name", value: "Later" });
	await event("field", { form: "task-draft", field: "state", value: "snoozed" });
	await event("save", { dialog: "task" });
	expect(tree("screen:tasks").dialog).toMatchObject({ id: "snooze" });
});

test("a label's groups show its values as pills; the drawer ends with buttons", async () => {
	const d = fixture();
	d.tasks[0]!.labels[3] = "High";
	const { event } = await start(d);
	expect(table().paneButtons).toBe(true);
	await event("filter-arrange", { order: ["label:3", "workflow-state"], grouped: ["label:3"] });
	const high = table().sections.find((s: any) => s.id === "l3=High");
	expect(high.pill).toEqual({ color: "orange", shade: 1 });
	expect(table().sections.find((s: any) => s.id === "l3=__none").pill).toBeUndefined();
});

test("without Workflow grouping every row says its state; an archived one says Archived instead of a mark", async () => {
	const { event } = await start(fixture());
	await event("filter", { filter: "workflow-state", values: [] });
	await event("filter-arrange", { order: ["workflow-state"], grouped: [] });
	const row = (id: string) => rows().find((r) => r.id === id);
	expect(row("1").cells.name.tags[0]).toEqual({ text: "Inbox", icon: STATE_ICONS.inbox });
	await event("archive", { rowId: "1" });
	expect(row("1").cells.name.tags[0]).toEqual({ text: "Archived", icon: "archive" });
	expect(row("1").cells.name.marks).toBeUndefined();
});

test("a drag into Today sets the due date; into Later it's refused with a hint", async () => {
	const { event } = await start(fixture());
	await event("filter-arrange", { order: ["due", "workflow-state"], grouped: ["due"] });
	await event("reorder", { table: "tasks", rowId: "2", section: "d=today", before: null });
	expect(rows().find((r) => r.id === "2").group).toBe("d=today");
	await event("reorder", { table: "tasks", rowId: "2", section: "d=later", before: null });
	expect(toasts().at(-1)).toMatchObject({ text: "Set its due date in the details to move it there.", tone: "error" });
	expect(rows().find((r) => r.id === "2").group).toBe("d=today");
});

test("a drag onto Archived archives; out of it into a state unarchives and moves", async () => {
	const { event } = await start(fixture());
	await event("filter", { filter: "workflow-state", values: [] });
	await event("reorder", { table: "tasks", rowId: "3", section: "archived", before: null });
	expect(rows().find((r) => r.id === "3").group).toBe("archived");
	expect(toasts().at(-1)).toMatchObject({ text: "Archived #3" });
	await event("reorder", { table: "tasks", rowId: "3", section: "settled", before: null });
	expect(rows().find((r) => r.id === "3").group).toBe("settled");
});

test("without grouping the list is flat and a filter that would nest past ten levels says so", async () => {
	const d = fixture();
	for (let i = 0; i < 8; i++) d.labels.push({ id: 10 + i, name: `L${i}`, type: "bool", color: "blue", values: [], freeform: false });
	const { event } = await start(d);
	await event("filter-arrange", { order: ["workflow-state"], grouped: [] });
	expect(table().sections).toBeUndefined();
	expect(rows().every((r) => r.group === undefined)).toBe(true);
	const ids = tree("screen:tasks").filters.map((f: any) => f.id);
	// Status (2) and eight one-level filters fill the ten levels; the rest can't group.
	await event("filter-arrange", { order: ids, grouped: ids.slice(0, 9) });
	expect(tree("screen:tasks").filters.filter((f: any) => f.groupDisabled).map((f: any) => f.groupDisabled)).toEqual(Array(ids.length - 9).fill("Grouping goes 10 levels deep at most"));
	// The toolbar refuses more, and so does OnTrack: a view asking for it (an agent's) is refused and keeps the one it had.
	expect(await event("filter-arrange", { order: ids, grouped: ids })).toMatchObject({ handled: false });
	expect(host!.refusals.at(-1)).toMatchObject({ instance: PERSON, reason: "the plugin refused this view" });
	expect(tree("screen:tasks").filters.filter((f: any) => f.group).map((f: any) => f.id)).toEqual(ids.slice(0, 9));
	await host!.open("screen:tasks", "agent:a", { arrange: { order: ids, grouped: ids } });
	expect(host!.refusals.at(-1)).toMatchObject({ instance: "agent:a" });
	expect(tree("screen:tasks", "agent:a").filters.filter((f: any) => f.group).map((f: any) => f.id)).toEqual(["workflow-state"]);
});

/** #1 is the parent of #2 and #3; #3 is being worked on. */
function family() {
	const d = fixture();
	d.tasks.find((t) => t.id === 2)!.relations.push({ task: 1, type: "parent" });
	d.tasks.find((t) => t.id === 3)!.relations.push({ task: 1, type: "parent" });
	d.tasks.find((t) => t.id === 3)!.state = "working";
	d.order.inbox = d.order.inbox.filter((x) => x !== 3);
	d.order.working = [3];
	return d;
}
/** Each row as [id, group, context, child ids], nested rows included. */
const shape = (list: any[]): any[] => list.map((r) => [r.id, r.group ?? null, r.context ?? null, r.children ? shape(r.children) : []]);

test("Subtasks is a choice after the filters, part of each viewer's view; off, every task is a row of its own", async () => {
	const { saved, event } = await start(family());
	const control = tree("screen:tasks").controls[0];
	expect(control).toMatchObject({ type: "choice", id: "subtasks", label: "Subtasks", value: "off" });
	expect(control.options.map((o: any) => [o.value, o.section ?? null])).toEqual([["off", null], ["own", "Subtask hierarchy"], ["parent", "Subtask hierarchy"]]);
	expect(declared()).toMatchObject({ controls: { subtasks: "off" }, options: { controls: { subtasks: ["off", "own", "parent"] } } });
	expect(rows().map((r) => r.id).sort()).toEqual(["1", "2", "3"]);
	const writes = saved.length;
	// The SDK applies it: Toolbelt saves the person's view, OnTrack's data file keeps where views start.
	await event("field", { form: "subtasks", field: "subtasks", value: "own" });
	expect(host!.messages.filter((m: any) => m.type === "view").at(-1)).toMatchObject({ instance: PERSON, view: { controls: { subtasks: "own" } } });
	expect(saved.length).toBe(writes);
	expect(tree("screen:tasks").controls[0].value).toBe("own");
	expect(table().reorderOnto).toBe("Make it a subtask");
	// An agent's instance keeps its own choice, and a value the control doesn't offer is refused.
	await host!.open("screen:tasks", "agent:a", { controls: { subtasks: "parent" } });
	expect(tree("screen:tasks", "agent:a").controls[0].value).toBe("parent");
	expect(tree("screen:tasks").controls[0].value).toBe("own");
	const r = await send("screen:tasks", "field", { form: "subtasks", field: "subtasks", value: "sideways" }, "agent:a");
	expect(r).toMatchObject({ handled: false });
	expect(tree("screen:tasks", "agent:a").controls[0].value).toBe("parent");
});

test("staying in their own group, a parent elsewhere shows dimmed above its subtasks", async () => {
	const d = family();
	d.subtasks = "own";
	await start(d);
	expect(shape(rows())).toEqual([
		["1", "inbox", null, [["2", null, null, []]]],
		["c1@working", "working", "1", [["3", null, null, []]]],
	]);
	// The parent says how far along its subtasks are.
	expect(rows()[0].cells.name.tags.at(-1)).toMatchObject({ text: "0/2" });
	// The context row acts as the task itself: the table lets it be selected, and it carries the
	// task's actions and drawer (its events come back naming #1).
	expect(table().contextSelect).toBe(true);
	expect(rows()[1].actions).toEqual(rows()[0].actions.filter((a: string) => a !== "indent"));
	expect(rows()[1].pane).toEqual(rows()[0].pane);
	// The context row says the parent's state as a pill, like a subtask following its parent.
	expect(rows()[1].cells.name.tags.map((t: any) => t.text)).toEqual(["Inbox", "0/2"]);
	expect(rows()[1].cells.name.sub).toBeUndefined();
});

test("a drop before a parent's context row lands where that row shows, not at the end", async () => {
	const d = family();
	d.subtasks = "own";
	addTask(d, { name: "Plan the week", due: "", desc: "", labels: {} }, START);
	d.tasks.find((t) => t.id === 4)!.state = "working";
	d.order = { inbox: [2, 1], todo: [], working: [3, 4] };
	const { saved, event } = await start(d);
	expect(shape(rows()).map((r) => r[0])).toEqual(["1", "c1@working", "4"]);
	// Working on shows #1 (in the Inbox) as context above its subtask #3: dropping #4 before that row.
	await event("reorder", { table: "tasks", rowId: "4", section: "working", before: "c1@working" });
	expect(saved.at(-1)!.order.working).toEqual([4, 3]);
	expect(shape(rows()).map((r) => r[0])).toEqual(["1", "4", "c1@working"]);
});

test("following their parent, the family sits with it and subtasks say their own state", async () => {
	const d = family();
	d.subtasks = "parent";
	await start(d);
	expect(shape(rows())).toEqual([["1", "inbox", null, [["2", null, null, []], ["3", null, null, []]]]]);
	expect(rows()[0].children[1].cells.name.tags[0]).toMatchObject({ text: "Working on" });
	// #2 is in the Inbox like its group: nothing to say.
	expect(rows()[0].children[0].cells.name.tags).toEqual([]);
});

test("⌥→ goes under the task above, ⌥← moves out, a drop onto a task nests it, each with Undo", async () => {
	const d = fixture();
	d.subtasks = "own";
	await start(d);
	const { event } = { event: (n: string, p?: unknown, s = "screen:tasks") => send(s, n, p) };
	// Inbox: #3, #2, #1. #2 goes under #3.
	const two = () => rows().flatMap((r) => [r, ...(r.children ?? [])]).find((r: any) => r.id === "2");
	expect(two().targets.indent).toEqual([{ id: "3", label: "Under #3 Fix login bug", icon: "indent-increase" }]);
	await event("indent", { rowId: "2", target: "3" });
	expect(shape(rows())).toEqual([["3", "inbox", null, [["2", null, null, []]]], ["1", "inbox", null, []]]);
	expect(two().actions).toContain("outdent");
	await event("outdent", { rowId: "2" });
	expect(rows().map((r) => r.id)).toEqual(["3", "2", "1"]);
	await event("reorder", { table: "tasks", rowId: "1", section: "inbox", before: null, onto: "2" });
	expect(shape(rows())).toEqual([["3", "inbox", null, []], ["2", "inbox", null, [["1", null, null, []]]]]);
	await event("undo", undoPayload(), "toast");
	expect(rows().map((r) => r.id)).toEqual(["3", "2", "1"]);
	// No cycles.
	await event("indent", { rowId: "2", target: "3" });
	await event("reorder", { table: "tasks", rowId: "3", section: "inbox", before: null, onto: "2" });
	expect(toasts().at(-1)).toMatchObject({ text: "That would make a task its own ancestor.", tone: "error" });
});

test("a task left untouched turns amber, stalls, and writing its next step brings it back", async () => {
	const { saved, event } = await start(fixture());
	const day = (n: number, hour = 12) => new Date(2026, 10, 14 + n, hour, 0).getTime();
	const row = () => rows().find((r) => r.id === "2");
	const card = () => row().pane.find((n: any) => n.id === "stall");
	await event("work", { rowId: "2" });
	expect(row().actions).toContain("stall");
	// Working on says since when on its second line; Idle counts from there, plain at first.
	expect(row().cells.name.sub).toMatch(/^Working since today, 12:00\sPM/);
	clock = day(1);
	await event("search", { query: "" });
	expect(row().cells.idle).toEqual({ text: "1 day" });
	// Day 2: still Working on, Idle turns amber; the drawer says when it stalls.
	clock = day(2);
	await event("search", { query: "" });
	expect(row().cells.idle).toMatchObject({ text: "2 days", tone: "warning", icon: STATE_ICONS.stalled });
	expect(card()).toMatchObject({ type: "card", title: "Stalls soon", children: [{ type: "details", items: [{ label: "Untouched", value: "2 days", tone: "warning" }, { label: "Stalls" }] }, { type: "text" }] });
	// Three days after it was started, it stalls, unread.
	clock = day(3);
	await event("search", { query: "" });
	// The badge comes before the new tree.
	await until(() => row().unread === true);
	expect(bySection().stalled).toEqual(["Reply to Anna"]);
	expect(row()).toMatchObject({ unread: true, cells: { name: { sub: "Stalled · untouched 3 days" } } });
	expect(row().actions.slice(0, 6)).toEqual(["resume", "unstall", "inbox", "snooze", "watch", "settle"]);
	expect(card()).toMatchObject({ title: "Stalled", children: [{ type: "details" }, { type: "text", text: "Write the next step (↵) to get back to it." }] });
	expect(card().children[0].items.map((i: any) => [i.label, i.value])).toEqual([["Untouched", "3 days"], ["Since", expect.any(String)], ["Times stalled", "First time"], ["Next reminder", expect.any(String)]]);
	// The card says it; no "New" line repeats it.
	expect(row().pane.some((n: any) => n.type === "text" && n.text?.startsWith("New"))).toBe(false);
	expect(lastBadge()).toEqual({ type: "badge", value: 1 });
	// Its line's main button is the next step, written on the Tasks screen.
	expect(line("2")).toMatchObject({ reason: "Stalled · untouched 3 days", urgency: "later", actions: [{ id: "resume", label: "Write the next step", leaves: true }, { id: "settle", label: "Settle" }, { id: "snooze:tomorrow", label: "Until tomorrow" }] });
	expect((await host!.line("2", "resume")).navigations).toEqual([{ screen: "tasks", select: "2" }]);
	expect(tree("screen:tasks").dialog).toMatchObject({ id: "updates", title: "Next step · #2 Reply to Anna" });
	await event("dialog-close", { dialog: "updates" });
	// Dragging it back to Working on asks for the next step; saving it moves the task back.
	await event("reorder", { table: "tasks", rowId: "2", section: "working", before: null });
	expect(tree("screen:tasks").dialog).toMatchObject({ id: "updates", title: "Next step · #2 Reply to Anna" });
	expect(bySection().stalled).toEqual(["Reply to Anna"]);
	clock = day(3, 13);
	await event("field", { form: "update-new", field: "text-1", value: "Next: find her last email" });
	await event("save", { dialog: "updates" });
	expect(tree("screen:tasks").dialog).toBeUndefined();
	expect(bySection().working).toEqual(["Reply to Anna"]);
	expect(toasts().at(-1)).toMatchObject({ text: "#2 is back in Working on" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 2)).toMatchObject({ state: "working", stalls: 1, updates: [{ text: "Next: find her last email" }] });
	// ⇧P stalls it by hand (read); an update with its text is the next step.
	await event("stall", { rowId: "2" });
	expect(row().unread).toBeUndefined();
	expect(row().cells.name.sub).toMatch(/^Stalled since today, 1:00\sPM · stalled 2×$/);
	expect(row().cells.idle).toMatchObject({ text: "under an hour", tone: "warning", icon: STATE_ICONS.stalled });
	clock = day(3, 14);
	await event("add-update", { rowId: "2", text: "Next: reply", input: "Next: reply" });
	expect(bySection().working).toEqual(["Reply to Anna"]);
});

test("Settings' Stalling section changes when tasks stall, in minutes; amber always comes first; off hides Stalled", async () => {
	const { saved, event } = await start(fixture());
	const form = () => tree("screen:labels").children.find((c: any) => c.id === "stall");
	const field = (id: string) => form().fields.find((f: any) => f.id === id);
	// A form of its own (Toolbelt draws it as a card), not one boxed inside another card.
	expect(form()).toMatchObject({ type: "form", title: "Stalling" });
	expect(form().fields.map((f: any) => [f.id, f.type, f.value])).toEqual([["on", "switch", true], ["after", "duration", 4320], ["warnAfter", "duration", 2880], ["remindEvery", "duration", 1440], ["weekends", "switch", true]]);
	expect(field("warnAfter")).toMatchObject({ min: 1, max: 4319 });
	expect(field("remindEvery")).toMatchObject({ none: "Never", presets: expect.arrayContaining([{ value: null }]) });
	await event("field", { form: "stall", field: "after", value: 90 }, "screen:labels");
	expect(toasts().at(-1)).toMatchObject({ text: expect.stringContaining("Rows turn amber before tasks stall") });
	await event("field", { form: "stall", field: "warnAfter", value: 30 }, "screen:labels");
	await event("field", { form: "stall", field: "after", value: 90 }, "screen:labels");
	expect(saved.at(-1)!.stall).toMatchObject({ after: 90, warnAfter: 30 });
	expect(field("warnAfter").max).toBe(89);
	expect(field("warnAfter").presets.map((p: any) => p.value)).toEqual([30, 60]);
	await event("field", { form: "stall", field: "remindEvery", value: null }, "screen:labels");
	expect(saved.at(-1)!.stall.remindEvery).toBeNull();
	await event("field", { form: "stall", field: "on", value: false }, "screen:labels");
	expect(form().fields.map((f: any) => f.id)).toEqual(["on"]);
	await event("work", { rowId: "2" });
	expect(rows().find((r) => r.id === "2").actions).not.toContain("stall");
	expect(table().sections[1].sections.map((s: any) => s.id)).toEqual(["todo", "working", "snoozed", "watching"]);
});

test("the Workflow menu follows the list: Progressing's states under their heading", async () => {
	await start(fixture());
	const status = tree("screen:tasks").filters[0];
	expect(status.options.map((o: any) => [o.value, o.section])).toEqual([["inbox", undefined], ["todo", "Progressing"], ["working", "Progressing"], ["snoozed", "Progressing"], ["watching", "Progressing"], ["stalled", "Progressing"], ["settled", undefined], ["archived", undefined]]);
});

// ── agents (protocol 3) ─────────────────────────────────────────────────

const AGENT = "agent:s1:screen:tasks";
/** An agent's event in its acting instance of a screen. */
const agent = (name: string, payload?: unknown, surface = "screen:tasks", instance = AGENT) => send(surface, name, payload, instance);

test("every action and form a screen uses is declared, each with an honest effect", async () => {
	const { event } = await start(family());
	const declarations = host!.declarations;
	expect(declarations.actions).toMatchObject({
		"new-task": { effect: "view" },
		snooze: { effect: "view" },
		watch: { effect: "view" },
		relate: { effect: "view" },
		save: { effect: "write" },
		settle: { effect: "write", preview: true },
		delete: { effect: "view", opens: "delete" },
		"delete-task": { effect: "destructive", preview: true },
		"delete-label": { effect: "destructive" },
	});
	// Settle is one-way: Reopen is the way back.
	expect(declarations.actions.unsettle).toBeUndefined();
	expect(declarations.forms).toMatchObject({ task: { effect: "write" }, "task-draft": { effect: "view" }, snooze: { effect: "view" }, stall: { effect: "write" } });
	// Every Snooze menu time there can be.
	expect(Object.keys(declarations.actions).filter((id) => id.startsWith("snooze:"))).toEqual(["snooze:3h", "snooze:evening", "snooze:tomorrow", "snooze:monday"]);
	// Every dialog, on both screens, with subtasks shown: the host accepts each tree (afterEach checks `rejected`).
	await event("field", { form: "subtasks", field: "subtasks", value: "own" });
	for (const [name, payload] of [
		["new-task"],
		["edit", { rowId: "2" }],
		["relate", { rowId: "2" }],
		["snooze", { rowId: "2" }],
		["watch", { rowId: "2" }],
		["write-update", { rowId: "2" }],
		["delete", { rowId: "2" }],
	] as [string, unknown?][]) {
		await event(name, payload);
		expect(tree("screen:tasks").dialog).toBeDefined();
		await event("dialog-close", { dialog: tree("screen:tasks").dialog.id });
	}
	await event("add-update", { rowId: "2", text: "First" });
	await event("edit-update", { timeline: "updates", entryId: "1", rowId: "2" });
	expect(tree("screen:tasks").dialog.children.some((c: any) => c.id === "update-edit")).toBe(true);
	await event("dialog-close", { dialog: "updates" });
	await event("settle", { rowId: "2" });
	for (const [name, payload] of [["new-label"], ["edit-label", { rowId: "l3" }], ["new-relation-type"], ["edit-relation-type", { rowId: "rblocks" }]] as [string, unknown?][]) {
		await event(name, payload, "screen:labels");
		expect(tree("screen:labels").dialog).toBeDefined();
		await event("dialog-close", { dialog: tree("screen:labels").dialog.id }, "screen:labels");
	}
	expect(host!.rejected).toEqual([]);
});

test("an agent creates a task through the New task dialog in its own instance, and gets its id back", async () => {
	const { saved, event } = await start(fixture());
	await host!.open("screen:tasks", AGENT);
	// The person has a draft of their own open; the agent's never touches it.
	await event("new-task");
	await event("field", { form: "task-draft", field: "name", value: "The person's draft" });
	expect(await agent("new-task")).toMatchObject({ handled: true });
	expect(tree("screen:tasks", AGENT).dialog).toMatchObject({ id: "task", title: "New task" });
	await agent("field", { form: "task-draft", field: "name", value: "Book the venue" });
	await agent("field", { form: "task-draft", field: "labels", value: [{ key: "3", value: "High" }] });
	await agent("field", { form: "task-draft", field: "state", value: "working" });
	expect(tree("screen:tasks").dialog.children[0].fields[0].value).toBe("The person's draft");
	const writes = saved.length;
	const r = await agent("save", { dialog: "task" });
	expect(r).toMatchObject({ handled: true, data: { task: 4 } });
	expect(r.error).toBeUndefined();
	// Its navigation is the agent's, tagged with its event; the person's draft is still open.
	expect(r.navigations).toEqual([{ screen: "tasks", select: "4" }]);
	expect(tree("screen:tasks", AGENT).dialog).toBeUndefined();
	expect(tree("screen:tasks").dialog.children[0].fields[0].value).toBe("The person's draft");
	expect(saved.length).toBe(writes + 1);
	expect(saved.at(-1)!.tasks.find((t) => t.id === 4)).toMatchObject({ name: "Book the venue", labels: { 3: "High" }, state: "working" });
	// A draft that can't be saved says why: in the agent's dialog and in the result, never as a toast to the person.
	await agent("new-task");
	const bad = await agent("save", { dialog: "task" });
	expect(bad.error).toBe("A task needs a name.");
	expect(bad.toasts).toEqual([]);
	expect(tree("screen:tasks", AGENT).dialog.children[0]).toMatchObject({ type: "text", tone: "danger", text: "A task needs a name." });
	// The agent's instance closing drops its dialog.
	await host!.closeInstance("screen:tasks", AGENT);
	await host!.open("screen:tasks", AGENT);
	expect(tree("screen:tasks", AGENT).dialog).toBeUndefined();
});

test("an agent relates, snoozes and watches tasks through their dialogs", async () => {
	const { saved } = await start(fixture());
	await host!.open("screen:tasks", AGENT);
	await agent("relate", { rowId: "1" });
	await agent("field", { form: "relate", field: "type", value: "blocks" });
	await agent("field", { form: "relate", field: "to", value: "3" });
	expect(await agent("save", { dialog: "relate" })).toMatchObject({ handled: true });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)!.relations).toEqual([{ task: 3, type: "blocks" }]);
	await agent("snooze", { rowId: "2" });
	expect(tree("screen:tasks", AGENT).dialog).toMatchObject({ id: "snooze" });
	expect(tree("screen:tasks").dialog).toBeUndefined();
	await agent("field", { form: "snooze", field: "until", value: "2026-11-16" });
	const snoozed = await agent("save", { dialog: "snooze" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 2)).toMatchObject({ state: "snoozed", snoozedUntil: new Date(2026, 10, 16, 9, 0).getTime() });
	// Its Undo toast is in the result (Toolbelt also shows it to the person, whose Undo it stays).
	expect(snoozed.toasts[0]).toMatchObject({ action: { id: "undo" } });
	await agent("watch", { rowId: "3" });
	await agent("field", { form: "watch", field: "on", value: "Anna" });
	await agent("field", { form: "watch", field: "repeat", value: "none" });
	await agent("save", { dialog: "watch" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 3)).toMatchObject({ state: "watching", watch: { on: "Anna" } });
	// A field for a dialog the instance doesn't have open does nothing, and says so.
	expect(await agent("field", { form: "snooze", field: "until", value: "2026-11-20" })).toMatchObject({ handled: false });
	expect(await agent("save", { dialog: "snooze" })).toMatchObject({ handled: false });
});

test("S settles a task; S on a settled task does nothing, and Reopen (P) brings it back", async () => {
	const { saved, event } = await start(fixture());
	const keyed = (id: string) => table().actions.find((a: any) => a.id === id);
	expect(keyed("settle").key).toBe("s");
	expect(keyed("unsettle")).toBeUndefined();
	await event("settle", { rowId: "1" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)!.state).toBe("settled");
	// A settled task offers no action on S: the key does nothing there.
	const settled = rows().find((r) => r.id === "1").actions as string[];
	expect(settled.filter((id) => keyed(id)?.key === "s")).toEqual([]);
	expect(settled).toContain("reopen");
	expect(keyed("reopen").key).toBe("p");
	// Settle sent anyway (a stale tree) is refused, and nothing changes.
	const writes = saved.length;
	expect(await event("settle", { rowId: "1" })).toMatchObject({ error: "Already settled." });
	expect(saved.length).toBe(writes);
	await event("reopen", { rowId: "1" });
	expect(bySection().inbox).toContain("Write spec");
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)).toMatchObject({ state: "inbox", unread: true, unreadReason: "Reopened from Settled" });
	expect(toasts().at(-1)).toMatchObject({ text: "#1 back in the Inbox", action: { id: "undo" } });
});

test("an agent opening or selecting a task doesn't mark it read", async () => {
	const d = fixture();
	d.tasks.forEach((t) => (t.unread = true));
	const { saved } = await start(d);
	await host!.open("screen:tasks", AGENT);
	pick("1", AGENT);
	await Bun.sleep(READ_MS * 3);
	expect(rows().find((r) => r.id === "1")).toMatchObject({ unread: true });
	// Its edit and update dialogs don't read it either.
	await agent("edit", { rowId: "1" });
	await agent("dialog-close", { dialog: "task" });
	await Bun.sleep(READ_MS * 2);
	expect(saved.at(-1)?.tasks.find((t) => t.id === 1)?.unread ?? true).toBe(true);
	// The person's selection does.
	pick("1");
	await Bun.sleep(READ_MS * 3);
	expect(rows().find((r) => r.id === "1").unread).toBeUndefined();
});

test("following a relation finds the task in the view of whoever followed it", async () => {
	const d = family();
	d.tasks.find((t) => t.id === 3)!.relations.push({ task: 2, type: "blocks" });
	const { event } = await start(d);
	// The agent's view hides #2; the person's shows it.
	await host!.open("screen:tasks", AGENT, { search: "login" });
	const hidden = await agent("open-task", { list: "rel-blocks", item: "rel:2", rowId: "3" });
	expect(hidden).toMatchObject({ error: "#2 is hidden by the search or filters.", toasts: [], navigations: [] });
	const shown = await agent("open-task", { list: "rel-parent", item: "rel:1", rowId: "3" }, "screen:tasks", "agent:s2:screen:tasks");
	expect(shown.navigations).toEqual([{ screen: "tasks", select: "1" }]);
	const r = await event("open-task", { list: "rel-blocks", item: "rel:2", rowId: "3" });
	expect(r.navigations).toEqual([{ screen: "tasks", select: "2" }]);
});

test("a view saved while the Workflow filter was `status` keeps grouping by it", async () => {
	const { event } = await start(fixture());
	// Toolbelt reopens the person's screen with the view it saved for 0.15.0; the SDK drops `status`, which isn't declared.
	await host!.closeInstance("screen:tasks");
	await host!.open("screen:tasks", PERSON, { filters: { due: ["overdue"] }, arrange: { order: ["status", "label:3", "due", "label:1", "label:2", "label:4"], grouped: ["status", "label:3"] } });
	expect(tree("screen:tasks").filters.map((f: any) => [f.id, f.group])).toEqual([
		["workflow-state", true],
		["label:3", true],
		["due", false],
		["label:1", false],
		["label:2", false],
		["label:4", false],
	]);
	await event("filter", { filter: "due", values: [] });
	expect(rows()[0].group).toBe("inbox/l3=__none");
});

test("an agent edits a label's values as texts: kept values keep their colors, and removing one asks first", async () => {
	const d = fixture();
	d.tasks[0]!.labels[3] = "High";
	d.tasks[1]!.labels[3] = "Low";
	const priority = d.labels.find((l) => l.id === 3)!;
	priority.valueColors = true;
	const { saved } = await start(d);
	const SETTINGS = "agent:s1:labels";
	await host!.open("screen:labels", SETTINGS);
	await agent("edit-label", { rowId: "l3" }, "screen:labels", SETTINGS);
	const dialog = () => tree("screen:labels", SETTINGS).dialog;
	// Toolbelt sends an agent's list as texts, without the editor's keys.
	await agent("field", { form: "label-values", field: "values", value: [{ text: "Low" }, { text: "Medium" }, { text: "Someday" }] }, "screen:labels", SETTINGS);
	expect(dialog().actions[0].confirm).toBe("1 task loses its Priority value (High). Save anyway?");
	expect(tree("screen:labels").dialog).toBeUndefined();
	const r = await agent("save-label-losing", { dialog: "label" }, "screen:labels", SETTINGS);
	expect(r.toasts[0]).toMatchObject({ text: "Saved Priority; 1 task lost its value", action: { id: "undo" } });
	const after = saved.at(-1)!.labels.find((l) => l.id === 3)!;
	const color = (text: string) => priority.values.find((v) => v.text === text)!.color;
	expect(after.values.map((v) => [v.text, v.color])).toEqual([
		["Low", color("Low")],
		["Medium", color("Medium")],
		["Someday", expect.any(String)],
	]);
	expect(saved.at(-1)!.tasks.map((t): unknown => t.labels[3])).toEqual([undefined, "Low", undefined]);
});

test("an agent creates a label and edits it: every state of the editor is one the declaration describes", async () => {
	const { saved } = await start(fixture());
	const SETTINGS = "agent:s1:labels";
	await host!.open("screen:labels", SETTINGS);
	const dialog = () => tree("screen:labels", SETTINGS).dialog;
	const fill = (form: string, field: string, value: unknown) => agent("field", { form, field, value }, "screen:labels", SETTINGS);
	const last = () => saved.at(-1)!.labels.at(-1)!;
	// New label: a text label with its own values, each in its own color.
	await agent("new-label", undefined, "screen:labels", SETTINGS);
	expect(dialog().actions).toEqual([{ id: "save-label", label: "Save", primary: true }]);
	await fill("label", "name", "Area");
	await fill("label-values", "values", [{ text: "Home" }, { text: "Work" }]);
	await fill("label-color", "valueColors", "each");
	await agent("save-label", { dialog: "label" }, "screen:labels", SETTINGS);
	expect(dialog()).toBeUndefined();
	expect(last()).toMatchObject({ name: "Area", type: "string", valueColors: true });
	expect(last().values.map((v) => v.text)).toEqual(["Home", "Work"]);
	// A yes/no label: the values and their colors leave the editor.
	await agent("new-label", undefined, "screen:labels", SETTINGS);
	await fill("label", "name", "Billable");
	await fill("label", "type", "bool");
	expect(dialog().children.map((c: any) => c.id)).toEqual(["label", "label-color", "label-copy"]);
	await agent("save-label", { dialog: "label" }, "screen:labels", SETTINGS);
	expect(last()).toMatchObject({ name: "Billable", type: "bool" });
	// Editing: a rename and one more value lose nothing, so the plain Save is the one offered.
	const area = saved.at(-1)!.labels.find((l) => l.name === "Area")!;
	await agent("edit-label", { rowId: `l${area.id}` }, "screen:labels", SETTINGS);
	await fill("label", "name", "Areas");
	await fill("label-values", "values", [{ text: "Home" }, { text: "Work" }, { text: "Errands" }]);
	expect(dialog().actions.map((a: any) => a.id)).toEqual(["save-label"]);
	await agent("save-label", { dialog: "label" }, "screen:labels", SETTINGS);
	const after = saved.at(-1)!.labels.find((l) => l.id === area.id)!;
	expect([after.name, after.values.map((v) => v.text)]).toEqual(["Areas", ["Home", "Work", "Errands"]]);
	// Each state above was checked against the declaration (afterEach: nothing rejected).
	expect(host!.rejected).toEqual([]);
});

test("Add update: the row's item only opens a dialog (a view); the composer's add-update is the change", async () => {
	const { event } = await start(fixture());
	const actions = (host!.messages.filter((m: any) => m.type === "hello" || m.type === "declarations").at(-1) as any).declarations.actions;
	expect(actions["write-update"].effect).toBe("view");
	expect(actions["add-update"].effect).toBe("write");
	// Without text, add-update changes nothing and opens nothing.
	const before = JSON.stringify(tree("screen:tasks"));
	await event("add-update", { rowId: "2" });
	expect(tree("screen:tasks").dialog).toBeUndefined();
	expect(JSON.stringify(tree("screen:tasks"))).toBe(before);
});

test("work and resume each do only their own job: resume only opens the next step, and its Save is the one change", async () => {
	const { saved, event } = await start(fixture());
	await host!.open("screen:tasks", AGENT);
	const state = () => saved.at(-1)!.tasks.find((t) => t.id === 2)!.state;
	expect(host!.declarations.actions).toMatchObject({ work: { effect: "write" }, resume: { effect: "view" }, save: { effect: "write" } });
	await event("work", { rowId: "2" });
	// Not stalled: resume (a view) never moves the task.
	let writes = saved.length;
	expect(await agent("resume", { rowId: "2" })).toMatchObject({ handled: false });
	expect(saved.length).toBe(writes);
	expect(tree("screen:tasks", AGENT).dialog).toBeUndefined();
	await event("stall", { rowId: "2" });
	expect(state()).toBe("stalled");
	// Stalled: work (a write) never only opens the next-step box.
	writes = saved.length;
	expect(await agent("work", { rowId: "2" })).toMatchObject({ handled: false });
	expect(tree("screen:tasks", AGENT).dialog).toBeUndefined();
	expect(saved.length).toBe(writes);
	// resume opens it and changes nothing; its Save writes once and brings the task back.
	expect(await agent("resume", { rowId: "2" })).toMatchObject({ handled: true });
	expect(tree("screen:tasks", AGENT).dialog).toMatchObject({ id: "updates", title: "Next step · #2 Reply to Anna" });
	expect(saved.length).toBe(writes);
	clock += 60_000;
	await agent("field", { form: "update-new", field: "text-1", value: "Next: reply" });
	expect(saved.length).toBe(writes);
	expect(await agent("save", { dialog: "updates" })).toMatchObject({ handled: true });
	expect(saved.length).toBe(writes + 1);
	expect(state()).toBe("working");
});

test("sending a task out of the way moves the list on; moves you keep working with don't", async () => {
	const { event } = await start(fixture());
	// Into To do and back to the Inbox: still yours to look at.
	expect((await event("accept", { rowId: "1" })).movedOn).toEqual([]);
	expect((await event("inbox", { rowId: "1" })).movedOn).toEqual([]);
	// Watch… and Schedule… move on once their dialog saves, not when it opens.
	expect((await event("watch", { rowId: "1" })).movedOn).toEqual([]);
	expect((await event("save", { dialog: "watch" })).movedOn).toEqual(["1"]);
	await event("snooze", { rowId: "2" });
	expect((await event("save", { dialog: "snooze" })).movedOn).toEqual(["2"]);
	expect((await event("snooze:3h", { rowId: "3" })).movedOn).toEqual(["3"]);
	// Keep watching a task a check-in brought back: the same dialog, the same move on.
	await event("unwatch", { rowId: "1" });
	await event("watch", { rowId: "1" });
	expect((await event("save", { dialog: "watch" })).movedOn).toEqual(["1"]);
	await event("wake", { rowId: "2" });
	expect((await event("settle", { rowId: "2" })).movedOn).toEqual(["2"]);
	expect((await event("archive", { rowId: "2" })).movedOn).toEqual(["2"]);
});

test("a task's relations and updates are lists: their nodes name the list, and each item offers its actions", async () => {
	const { event, saved } = await start(fixture());
	expect(ui.declarations.surfaces!["screen:tasks"].tables!.tasks.lists).toMatchObject({ related: { label: "Related", item: "<relation> → <task>" }, updates: { label: "Updates" } });
	expect(ui.declarations.actions).toMatchObject({ unrelate: { on: ["items:related"] }, "edit-update-text": { on: ["items:updates"] }, "delete-update": { on: ["items:updates"] }, "add-update": { adds: "updates" } });
	await event("field", { form: "task-related", field: "related", value: [{ key: "parent", value: "#1 Write spec" }], rowId: "2" });
	await event("add-update", { rowId: "2", composer: "update", text: "Called Anna" });
	const pane = rows().find((r) => r.id === "2").pane;
	const section = pane.find((n: any) => n.id === "rel-parent");
	// An agent reads the item as "Parent → #1 Write spec".
	expect(section.children[0]).toMatchObject({ type: "list", of: "related", group: "Parent", items: [{ id: "rel:1@parent", actions: [{ id: "unrelate" }] }] });
	expect(pane.find((n: any) => n.id === "updates").children[0]).toMatchObject({ type: "timeline", of: "updates", entries: [{ text: "Called Anna" }] });
	// A new task's Related never holds two parents.
	const tasks = saved.at(-1)!.tasks.length;
	await event("new-task");
	await event("field", { form: "task-draft", field: "name", value: "Two parents" });
	expect((await event("field", { form: "task-draft", field: "related", value: [{ key: "parent", value: "#1 Write spec" }, { key: "parent", value: "#3 Fix login bug" }] })).error).toBe("A task has one parent: Related names 2 (#1 Write spec, #3 Fix login bug). Give Parent one task.");
	await event("field", { form: "task-draft", field: "related", value: [{ key: "parent", value: "#1 Write spec" }, { key: "relatedTo", value: "#3 Fix login bug" }] });
	await event("save", { dialog: "task" });
	expect(saved.at(-1)!.tasks.length).toBe(tasks + 1);
	expect(saved.at(-1)!.tasks.at(-1)!.relations).toEqual([{ task: 1, type: "parent" }, { task: 3, type: "relatedTo" }]);
});

test("a relation type is edited as a sentence from each task; tightening a limit keeps the relation each task chooses, with Undo", async () => {
	const { saved, event } = await start(fixture());
	const dialog = () => tree("screen:labels").dialog;
	const form = (id: string) => dialog().children.find((c: any) => c.id === id);
	const fields = (id: string) => form(id)?.fields.map((f: any) => f.id);
	await event("new-relation-type", undefined, "screen:labels");
	expect(fields("relationType")).toEqual(["name", "one", "called", "use", "both"]);
	expect(fields("relationType-other")).toEqual(["inverse", "inverseOne", "inverseCalled"]);
	const field = (form: string, field: string, value: unknown) => event("field", { form, field, value }, "screen:labels");
	await field("relationType", "name", "Duplicate of");
	await field("relationType", "one", "one");
	await field("relationType", "called", "Original");
	await field("relationType-other", "inverse", "Duplicated by");
	await field("relationType-other", "inverseCalled", "Duplicates");
	// How it reads comes first, in a tinted box, before the fields that make it.
	expect(form("relationType-example")).toMatchObject({ type: "card", title: "How it reads", tone: "info", boxed: true });
	expect(dialog().children.map((n: any) => n.id)).toEqual(["relationType-example", "relationType", "relationType-other"]);
	expect(form("relationType-example").children[0].text).toBe("**#23** Duplicate of **#12** (its Original)\n\n**#12** Duplicated by **#23**, **#24** (its Duplicates)\n\nDuplicate of: one task at most.");
	// Reading the same both ways leaves out the other task's sentence.
	await field("relationType", "both", true);
	expect(form("relationType-other")).toBeUndefined();
	await field("relationType", "both", false);
	await event("save", { dialog: "relationType" }, "screen:labels");
	expect(saved.at(-1)!.relationTypes.at(-1)).toEqual({ id: "duplicateOf", name: "Duplicate of", inverse: "Duplicated by", called: "Original", inverseCalled: "Duplicates", one: true });

	// #1 supersedes #2 and #3; Supersedes made one-to-one lists #1, which keeps #3.
	await event("field", { form: "task-related", field: "related", value: [{ key: "supersedes", value: "#2 Reply to Anna" }], rowId: "1" });
	await event("field", { form: "task-related", field: "related", value: [{ key: "supersedes", value: "#3 Fix login bug" }], rowId: "1" });
	await event("edit-relation-type", { rowId: "rsupersedes" }, "screen:labels");
	expect(form("relationType-keep")).toBeUndefined();
	await field("relationType", "one", "one");
	expect(form("relationType-keep")).toMatchObject({ title: "Over the new limit", description: "1 task has more than the new limit. Choose the relation each keeps: Save removes the other 1 relation." });
	expect(form("relationType-keep").fields).toEqual([
		{ type: "select", id: "out-1", label: "#1 Write spec keeps", value: "2", options: [{ value: "2", label: "#2 Reply to Anna" }, { value: "3", label: "#3 Fix login bug" }] },
	]);
	expect(dialog().actions.at(-1)).toMatchObject({ id: "save", label: "Save and remove 1 relation" });
	await field("relationType-keep", "out-1", "3");
	await event("save", { dialog: "relationType" }, "screen:labels");
	const relations = () => saved.at(-1)!.tasks.find((t) => t.id === 1)!.relations;
	expect(relations()).toEqual([{ task: 3, type: "supersedes" }]);
	expect(toasts().at(-1)).toMatchObject({ text: "Saved Supersedes; removed 1 relation", action: { id: "undo" } });
	await event("undo", undoPayload(), "toast");
	expect(relations()).toHaveLength(2);
	expect(saved.at(-1)!.relationTypes.find((t) => t.id === "supersedes")!.one).toBeUndefined();

	// A built-in type's limits are said, not offered.
	await event("edit-relation-type", { rowId: "rparent" }, "screen:labels");
	expect(fields("relationType")).toEqual(["name", "called", "use"]);
	expect(fields("relationType-other")).toEqual(["inverse", "inverseCalled"]);
	expect(dialog().children.find((c: any) => c.type === "text").text).toBe("Built in: Child of one · Parent of many. Its names can change, not its limits.");
	expect(host!.rejected).toEqual([]);
});

test("the Children box adds a subtask per ↵: in the Inbox with the parent's labels, the drawer staying put, with Undo", async () => {
	const d = fixture();
	d.tasks.find((t) => t.id === 1)!.labels[3] = "High";
	const { event, saved } = await start(d);
	// There with no subtasks yet, at the top of Children whether it's open or closed.
	expect(paneNode("1", "rel-children").pinned).toMatchObject([{ type: "composer", id: "subtask", single: true, placeholder: "Add to Children… or paste a list", action: { id: "add-subtasks" } }]);
	const r = await event("add-subtasks", { composer: "subtask", text: "Milk", rowId: "1" });
	expect(r.data).toEqual({ tasks: [4] });
	const milk = saved.at(-1)!.tasks.find((t) => t.id === 4)!;
	expect([milk.name, milk.state, milk.labels, milk.relations]).toEqual(["Milk", "inbox", { 3: "High" }, [{ task: 1, type: "parent" }]]);
	expect(saved.at(-1)!.order.inbox[0]).toBe(4);
	expect(toasts().at(-1)).toMatchObject({ text: "Added #4 Milk under #1", action: { id: "undo" } });
	expect(paneNode("1", "rel-children").children[0].items.map((i: any) => i.title)).toEqual(["Milk"]);
	await event("add-subtasks", { composer: "subtask", text: "Eggs", rowId: "1" });
	expect(paneNode("1", "rel-children").description).toBe("0 of 2 settled");
	// Undo takes back the last one only.
	await event("undo", undoPayload(), "toast");
	expect(saved.at(-1)!.tasks.map((t) => t.name)).toEqual(["Write spec", "Reply to Anna", "Fix login bug", "Milk"]);
	// Nothing to add: refused, nothing saved.
	const writes = saved.length;
	expect((await event("add-subtasks", { composer: "subtask", text: "  - ", rowId: "1" })).error).toBe("Write a subtask's name.");
	expect(saved.length).toBe(writes);
});

test("a pasted list is looked at first: lines nested, some left out saying why, any put back, then added at once", async () => {
	const { event, saved } = await start(fixture());
	await event("add-subtasks", { composer: "subtask", text: "Write spec:\n- Outline\n  - Goals\n  - [x] Scope\n- Draft\n- Review", rowId: "1" });
	// Nothing made yet.
	expect(saved.length).toBe(0);
	const dialog = () => tree("screen:tasks").dialog;
	expect(dialog()).toMatchObject({ id: "subtasks", title: "Add these as subtasks?", actions: [{ id: "add-listed", label: "Add 4 subtasks" }] });
	expect(dialog().children[0]).toMatchObject({ type: "list", appearance: "subject", items: [{ title: "Write spec", prefix: { text: "#1" } }] });
	const lines = () => dialog().children.find((n: any) => n.id === "subtasks-lines").children[0].items;
	expect(lines().map((i: any) => [i.title, i.number ?? "", i.meta ?? "", i.actions[0].id])).toEqual([
		["Write spec:", "", "The list's title", "subtask-put-back"],
		["Outline", "", "", "subtask-leave-out"],
		["Goals", "↳", "", "subtask-leave-out"],
		["Scope", "↳", "Ticked", "subtask-put-back"],
		["Draft", "", "", "subtask-leave-out"],
		["Review", "", "", "subtask-leave-out"],
	]);
	await event("subtask-put-back", { rowId: "l3" });
	await event("subtask-leave-out", { rowId: "l1" });
	expect(lines()[1].meta).toBe("Left out");
	expect(dialog().actions[0].label).toBe("Add 4 subtasks");
	await event("add-listed", { dialog: "subtasks" });
	expect(dialog()).toBeUndefined();
	const after = saved.at(-1)!;
	const made = after.tasks.filter((t) => t.id > 3);
	// Outline left out: Goals and Scope move up to the top level under #1.
	expect(made.map((t) => [t.name, t.relations[0]!.task])).toEqual([["Goals", 1], ["Scope", 1], ["Draft", 1], ["Review", 1]]);
	expect(toasts().at(-1)).toMatchObject({ text: "Added 4 subtasks under #1", action: { id: "undo" } });
	await event("undo", undoPayload(), "toast");
	expect(saved.at(-1)!.tasks.length).toBe(3);
});

test("an agent's list of subtasks is added at once: its approval is the look", async () => {
	const { saved } = await start(fixture());
	const r = await send("screen:tasks", "add-subtasks", { text: "Milk\nEggs\n  Free range", rowId: "1" }, "agent:a");
	expect(r.error).toBeUndefined();
	expect(tree("screen:tasks", "agent:a")?.dialog).toBeUndefined();
	expect(saved.at(-1)!.tasks.filter((t) => t.id > 3).map((t) => [t.name, t.relations[0]!.task])).toEqual([["Milk", 1], ["Eggs", 1], ["Free range", 5]]);
});
