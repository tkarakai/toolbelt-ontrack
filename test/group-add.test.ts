// New task from a group's header (ui.group-add): the table offers `new-task-in` on every group but
// Stalled, Archived, Older and By meaning, and its New task dialog starts with the group's state and
// label values, as a drop into that group would set them.
import { afterEach, expect, test } from "bun:test";
import { PERSON, type PluginMessage } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { addTask, seed, type Data } from "../src/model";
import { ontrack } from "../src/plugin";
import { groupStart } from "../src/ui";
import manifest from "../toolbelt.json";

const START = new Date(2026, 10, 14, 12, 0).getTime();
let host: ReturnType<typeof fakeHost> | undefined;
afterEach(async () => {
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	await host?.close();
	host = undefined;
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

const CAPS = ["agent.declared-map", "ui.core", "ui.action-key", "lifecycle", "ui.split-action", "ui.rich-fields", "ui.row-select", "ui.row-reorder", "ui.modifier-keys", "ui.timeline", "ui.row-pane", "ui.composer", "navigate", "ui.sub-sections", "ui.nested-sections", "ui.filter-group"];

/** Grouped by Status, then Priority (label 3); one task in To do with High priority. */
function fixture() {
	const d = seed();
	d.filters = d.filters.map((f) => (f.id === "label:3" ? { ...f, group: true } : f));
	const t = addTask(d, { name: "Write spec", due: "", desc: "", labels: { 3: "High" } }, START);
	t.state = "todo";
	return d;
}

async function start(caps: string[], initial: Data = fixture()) {
	const saved: Data[] = [];
	host = fakeHost(ontrack({ load: () => structuredClone(initial), save: (d) => saved.push(structuredClone(d)), now: () => START }));
	await host.hello(caps);
	await host.open("screen:tasks");
	return { data: () => saved.at(-1)! };
}

const event = (name: string, payload?: unknown) => host!.event("screen:tasks", name, payload);
const tree = (): any => (host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === "screen:tasks" && m.instance === PERSON).at(-1) as any)?.tree;
const table = () => tree().children[0];
const field = (id: string) => tree().dialog.children.flatMap((n: any) => n.fields ?? []).find((f: any) => f.id === id);
const flat = (sections: any[]): any[] => sections.flatMap((s) => [s, ...flat(s.sections ?? [])]);

test("it is an optional capability", () => {
	expect(manifest.capabilities.optional).toContain("ui.group-add");
});

test("only hosts with ui.group-add get the header button", async () => {
	await start(CAPS);
	expect(table().groupAdd).toBeUndefined();
	await host!.close();
	await start([...CAPS, "ui.group-add"]);
	expect(table().groupAdd).toMatchObject({ id: "new-task-in", label: "New task", key: "n" });
});

test("Stalled and Archived take no new tasks, as New task can't start there; the rest do", async () => {
	const d = fixture();
	d.filters = d.filters.map((f) => (f.id === "workflow-state" ? { ...f, selected: [] } : f));
	// Archived shows only while it holds a task.
	const old = addTask(d, { name: "Old", due: "", desc: "", labels: {} }, START);
	old.archived = true;
	await start([...CAPS, "ui.group-add"], d);
	const by = new Map(flat(table().sections).map((s) => [s.id, s]));
	expect(by.get("stalled")?.add).toBe(false);
	expect(by.get("archived")?.add).toBe(false);
	for (const id of ["inbox", "progressing", "todo", "todo/l3=High", "working", "snoozed", "watching", "settled"]) expect(by.get(id)?.add).toBeUndefined();
});

test("a group's state and labels fill New task, and Save keeps them", async () => {
	const s = await start([...CAPS, "ui.group-add"]);
	await event("new-task-in", { table: "tasks", groups: ["progressing", "todo", "todo/l3=High"] });
	expect(tree().dialog.id).toBe("task");
	expect(field("state").value).toBe("todo");
	expect(field("labels").value).toEqual([{ key: "3", value: "High" }]);
	await event("field", { form: "task-draft", field: "name", value: "Review spec" });
	await event("save", { dialog: "task" });
	const made = s.data().tasks.find((t) => t.name === "Review spec")!;
	expect(made.state).toBe("todo");
	expect(made.labels).toEqual({ 3: "High" });
});

test("Settled's + adds a task that starts settled", async () => {
	const s = await start([...CAPS, "ui.group-add"]);
	await event("new-task-in", { table: "tasks", groups: ["settled"] });
	expect(field("state").value).toBe("settled");
	await event("field", { form: "task-draft", field: "name", value: "Paid the bill" });
	await event("save", { dialog: "task" });
	expect(s.data().tasks.find((t) => t.name === "Paid the bill")!.state).toBe("settled");
});

test("what each group stands for", () => {
	const d = seed();
	expect(groupStart(d, ["inbox"])).toEqual({ start: { state: "inbox", related: [] }, labels: {} });
	// Progressing means Working on, as a drop on it does.
	expect(groupStart(d, ["progressing"]).start.state).toBe("working");
	// New task can't start Stalled (or Archived): those stay the Inbox.
	expect(groupStart(d, ["progressing", "stalled"]).start.state).toBe("inbox");
	expect(groupStart(d, ["archived"]).start.state).toBe("inbox");
	expect(groupStart(d, ["settled"]).start.state).toBe("settled");
	// Every level counts, read from the innermost section's id.
	expect(groupStart(d, ["l3=High", "l3=High/l1=Web%20site", "l3=High/l1=Web%20site/watching"])).toEqual({ start: { state: "watching", related: [] }, labels: { 3: "High", 1: "Web site" } });
	expect(groupStart(d, ["l2=yes"]).labels).toEqual({ 2: true });
	// A label's No group and a due date bucket leave their field as a new task has it.
	expect(groupStart(d, ["l3=__none"]).labels).toEqual({});
	expect(groupStart(d, ["d=overdue", "d=overdue/todo"])).toEqual({ start: { state: "todo", related: [] }, labels: {} });
	expect(groupStart(d, ["l99=Gone"]).labels).toEqual({});
	expect(groupStart(d, [])).toEqual({ start: { state: "inbox", related: [] }, labels: {} });
});
