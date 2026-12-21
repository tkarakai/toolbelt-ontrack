// Service change signals (`services.changes`) on the SDK's fake host: OnTrack tells consumers of
// `tasks` which tasks changed, and asks World for its catalog again when World says its subjects did.
import { afterEach, expect, test } from "bun:test";
import { PERSON, type Context, type PluginMessage } from "@toolbelt/sdk";
import { LIMITS } from "@toolbelt/sdk/package";
import { fakeHost, type FakeService } from "@toolbelt/sdk/testing";
import { addTask, seed, setAbout, type Data } from "../src/model";
import { ontrack } from "../src/plugin";
import { CHANGE_IDS, taskChanges, TASKS_API } from "../src/subjects";
import manifest from "../toolbelt.json";

const START = new Date(2026, 11, 19, 12, 0).getTime();
const BASE = ["agent.declared-map", "ui.core", "ui.action-key", "lifecycle", "ui.split-action", "ui.rich-fields", "ui.row-select", "ui.row-reorder", "ui.modifier-keys", "ui.timeline", "ui.row-pane", "ui.composer", "navigate", "move-on", "ui.lines", "agent.lists", "event.unchanged", "services"];
const CAPS = [...BASE, "services.changes"];
const WORLD = { id: "world", name: "World", version: "0.3.0", api: "1.3.0" };
const SUBJECTS = [
	{ id: "1", name: "Me", label: "Me", kind: "person", kindLabel: "Person", archived: false, self: true },
	{ id: "8", name: "Blue hatchback", label: "Blue hatchback", kind: "vehicle", kindLabel: "Vehicle", archived: false, self: false },
	{ id: "5", name: "Harbor Mutual", label: "Harbor Mutual", kind: "organization", kindLabel: "Organization", archived: false, self: false },
];

