import { afterEach, expect, test } from "bun:test";
import { PERSON, ServiceCallError, type Node, type PluginMessage, type ServiceState } from "@toolbelt/sdk";
import { fakeHost, type FakeService } from "@toolbelt/sdk/testing";
import { addTask, addUpdate, seed, type Data } from "../src/model";
import { batches, HINT, itemOf, queryOf } from "../src/meaning";
import { ontrack } from "../src/plugin";
import { MEANING_SECTION, MEANING_SHOWN } from "../src/ui";

const START = new Date(2026, 10, 14, 12, 0).getTime();
const CAPS = ["agent.declared-map", "ui.core", "ui.action-key", "lifecycle", "ui.split-action", "ui.rich-fields", "ui.row-select", "ui.row-reorder", "ui.modifier-keys", "ui.timeline", "ui.row-pane", "ui.composer", "navigate", "move-on", "ui.lines", "agent.lists", "event.unchanged", "services"];
const AGENT = "agent:meaning";
const AVAILABLE: ServiceState = { state: "available", provider: { id: "retrieval", name: "Retrieval", version: "0.1.0", api: "1.0.0" } };

let host: ReturnType<typeof fakeHost> | undefined;
afterEach(() => {
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	host?.close();
	host = undefined;
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

/** A Retrieval stand-in: what it holds, and what a search answers (`answer`). */
function fakeRetrieval(answer: (query: string) => { mode: "meaning" | "words"; ids: string[] } = () => ({ mode: "meaning", ids: [] })) {
	const items = new Map<string, { title: string; text: string }>();
	const service: FakeService = {
		state: AVAILABLE,
		methods: {
			upsert: (p: any) => {
				for (const i of p.items) items.set(i.id, { title: i.title, text: i.text });
				return { changed: p.items.length };
			},
			remove: (p: any) => ({ removed: p.ids.filter((id: string) => items.delete(id)).length }),
			status: () => ({ state: "ready", model: "fake", dims: 4, items: items.size, chunks: items.size, embedded: items.size }),
			clear: () => void items.clear(),
			search: (p: any) => {
				const { mode, ids } = answer(p.query);
				return { mode, hits: ids.slice(0, p.limit).map((id) => ({ id, title: items.get(id)?.title ?? "", passage: "", why: ["meaning"], score: 0.5 })) };
			},
		},
	};
	return { items, service };
}

function tasks(names: string[]): Data {
	const d = seed();
	for (const name of names) addTask(d, { name, due: "", desc: "", labels: {} }, START);
	return d;
}

async function start(initial: Data, services: Record<string, FakeService> = {}) {
	host = fakeHost(ontrack({ load: () => structuredClone(initial), save: () => {}, now: () => START, readAfterMs: 50, meaningAfterMs: 0, meaningRetryMs: 100 }), { services });
	await host.hello(CAPS);
	await host.open("screen:tasks");
	return host;
}

async function until(check: () => boolean, ms = 2000) {
	const end = Date.now() + ms;
	while (!check()) {
		if (Date.now() > end) throw Error("timed out");
		await Bun.sleep(5);
	}
}

const calls = (method?: string) => host!.serviceCalls.filter((c) => !method || c.method === method);
const tree = (instance: string = PERSON): any =>
	(host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === "screen:tasks" && m.instance === instance).at(-1) as any)?.tree as Node;
const table = (instance?: string) => tree(instance).children[0];
const meantIds = (instance?: string) => (table(instance).rows as any[]).filter((r) => r.group === MEANING_SECTION).map((r) => r.id);
const search = (query: string) => host!.setView("screen:tasks", PERSON, { search: query });

test("the index gets every task but archived ones, then only what changed, in order", async () => {
	const d = tasks(["Book the dentist", "Renew car insurance", "Old idea"]);
	addUpdate(d, 2, "Quote came in at 420", START);
	d.tasks.find((t) => t.id === 3)!.archived = true;
	const r = fakeRetrieval();
	await start(d, { retrieval: r.service });
	await until(() => calls("status").length === 1);
	expect(calls().map((c) => c.method)).toEqual(["upsert", "status"]);
	expect(calls("upsert")[0]!.params).toEqual({
		items: [
			{ id: "1", title: "Book the dentist", text: "" },
			{ id: "2", title: "Renew car insurance", text: "Quote came in at 420" },
		],
	});
	// An update sends that task again, nothing else.
	await host!.event("screen:tasks", "add-update", { rowId: "1", text: "Called, they open at 9" });
	await until(() => calls("upsert").length === 2);
	expect(calls("upsert")[1]!.params).toEqual({ items: [{ id: "1", title: "Book the dentist", text: "Called, they open at 9" }] });
	// Archiving takes it out; deleting too.
	await host!.event("screen:tasks", "archive", { rowId: "1" });
	await until(() => calls("remove").length === 1);
	expect(calls("remove")[0]!.params).toEqual({ ids: ["1"] });
	await host!.event("screen:tasks", "delete", { rowId: "2" });
	await host!.event("screen:tasks", "delete-task", { dialog: "delete" });
	await until(() => calls("remove").length === 2);
	expect(calls("remove")[1]!.params).toEqual({ ids: ["2"] });
	expect([...r.items.keys()]).toEqual([]);
	// Changing the view changes nothing in the index.
	const before = calls().filter((c) => c.method !== "search").length;
	await search("dentist");
	await Bun.sleep(20);
	expect(calls().filter((c) => c.method !== "search")).toHaveLength(before);
});

test("an index with more than OnTrack has (tasks deleted while it was away) starts over", async () => {
	const r = fakeRetrieval();
	r.items.set("99", { title: "Deleted long ago", text: "" });
	await start(tasks(["Book the dentist"]), { retrieval: r.service });
	await until(() => calls("upsert").length === 2);
	expect(calls().map((c) => c.method)).toEqual(["upsert", "status", "clear", "upsert"]);
	expect([...r.items.keys()]).toEqual(["1"]);
});

test("a big list goes in batches; a provider coming back, or another one, gets everything again", async () => {
	const r = fakeRetrieval();
	await start(tasks(Array.from({ length: 60 }, (_, i) => `Task ${i + 1}`)), { retrieval: r.service });
	await until(() => calls("status").length === 1);
	expect(calls("upsert").map((c) => (c.params as any).items.length)).toEqual([50, 10]);
	expect(r.items.size).toBe(60);
	await host!.serviceState("retrieval", { state: "unavailable", reason: "Retrieval isn't running" });
	await host!.serviceState("retrieval", AVAILABLE);
	await until(() => calls("status").length === 2);
	expect(calls("upsert")).toHaveLength(4);
});

test("a search lists what its words didn't find but its meaning did, after the words' matches", async () => {
	const r = fakeRetrieval((q) => ({ mode: "meaning", ids: q === "teeth" ? ["1", "4", "2", "3", "5"] : ["2"] }));
	const d = tasks(["Book the dentist", "Floss more", "Buy toothpaste", "Teeth whitening offer", "Call mom"]);
	d.tasks.find((t) => t.id === 5)!.state = "settled";
	await start(d, { retrieval: r.service });
	await until(() => calls("status").length === 1);
	await search("teeth");
	await until(() => meantIds().length > 0);
	expect(calls("search").at(-1)!.params).toEqual({ query: "teeth", limit: 20 });
	// #4 matched by words, so it's listed above, once; at most MEANING_SHOWN by meaning.
	expect(table().rows.filter((r: any) => r.group !== MEANING_SECTION).map((r: any) => r.id)).toEqual(["4"]);
	expect(meantIds()).toEqual(["1", "2", "3"].slice(0, MEANING_SHOWN));
	expect(table().sections.at(-1)).toMatchObject({ id: MEANING_SECTION, label: "By meaning", order: false });
	// The filters hold: a settled task stays out while the list shows open ones.
	expect(meantIds()).not.toContain("5");
	// Back to the same search: remembered, no second call.
	await search("");
	await search("teeth");
	expect(calls("search")).toHaveLength(1);
	expect(meantIds()).toEqual(["1", "2", "3"]);
	// No search, or one too short or only a number: no meaning asked.
	await search("te");
	await search("#3");
	expect(calls("search")).toHaveLength(1);
	expect(table().sections ?? []).not.toContainEqual(expect.objectContaining({ id: MEANING_SECTION }));
});

test("without the service the screen is as it was; not allowed, a quiet line says where", async () => {
	const d = tasks(["Book the dentist", "Call mom"]);
	await start(d);
	await search("teeth");
	const without = table();
	expect(without.empty).toMatchObject({ title: "No matching tasks", description: "Change the search or filters." });
	expect(calls()).toEqual([]);
	host!.close();

	// Installed, not allowed: nothing is sent; a search says where to allow it.
	const r = fakeRetrieval();
	await start(d, { retrieval: { ...r.service, state: { state: "unauthorized", reason: "Allow OnTrack…", provider: AVAILABLE.provider } } });
	await search("teeth");
	expect(table().empty.description).toBe(`Change the search or filters. ${HINT}.`);
	await search("mom");
	expect(table().sections.at(-1)).toEqual({ id: MEANING_SECTION, label: "By meaning", icon: "sparkles", order: false, empty: HINT });
	expect(calls()).toEqual([]);

	// Allowed: the index fills and the hint goes.
	await host!.serviceState("retrieval", AVAILABLE);
	await until(() => calls("status").length === 1);
	expect(r.items.size).toBe(2);
	expect(JSON.stringify(tree())).not.toContain(HINT);
});

test("a provider that can only match words (its model is down), or fails, adds nothing for now", async () => {
	let mode: "meaning" | "words" = "words";
	const words = fakeRetrieval(() => ({ mode, ids: ["1"] }));
	await start(tasks(["Book the dentist", "Call mom"]), { retrieval: words.service });
	await search("mom please");
	await until(() => calls("search").length === 1);
	await Bun.sleep(20);
	expect(meantIds()).toEqual([]);
	// Its model back: the open search finds by meaning a while later, without a change to the tasks or the view.
	mode = "meaning";
	await until(() => meantIds().length > 0);
	expect(meantIds()).toEqual(["1"]);
	expect(calls("search")).toHaveLength(2);
	host!.close();

	const failing = fakeRetrieval();
	failing.service.methods!.search = () => {
		throw new ServiceCallError("busy", "Too many searches");
	};
	await start(tasks(["Book the dentist", "Call mom"]), { retrieval: failing.service });
	await search("teeth");
	await until(() => calls("search").length === 1);
	await Bun.sleep(20);
	expect(table().empty.title).toBe("No matching tasks");
});

test("an agent's read of a search has its meaning in it", async () => {
	let release: () => void = () => {};
	const slow = new Promise<void>((r) => (release = r));
	const r = fakeRetrieval(() => ({ mode: "meaning", ids: ["1"] }));
	const search = r.service.methods!.search!;
	r.service.methods!.search = async (p, caller) => {
		await slow;
		return search(p, caller);
	};
	await start(tasks(["Book the dentist", "Call mom"]), { retrieval: r.service });
	await until(() => calls("status").length === 1);
	host!.send({ type: "open", surface: "screen:tasks", instance: AGENT, view: { search: "teeth" } });
	await Bun.sleep(30);
	// Still waiting for the meaning: nothing drawn yet.
	expect(tree(AGENT)).toBeUndefined();
	release();
	await until(() => !!tree(AGENT));
	expect(meantIds(AGENT)).toEqual(["1"]);
});

test("an agent's read doesn't wait long for a provider that doesn't answer", async () => {
	const r = fakeRetrieval();
	r.service.methods!.search = () => new Promise(() => {});
	await start(tasks(["Book the dentist"]), { retrieval: r.service });
	await until(() => calls("status").length === 1);
	const started = Date.now();
	host!.send({ type: "open", surface: "screen:tasks", instance: AGENT, view: { search: "teeth" } });
	await until(() => !!tree(AGENT), 4000);
	expect(Date.now() - started).toBeLessThan(3000);
	expect(meantIds(AGENT)).toEqual([]);
});

test("items, queries and batches", () => {
	const d = tasks(["Plan the trip"]);
	const t = d.tasks[0]!;
	t.desc = "  Rome in May ";
	addUpdate(d, t.id, "Flights booked", START);
	expect(itemOf(t)).toEqual({ id: "1", title: "Plan the trip", text: "Rome in May\n\nFlights booked" });
	t.desc = "x".repeat(70_000);
	expect(itemOf(t)!.text.length).toBe(64_000);
	t.archived = true;
	expect(itemOf(t)).toBeUndefined();
	expect([queryOf("  ab "), queryOf("#12"), queryOf("12"), queryOf(" car ")]).toEqual([undefined, undefined, undefined, "car"]);
	expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
	expect(batches(["aaaa", "bbbb", "cc"], 10, 14)).toEqual([["aaaa", "bbbb"], ["cc"]]);
});
