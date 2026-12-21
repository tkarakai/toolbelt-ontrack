import { afterEach, expect, test } from "bun:test";
import { PERSON, ServiceCallError, type Node, type PluginMessage, type ServiceState } from "@toolbelt/sdk";
import { fakeHost, type FakeService } from "@toolbelt/sdk/testing";
import { addTask, addUpdate, seed, type Data } from "../src/model";
import { batches, HINT, itemOf, queryOf, SEARCH_LIMIT, shortReason } from "../src/meaning";
import { ontrack } from "../src/plugin";
import { MEANING_SECTION, MEANING_SHOWN, pickerMeaning, TASK_CATALOG, tasksScreen } from "../src/ui";

const START = new Date(2026, 10, 14, 12, 0).getTime();
const CAPS = ["agent.declared-map", "ui.core", "ui.action-key", "lifecycle", "ui.split-action", "ui.rich-fields", "ui.row-select", "ui.row-reorder", "ui.modifier-keys", "ui.timeline", "ui.row-pane", "ui.composer", "navigate", "move-on", "ui.lines", "agent.lists", "event.unchanged", "services"];
const AGENT = "agent:meaning";
const AVAILABLE: ServiceState = { state: "available", provider: { id: "retrieval", name: "Retrieval", version: "0.1.0", api: "1.0.0" } };

