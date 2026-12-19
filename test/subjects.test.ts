// What tasks are about (subjects.ts) on the SDK's fake host: OnTrack's About field over a fake
// `subjects` provider (World), Record what happened, and the `tasks` service as World calls it.
import { afterEach, expect, test } from "bun:test";
import { PERSON, ServiceCallError, type PluginMessage } from "@toolbelt/sdk";
import { fakeHost, type FakeService } from "@toolbelt/sdk/testing";
import { addTask, seed, setAbout, type Data } from "../src/model";
import { ontrack } from "../src/plugin";

const START = new Date(2026, 11, 19, 12, 0).getTime();
const CAPS = ["agent.declared-map", "ui.core", "ui.action-key", "lifecycle", "ui.split-action", "ui.rich-fields", "ui.row-select", "ui.row-reorder", "ui.modifier-keys", "ui.timeline", "ui.row-pane", "ui.composer", "navigate", "move-on", "ui.lines", "agent.lists", "event.unchanged", "services"];
const WORLD = { id: "world", name: "World", version: "0.0.0", api: "1.0.0" };
const SUBJECTS = [
	{ id: "1", name: "Me", label: "Me", kind: "person", kindLabel: "Person", archived: false, self: true },
	{ id: "8", name: "Blue hatchback", label: "Blue hatchback", kind: "vehicle", kindLabel: "Vehicle", archived: false, self: false },
	{ id: "5", name: "Harbor Mutual", label: "Harbor Mutual", kind: "organization", kindLabel: "Organization", archived: false, self: false },
];

