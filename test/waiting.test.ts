import { afterEach, expect, test } from "bun:test";
import { PERSON, type PluginMessage } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { archive, move, syncHeld, tick, timeSpent, transition, workingSince } from "../src/lifecycle";
import { addTask, relate, seed, setParent, unrelate, type Data, type Task, type TaskState } from "../src/model";
import { ontrack } from "../src/plugin";
import { tasksScreen, unavailableFor, relatedValue, type View } from "../src/ui";
import { arrange, waitingIn } from "../src/waiting";

const NOW = new Date(2026, 11, 7, 12).getTime();
const DAY = 86_400_000;
const task = (d: Data, id: number) => d.tasks.find((t) => t.id === id)!;
/** Tasks #1…#n in the given states (To do unless said), named by number. */
function tasks(n: number, states: Record<number, TaskState> = {}): Data {
	const d = seed();
	for (let i = 1; i <= n; i++) {
		addTask(d, { name: `Task ${i}`, due: "", desc: "", labels: {} }, NOW - DAY);
		const to = states[i] ?? "todo";
		if (to !== "inbox") transition(d, i, to, to === "watching" ? { watch: { on: "Bank" } } : to === "snoozed" ? { until: NOW + 9 * DAY } : {}, NOW - DAY);
	}
	return d;
}
/** `a` needs each of `on`. */
const needs = (d: Data, a: number, ...on: number[]) => on.forEach((n) => relate(d, a, "blocks", n, true, NOW - DAY));
const view = (over: Partial<View> = {}): View => ({ search: "", filters: {}, arrange: null, ...over });
const table = (d: Data, v: Partial<View> = {}) => (tasksScreen(d, view(v), NOW) as any).children[0];
/** The rows as an indented outline: id, title. */
const outline = (rows: any[], depth = 0): string[] => rows.flatMap((r) => [`${"  ".repeat(depth)}${r.id} ${r.cells.name.text}`, ...outline(r.children ?? [], depth + 1)]);
const flat = (rows: any[]): any[] => rows.flatMap((r) => [r, ...flat(r.children ?? [])]);
const row = (d: Data, id: string, v: Partial<View> = {}) => flat(table(d, v).rows).find((r) => r.id === id);
const pills = (r: any) => r.cells.name.tags.map((t: any) => t.text);

test("a waiting task shows under every open task it needs, two layers deep, closed to start with", () => {
	const d = tasks(5, { 2: "watching" });
	needs(d, 3, 1, 2);
	needs(d, 4, 3);
	needs(d, 5, 4);
	for (const subtasks of ["off", "own", "parent"] as const)
		expect(outline(table(d, { subtasks }).rows)).toEqual([
			"1 Task 1",
			"  n1@ Then",
			"    c3@1 Task 3",
			"      c4@1.3 Task 4",
			"2 Task 2",
			"  n2@ Then",
			"    c3@2 Task 3",
			"      c4@2.3 Task 4",
		]);
	expect(row(d, "n1@")).toMatchObject({ context: "1", tray: true, open: false });
	expect(row(d, "n1@").cells.name.sub).toBe("1 task");
	expect(row(d, "c3@1").cells.name.prefix).toEqual({ text: "#3" });
	expect(row(d, "c4@1.3").cells.name.prefix).toEqual({ text: "#4", lead: "Then" });
	// Closed, the task itself says so.
	expect(row(d, "1").cells.name.tags.at(-1)).toMatchObject({ text: "Then 1", whenClosed: true, tooltip: "Needed for 1 task" });
	expect(row(d, "c3@1")).toMatchObject({ context: "3", open: true });
	// Nothing changed in the task itself.
	expect(task(d, 3).state).toBe("todo");
});

test("subtasks come first, then the box", () => {
	const d = tasks(3);
	setParent(d, 2, 1, NOW - DAY);
	needs(d, 3, 1);
	expect(outline(table(d, { subtasks: "parent" }).rows)).toEqual(["1 Task 1", "  2 Task 2", "  n1@ Then", "    c3@1 Task 3"]);
});