let host: ReturnType<typeof fakeHost> | undefined;
afterEach(async () => {
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	await host?.close();
	host = undefined;
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

/** A Retrieval stand-in: what it holds, and what a search answers (`answer`). */
function fakeRetrieval(answer: (query: string) => { mode: "meaning" | "words"; ids: string[]; reason?: string } = () => ({ mode: "meaning", ids: [] })) {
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
				const { mode, ids, reason } = answer(p.query);
				return { mode, ...(reason && { reason }), hits: ids.slice(0, p.limit).map((id) => ({ id, title: items.get(id)?.title ?? "", passage: "", why: ["meaning"], score: 0.5 })) };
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
/** The line the By meaning section shows (beside the words' matches) or the empty list's text ends with. */
const lineOf = (page: any): string | undefined => {
	const t = page.children[0];
	const section = t.sections?.find((s: any) => s.id === MEANING_SECTION);
	if (section || t.rows.length) return section?.empty;
	return /^Change the search or filters\. (.+)\.$/.exec(t.empty.description)?.[1];
};
const line = (instance?: string) => lineOf(tree(instance));
const KEY = "Finding by words only: oMLX refused the API key. Fix it on Retrieval's screen";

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
	expect(calls("search").at(-1)!.params).toEqual({ query: "teeth", limit: SEARCH_LIMIT });
	expect(SEARCH_LIMIT).toBe(50);
	// #4 matched by words, so it's listed above, once; the rest by meaning, the closest first.
	expect(table().rows.filter((r: any) => r.group !== MEANING_SECTION).map((r: any) => r.id)).toEqual(["4"]);
	expect(meantIds()).toEqual(["1", "2", "3", "5"]);
	expect(table().sections.at(-1)).toMatchObject({ id: MEANING_SECTION, label: "By meaning", order: false });
	// The filters hold: a settled task stays out while the list shows open ones.
	await host!.setView("screen:tasks", PERSON, { search: "teeth", filters: { "workflow-state": ["inbox"] } });
	expect(meantIds()).toEqual(["1", "2", "3"]);
	await host!.setView("screen:tasks", PERSON, { search: "teeth", filters: { "workflow-state": [] } });
	// Back to the same search: remembered, no second call.
	await search("");
	await search("teeth");
	expect(calls("search")).toHaveLength(1);
	expect(meantIds()).toEqual(["1", "2", "3", "5"]);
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
	await host!.close();

	// Installed, not allowed: nothing is sent; a search says where to allow it.
	const r = fakeRetrieval();
	await start(d, { retrieval: { ...r.service, state: { state: "unauthorized", reason: "Allow OnTrack…", provider: AVAILABLE.provider } } });
	await search("teeth");
	expect(table().empty.description).toBe(`Change the search or filters. ${HINT}.`);
	await search("mom");
	expect(table().sections.at(-1)).toEqual({ id: MEANING_SECTION, label: "By meaning", icon: "sparkles", order: false, add: false, empty: HINT });
	expect(calls()).toEqual([]);

	// Allowed: the index fills and the hint goes.
	await host!.serviceState("retrieval", AVAILABLE);
	await until(() => calls("status").length === 1);
	expect(r.items.size).toBe(2);
	expect(JSON.stringify(tree())).not.toContain(HINT);
});

test("a search lists up to 20 by meaning, after the words' matches and within the filters", async () => {
	const names = Array.from({ length: 40 }, (_, i) => `Errand ${i + 1}`);
	const r = fakeRetrieval(() => ({ mode: "meaning", ids: Array.from({ length: 40 }, (_, i) => String(40 - i)) }));
	const d = tasks(names);
	// The closest one is settled (filtered out) and the next is a words' match: both stay out of By meaning.
	d.tasks.find((t) => t.id === 40)!.state = "settled";
	d.tasks.find((t) => t.id === 39)!.name = "Get chores done";
	await start(d, { retrieval: r.service });
	await until(() => calls("status").length === 1);
	await host!.setView("screen:tasks", PERSON, { search: "chores", filters: { "workflow-state": ["inbox"] } });
	await until(() => meantIds().length > 0);
	expect(MEANING_SHOWN).toBe(20);
	expect(meantIds()).toEqual(Array.from({ length: 20 }, (_, i) => String(38 - i)));
	expect(table().rows.filter((r: any) => r.group !== MEANING_SECTION).map((r: any) => r.id)).toEqual(["39"]);
	expect(line()).toBeUndefined();
	// An agent reads the same 20.
	host!.send({ type: "open", surface: "screen:tasks", instance: AGENT, view: { search: "chores", filters: { "workflow-state": ["inbox"] } } });
	await until(() => !!tree(AGENT));
	expect(meantIds(AGENT)).toEqual(meantIds());
});

test("a provider finding by words only says why on the screen, and the line goes when meaning comes back", async () => {
	let answer: { mode: "meaning" | "words"; ids: string[]; reason?: string } = { mode: "words", ids: ["1"], reason: "oMLX refused the API key: enter the key oMLX shows under Embeddings on Retrieval's screen" };
	const words = fakeRetrieval(() => answer);
	await start(tasks(["Book the dentist", "Call mom"]), { retrieval: words.service });
	await until(() => calls("status").length === 1);
	// Words' matches: the line is the By meaning section's.
	await search("mom");
	await until(() => !!line());
	expect(meantIds()).toEqual([]);
	expect(table().sections.at(-1)).toEqual({ id: MEANING_SECTION, label: "By meaning", icon: "sparkles", order: false, add: false, empty: KEY });
	// No words' matches: the empty list says it.
	await search("teeth");
	await until(() => line() === KEY);
	expect(table().empty).toMatchObject({ title: "No matching tasks", description: `Change the search or filters. ${KEY}.` });
	// Asked again a while later, the line stays until the answer says otherwise.
	const since = host!.messages.length;
	const asked = calls("search").length;
	await until(() => calls("search").length >= asked + 2);
	await Bun.sleep(20);
	// Drawn again (asking again) without a change: the SDK sends no new tree, or one with the line.
	const drawn = host!.messages.slice(since).filter((m: any) => m.type === "render" && m.surface === "screen:tasks" && m.instance === PERSON);
	expect(drawn.map((m: any) => lineOf(m.tree))).toEqual(drawn.map(() => KEY));
	expect(line()).toBe(KEY);
	// A change to the tasks asks again too, and the line stays meanwhile.
	const edited = host!.messages.length;
	const before = calls("search").length;
	await host!.event("screen:tasks", "add-update", { rowId: "2", text: "Sunday works" });
	await until(() => calls("upsert").length === 2 && calls("search").length > before);
	await Bun.sleep(20);
	const redrawn = host!.messages.slice(edited).filter((m: any) => m.type === "render" && m.surface === "screen:tasks" && m.instance === PERSON);
	expect(redrawn.map((m: any) => lineOf(m.tree))).toEqual(redrawn.map(() => KEY));
	// Without a reason it still says where to look.
	answer = { mode: "words", ids: [] };
	await until(() => line() !== KEY);
	expect(line()).toBe("Finding by words only: Retrieval isn't finding by meaning now. See Retrieval's screen");
	// The model back: the open search finds by meaning a while later and the line goes, without a change to the tasks or the view.
	answer = { mode: "meaning", ids: ["1"] };
	await until(() => meantIds().length > 0);
	expect(meantIds()).toEqual(["1"]);
	expect(table().sections.at(-1)).toEqual({ id: MEANING_SECTION, label: "By meaning", icon: "sparkles", order: false, add: false });
	// Meaning that finds nothing more than the words: nothing, as before.
	answer = { mode: "meaning", ids: [] };
	await search("call mom");
	await until(() => (calls("search").at(-1)!.params as any).query === "call mom");
	await Bun.sleep(20);
	expect(line()).toBeUndefined();
	expect(table().sections ?? []).not.toContainEqual(expect.objectContaining({ id: MEANING_SECTION }));
});

test("a failed search says so in plain words", async () => {
	const failing = fakeRetrieval();
	let error = new ServiceCallError("busy", "Too many searches");
	failing.service.methods!.search = () => {
		throw error;
	};
	const quiet = console.error;
	console.error = () => {};
	try {
		await start(tasks(["Book the dentist", "Call mom"]), { retrieval: failing.service });
		await until(() => calls("status").length === 1);
		await search("teeth");
		await until(() => !!line());
		expect(line()).toBe("Finding by words only: Retrieval is busy");
		error = new ServiceCallError("timeout", "No answer in 30 s");
		await until(() => line() !== "Finding by words only: Retrieval is busy");
		expect(line()).toBe("Finding by words only: Retrieval didn't answer in time");
		error = new ServiceCallError("failed", "TypeError: undefined is not an object (evaluating 'x.y') at /long/path/plugin.ts:240:12");
		await until(() => line() !== "Finding by words only: Retrieval didn't answer in time");
		expect(line()).toBe("Finding by words only: Retrieval's search failed. See Retrieval's screen");
	} finally {
		console.error = quiet;
	}
});

test("a provider that stops running says so; none there since the start, nothing", async () => {
	const d = tasks(["Book the dentist", "Call mom"]);
	const r = fakeRetrieval();
	await start(d, { retrieval: r.service });
	await until(() => calls("status").length === 1);
	await host!.serviceState("retrieval", { state: "unavailable", reason: "Retrieval isn't running." });
	await search("teeth");
	expect(line()).toBe("Finding by words only: Retrieval isn't running. See Settings → Plugins");
	// Running again: the line goes.
	await host!.serviceState("retrieval", AVAILABLE);
	await until(() => calls("status").length === 2);
	await until(() => line() === undefined);
	// Uninstalled: nothing.
	await host!.serviceState("retrieval", { state: "unavailable", reason: "No installed plugin provides retrieval 1.0." });
	expect(line()).toBeUndefined();
	await host!.close();

	for (const reason of ["The plugin allowed to provide retrieval isn't running.", "No installed plugin provides retrieval 1.0."]) {
		await start(d, { retrieval: { ...r.service, state: { state: "unavailable", reason } } });
		await search("teeth");
		expect(table().empty.description).toBe("Change the search or filters.");
		expect(JSON.stringify(tree())).not.toContain("Finding by words only");
		await host!.close();
	}
	host = undefined;
});

test("an agent's read sees the same line", async () => {
	const r = fakeRetrieval(() => ({ mode: "words", ids: [], reason: "oMLX refused the API key: enter the key oMLX shows under Embeddings on Retrieval's screen" }));
	await start(tasks(["Book the dentist", "Call mom"]), { retrieval: r.service });
	await until(() => calls("status").length === 1);
	host!.send({ type: "open", surface: "screen:tasks", instance: AGENT, view: { search: "mom" } });
	await until(() => !!tree(AGENT));
	expect(line(AGENT)).toBe(KEY);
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
	// It says the meaning didn't come in time; the person's screen, which never waits, shows nothing yet.
	expect(line(AGENT)).toBe("Finding by words only: Retrieval didn't answer in time");
	expect(line()).toBeUndefined();
});

/** The task catalog the Tasks screen sends its Related pickers. */
const catalog = (): any => tree().tagCatalogs?.[TASK_CATALOG];

test("a Related picker finds tasks by meaning, as the catalog names them, the closest first", async () => {
	const r = fakeRetrieval((q) => ({ mode: "meaning", ids: q === "teeth" ? ["3", "1", "9", "1"] : [] }));
	await start(tasks(["Book the dentist", "Call mom", "Buy toothpaste"]), { retrieval: r.service });
	await until(() => calls("status").length === 1);
	await until(() => catalog()?.search === true);
	// The same search as the Tasks screen's: one call, remembered.
	expect(await host!.tagSearch(TASK_CATALOG, "teeth")).toEqual({ values: ["#3 Buy toothpaste", "#1 Book the dentist"], label: "By meaning" });
	expect(await host!.tagSearch(TASK_CATALOG, "teeth")).toEqual({ values: ["#3 Buy toothpaste", "#1 Book the dentist"], label: "By meaning" });
	expect(calls("search")).toHaveLength(1);
	// Nothing close, a number or another catalog: nothing to add.
	expect(await host!.tagSearch(TASK_CATALOG, "zebra")).toBeNull();
	expect(await host!.tagSearch(TASK_CATALOG, "#12")).toBeNull();
});

test("a Related picker says why it finds by words only, and doesn't ask without the service", async () => {
	const d = tasks(["Book the dentist", "Call mom"]);
	await start(d);
	expect(catalog()).toBeDefined();
	expect(catalog().search).toBeUndefined();
	expect(await host!.tagSearch(TASK_CATALOG, "teeth")).toBeNull();
	await host!.close();

	const r = fakeRetrieval();
	await start(d, { retrieval: { ...r.service, state: { state: "unauthorized", reason: "Allow OnTrack…", provider: AVAILABLE.provider } } });
	await until(() => catalog()?.search === true);
	expect(await host!.tagSearch(TASK_CATALOG, "teeth")).toEqual({ values: [], label: "By meaning", note: HINT });
	expect(calls()).toEqual([]);
	await host!.close();

	// A provider that doesn't answer: the picker hears so within ToolBelt's 2 s.
	const slow = fakeRetrieval();
	slow.service.methods!.search = () => new Promise(() => {});
	await start(d, { retrieval: slow.service });
	await until(() => calls("status").length === 1);
	const started = Date.now();
	expect(await host!.tagSearch(TASK_CATALOG, "teeth")).toEqual({ values: [], label: "By meaning", note: "Finding by words only: Retrieval didn't answer in time" });
	expect(Date.now() - started).toBeLessThan(2000);
});

test("the picker's meaning lists at most MEANING_SHOWN tasks that exist", () => {
	const d = tasks(Array.from({ length: 30 }, (_, i) => `Errand ${i + 1}`));
	const ids = [99, ...Array.from({ length: 30 }, (_, i) => 30 - i)];
	const m = pickerMeaning(d, { ids })!;
	expect(m.values).toHaveLength(MEANING_SHOWN);
	expect(m.values.slice(0, 2)).toEqual(["#30 Errand 30", "#29 Errand 29"]);
	expect(pickerMeaning(d, { ids: [99] })).toBeNull();
	expect(pickerMeaning(d, undefined)).toBeNull();
	expect(pickerMeaning(d, { hint: "why" })).toEqual({ values: [], label: "By meaning", note: "why" });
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
	expect(shortReason("oMLX refused the API key: enter the key oMLX shows under Embeddings on Retrieval's screen")).toBe("oMLX refused the API key");
	expect(shortReason("Can't reach oMLX at http://127.0.0.1:8000/v1 (Unable to connect. Is the computer able to access the url?)")).toBe("Can't reach oMLX at http://127.0.0.1:8000/v1");
	expect(shortReason("oMLX answered 500: {\"error\":\"boom\"}")).toBe("oMLX answered 500");
	expect(shortReason("Retrieval isn't running.")).toBe("Retrieval isn't running");
	expect(shortReason("Model\nnot loaded.  Try again. Later")).toBe("Model not loaded");
	expect(shortReason("x".repeat(300))).toHaveLength(100);
	expect([shortReason(""), shortReason("  "), shortReason(undefined), shortReason(42)]).toEqual([undefined, undefined, undefined, undefined]);
});

test("the screen lists at most MEANING_SHOWN by meaning and shows a line in its section", () => {
	const d = tasks(Array.from({ length: 30 }, (_, i) => `Errand ${i + 1}`));
	d.tasks.push({ ...d.tasks[0]!, id: 31, name: "Dentist" });
	const draw = (meaning: any) => (tasksScreen(d, { search: "dentist", filters: {}, arrange: null, meaning }, START) as any).children[0];
	const t = draw({ ids: Array.from({ length: 30 }, (_, i) => i + 1) });
	expect(t.rows.filter((r: any) => r.group === MEANING_SECTION)).toHaveLength(MEANING_SHOWN);
	const hinted = draw({ hint: KEY });
	expect(hinted.rows.map((r: any) => r.id)).toEqual(["31"]);
	expect(hinted.sections.at(-1)).toMatchObject({ id: MEANING_SECTION, empty: KEY });
});