let host: ReturnType<typeof fakeHost> | undefined;
let saved: Data[] = [];
afterEach(() => {
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	host?.close();
	host = undefined;
	saved = [];
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

/** World, faked: its catalog, and the happenings asked of it. */
function world(happened: unknown[] = [], subjects = SUBJECTS): FakeService {
	return {
		state: { state: "available", provider: WORLD },
		methods: {
			list: () => ({ subjects, total: subjects.length }),
			recordHappening: (params: any) => {
				happened.push(params);
				return { id: "77" };
			},
		},
	};
}

function fixture() {
	const d = seed();
	addTask(d, { name: "Renew the car insurance", due: "2027-02-15", desc: "", labels: {} }, START);
	addTask(d, { name: "Book the vet", due: "", desc: "", labels: {} }, START);
	return d;
}

async function start(initial: Data = fixture(), services: Record<string, FakeService> = { subjects: world() }, caps = CAPS) {
	host = fakeHost(ontrack({ load: () => structuredClone(initial), save: (d) => saved.push(structuredClone(d)), now: () => START, readAfterMs: 50 }), { services });
	await host.hello(caps);
	await host.open("screen:tasks");
	await host.idle();
	return host;
}

const tree = (instance = PERSON): any => (host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === "screen:tasks" && m.instance === instance).at(-1) as any)?.tree;
const rows = (): any[] => tree().children[0].rows;
const row = (id: number) => rows().find((r) => r.id === String(id));
const form = (id: number) => row(id).pane.find((n: any) => n.type === "form" && n.id === "task");
const field = (id: number, f: string) => form(id).fields.find((x: any) => x.id === f);
const event = (name: string, payload?: unknown) => host!.event("screen:tasks", name, payload);

// ── About ──

test("a task's About picks from World's people and things, and keeps their names", async () => {
	await start();
	const about = field(1, "about");
	expect(about.keys.map((k: any) => [k.key, k.label, k.flag])).toEqual([
		["world:1", "Me", true],
		["world:8", "Blue hatchback", true],
		["world:5", "Harbor Mutual", true],
	]);
	expect(row(1).facts).toMatchObject({ subjects: true });
	expect(row(1).facts.recordable).toBeUndefined();
	await event("field", { form: "task", field: "about", value: [{ key: "world:8" }, { key: "world:5" }], rowId: "1" });
	expect(saved.at(-1)!.tasks[0].about).toEqual([
		{ provider: "world", id: "8", name: "Blue hatchback" },
		{ provider: "world", id: "5", name: "Harbor Mutual" },
	]);
	expect(field(1, "about").value).toEqual([{ key: "world:8" }, { key: "world:5" }]);
	expect(row(1).facts).toMatchObject({ subjects: true, recordable: true });
	expect((await event("field", { form: "task", field: "about", value: [{ key: "world:99" }], rowId: "1" })).error).toContain("isn't one of the people and things");
	await event("field", { form: "task", field: "about", value: [], rowId: "1" });
	expect(saved.at(-1)!.tasks[0].about).toBeUndefined();
});

test("coming into view asks World again, so a person or thing added there can be chosen", async () => {
	const subjects = [...SUBJECTS];
	await start(fixture(), { subjects: world([], subjects) }, [...CAPS, "in-view"]);
	expect(field(1, "about").keys).toHaveLength(3);
	subjects.push({ id: "9", name: "Pepper", label: "Pepper", kind: "pet", kindLabel: "Pet", archived: false, self: false });
	await host!.inView({ plugin: "world", screen: "things" });
	await host!.idle();
	expect(field(1, "about").keys).toHaveLength(3);
	await host!.inView({ plugin: "ontrack", screen: "tasks" });
	await Bun.sleep(10);
	await host!.idle();
	expect(field(1, "about").keys.map((k: any) => k.label)).toEqual(["Me", "Blue hatchback", "Harbor Mutual", "Pepper"]);
});

test("New task's About sets what the new task is about", async () => {
	await start();
	await event("new-task", {});
	const dialog = tree().dialog;
	expect(dialog.children.at(-1).fields.some((f: any) => f.id === "about")).toBe(true);
	await event("field", { form: "task-draft", field: "name", value: "Wash the car" });
	await event("field", { form: "task-draft", field: "about", value: [{ key: "world:8" }] });
	expect((await event("save", { dialog: "task" })).error).toBeUndefined();
	expect(saved.at(-1)!.tasks.find((t) => t.name === "Wash the car")!.about).toEqual([{ provider: "world", id: "8", name: "Blue hatchback" }]);
});

test("without World, About shows only on tasks about something, by the names they hold", async () => {
	const d = fixture();
	setAbout(d, 1, [{ provider: "world", id: "8", name: "Blue hatchback" }], START);
	await start(d, { subjects: { state: { state: "unavailable", reason: "No installed plugin provides subjects." } } });
	expect(field(1, "about").keys.map((k: any) => k.label)).toEqual(["Blue hatchback"]);
	expect(field(2, "about")).toBeUndefined();
	expect(row(1).facts.recordable).toBeUndefined();
	await event("new-task", {});
	expect(tree().dialog.children.at(-1).fields.some((f: any) => f.id === "about")).toBe(false);
	// Gone from World's catalog, a subject says so.
	host!.close();
	await start(d, { subjects: world([], SUBJECTS.filter((s) => s.id !== "8")) });
	expect(field(1, "about").keys.find((k: any) => k.key === "world:8").label).toBe("Blue hatchback (not in World)");
});

test("Record what happened asks World to add a happening about the task's subjects", async () => {
	const happened: any[] = [];
	const d = fixture();
	setAbout(d, 1, [{ provider: "world", id: "8", name: "Blue hatchback" }, { provider: "world", id: "5", name: "Harbor Mutual" }], START);
	await start(d, { subjects: world(happened) });
	// The table offers it; each row by its facts, as ToolBelt reads them.
	expect(tree().children[0].actions.map((x: any) => x.id)).toContain("record-happening");
	expect(row(1).facts.recordable).toBe(true);
	expect(row(2).facts.recordable).toBeUndefined();
	const result = await event("record-happening", { rowId: "1" });
	expect(result.error).toBeUndefined();
	expect(happened).toEqual([{ title: "Renew the car insurance", subjects: ["8", "5"], notes: "From OnTrack #1." }]);
	expect(JSON.stringify(result.toasts)).toContain("Recorded in World: Renew the car insurance");
});

test("World's refusal to record shows as the event's error", async () => {
	const d = fixture();
	setAbout(d, 1, [{ provider: "world", id: "8", name: "Blue hatchback" }], START);
	await start(d, {
		subjects: {
			state: { state: "available", provider: WORLD },
			methods: {
				list: () => ({ subjects: SUBJECTS, total: 3 }),
				recordHappening: () => {
					throw new ServiceCallError("invalid", "That person or thing is no longer in World.");
				},
			},
		},
	});
	expect((await event("record-happening", { rowId: "1" })).error).toBe("That person or thing is no longer in World.");
});

// ── tasks, as World calls it ──

test("tasks.about answers the open tasks about the caller's subjects", async () => {
	const d = fixture();
	setAbout(d, 1, [{ provider: "world", id: "8", name: "Blue hatchback" }], START);
	setAbout(d, 2, [{ provider: "other", id: "8", name: "Someone else's" }], START);
	await start(d);
	const answer = (await host!.call("tasks", "about", { open: true }, { caller: { plugin: "world", name: "World" } })) as any;
	expect(answer).toEqual({ ok: true, data: { tasks: [{ id: "1", number: 1, title: "Renew the car insurance", state: "inbox", stateLabel: "Inbox", done: false, due: "2027-02-15", subjects: ["8"] }] } });
	expect(((await host!.call("tasks", "about", { subjects: ["5"] }, { caller: { plugin: "world" } })) as any).data.tasks).toEqual([]);
	expect(await host!.call("tasks", "about", { subjects: "8" }, { caller: { plugin: "world" } })).toMatchObject({ ok: false, error: { code: "invalid" } });
	expect(await host!.forget("tasks", { plugin: "world" })).toEqual({ ok: true });
});

test("tasks.create makes a task in To do about the caller's subjects, named as World names them", async () => {
	await start();
	const made = (await host!.call("tasks", "create", { title: "Renew Car insurance", subjects: ["5", "8"], due: "2027-03-01", notes: "Policy HM-2231-A." }, { caller: { plugin: "world", name: "World" } })) as any;
	expect(made).toEqual({ ok: true, data: { id: "3", number: 3 } });
	const task = saved.at(-1)!.tasks.find((t) => t.id === 3)!;
	expect(task).toMatchObject({ name: "Renew Car insurance", due: "2027-03-01", desc: "Policy HM-2231-A.", state: "todo" });
	expect(task.about).toEqual([
		{ provider: "world", id: "5", name: "Harbor Mutual" },
		{ provider: "world", id: "8", name: "Blue hatchback" },
	]);
	expect(rows().some((r) => r.id === "3")).toBe(true);
	// Refused as OnTrack would refuse it, with nothing made.
	const count = saved.length;
	expect(await host!.call("tasks", "create", { title: "Later", due: "someday", subjects: [] }, { caller: { plugin: "world" } })).toMatchObject({ ok: false, error: { code: "invalid" } });
	expect(await host!.call("tasks", "create", { subjects: ["8"] }, { caller: { plugin: "world" } })).toMatchObject({ ok: false, error: { code: "invalid", message: expect.stringContaining("needs a name") } });
	expect(saved.length).toBe(count);
});
