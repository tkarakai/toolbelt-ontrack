import { expect, test } from "bun:test";
import { addTask, seed, type Data, type Task } from "../src/model";
import { relationCards, relationSummary, standingOf } from "../src/ui";

// Monday Dec 7 2026, noon.
const NOW = new Date(2026, 11, 7, 12).getTime();
const DAY = 86_400_000;

/** Tasks #1…#n in the Inbox, named by number. */
function tasks(n: number): Data {
	const d = seed();
	for (let i = 1; i <= n; i++) addTask(d, { name: `Task ${i}`, due: "", desc: "", labels: {} }, NOW - DAY);
	return d;
}
const task = (d: Data, id: number) => d.tasks.find((t) => t.id === id)!;
const set = (d: Data, id: number, patch: Partial<Task>) => Object.assign(task(d, id), patch);
/** A local date `days` from today, as a due date. */
const due = (days: number) => {
	const at = new Date(NOW + days * DAY);
	return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
};
const cards = (d: Data, id: number) => relationCards(d, task(d, id), NOW) as any[];

test("a task's standing: settled (archived too), being worked on, stalled, overdue, not started", () => {
	const d = tasks(7);
	set(d, 1, { state: "settled" });
	set(d, 2, { archived: true });
	set(d, 3, { state: "working" });
	set(d, 4, { state: "snoozed" });
	set(d, 5, { state: "stalled" });
	set(d, 6, { state: "stalled", due: due(-2) });
	expect([1, 2, 3, 4, 5, 6, 7].map((id) => standingOf(task(d, id), NOW))).toEqual(["settled", "settled", "moving", "moving", "stalled", "overdue", "waiting"]);
	// A settled task past its date isn't overdue.
	set(d, 1, { due: due(-9) });
	expect(standingOf(task(d, 1), NOW)).toBe("settled");
});

test("a section lists its tasks grouped as its bar is, each dot the color of its mark", () => {
	const d = tasks(6);
	for (const id of [2, 3, 4, 5, 6]) task(d, id).relations.push({ task: 1, type: "parent" });
	set(d, 3, { state: "settled" });
	set(d, 4, { state: "working" });
	set(d, 5, { state: "stalled" });
	set(d, 6, { due: `${due(-3)}T09:00` });
	const [children] = cards(d, 1);
	// Settled, being worked on, stalled, overdue, not started.
	expect(children.children[0].items.map((i: any) => i.id)).toEqual(["rel:3@~parent", "rel:4@~parent", "rel:5@~parent", "rel:6@~parent", "rel:2@~parent"]);
	const marks = [{ color: "success" }, {}, { color: "warning" }, { color: "danger" }, { hollow: true }];
	expect(children.segments).toEqual(marks);
	expect(children.children[0].items.map((i: any) => i.railDot)).toEqual(marks);
	// The most overdue is named, the rest counted.
	expect(children).toMatchObject({ description: "1 of 5 settled · #6 is 3d late, +1 more", descriptionTone: "warning" });
});

test("sections come in order: Parent, Children, Needs, Needed for, then the other types", () => {
	const d = tasks(6);
	task(d, 1).relations.push({ task: 2, type: "parent" }, { task: 5, type: "relatedTo" }, { task: 6, type: "blocks" });
	task(d, 3).relations.push({ task: 1, type: "parent" });
	task(d, 4).relations.push({ task: 1, type: "blocks" });
	expect(cards(d, 1).map((c) => [c.id, c.title])).toEqual([["rel-parent", "Parent"], ["rel-children", "Children"], ["rel-blocked-by", "Needs"], ["rel-blocks", "Needed for"], ["rel-relatedTo", d.relationTypes.find((t) => t.id === "relatedTo")!.name]]);
	// A task with no relations has only Children, with none yet: its box adds subtasks.
	expect(cards(d, 2).map((c) => c.id)).toEqual(["rel-children"]);
	expect(relationCards(tasks(1), task(tasks(1), 1), NOW)).toMatchObject([{ id: "rel-children", description: "None yet", segments: [], children: [], open: true, pinned: [{ type: "composer", id: "subtask", single: true, lines: true, action: { id: "add-subtasks" } }] }]);
});

test("a section's line: one task is named, several counted, all settled said so", () => {
	const d = tasks(4);
	const line = (key: string, ids: number[], of = 1) => relationSummary(d, task(d, of), key, ids.map((id) => task(d, id)), NOW);
	expect(line("relatedTo", [2])).toEqual({ text: "#2 Task 2" });
	expect(line("~parent", [2, 3, 4])).toEqual({ text: "0 of 3 settled" });
	set(d, 2, { state: "settled" });
	expect(line("~parent", [2, 3, 4])).toEqual({ text: "1 of 3 settled" });
	set(d, 3, { state: "stalled" });
	expect(line("~parent", [2, 3, 4])).toEqual({ text: "1 of 3 settled · #3 is stalled", tone: "warning" });
	expect(line("relatedTo", [3])).toEqual({ text: "#3 Task 3 · stalled", tone: "warning" });
	set(d, 3, { state: "settled" });
	set(d, 4, { archived: true });
	expect(line("~parent", [2, 3, 4])).toEqual({ text: "All 3 settled", tone: "success" });
	expect(line("~parent", [2, 3])).toEqual({ text: "Both settled", tone: "success" });
});

test("Needs says Ready once everything is settled", () => {
	const d = tasks(3);
	const line = (ids: number[]) => relationSummary(d, task(d, 1), "~blocks", ids.map((id) => task(d, id)), NOW);
	expect(line([2, 3])).toEqual({ text: "0 of 2 settled" });
	set(d, 2, { state: "settled" });
	set(d, 3, { due: `${due(-1)}T09:00` });
	expect(line([2, 3])).toEqual({ text: "1 of 2 settled · #3 is 1d late", tone: "warning" });
	set(d, 3, { state: "settled" });
	expect(line([2, 3])).toEqual({ text: "Ready · both settled", tone: "success" });
	expect(line([2])).toEqual({ text: "Ready · #2 Task 2", tone: "success" });
});

test("Needed for says who waits on this task, who on nothing else, and when one is due first", () => {
	const d = tasks(4);
	// #2 and #3 need #1; #3 needs #4 too.
	task(d, 1).relations.push({ task: 2, type: "blocks" }, { task: 3, type: "blocks" });
	task(d, 4).relations.push({ task: 3, type: "blocks" });
	const line = () => relationSummary(d, task(d, 1), "blocks", [task(d, 2), task(d, 3)], NOW);
	expect(line()).toEqual({ text: "2 waiting · 1 only on this" });
	set(d, 4, { state: "settled" });
	expect(line()).toEqual({ text: "2 waiting · all only on this" });
	// #2 is due before #1 is.
	set(d, 1, { due: due(5) });
	set(d, 2, { due: due(1) });
	expect(line()).toEqual({ text: "2 waiting · all only on this · #2 is due Tomorrow, before this", tone: "warning" });
	// Settled itself, nothing waits on it: its tasks are counted like any others.
	set(d, 1, { state: "settled" });
	expect(line()).toEqual({ text: "0 of 2 settled" });
});
