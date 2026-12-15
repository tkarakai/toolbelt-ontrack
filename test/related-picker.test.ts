import { expect, test } from "bun:test";
import { addTask, addUpdate, seed, type Data, type Task } from "../src/model";
import { relatedKeys, relationSuggestions, STATE_ICONS, TASK_CATALOG, taskCatalog, unavailableFor } from "../src/ui";

// Monday Dec 7 2026, noon.
const NOW = new Date(2026, 11, 7, 12).getTime();
const DAY = 86_400_000;

/** Tasks #1…#n in the Inbox, named by number, made a day apart (so none count as made together). */
function tasks(n: number): Data {
	const d = seed();
	for (let i = 1; i <= n; i++) addTask(d, { name: `Task number ${i}`, due: "", desc: "", labels: {} }, NOW - (n - i + 2) * DAY);
	return d;
}
const task = (d: Data, id: number) => d.tasks.find((t) => t.id === id)!;
const set = (d: Data, id: number, patch: Partial<Task>) => Object.assign(task(d, id), patch);
const under = (d: Data, child: number, parent: number) => task(d, child).relations.push({ task: parent, type: "parent" });
const value = (d: Data, id: number) => `#${id} ${task(d, id).name}`;

test("the catalog draws every task once: state icon, id, name, due date, state and labels, and its group", () => {
	const d = tasks(3);
	set(d, 1, { state: "working", due: "2026-12-01", desc: "Ship it" });
	set(d, 2, { state: "settled" });
	set(d, 3, { archived: true });
	task(d, 1).labels[3] = "High";
	const c = taskCatalog(d, NOW);
	expect(c.groups).toEqual([{ id: "open", label: "Open" }, { id: "settled", label: "Settled" }, { id: "archived", label: "Archived" }]);
	expect(c.details[value(d, 1)]).toMatchObject({ title: "Task number 1", prefix: { text: "#1" }, icon: STATE_ICONS.working, iconTone: "info", metaTone: "danger", group: "open", search: "Ship it", tags: [{ text: "High" }] });
	expect(c.details[value(d, 2)]).toMatchObject({ iconTone: "success", group: "settled" });
	expect(c.details[value(d, 3)]).toMatchObject({ icon: "archive", group: "archived" });
	expect(c.details[value(d, 3)]!.iconTone).toBeUndefined();
});

test("what a key can't take: what it already holds, and for Parent and Child what would loop", () => {
	const d = tasks(5);
	under(d, 2, 1); // #2 under #1
	under(d, 3, 2); // #3 under #2
	task(d, 2).relations.push({ task: 4, type: "blocks" }); // #2 is needed for #4
	// #2's Parent: #1 already; #3 is under #2, so it can't be its parent.
	expect(unavailableFor(d, task(d, 2), "parent")).toEqual({ [value(d, 2)]: "This task", [value(d, 1)]: "Already its parent", [value(d, 3)]: "Under this task: would loop" });
	// #2's Child: #3 already; #1 is above it.
	expect(unavailableFor(d, task(d, 2), "~parent")).toEqual({ [value(d, 2)]: "This task", [value(d, 3)]: "Already its subtask", [value(d, 1)]: "Above this task: would loop" });
	// Needed for and Needs read the same relation from both ends.
	expect(unavailableFor(d, task(d, 2), "blocks")).toEqual({ [value(d, 2)]: "This task", [value(d, 4)]: "Already needs this" });
	expect(unavailableFor(d, task(d, 4), "~blocks")).toEqual({ [value(d, 4)]: "This task", [value(d, 2)]: "Already needed" });
	expect(unavailableFor(d, task(d, 5), "relatedTo")).toEqual({ [value(d, 5)]: "This task" });
});