let host: ReturnType<typeof fakeHost> | undefined;
let saved: Data[] = [];
/** How many change signals the test has looked at (`sent`). */
let seen = 0;
afterEach(async () => {
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	await host?.close();
	host = undefined;
	saved = [];
	seen = 0;
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

/** World, faked: its catalog (a list it may grow), and how often OnTrack asked for it. */
function world(subjects: object[] = SUBJECTS, listed = { n: 0 }): FakeService {
	return {
		state: { state: "available", provider: WORLD },
		methods: {
			list: () => (listed.n++, { subjects, total: subjects.length }),
			get: (params: any) => ({ subjects: (subjects as { id: string }[]).filter((s) => params.ids.includes(s.id)) }),
		},
	};
}

/** #1 and #2 are about World's subjects, #3 about nothing. */
function fixture() {
	const d = seed();
	addTask(d, { name: "Renew the car insurance", due: "2027-02-15", desc: "", labels: {} }, START);
	addTask(d, { name: "Wash the car", due: "", desc: "", labels: {} }, START);
	addTask(d, { name: "Book the vet", due: "", desc: "", labels: {} }, START);
	setAbout(d, 1, [{ provider: "world", id: "5", name: "Harbor Mutual" }], START);
	setAbout(d, 2, [{ provider: "world", id: "8", name: "Blue hatchback" }], START);
	return d;
}

async function start(initial: Data = fixture(), caps = CAPS, services: Record<string, FakeService> = { subjects: world() }) {
	host = fakeHost(ontrack({ load: () => structuredClone(initial), save: (d) => saved.push(structuredClone(d)), now: () => START, readAfterMs: 50 }), { services });
	await host.hello(caps);
	for (const surface of ["screen:tasks", "screen:labels"]) await host.open(surface);
	await host.idle();
	return host;
}

const tree = (instance = PERSON): any => (host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === "screen:tasks" && m.instance === instance).at(-1) as any)?.tree;
const field = (id: number, f: string) => tree().children[0].rows.find((r: any) => r.id === String(id)).pane.find((n: any) => n.type === "form" && n.id === "task").fields.find((x: any) => x.id === f);
const event = (name: string, payload?: unknown, surface = "screen:tasks") => host!.event(surface, name, payload);
const edit = (id: number, f: string, value: unknown) => event("field", { form: "task", field: f, value, rowId: String(id) });
/** The change signals sent since the last look. */
const sent = () => {
	const all = host!.serviceNotifies.slice(seen);
	seen = host!.serviceNotifies.length;
	return all;
};

test("the contract: tasks 1.2.0, and no more ids at once than ToolBelt takes", () => {
	expect(manifest.services.provides.find((s) => s.id === "tasks")!.api).toBe(TASKS_API);
	expect(manifest.capabilities.optional).toContain("services.changes");
	expect(CHANGE_IDS).toBe(LIMITS.serviceChangeIds);
});

test("a change to a task World can see is sent as its id: renamed, moved, a due date, connected, settled, deleted", async () => {
	await start();
	expect(sent()).toEqual([]);
	await edit(1, "name", "Renew Car insurance");
	expect(sent()).toEqual([{ service: "tasks", ids: ["1"] }]);
	await edit(1, "state", "working");
	expect(sent()).toEqual([{ service: "tasks", ids: ["1"] }]);
	await edit(2, "due", "2027-01-10");
	expect(sent()).toEqual([{ service: "tasks", ids: ["2"] }]);
	// Connected to something else, and connected for the first time.
	await edit(2, "about", [{ key: "thing", value: "Blue hatchback" }, { key: "thing", value: "Me" }]);
	expect(sent()).toEqual([{ service: "tasks", ids: ["2"] }]);
	await edit(3, "about", [{ key: "thing", value: "Me" }]);
	expect(sent()).toEqual([{ service: "tasks", ids: ["3"] }]);
	expect(saved.at(-1)!.tasks.find((t) => t.id === 3)!.about).toEqual([{ provider: "world", id: "1", name: "Me" }]);
	const settled = await event("settle", { rowId: "1" });
	expect(sent()).toEqual([{ service: "tasks", ids: ["1"] }]);
	// Undo puts it back: that's a change too.
	await event("undo", (settled.toasts.at(-1) as any).action.payload);
	expect(sent()).toEqual([{ service: "tasks", ids: ["1"] }]);
	await event("delete", { rowId: "2" });
	expect(sent()).toEqual([]);
	await event("delete-task", { dialog: "delete" });
	expect(sent()).toEqual([{ service: "tasks", ids: ["2"] }]);
	expect(saved.at(-1)!.tasks.some((t) => t.id === 2)).toBe(false);
	// Disconnected: World no longer sees it, which is a change for World.
	await edit(3, "about", []);
	expect(sent()).toEqual([{ service: "tasks", ids: ["3"] }]);
	// A person's change isn't an answer to anyone's call.
	expect(host!.serviceNotifies.every((n) => n.answering === undefined)).toBe(true);
});

test("a change no answer shows sends nothing: a label, a description, a task about nothing", async () => {
	await start();
	const count = saved.length;
	await edit(1, "desc", "Policy HM-2231-A.");
	await edit(3, "name", "Book the vet for Pepper");
	await edit(3, "state", "working");
	await event("new-label", undefined, "screen:labels");
	await event("field", { form: "label", field: "name", value: "Area" }, "screen:labels");
	await event("save-label", { dialog: "label" }, "screen:labels");
	expect(saved.length).toBeGreaterThan(count + 3);
	expect(saved.at(-1)!.labels.at(-1)).toMatchObject({ name: "Area" });
	expect(sent()).toEqual([]);
});

test("without services.changes, nothing is sent and changes save as before", async () => {
	await start(fixture(), BASE);
	await edit(1, "state", "working");
	await event("settle", { rowId: "2" });
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)!.state).toBe("working");
	expect(saved.at(-1)!.tasks.find((t) => t.id === 2)!.state).toBe("settled");
	expect(host!.serviceNotifies).toEqual([]);
	expect(host!.messages.some((m) => m.type === "service-notify")).toBe(false);
});

test("more tasks changed at once than one signal carries: anything may have changed", () => {
	const notified: unknown[] = [];
	const c = { capabilities: new Set(["services.changes"]), services: { notify: (service: string, change: unknown) => (notified.push([service, change]), true) } } as unknown as Context;
	const d = fixture();
	const changes = taskChanges();
	changes.loaded(d);
	const connect = (n: number) => {
		for (let i = 0; i < n; i++) setAbout(d, addTask(d, { name: `Step ${i + 1}`, due: "", desc: "", labels: {} }, START).id, [{ provider: "world", id: "8", name: "Blue hatchback" }], START);
	};
	connect(CHANGE_IDS);
	changes.saved(d, c);
	expect(notified).toEqual([["tasks", { ids: Array.from({ length: CHANGE_IDS }, (_, i) => String(i + 4)) }]]);
	connect(CHANGE_IDS + 1);
	changes.saved(d, c);
	expect(notified.at(-1)).toEqual(["tasks", {}]);
	// Saved again unchanged: nothing to say.
	changes.saved(d, c);
	expect(notified).toHaveLength(2);
});

