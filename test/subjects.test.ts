// What tasks are about (subjects.ts) on the SDK's fake host: OnTrack's About field over a fake
// `subjects` provider (World), Record what happened, and the `tasks` service as World calls it.
import { afterEach, expect, test } from "bun:test";
import { PERSON, ServiceCallError, type PluginMessage } from "@toolbelt/sdk";
import { fakeHost, type FakeService } from "@toolbelt/sdk/testing";
import { addTask, parseData, seed, setAbout, type Data } from "../src/model";
import { ontrack } from "../src/plugin";

const START = new Date(2026, 11, 19, 12, 0).getTime();
const CAPS = ["agent.declared-map", "ui.core", "ui.action-key", "lifecycle", "ui.split-action", "ui.rich-fields", "ui.row-select", "ui.row-reorder", "ui.modifier-keys", "ui.timeline", "ui.row-pane", "ui.composer", "navigate", "move-on", "ui.lines", "agent.lists", "event.unchanged", "services"];
const WORLD = { id: "world", name: "World", version: "0.0.0", api: "1.0.0" };
const WORLD_1_1 = { ...WORLD, version: "0.2.0", api: "1.1.0" };
/** World 0.5: its subjects 1.6 names events `event` and records them with `recordEvent`. */
const WORLD_1_6 = { ...WORLD, version: "0.5.0", api: "1.6.0" };
const SUBJECTS = [
	{ id: "1", name: "Me", label: "Me", kind: "person", kindLabel: "Person", archived: false, self: true },
	{ id: "8", name: "Blue hatchback", label: "Blue hatchback", kind: "vehicle", kindLabel: "Vehicle", archived: false, self: false },
	{ id: "5", name: "Harbor Mutual", label: "Harbor Mutual", kind: "organization", kindLabel: "Organization", archived: false, self: false },
];

/** World 0.5's catalog: people and things, arrangements (one ended) and an event, with their types. */
const TYPED = [
	{ id: "1", type: "thing", typeLabel: "Person or thing", name: "Me", label: "Me", kind: "1", kindLabel: "Person", icon: "user", archived: false, self: true },
	{ id: "8", type: "thing", typeLabel: "Person or thing", name: "Blue hatchback", label: "Blue hatchback", kind: "3", kindLabel: "Vehicle", icon: "car", archived: false, self: false },
	{ id: "20", type: "arrangement", typeLabel: "Arrangement", name: "Car insurance", label: "Car insurance", kind: "9", kindLabel: "Insurance", icon: "shield", archived: false, self: false },
	{ id: "21", type: "arrangement", typeLabel: "Arrangement", name: "Old lease", label: "Old lease", kind: "10", archived: true, self: false },
	{ id: "30", type: "event", typeLabel: "Event", name: "Windshield claim", label: "Windshield claim, Sep 15, 2026", kind: "", kindLabel: "Event", archived: false, self: false, date: "2026-09-15" },
];