test("pills: what it needs besides the task it's under, with their state, two at most", () => {
	const d = tasks(6, { 2: "watching" });
	needs(d, 6, 1, 2, 3, 4);
	expect(pills(row(d, "c6@1"))).toEqual(["Also needs #2", "#3", "+1"]);
	expect(pills(row(d, "c6@2"))).toEqual(["To do", "Also needs #1", "#3", "+1"]);
	// As links: what's also needed is said in words, and each pill names its task.
	const linked = row(d, "c6@1", { needLinks: true }).cells.name.tags;
	expect(linked.map((t: any) => [t.lead, t.text, t.value])).toEqual([["also needs", "#2", "2"], [undefined, "#3", "3"], [undefined, "+1", undefined]]);
	// What the action asks: which of the others. With one need there is nothing to ask.
	expect(row(d, "c6@1").targets["go-to-need"].map((t: any) => t.id)).toEqual(["2", "3", "4"]);
	const one = tasks(2);
	needs(one, 2, 1);
	expect(row(one, "c2@1").targets).toBeUndefined();
	expect(row(d, "c6@1").actions).toContain("go-to-need");
	expect(row(d, "5").actions).not.toContain("go-to-need");
	// Out of its section: no place to move up or down in.
	expect(row(d, "c6@1").actions).not.toContain("up");
});

test("settling what it needs: gone from under it, then back in its section, ready", () => {
	const d = tasks(3, { 3: "working" });
	needs(d, 3, 1, 2);
	transition(d, 1, "settled", {}, NOW);
	expect(flat(table(d).rows).filter((r) => (r.context ?? r.id) === "3").map((r) => r.id)).toEqual(["c3@2"]);
	transition(d, 2, "settled", {}, NOW);
	expect(row(d, "3")).toMatchObject({ unread: true });
	expect(row(d, "3").cells.name.sub).toBe("Ready: #2 is settled, nothing it needs is open");
});

test("Inbox, Stalled, Scheduled and Watching tasks keep their own row too; an archived need holds nothing up", () => {
	const d = tasks(5, { 2: "inbox", 3: "watching", 4: "snoozed" });
	needs(d, 2, 1);
	needs(d, 3, 1);
	needs(d, 4, 1);
	needs(d, 5, 1);
	const ids = flat(table(d).rows).map((r) => r.id);
	expect(ids).toEqual(expect.arrayContaining(["2", "3", "4", "c2@1", "c3@1", "c4@1", "c5@1"]));
	expect(ids).not.toContain("5");
	archive(d, 1, NOW);
	expect(flat(table(d).rows).map((r) => r.id)).toContain("5");
});

test("a filter that hides what it needs leaves it in its own section; a search finds it past two layers", () => {
	const d = tasks(5, { 1: "watching" });
	needs(d, 2, 1);
	expect(row(d, "2", { filters: { "workflow-state": ["todo"] } })).toBeDefined();
	const chain = tasks(4);
	needs(chain, 2, 1);
	needs(chain, 3, 2);
	needs(chain, 4, 3);
	expect(flat(table(chain).rows).some((r) => (r.context ?? r.id) === "4")).toBe(false);
	expect(row(chain, "4", { search: "Task" })).toBeDefined();
	// A search opens the boxes.
	expect(row(chain, "n1@?", { search: "Task" }).open).toBe(true);
	expect(row(chain, "4", { search: "Task 4" })).toBeDefined();
});

test("the heading says what's overdue or due soon under it, at any depth", () => {
	const d = tasks(4);
	needs(d, 2, 1);
	needs(d, 3, 2);
	needs(d, 4, 3);
	expect(row(d, "n1@").cells.name.suffix).toBeUndefined();
	task(d, 4).due = "2026-12-08";
	expect(row(d, "n1@").cells.name.suffix).toMatchObject({ text: "1 due soon", color: "warning" });
	task(d, 4).due = "2026-12-01";
	expect(row(d, "n1@").cells.name.suffix).toMatchObject({ text: "1 overdue", color: "danger" });
});

test("a loop is refused, naming it, and the picker says so; one already there stays in view", () => {
	const d = tasks(5);
	needs(d, 2, 1);
	needs(d, 3, 2);
	expect(() => needs(d, 1, 3)).toThrow("#1 needs #3 needs #2 needs #1");
	expect(unavailableFor(d, task(d, 1), "~blocks")[relatedValue(task(d, 3))]).toBe("It needs this task: would loop");
	expect(unavailableFor(d, task(d, 3), "blocks")[relatedValue(task(d, 1))]).toBe("This task needs it: would loop");
	// Made before loops were refused; #4 waits on one of them.
	task(d, 3).relations.push({ task: 1, type: "blocks" });
	needs(d, 4, 3);
	expect(waitingIn(d).looped).toEqual(new Set([1, 2, 3]));
	const ids = flat(table(d).rows).map((r) => r.id);
	expect(ids).toEqual(expect.arrayContaining(["1", "2", "3", "c4@3", "5"]));
	expect(ids).not.toContain("c2@1");
	expect(pills(row(d, "1"))).toEqual(["Needs #3", "In a loop"]);
});