test("a task whose side of a relation takes one and has it can't take another: Has its Parent", () => {
	const d = tasks(4);
	under(d, 3, 1); // #3 under #1
	// #2 can't be the parent of #3, which has its Parent.
	expect(unavailableFor(d, task(d, 2), "~parent")[value(d, 3)]).toBe("Has its Parent");
	// One-to-one: #4 already duplicates #1, so #1 can't be the original of #2, nor #4 a duplicate again.
	d.relationTypes.push({ id: "dup", name: "Duplicate of", inverse: "Duplicated by", called: "Original", inverseCalled: "Duplicate", one: true, inverseOne: true });
	task(d, 4).relations.push({ task: 1, type: "dup" });
	expect(unavailableFor(d, task(d, 2), "dup")[value(d, 1)]).toBe("Has its Duplicate");
	expect(unavailableFor(d, task(d, 2), "~dup")[value(d, 4)]).toBe("Has its Original");
	expect(relatedKeys(d).filter((k) => k.key.endsWith("dup")).map((k) => [k.key, k.label, !!k.multiple])).toEqual([["dup", "Duplicate of", false], ["~dup", "Duplicated by", false]]);
});

test("suggestions: named in the task, family, dates, shape, made together and labels, scored per relation", () => {
	const d = tasks(8);
	under(d, 1, 7); // #1's parent is #7
	under(d, 2, 7); // #2 is #1's sibling
	under(d, 7, 8); // #8 is #7's parent
	set(d, 1, { due: "2026-12-20", desc: "Follow up with #3 once it's out." });
	set(d, 2, { due: "2026-12-15" });
	set(d, 4, { created: task(d, 1).created + 60_000 });
	addUpdate(d, 1, "Waiting on task number 5.", NOW);
	task(d, 1).labels[3] = "High";
	task(d, 6).labels[3] = "High";
	set(d, 6, { state: "settled" });
	const needs = relationSuggestions(d, task(d, 1), "~blocks", {});
	// All three score 5 (named, or same parent 3 + due before 2): ties keep the table's order, newest Inbox first.
	expect(needs.map((s) => [s.value, s.reason])).toEqual([
		[value(d, 5), "Named in an update"],
		[value(d, 3), "Named in this description"],
		[value(d, 2), "Same parent, #7 · Due before this"],
	]);
	// #4, made a minute later, scores 2: not enough on its own. #6 is settled: never suggested.
	expect(needs.some((s) => s.value === value(d, 4) || s.value === value(d, 6))).toBe(false);
	// Parent: the grandparent, and tasks that already have subtasks.
	const parent = relationSuggestions(d, task(d, 1), "parent", unavailableFor(d, task(d, 1), "parent"));
	expect(parent[0]).toEqual({ value: value(d, 8), reason: "Parent of #7, its parent now · Has 1 subtask" });
	expect(parent.some((s) => s.value === value(d, 7))).toBe(false);
	// Child: Inbox tasks with no parent count only with another signal (#4 was made right after).
	expect(relationSuggestions(d, task(d, 1), "~parent", {}).map((s) => s.value)).toEqual([value(d, 5), value(d, 3), value(d, 4)]);
	// What a key can't take is never suggested.
	expect(relationSuggestions(d, task(d, 1), "~blocks", { [value(d, 2)]: "Already needed" }).some((s) => s.value === value(d, 2))).toBe(false);
});

test("the drawer's keys name the task catalog, with suggestions and what they can't take; the dialog's only the catalog", () => {
	const d = tasks(3);
	under(d, 2, 1);
	set(d, 1, { desc: "See #3." });
	const keys = relatedKeys(d, task(d, 1));
	const child = keys.find((k) => k.key === "~parent")!;
	// The catalog's values (`ui.catalog-values`), the task itself among them but not to be taken.
	expect(keys.every((k) => k.values === undefined)).toBe(true);
	expect(child).toMatchObject({ catalog: TASK_CATALOG, unavailable: { [value(d, 1)]: "This task", [value(d, 2)]: "Already its subtask" }, suggested: [{ value: value(d, 3), reason: "Named in this description · In the Inbox, no parent" }] });
	expect(keys.every((k) => k.catalog === TASK_CATALOG)).toBe(true);
	const plain = relatedKeys(d).find((k) => k.key === "~parent")!;
	expect(plain.catalog).toBe(TASK_CATALOG);
	expect(plain.suggested).toBeUndefined();
	expect(plain.unavailable).toBeUndefined();
});
