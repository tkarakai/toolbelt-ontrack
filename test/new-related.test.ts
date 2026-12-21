// New task from the drawer's Related picker (ui.tag-create): the new task starts related to the
// drawer's task, read from its side and named what was typed; Save keeps that task selected.
import { afterEach, expect, test } from "bun:test";
import { PERSON, type PluginMessage } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { addTask, relationsOf, seed, type Data } from "../src/model";
import { ontrack } from "../src/plugin";
import { reverseRelatedKey } from "../src/ui";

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

const CAPS = ["agent.declared-map", "ui.core", "ui.action-key", "lifecycle", "ui.split-action", "ui.rich-fields", "ui.row-select", "ui.row-reorder", "ui.modifier-keys", "ui.timeline", "ui.row-pane", "ui.composer", "navigate"];

/** Inbox: Fix login bug (#3), Reply to Anna (#2), Write spec (#1). */
function fixture() {
	const d = seed();
	for (const name of ["Write spec", "Reply to Anna", "Fix login bug"]) addTask(d, { name, due: "", desc: "", labels: {} }, START);
	return d;
}

async function start(caps = [...CAPS, "ui.tag-create"], initial: Data = fixture()) {
	const saved: Data[] = [];
	host = fakeHost(ontrack({ load: () => structuredClone(initial), save: (d) => saved.push(structuredClone(d)), now: () => START }));
	await host.hello(caps);
	await host.open("screen:tasks");
	return { data: () => saved.at(-1)! };
}

const event = (name: string, payload?: unknown) => host!.event("screen:tasks", name, payload);
const tree = (): any => (host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === "screen:tasks" && m.instance === PERSON).at(-1) as any)?.tree;
const pane = (rowId: string): any[] => tree().children[0].rows.find((r: any) => r.id === rowId).pane;
const related = (rowId: string): any => pane(rowId).find((n: any) => n.id === "task-related").fields.find((f: any) => f.id === "related");
/** The items of a task's relation section. */
const listed = (rowId: string, section: string): string[] => pane(rowId).find((n: any) => n.id === section).children[0].items.map((i: any) => i.id);
const navigations = () => host!.messages.filter((m: any) => m.type === "navigate");

test("the reverse of a Related key reads the relation from the other task", () => {
	const d = fixture();
	expect(reverseRelatedKey(d, "blocks")).toBe("~blocks");
	expect(reverseRelatedKey(d, "~blocks")).toBe("blocks");
	expect(reverseRelatedKey(d, "parent")).toBe("~parent");
	expect(reverseRelatedKey(d, "~parent")).toBe("parent");
	expect(reverseRelatedKey(d, "nope")).toBeUndefined();
	// A type that reads the same both ways keeps its key (the field has no inverse key for it).
	d.relationTypes.push({ id: "see", name: "See also", inverse: "See also" });
	expect(reverseRelatedKey(d, "see")).toBe("see");
});

test("only hosts with ui.tag-create get New task in the Related picker", async () => {
	await start(CAPS);
	expect(related("3").create).toBeUndefined();
	await host!.close();
	await start();
	expect(related("3").create).toEqual({ id: "new-related", label: "New task", icon: "plus" });
});

test("New task starts related to the drawer's task, named what was typed; Save keeps that task selected", async () => {
	const { data } = await start();
	// On #3, + Add → Blocks → New task, after typing "Deploy the fix".
	await event("new-related", { form: "task-related", field: "related", key: "blocks", text: "  Deploy the fix ", rowId: "3" });
	const dialog = tree().dialog;
	expect(dialog).toMatchObject({ id: "task" });
	const fields = dialog.children[0].fields;
	expect(fields.find((f: any) => f.id === "name").value).toBe("Deploy the fix");
	// To the new task, #3 blocks it: Blocked by #3.
	expect(fields.find((f: any) => f.id === "related").value).toEqual([{ key: "~blocks", value: "#3 Fix login bug" }]);

	const before = navigations().length;
	await event("save", { dialog: "task" });
	expect(tree().dialog).toBeUndefined();
	const created = data().tasks.find((t) => t.name === "Deploy the fix")!;
	expect(created).toMatchObject({ id: 4, state: "inbox" });
	// One relation, read from both sides: #3 Blocks #4.
	expect(relationsOf(data(), 3)).toEqual([expect.objectContaining({ type: "blocks", task: 4, inverse: false })]);
	expect(listed("3", "rel-blocks")).toEqual(["rel:4@blocks"]);
	expect(listed("4", "rel-blocked-by")).toEqual(["rel:3@~blocks"]);
	// #3 stays selected: Save doesn't move the list to the new task.
	expect(navigations().length).toBe(before);
});

test("without typing, the name starts empty; the inverse key gives the forward relation", async () => {
	const { data } = await start();
	// On #2, + Add → Child → New task: the new task is #2's parent.
	await event("new-related", { form: "task-related", field: "related", key: "~parent", rowId: "2" });
	const fields = tree().dialog.children[0].fields;
	expect(fields.find((f: any) => f.id === "name").value).toBe("");
	expect(fields.find((f: any) => f.id === "related").value).toEqual([{ key: "parent", value: "#2 Reply to Anna" }]);
	await event("field", { form: "task-draft", field: "name", value: "Inbox zero" });
	await event("save", { dialog: "task" });
	expect(relationsOf(data(), 4)).toEqual([expect.objectContaining({ type: "parent", task: 2, inverse: false })]);
	expect(listed("2", "rel-children")).toEqual(["rel:4@~parent"]);
});

test("a relation type deleted meanwhile is refused with a message", async () => {
	await start();
	await event("new-related", { form: "task-related", field: "related", key: "gone", rowId: "3" });
	expect(host!.messages.filter((m: any) => m.type === "toast").at(-1)).toMatchObject({ text: "That relation type no longer exists.", tone: "error" });
	expect(tree().dialog).toBeUndefined();
});