test("a task World makes through tasks.create is sent as World's own change", async () => {
	await start();
	const made = (await host!.call("tasks", "create", { title: "Renew Car insurance", subjects: ["5"] }, { caller: { plugin: "world", name: "World" } })) as any;
	expect(made).toEqual({ ok: true, data: { id: "4", number: 4 } });
	expect(sent()).toEqual([{ service: "tasks", ids: ["4"], answering: { plugin: "world", name: "World", repo: "example/caller" } }]);
	// Asking makes no change, and sends nothing.
	await host!.call("tasks", "about", {}, { caller: { plugin: "world" } });
	expect(sent()).toEqual([]);
});

test("World saying its subjects changed asks for the catalog again, and World connection offers what's new", async () => {
	const subjects = [...SUBJECTS];
	const listed = { n: 0 };
	await start(fixture(), CAPS, { subjects: world(subjects, listed) });
	expect(field(1, "about").keys[0].values).toEqual(["Me", "Blue hatchback", "Harbor Mutual"]);
	const asked = listed.n;
	const renders = host!.messages.filter((m) => m.type === "render").length;
	subjects.push({ id: "9", name: "Pepper", label: "Pepper", kind: "pet", kindLabel: "Pet", archived: false, self: false });
	await host!.serviceChange("subjects", { ids: ["9"] });
	await host!.idle();
	expect(listed.n).toBe(asked + 1);
	expect(host!.messages.filter((m) => m.type === "render").length).toBeGreaterThan(renders);
	expect(field(1, "about").keys[0].values).toEqual(["Me", "Blue hatchback", "Harbor Mutual", "Pepper"]);
	// OnTrack's own change (Record what happened makes an event it doesn't hold yet) asks too.
	subjects[1] = { ...subjects[1]!, label: "Blue hatchback (sold)" };
	await host!.serviceChange("subjects", { all: true, yours: true });
	await host!.idle();
	expect(listed.n).toBe(asked + 2);
	expect(field(1, "about").keys[0].values).toContain("Blue hatchback (sold)");
	// Nothing new: asked, and nothing drawn again.
	const before = host!.messages.filter((m) => m.type === "render").length;
	await host!.serviceChange("subjects", { ids: ["1"] });
	await host!.idle();
	expect(listed.n).toBe(asked + 3);
	expect(host!.messages.filter((m) => m.type === "render").length).toBe(before);
});

test("a change while the catalog is being asked for asks again once that answer is in", async () => {
	const subjects = [...SUBJECTS];
	const answers: (() => void)[] = [];
	// World answers with its subjects as they were when asked.
	const list = () => {
		const then = [...subjects];
		return new Promise((resolve) => answers.push(() => resolve({ subjects: then, total: then.length })));
	};
	host = fakeHost(ontrack({ load: () => fixture(), save: (d) => saved.push(structuredClone(d)), now: () => START }), { services: { subjects: { state: { state: "available", provider: WORLD }, methods: { list } } } });
	await host.hello(CAPS);
	await host.open("screen:tasks");
	await Bun.sleep(5);
	// The first ask is under way when World says Pepper was added.
	expect(answers).toHaveLength(1);
	subjects.push({ id: "9", name: "Pepper", label: "Pepper", kind: "pet", kindLabel: "Pet", archived: false, self: false });
	const change = host.serviceChange("subjects", { ids: ["9"] });
	await Bun.sleep(5);
	expect(answers).toHaveLength(1);
	answers[0]!();
	await Bun.sleep(5);
	expect(field(1, "about").keys[0].values).not.toContain("Pepper");
	expect(answers).toHaveLength(2);
	answers[1]!();
	await change;
	await host.idle();
	expect(field(1, "about").keys[0].values).toContain("Pepper");
});