let host: ReturnType<typeof fakeHost> | undefined;
let saved: Data[] = [];
afterEach(async () => {
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	await host?.close();
	host = undefined;
	saved = [];
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

/** World 0.2–0.4's catalog of the same: before subjects 1.6 an event was typed `happening`. */
const TYPED_OLD = TYPED.map((s) => (s.type === "event" ? { ...s, type: "happening", typeLabel: "Happening", kindLabel: "Happening" } : s));

/**
 * World, faked: its catalog, and the events asked of it, by the method its API has: `recordEvent`
 * from 1.6, `recordHappening` before (an older World has no `recordEvent`: it answers `unknown`).
 */
function world(happened: unknown[] = [], subjects: object[] = SUBJECTS, provider = WORLD): FakeService {
	const record = (params: any) => {
		happened.push(params);
		return { id: "77" };
	};
	return {
		state: { state: "available", provider },
		methods: {
			list: () => ({ subjects, total: subjects.length }),
			get: (params: any) => ({ subjects: (subjects as { id: string }[]).filter((s) => params.ids.includes(s.id)) }),
			...(provider.api >= "1.6" ? { recordEvent: record } : { recordHappening: record }),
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

// ── World connection ──

test("a task's World connection picks from World's people and things, and keeps their names", async () => {
	await start();
	const about = field(1, "about");
	expect(about.label).toBe("World connection");
	expect(about.keys.map((k: any) => [k.key, k.label, k.values, k.multiple, k.catalog])).toEqual([["thing", "Person or thing", ["Me", "Blue hatchback", "Harbor Mutual"], true, "subjects-thing"]]);
	expect(tree().tagCatalogs["subjects-thing"].details["Blue hatchback"]).toEqual({ title: "Blue hatchback", icon: "box", sub: "Vehicle" });
	expect(row(1).facts).toMatchObject({ subjects: true });
	expect(row(1).facts.recordable).toBeUndefined();
	await event("field", { form: "task", field: "about", value: [{ key: "thing", value: "Blue hatchback" }, { key: "thing", value: "Harbor Mutual" }], rowId: "1" });
	expect(saved.at(-1)!.tasks[0].about).toEqual([
		{ provider: "world", id: "8", name: "Blue hatchback" },
		{ provider: "world", id: "5", name: "Harbor Mutual" },
	]);
	expect(field(1, "about").value).toEqual([{ key: "thing", value: "Blue hatchback" }, { key: "thing", value: "Harbor Mutual" }]);
	expect(row(1).facts).toMatchObject({ subjects: true, recordable: true });
	expect((await event("field", { form: "task", field: "about", value: [{ key: "thing", value: "Pepper" }], rowId: "1" })).error).toBe('Person or thing has no "Pepper" to choose.');
	expect((await event("field", { form: "task", field: "about", value: [{ key: "place", value: "Home" }], rowId: "1" })).error).toBe("Choose person or thing.");
	await event("field", { form: "task", field: "about", value: [], rowId: "1" });
	expect(saved.at(-1)!.tasks[0].about).toBeUndefined();
});

test("a 1.0 provider is asked for its people and things alone; a 1.1 provider for arrangements and events too, named as its API names them", async () => {
	const asked: any[] = [];
	const list = (params: any) => (asked.push(params), { subjects: SUBJECTS, total: 3 });
	await start(fixture(), { subjects: { state: { state: "available", provider: WORLD }, methods: { list } } });
	expect(asked).toEqual([{ limit: 500 }]);
	await host!.close();
	await start(fixture(), { subjects: { state: { state: "available", provider: WORLD_1_1 }, methods: { list } } });
	// Before 1.6 World called events happenings.
	expect(asked.at(-1)).toEqual({ limit: 500, types: ["thing", "arrangement", "happening"] });
	await host!.close();
	await start(fixture(), { subjects: { state: { state: "available", provider: WORLD_1_6 }, methods: { list } } });
	expect(asked.at(-1)).toEqual({ limit: 500, types: ["thing", "arrangement", "event"] });
});

test("World connection asks the type first, then which: people and things, arrangements, events", async () => {
	await start(fixture(), { subjects: world([], TYPED, WORLD_1_6) });
	expect(field(1, "about").keys.map((k: any) => [k.key, k.label, k.values])).toEqual([
		["thing", "Person or thing", ["Me", "Blue hatchback"]],
		["arrangement", "Arrangement", ["Car insurance", "Old lease"]],
		["event", "Event", ["Windshield claim, Sep 15, 2026"]],
	]);
	const catalogs = tree().tagCatalogs;
	expect(catalogs["subjects-arrangement"].details["Car insurance"]).toEqual({ title: "Car insurance", icon: "shield", sub: "Insurance" });
	expect(catalogs["subjects-arrangement"].details["Old lease"]).toMatchObject({ icon: "handshake", meta: "Ended" });
	expect(catalogs["subjects-event"].details["Windshield claim, Sep 15, 2026"]).toMatchObject({ icon: "history", meta: "Sep 15, 2026" });
	// Several of each, kept with their types.
	await event("field", { form: "task", field: "about", value: [{ key: "arrangement", value: "Car insurance" }, { key: "thing", value: "Blue hatchback" }, { key: "event", value: "Windshield claim, Sep 15, 2026" }], rowId: "1" });
	expect(saved.at(-1)!.tasks[0].about).toEqual([
		{ provider: "world", id: "20", name: "Car insurance", type: "arrangement" },
		{ provider: "world", id: "8", name: "Blue hatchback", type: "thing" },
		{ provider: "world", id: "30", name: "Windshield claim", type: "event" },
	]);
	expect(field(1, "about").value).toEqual([{ key: "arrangement", value: "Car insurance" }, { key: "thing", value: "Blue hatchback" }, { key: "event", value: "Windshield claim, Sep 15, 2026" }]);
});

test("coming into view asks World again, so a person or thing added there can be chosen", async () => {
	const subjects = [...SUBJECTS];
	await start(fixture(), { subjects: world([], subjects) }, [...CAPS, "in-view"]);
	expect(field(1, "about").keys[0].values).toHaveLength(3);
	subjects.push({ id: "9", name: "Pepper", label: "Pepper", kind: "pet", kindLabel: "Pet", archived: false, self: false });
	await host!.inView({ plugin: "world", screen: "things" });
	await host!.idle();
	expect(field(1, "about").keys[0].values).toHaveLength(3);
	await host!.inView({ plugin: "ontrack", screen: "tasks" });
	await Bun.sleep(10);
	await host!.idle();
	expect(field(1, "about").keys[0].values).toEqual(["Me", "Blue hatchback", "Harbor Mutual", "Pepper"]);
});

test("New task's World connection sets what the new task is connected to", async () => {
	await start(fixture(), { subjects: world([], TYPED, WORLD_1_6) });
	await event("new-task", {});
	const dialog = tree().dialog;
	const about = dialog.children.at(-1).fields.find((f: any) => f.id === "about");
	expect(about.keys.map((k: any) => k.key)).toEqual(["thing", "arrangement", "event"]);
	await event("field", { form: "task-draft", field: "name", value: "Renew it" });
	await event("field", { form: "task-draft", field: "about", value: [{ key: "arrangement", value: "Car insurance" }] });
	expect(tree().dialog.children.at(-1).fields.find((f: any) => f.id === "about").value).toEqual([{ key: "arrangement", value: "Car insurance" }]);
	expect((await event("field", { form: "task-draft", field: "about", value: [{ key: "arrangement", value: "Gone" }] })).error).toBe('Arrangement has no "Gone" to choose.');
	expect((await event("save", { dialog: "task" })).error).toBeUndefined();
	expect(saved.at(-1)!.tasks.find((t) => t.name === "Renew it")!.about).toEqual([{ provider: "world", id: "20", name: "Car insurance", type: "arrangement" }]);
});

test("without World, World connection shows only on tasks connected to something, by the names they hold", async () => {
	const d = fixture();
	setAbout(d, 1, [{ provider: "world", id: "8", name: "Blue hatchback" }, { provider: "world", id: "20", name: "Car insurance", type: "arrangement" }], START);
	await start(d, { subjects: { state: { state: "unavailable", reason: "No installed plugin provides subjects." } } });
	expect(field(1, "about").keys.map((k: any) => [k.key, k.values])).toEqual([
		["thing", ["Blue hatchback"]],
		["arrangement", ["Car insurance"]],
	]);
	expect(field(1, "about").value).toEqual([{ key: "thing", value: "Blue hatchback" }, { key: "arrangement", value: "Car insurance" }]);
	expect(field(2, "about")).toBeUndefined();
	expect(row(1).facts.recordable).toBeUndefined();
	await event("new-task", {});
	expect(tree().dialog.children.at(-1).fields.some((f: any) => f.id === "about")).toBe(false);
	// Gone from World's catalog, a subject says so, under its type.
	await host!.close();
	await start(d, { subjects: world([], SUBJECTS.filter((s) => s.id !== "8")) });
	expect(field(1, "about").keys.map((k: any) => [k.key, k.values])).toEqual([
		["thing", ["Me", "Harbor Mutual", "Blue hatchback (not in World)"]],
		["arrangement", ["Car insurance (not in World)"]],
	]);
	expect(tree().tagCatalogs["subjects-arrangement"].details["Car insurance (not in World)"]).toMatchObject({ meta: "Not in World", metaTone: "warning" });
	// Kept as it was when the field saves again.
	await event("field", { form: "task", field: "about", value: [{ key: "thing", value: "Blue hatchback (not in World)" }, { key: "arrangement", value: "Car insurance (not in World)" }, { key: "thing", value: "Me" }], rowId: "1" });
	expect(saved.at(-1)!.tasks[0].about).toEqual([
		{ provider: "world", id: "8", name: "Blue hatchback" },
		{ provider: "world", id: "20", name: "Car insurance", type: "arrangement" },
		{ provider: "world", id: "1", name: "Me" },
	]);
});

test("Record what happened asks World to add an event about the task's subjects", async () => {
	const happened: any[] = [];
	const d = fixture();
	setAbout(d, 1, [{ provider: "world", id: "8", name: "Blue hatchback" }, { provider: "world", id: "5", name: "Harbor Mutual" }], START);
	await start(d, { subjects: world(happened) });
	// The table offers it; each row by its facts, as ToolBelt reads them.
	expect(tree().children[0].actions.map((x: any) => x.id)).toContain("record-event");
	expect(row(1).facts.recordable).toBe(true);
	expect(row(2).facts.recordable).toBeUndefined();
	const result = await event("record-event", { rowId: "1" });
	expect(result.error).toBeUndefined();
	expect(happened).toEqual([{ title: "Renew the car insurance", subjects: ["8", "5"], notes: "From OnTrack #1." }]);
	expect(JSON.stringify(result.toasts)).toContain("Recorded in World: Renew the car insurance");
});

test("Record what happened leaves out the events a task is connected to", async () => {
	const happened: any[] = [];
	const d = fixture();
	setAbout(d, 1, [{ provider: "world", id: "20", name: "Car insurance", type: "arrangement" }, { provider: "world", id: "30", name: "Windshield claim", type: "event" }], START);
	setAbout(d, 2, [{ provider: "world", id: "30", name: "Windshield claim", type: "event" }], START);
	await start(d, { subjects: world(happened, TYPED, WORLD_1_6) });
	expect(row(1).facts.recordable).toBe(true);
	// About an event alone, there's nothing to record it to.
	expect(row(2).facts.recordable).toBeUndefined();
	expect((await event("record-event", { rowId: "1" })).error).toBeUndefined();
	expect(happened).toEqual([{ title: "Renew the car insurance", subjects: ["20"], notes: "From OnTrack #1." }]);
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
	expect((await event("record-event", { rowId: "1" })).error).toBe("That person or thing is no longer in World.");
});

test("a World before subjects 1.6: its happenings are events here, recorded with recordHappening", async () => {
	const happened: any[] = [];
	await start(fixture(), { subjects: world(happened, TYPED_OLD, { ...WORLD_1_1, version: "0.4.0", api: "1.3.0" }) });
	expect(field(1, "about").keys.map((k: any) => [k.key, k.label, k.values])).toEqual([
		["thing", "Person or thing", ["Me", "Blue hatchback"]],
		["arrangement", "Arrangement", ["Car insurance", "Old lease"]],
		["event", "Event", ["Windshield claim, Sep 15, 2026"]],
	]);
	expect(tree().tagCatalogs["subjects-event"].details["Windshield claim, Sep 15, 2026"]).toMatchObject({ icon: "history", sub: "Event", meta: "Sep 15, 2026" });
	await event("field", { form: "task", field: "about", value: [{ key: "thing", value: "Blue hatchback" }, { key: "event", value: "Windshield claim, Sep 15, 2026" }], rowId: "1" });
	expect(saved.at(-1)!.tasks[0].about).toEqual([
		{ provider: "world", id: "8", name: "Blue hatchback", type: "thing" },
		{ provider: "world", id: "30", name: "Windshield claim", type: "event" },
	]);
	// That World records what happened by its old name, without the event.
	expect((await event("record-event", { rowId: "1" })).error).toBeUndefined();
	expect(happened).toEqual([{ title: "Renew the car insurance", subjects: ["8"], notes: "From OnTrack #1." }]);
});

test("a task kept about a happening (before subjects 1.6) is about an event when OnTrack reads it", async () => {
	const d = fixture();
	d.tasks[0]!.about = [
		{ provider: "world", id: "20", name: "Car insurance", type: "arrangement" },
		{ provider: "world", id: "30", name: "Windshield claim", type: "happening" },
	];
	const read = parseData(JSON.parse(JSON.stringify(d)));
	expect(read.tasks[0]!.about).toEqual([
		{ provider: "world", id: "20", name: "Car insurance", type: "arrangement" },
		{ provider: "world", id: "30", name: "Windshield claim", type: "event" },
	]);
	// So World connection shows it as World 0.5 lists it, and Record what happened leaves it out.
	const happened: any[] = [];
	await start(read, { subjects: world(happened, TYPED, WORLD_1_6) });
	expect(field(1, "about").value).toEqual([{ key: "arrangement", value: "Car insurance" }, { key: "event", value: "Windshield claim, Sep 15, 2026" }]);
	expect((await event("record-event", { rowId: "1" })).error).toBeUndefined();
	expect(happened).toEqual([{ title: "Renew the car insurance", subjects: ["20"], notes: "From OnTrack #1." }]);
});

// ── tasks, as World calls it ──

test("a World connection value opens in World, on the screen World says shows it (subjects 1.2)", async () => {
	const WORLD_1_2 = { ...WORLD, version: "0.2.0", api: "1.2.0" };
	const shown = TYPED.map((s) => ({ ...s, screen: s.type === "thing" ? "things" : s.type === "arrangement" ? "arrangements" : "events" }));
	const d = fixture();
	setAbout(d, 1, [{ provider: "world", id: "20", name: "Car insurance", type: "arrangement" }], START);
	await start(d, { subjects: world([], shown, WORLD_1_2) }, [...CAPS, "ui.tag-open", "navigate.plugins"]);
	expect(field(1, "about").open).toMatchObject({ id: "open-connection" });
	const opened = await event("open-connection", { form: "task", field: "about", key: "arrangement", value: "Car insurance", rowId: "1" });
	expect(opened.error).toBeUndefined();
	expect(opened.navigations).toEqual([{ screen: "arrangements", select: "20", plugin: "world" }]);
	// A value World doesn't hold any more has nowhere to open.
	expect((await event("open-connection", { form: "task", field: "about", key: "thing", value: "Pepper", rowId: "1" })).error).toContain("World can't show that");
});

test("World connection values aren't links without navigate.plugins, or from a World that doesn't say where it shows them", async () => {
	const shown = TYPED.map((s) => ({ ...s, screen: "things" }));
	await start(fixture(), { subjects: world([], shown, WORLD_1_6) }, [...CAPS, "ui.tag-open"]);
	expect(field(1, "about").open).toBeUndefined();
	await host!.close();
	await start(fixture(), { subjects: world([], TYPED, WORLD_1_6) }, [...CAPS, "ui.tag-open", "navigate.plugins"]);
	expect(field(1, "about").open).toBeUndefined();
});

test("tasks.about answers the open tasks about the caller's subjects", async () => {
	const d = fixture();
	setAbout(d, 1, [{ provider: "world", id: "8", name: "Blue hatchback" }], START);
	setAbout(d, 2, [{ provider: "other", id: "8", name: "Someone else's" }], START);
	await start(d);
	const answer = (await host!.call("tasks", "about", { open: true }, { caller: { plugin: "world", name: "World" } })) as any;
	expect(answer).toEqual({ ok: true, data: { tasks: [{ id: "1", number: 1, title: "Renew the car insurance", state: "inbox", stateLabel: "Inbox", done: false, due: "2027-02-15", subjects: ["8"], screen: "tasks" }] } });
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

test("tasks.create keeps the subjects' types, asking World for one its catalog doesn't hold", async () => {
	const all = [...TYPED, { id: "31", type: "event", typeLabel: "Event", name: "Flat tire", label: "Flat tire, Dec 18, 2026", kind: "", archived: false, self: false, date: "2026-12-18" }];
	const listed = TYPED;
	await start(fixture(), {
		subjects: {
			state: { state: "available", provider: WORLD_1_6 },
			methods: { list: () => ({ subjects: listed, total: listed.length }), get: (params: any) => ({ subjects: all.filter((s) => params.ids.includes(s.id)) }) },
		},
	});
	const made = (await host!.call("tasks", "create", { title: "Fix the tire", subjects: ["20", "31", "99"] }, { caller: { plugin: "world", name: "World" } })) as any;
	expect(made.ok).toBe(true);
	expect(saved.at(-1)!.tasks.find((t) => t.id === 3)!.about).toEqual([
		{ provider: "world", id: "20", name: "Car insurance", type: "arrangement" },
		{ provider: "world", id: "31", name: "Flat tire", type: "event" },
		{ provider: "world", id: "99", name: "#99" },
	]);
});