test("a parent that needs its own subtask stays above it", () => {
	const d = tasks(2);
	setParent(d, 2, 1, NOW);
	needs(d, 1, 2);
	expect(outline(table(d, { subtasks: "own" }).rows)).toEqual(["1 Task 1", "  2 Task 2"]);
});

test("started anyway, it stays in Working on, until it moves or gets another need", () => {
	const d = tasks(3);
	needs(d, 2, 1);
	transition(d, 2, "working", {}, NOW);
	expect(row(d, "2")).toBeDefined();
	expect(pills(row(d, "2"))).toEqual(["Needs #1"]);
	needs(d, 2, 3);
	expect(row(d, "2")).toBeUndefined();
	transition(d, 2, "todo", {}, NOW);
	expect(task(d, 2).anyway).toBeUndefined();
});

test("waiting in Working on: no working time, no stalling, and it goes on from when it's free", () => {
	const d = tasks(2, { 2: "working" });
	needs(d, 2, 1);
	expect(syncHeld(d, NOW)).toBe(true);
	expect(syncHeld(d, NOW)).toBe(false);
	expect(workingSince(task(d, 2))).toBeUndefined();
	const later = NOW + 20 * DAY;
	tick(d, later);
	expect(task(d, 2).state).toBe("working");
	expect(timeSpent(task(d, 2), later)).toBe(DAY);
	unrelate(d, 1, "blocks", 2, later);
	tick(d, later);
	expect(task(d, 2)).toMatchObject({ state: "working", touched: later });
	expect(workingSince(task(d, 2))).toBe(later);
});

test("moving up or down passes the tasks that show elsewhere", () => {
	const d = tasks(4);
	d.order.todo = [1, 2, 3, 4];
	needs(d, 2, 1);
	needs(d, 3, 1);
	move(d, 4, -1, NOW);
	expect(table(d).rows.map((r: any) => r.id)).toEqual(["4", "1"]);
});

test("too many copies for the list: every task stays in its section", () => {
	const d = tasks(4);
	needs(d, 3, 1, 2);
	needs(d, 4, 1, 2);
	expect(arrange(d.tasks, waitingIn(d), false, 3).own).toHaveLength(4);
	expect(arrange(d.tasks, waitingIn(d), false, 4).own).toHaveLength(2);
});

// ── in the plugin ───────────────────────────────────────────────────────

let host: ReturnType<typeof fakeHost> | undefined;
afterEach(async () => {
	const { rejected = [], invalid = [] } = host ?? {};
	await host?.close();
	host = undefined;
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

test("Go to needed task lands on its row, or on its first copy when it waits too; the host takes the screen", async () => {
	const d = tasks(5, { 2: "watching" });
	needs(d, 3, 1, 2);
	needs(d, 4, 3);
	let saved: Task[] = [];
	host = fakeHost(ontrack({ load: () => structuredClone(d), save: (x) => void (saved = structuredClone(x.tasks)), now: () => NOW }));
	await host.hello(["agent.declared-map", "ui.core", "ui.row-tree", "ui.context-select", "ui.action-key", "lifecycle", "ui.rich-fields", "ui.row-pane", "navigate", "move-on", "ui.cell-tag-open"]);
	await host.open("screen:tasks");
	const go = async (rowId: string, target?: string) => {
		const from = host!.messages.length;
		await host!.event("screen:tasks", "go-to-need", { rowId, ...(target && { target }) }, { instance: PERSON } as any);
		return (host!.messages.slice(from) as PluginMessage[]).flatMap((m) => (m.type === "navigate" ? [m.select] : []));
	};
	expect(await go("3", "2")).toEqual(["2"]);
	expect(await go("4")).toEqual(["c3@1"]);
	// The pill does the same.
	const from = host.messages.length;
	await host.event("screen:tasks", "open-need", { table: "tasks", rowId: "3", tag: "2" });
	expect(host.messages.slice(from)).toContainEqual(expect.objectContaining({ type: "navigate", select: "2" }));
	// Acting on a copy acts on the task.
	await host.event("screen:tasks", "work", { rowId: "3" });
	expect(saved.find((t) => t.id === 3)).toMatchObject({ state: "working", anyway: true });
});
