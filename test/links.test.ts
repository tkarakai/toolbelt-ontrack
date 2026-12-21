// Links that follow their World subject (links.ts): the pure reconciling of a link with its
// policy against record facets, and the wiring on the SDK's fake host: on load, on World's change
// signals, when the service comes back, when the day changes, and `tasks.create` with a policy.
import { afterEach, expect, test } from "bun:test";
import { DEFAULT_PREFERENCES, PERSON, type LinkPolicy, type PluginMessage, type RecordFacets } from "@toolbelt/sdk";
import { fakeHost, type FakeService } from "@toolbelt/sdk/testing";
import * as life from "../src/lifecycle";
import { defaultPolicy, editPolicy, facetsLine, itemOf, policyWords, presetOf, presetPolicy, reconcileLink, type LinkContext } from "../src/links";
import { addTask, parseData, seed, setAbout, setLinkPolicy, updateTask, type Data, type Task } from "../src/model";
import { ontrack } from "../src/plugin";
import { setPreferences } from "../src/formats";

const START = new Date(2026, 11, 19, 12, 0).getTime();
const DAY = 86_400_000;
const CAPS = ["agent.declared-map", "ui.core", "ui.action-key", "lifecycle", "ui.split-action", "ui.rich-fields", "ui.row-select", "ui.row-reorder", "ui.modifier-keys", "ui.timeline", "ui.row-pane", "ui.composer", "navigate", "move-on", "ui.lines", "agent.lists", "event.unchanged", "services", "services.changes", "ui.list-open", "ui.choice-cards"];
const WORLD = { id: "world", name: "World", version: "0.6.0", api: "1.7.0" };
const FOLLOW: LinkPolicy = { outcomes: ["succeeded", "failed", "canceled"], cancelWhen: ["archived", "deleted", "ended"], due: { date: "due" }, mirror: true };
const ctx = (now = START): LinkContext => ({ source: "World", today: "2026-12-19", now });
const rent = (state: "open" | "succeeded" | "failed" | "canceled", due = "2027-01-01", more: Partial<RecordFacets> = {}): RecordFacets => ({ status: { state, ...(state === "failed" && { reason: "written off" }) }, dates: [{ id: "due", label: "Due", date: due, kind: "due" }], progress: { value: 1200, target: 2000, text: "€1,200 of €2,000 paid" }, ...more });

/** A task about World's occurrence "o5" (Rent, Jan 2027), following it with `policy`. */
function linked(policy: LinkPolicy | undefined = FOLLOW, state: Task["state"] = "todo"): { data: Data; task: Task } {
	const data = seed();
	const task = addTask(data, { name: "Pay rent", due: "", desc: "", labels: {} }, START);
	setAbout(data, task.id, [{ provider: "world", id: "o5", name: "Rent, Jan 2027", type: "occurrence", ...(policy && { policy }) }], START);
	if (state !== "inbox") life.transition(data, task.id, state, {}, START);
	return { data, task };
}
const link = (t: Task) => t.about![0]!;
const notes = (t: Task) => t.updates.map((u) => u.text);
const follow = (data: Data, task: Task, facets: RecordFacets, now = START) => reconcileLink(data, task, link(task), { facets, title: "Rent, Jan 2027" }, ctx(now));

// ── the outcome mapping ──

test("a record that succeeded settles the task, one that failed or was canceled settles it so, each with its reason line", () => {
	for (const [state, outcome, line] of [
		["succeeded", undefined, "Settled: Rent, Jan 2027 is done (World)"],
		["failed", "failed", "Failed: Rent, Jan 2027 didn't happen (World: written off)"],
		["canceled", "canceled", "Canceled: Rent, Jan 2027 was canceled (World)"],
	] as const) {
		const { data, task } = linked();
		expect(follow(data, task, rent(state))).toBe("task");
		expect(task.state).toBe("settled");
		expect(task.outcome).toBe(outcome);
		expect(itemOf(task)!.outcome).toBe(state);
		// Settled at once: a closed task's due date doesn't move.
		expect(notes(task)).toEqual([line]);
		// Again with the same state: nothing more.
		expect(follow(data, task, rent(state))).toBeUndefined();
		expect(task.updates).toHaveLength(1);
	}
});

test("open again: a link that mirrors reopens what it closed, to To do (accepted) or the Inbox; one that doesn't leaves a note", () => {
	const { data, task } = linked();
	follow(data, task, rent("succeeded"));
	expect(follow(data, task, rent("open"))).toBe("task");
	expect(task.state).toBe("todo");
	expect(task.cameBack?.reason).toBe("Reopened: Rent, Jan 2027 is open again (World)");
	expect(notes(task).at(-1)).toContain("Reopened: Rent, Jan 2027 is open again (World)");
	// Never accepted: back to the Inbox.
	const inbox = linked(FOLLOW, "inbox");
	follow(inbox.data, inbox.task, rent("failed"));
	follow(inbox.data, inbox.task, rent("open"));
	expect(inbox.task.state).toBe("inbox");
	expect(inbox.task.outcome).toBeUndefined();
	// Without mirror it stays settled, and says why once.
	const still = linked({ ...FOLLOW, mirror: false });
	follow(still.data, still.task, rent("succeeded"));
	expect(follow(still.data, still.task, rent("open"))).toBe("task");
	expect(still.task.state).toBe("settled");
	expect(notes(still.task).at(-1)).toBe("Not reopened: Rent, Jan 2027 is open again (World); this link doesn't reopen what it closed");
	expect(follow(still.data, still.task, rent("open"))).toBeUndefined();
});

test("a correction moves what the policy set: a late payment turns failed into done", () => {
	const { data, task } = linked();
	follow(data, task, rent("failed"));
	expect(task.outcome).toBe("failed");
	follow(data, task, rent("succeeded"));
	expect(task.state).toBe("settled");
	expect(task.outcome).toBeUndefined();
	expect(notes(task).at(-1)).toBe("Settled: Rent, Jan 2027 is done (World)");
});

test("what the person changed by hand stands, with a note", () => {
	const { data, task } = linked();
	follow(data, task, rent("succeeded"));
	// The person reopens it: the record staying done doesn't settle it again (open, it takes the record's date).
	life.transition(data, task.id, "todo", {}, START + 1);
	follow(data, task, rent("succeeded"));
	expect(task.state).toBe("todo");
	expect(link(task).memory).toEqual({ wanted: "succeeded", dueRule: "due-0", due: "2027-01-01", deadline: "2027-01-01" });
	expect(follow(data, task, rent("succeeded"))).toBeUndefined();
	// The person settles another task by hand; the record fails: theirs stands, and a note says so.
	const other = linked();
	life.transition(other.data, other.task.id, "settled", {}, START);
	expect(follow(other.data, other.task, rent("failed"))).toBe("task");
	expect(other.task.outcome).toBeUndefined();
	expect(notes(other.task).at(-1)).toBe("Not changed: Rent, Jan 2027 didn't happen (World: written off); it was marked done by hand");
});

test("reason lines write their dates by the person's region: Germany puts the day first", () => {
	setPreferences({ ...DEFAULT_PREFERENCES, region: "DE", hourCycle: "h23", firstDayOfWeek: 1 });
	const { data, task } = linked();
	follow(data, task, rent("open", "2027-01-05"));
	expect(notes(task)).toEqual(["Due 5 Jan 2027: “Due” of Rent, Jan 2027 (World)"]);
	follow(data, task, rent("succeeded", "2027-01-05"));
	expect(notes(task).at(-1)).toBe("Settled: Rent, Jan 2027 is done (World)");
});

test("the due date follows the record's deadline until the person sets the task's own; then a note says the deadline moved", () => {
	const { data, task } = linked();
	expect(follow(data, task, rent("open", "2027-01-01"))).toBe("task");
	expect(task.due).toBe("2027-01-01");
	// The SDK writes the dates as the person reads them (US here).
	expect(notes(task)).toEqual(["Due Jan 1, 2027: “Due” of Rent, Jan 2027 (World)"]);
	// A time of day the person gave stays when the date moves.
	updateTask(data, task.id, { name: task.name, due: "2027-01-01T09:00", desc: "", labels: {} }, START);
	follow(data, task, rent("open", "2027-01-05"));
	expect(task.due).toBe("2027-01-05T09:00");
	expect(notes(task).at(-1)).toBe("Due date moved to Jan 5, 2027: “Due” of Rent, Jan 2027 (World)");
	// The person's own date wins.
	updateTask(data, task.id, { name: task.name, due: "2027-01-03", desc: "", labels: {} }, START);
	follow(data, task, rent("open", "2027-01-10"));
	expect(task.due).toBe("2027-01-03");
	expect(notes(task).at(-1)).toBe("Deadline moved to Jan 10, 2027: “Due” of Rent, Jan 2027 (World); kept Jan 3, 2027, set by hand");
	expect(task.unread).toBe(true);
	// Days before the date.
	const early = linked({ due: { date: "due", daysBefore: 7 } });
	follow(early.data, early.task, rent("open", "2027-01-08"));
	expect(early.task.due).toBe("2027-01-01");
});

test("a deleted subject cancels the task when the link says so; archived tasks are left alone", () => {
	const { data, task } = linked();
	follow(data, task, { existence: "deleted" });
	expect(task.state).toBe("settled");
	expect(task.outcome).toBe("canceled");
	expect(notes(task).at(-1)).toBe("Canceled: Rent, Jan 2027 was deleted (World)");
	const kept = linked({ outcomes: ["succeeded"] });
	expect(follow(kept.data, kept.task, { existence: "deleted" })).toBeUndefined();
	expect(kept.task.state).toBe("todo");
	const archived = linked();
	life.archive(archived.data, archived.task.id, START);
	expect(follow(archived.data, archived.task, rent("succeeded"))).toBeUndefined();
	expect(archived.task.state).toBe("todo");
});

// ── presets, words and the editor ──

test("presets: Follow it for a subject with an outcome, nothing for a plain thing; any other policy is Custom", () => {
	const facets = rent("open");
	expect(defaultPolicy(facets)).toEqual(FOLLOW);
	expect(defaultPolicy(undefined, "occurrence")).toEqual({ outcomes: ["succeeded", "failed", "canceled"], cancelWhen: ["archived", "deleted", "ended"], mirror: true });
	expect(defaultPolicy({ summary: "Blue hatchback" }, "thing")).toBeUndefined();
	expect(presetOf(FOLLOW, facets)).toBe("follow");
	// World's default, with 0 days before, is the same preset.
	expect(presetOf({ ...FOLLOW, due: { date: "due", daysBefore: 0 } }, facets)).toBe("follow");
	expect(presetOf({ outcomes: ["succeeded"] }, facets)).toBe("settle");
	expect(presetOf({ due: { date: "due" } }, facets)).toBe("date");
	expect(presetOf(undefined, facets)).toBe("off");
	expect(presetOf({ outcomes: ["failed"] }, facets)).toBe("custom");
	// While World can't say its dates, a due rule still reads as the preset.
	expect(presetOf(FOLLOW, undefined, "occurrence")).toBe("follow");
	expect(presetPolicy("date", { dates: [{ id: "exp", label: "Expires", date: "2031-04-01", kind: "expires" }] })).toEqual({ due: { date: "exp" } });
});

test("the editor: a preset sets the details, a switch or a choice changes one, and the words say what it does", () => {
	const facets = rent("open");
	let p = editPolicy({}, "preset", "follow", facets);
	expect(p).toEqual(FOLLOW);
	p = editPolicy(p, "failed", false, facets);
	expect(p.outcomes).toEqual(["succeeded", "canceled"]);
	p = editPolicy(p, "daysBefore", "7", facets);
	expect(p.due).toEqual({ date: "due", daysBefore: 7 });
	p = editPolicy(p, "due", "none", facets);
	expect(p.due).toBeUndefined();
	p = editPolicy(p, "mirror", false, facets);
	expect(policyWords(p, facets)).toBe("settles or cancels with it · cancels when it's archived, deleted or ended");
	expect(policyWords(FOLLOW, facets)).toBe("settles, fails or cancels with it · cancels when it's archived, deleted or ended · due date follows “Due” · reopens what it closed");
	expect(policyWords(undefined)).toBe("changes nothing");
	expect(facetsLine(facets, "2026-12-19")).toBe("due Jan 1, 2027 · €1,200 of €2,000 paid");
	expect(facetsLine({ existence: "deleted" }, "2026-12-19")).toBe("Deleted");
});

test("stored policies and memories are checked on load: a damaged one goes, the link stays", () => {
	const { data, task } = linked();
	follow(data, task, rent("succeeded"));
	const raw = JSON.parse(JSON.stringify(data));
	expect(parseData(structuredClone(raw)).tasks[0]!.about![0]).toEqual(link(task));
	raw.tasks[0].about[0].policy = { outcomes: ["won"] };
	raw.tasks[0].outcome = "lost";
	const repaired = parseData(raw);
	expect(repaired.tasks[0]!.about![0]).toEqual({ provider: "world", id: "o5", name: "Rent, Jan 2027", type: "occurrence" });
	expect(repaired.tasks[0]!.outcome).toBeUndefined();
	// Editing the connection keeps a link's policy and memory; removing the policy drops its memory.
	setAbout(data, task.id, [{ provider: "world", id: "o5", name: "Rent, Jan 2027" }], START);
	expect(link(task).policy).toEqual(FOLLOW);
	expect(link(task).memory).toBeDefined();
	setLinkPolicy(data, task.id, "world:o5", null, START);
	expect(link(task).policy).toBeUndefined();
	expect(link(task).memory).toBeUndefined();
});

// ── on the fake host ──

let host: ReturnType<typeof fakeHost> | undefined;
let saved: Data[] = [];
let clock = START;
afterEach(async () => {
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	await host?.close();
	host = undefined;
	saved = [];
	clock = START;
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

/** World 1.7, faked: its subjects with their facets, by id; `get` leaves out an id it doesn't hold. */
function world(records: Map<string, { name: string; type?: string; facets?: RecordFacets }>, provider = WORLD): FakeService & { gets: string[][] } {
	const gets: string[][] = [];
	const subject = (id: string) => {
		const r = records.get(id)!;
		return { id, name: r.name, label: r.name, type: r.type ?? "thing", ...(r.facets && { facets: r.facets }) };
	};
	return {
		gets,
		state: { state: "available", provider },
		methods: {
			list: () => ({ subjects: [...records.keys()].map(subject), total: records.size }),
			get: (params: any) => (gets.push(params.ids), { subjects: (params.ids as string[]).filter((id) => records.has(id)).map(subject) }),
		},
	};
}

async function start(initial: Data, subjects: FakeService) {
	host = fakeHost(ontrack({ load: () => structuredClone(initial), save: (d) => saved.push(structuredClone(d)), now: () => clock, readAfterMs: 50 }), { services: { subjects } });
	await host.hello(CAPS);
	await host.open("screen:tasks");
	await settle();
	return host;
}
/** Waits for the passes reading World and what they save. */
const settle = async () => {
	for (let i = 0; i < 4; i++) await host!.idle();
};
const tree = (instance = PERSON): any => (host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === "screen:tasks" && m.instance === instance).at(-1) as any)?.tree;
const row = (id: number) => (function find(rows: any[]): any {
	for (const r of rows) {
		if (r.id === String(id)) return r;
		const inner = find(r.children ?? []);
		if (inner) return inner;
	}
})(tree().children[0].rows);
const last = () => saved.at(-1)!;
const event = (name: string, payload?: unknown) => host!.event("screen:tasks", name, payload);

test("on load a link with a policy reads its subject with get and reconciles: World's record already paid settles the task", async () => {
	const records = new Map([["o5", { name: "Rent, Jan 2027", type: "occurrence", facets: rent("succeeded") }]]);
	const w = world(records);
	await start(linked().data, w);
	expect(w.gets).toEqual([["o5"]]);
	expect(last().tasks[0]!.state).toBe("settled");
	expect(last().tasks[0]!.updates.map((u) => u.text)).toEqual(["Settled: Rent, Jan 2027 is done (World)"]);
	// Written by World, as the timeline names it; the task keeps why it settled, and who settled it.
	expect(last().tasks[0]!.updates[0]!.by).toBe("World");
	expect(last().tasks[0]!.cameBack).toEqual({ reason: "Settled: Rent, Jan 2027 is done (World)", at: START, by: "World" });
	// Its row says so at a glance: why in its second line, a link mark with the reason.
	expect(row(1).cells.name.sub).toBe("Settled today, 12:00 PM · Rent, Jan 2027 is done (World)");
	expect(row(1).cells.name.marks).toContainEqual({ icon: "link-2", tooltip: "Settled: Rent, Jan 2027 is done (World)" });
	// Its memory is kept with the link.
	expect(last().tasks[0]!.about![0]!.memory).toEqual({ wanted: "succeeded", applied: "succeeded", cause: "status" });
});

test("World's change signal re-reads the subjects it names; the provider gone or failing says nothing, a subject it leaves out is deleted", async () => {
	const records = new Map([["o5", { name: "Rent, Jan 2027", type: "occurrence", facets: rent("open") }]]);
	const w = world(records);
	await start(linked().data, w);
	expect(last().tasks[0]!.due).toBe("2027-01-01");
	records.set("o5", { name: "Rent, Jan 2027", type: "occurrence", facets: rent("succeeded") });
	await host!.serviceChange("subjects", { ids: ["o5"] });
	await settle();
	expect(last().tasks[0]!.state).toBe("settled");
	// Mirror: open again reopens it.
	records.set("o5", { name: "Rent, Jan 2027", type: "occurrence", facets: rent("open") });
	await host!.serviceChange("subjects", { all: true });
	await settle();
	expect(last().tasks[0]!.state).toBe("todo");
	// World unavailable: nothing is read, nothing changes.
	const count = saved.length;
	await host!.serviceState("subjects", { state: "unavailable", reason: "World isn't running." });
	records.delete("o5");
	await host!.serviceChange("subjects", { all: true });
	await settle();
	expect(saved.length).toBe(count);
	// World failing on get: skipped, never taken as deleted.
	(w.methods as any).get = () => {
		throw new Error("boom");
	};
	await host!.serviceState("subjects", { state: "available", provider: WORLD });
	await settle();
	expect(saved.length).toBe(count);
	expect(last().tasks[0]!.state).toBe("todo");
	// World answers without it: deleted, and the link cancels the task.
	(w.methods as any).get = (params: any) => ({ subjects: (params.ids as string[]).filter((id) => records.has(id)) });
	await host!.serviceChange("subjects", { ids: ["o5"] });
	await settle();
	expect(last().tasks[0]!.state).toBe("settled");
	expect(last().tasks[0]!.outcome).toBe("canceled");
	expect(last().tasks[0]!.updates.at(-1)!.text).toBe("Canceled: Rent, Jan 2027 was deleted (World)");
});

test("a new day reads the subjects again: a repeating date rolls over to its next occurrence", async () => {
	const birthday = { name: "Mum", type: "thing", facets: { dates: [{ id: "birthday", label: "Birthday", date: "1960-12-20", kind: "birthday" as const, repeats: { freq: "yearly" as const, interval: 1 } }] } };
	const records = new Map([["9", birthday]]);
	const data = seed();
	const task = addTask(data, { name: "Call Mum", due: "", desc: "", labels: {} }, START);
	setAbout(data, task.id, [{ provider: "world", id: "9", name: "Mum", type: "thing", policy: { due: { date: "birthday", daysBefore: 1 } } }], START);
	await start(data, world(records));
	expect(last().tasks[0]!.due).toBe("2026-12-19");
	// Past the birthday, the first look on a new day moves it to next year's.
	clock = START + 2 * DAY;
	await event("select", { rowId: "1" });
	await settle();
	expect(last().tasks[0]!.due).toBe("2027-12-19");
	expect(last().tasks[0]!.updates.at(-1)!.text).toBe("Due date moved to Dec 19, 2027: 1 day before “Birthday” of Mum (World)");
});

test("tasks.create takes a link policy per subject (1.3); older callers' plain ids still work; tasks.about answers policies and outcomes", async () => {
	const records = new Map([["o5", { name: "Rent, Jan 2027", type: "occurrence", facets: rent("open", "2027-01-01") }]]);
	await start(seed(), world(records));
	const made = await host!.call("tasks", "create", { title: "Pay rent", subjects: [{ id: "o5", policy: FOLLOW }] }, { caller: { plugin: "world" } });
	expect((made as any).data).toEqual({ id: "1", number: 1 });
	await settle();
	const t = last().tasks[0]!;
	expect(t.about).toEqual([{ provider: "world", id: "o5", name: "Rent, Jan 2027", type: "occurrence", policy: FOLLOW, memory: { wanted: "open", dueRule: "due-0", due: "2027-01-01", deadline: "2027-01-01" } }]);
	expect(t.due).toBe("2027-01-01");
	// A plain id, as callers before 1.3 send: no policy.
	const old = await host!.call("tasks", "create", { title: "Look at the lease", subjects: ["o5"] }, { caller: { plugin: "world" } });
	expect((old as any).data).toEqual({ id: "2", number: 2 });
	expect(last().tasks[1]!.about).toEqual([{ provider: "world", id: "o5", name: "Rent, Jan 2027", type: "occurrence" }]);
	// A bad policy is refused, naming it.
	const bad = await host!.call("tasks", "create", { title: "X", subjects: [{ id: "o5", policy: { outcomes: ["won"] } }] }, { caller: { plugin: "world" } });
	expect((bad as any).error?.message).toContain("subjects[0].policy: outcomes:");
	const about = await host!.call("tasks", "about", { subjects: ["o5"] }, { caller: { plugin: "world" } });
	expect(((about as any).data).tasks.map((x: any) => [x.number, x.policies]).sort((a: any, b: any) => a[0] - b[0])).toEqual([
		[1, { o5: FOLLOW }],
		[2, undefined],
	]);
	records.set("o5", { name: "Rent, Jan 2027", type: "occurrence", facets: rent("failed") });
	await host!.serviceChange("subjects", { ids: ["o5"] });
	await settle();
	const all = await host!.call("tasks", "about", { open: false }, { caller: { plugin: "world" } });
	expect(((all as any).data).tasks.find((x: any) => x.number === 1)).toMatchObject({ state: "settled", done: true, outcome: "failed" });
});

test("the drawer's Follows World lists each followed subject; its dialog edits the policy with presets; hand-linking starts with Follow it for a subject with an outcome", async () => {
	const records = new Map<string, { name: string; type?: string; facets?: RecordFacets }>([
		["o5", { name: "Rent, Jan 2027", type: "occurrence", facets: rent("open") }],
		["8", { name: "Blue hatchback", type: "thing" }],
	]);
	const data = seed();
	addTask(data, { name: "Pay rent", due: "", desc: "", labels: {} }, START);
	await start(data, world(records));
	await event("field", { form: "task", field: "about", value: [{ key: "occurrence", value: "Rent, Jan 2027" }, { key: "thing", value: "Blue hatchback" }], rowId: "1" });
	await settle();
	expect(last().tasks[0]!.about).toEqual([
		expect.objectContaining({ id: "o5", policy: FOLLOW }),
		{ provider: "world", id: "8", name: "Blue hatchback", type: "thing" },
	]);
	expect(last().tasks[0]!.due).toBe("2027-01-01");
	const card = row(1).pane.find((n: any) => n.type === "card" && n.id === "links");
	expect(card.title).toBe("Follows World");
	const items = card.children[0].items;
	expect(items).toHaveLength(1);
	// Its state; its date is a typed value, which the SDK writes out for a host without them.
	expect(items[0]).toMatchObject({ id: "link:world:o5", title: "Rent, Jan 2027", subtitle: expect.stringContaining("due Jan 1, 2027 · €1,200 of €2,000 paid") });
	expect(items[0].tags.map((t: any) => t.text)).toEqual(["Open", "Follow it"]);
	// Its dialog: a preset, then the details.
	await event("edit-link", { rowId: "1", list: "links", item: "link:world:o5" });
	const dialog = () => tree().dialog;
	expect(dialog().title).toBe("How #1 follows Rent, Jan 2027");
	const fields = () => dialog().children.find((n: any) => n.type === "form").fields;
	// Plain choices: the presets, each saying what it would do for this subject; no details.
	expect(fields().map((f: any) => f.id)).toEqual(["preset"]);
	expect(fields()[0]).toMatchObject({ value: "follow", appearance: "cards" });
	expect(fields()[0].options.find((o: any) => o.value === "follow").description).toBe("Settles, fails or cancels with it, keeps the due date in step with it (Jan 1, 2027), and reopens if it opens again.");
	await event("field", { form: "link-policy", field: "preset", value: "settle" });
	expect(fields().map((f: any) => f.id)).toEqual(["preset"]);
	// Custom shows the details, starting from the saved policy (not the presets passed on the way), even while they match a preset.
	await event("field", { form: "link-policy", field: "preset", value: "off" });
	await event("field", { form: "link-policy", field: "preset", value: "custom" });
	expect(fields().find((f: any) => f.id === "mirror").value).toBe(true);
	await event("field", { form: "link-policy", field: "succeeded", value: true });
	for (const off of ["failed", "canceled", "archived", "deleted", "ended", "mirror"]) await event("field", { form: "link-policy", field: off, value: false });
	expect(fields()[0].value).toBe("custom");
	expect(fields().map((f: any) => f.id)).toEqual(["preset", "succeeded", "failed", "canceled", "archived", "deleted", "ended", "due", "daysBefore", "mirror"]);
	await event("field", { form: "link-policy", field: "due", value: "due" });
	await event("field", { form: "link-policy", field: "daysBefore", value: "3" });
	expect(fields()[0].value).toBe("custom");
	await event("save");
	expect(last().tasks[0]!.about![0]!.policy).toEqual({ outcomes: ["succeeded"], due: { date: "due", daysBefore: 3 } });
	await settle();
	expect(last().tasks[0]!.due).toBe("2026-12-29");
	expect(row(1).pane.find((n: any) => n.id === "links").children[0].items[0].tags.map((t: any) => t.text)).toEqual(["Open", "Custom"]);
});

test("an agent reads a link's policy in the Follows World list, opens it and sets it; the person reads what Save would do first", async () => {
	const records = new Map([["o5", { name: "Rent, Jan 2027", type: "occurrence", facets: rent("open") }]]);
	await start(linked({ outcomes: ["succeeded"] }).data, world(records));
	const AGENT = "agent:test";
	await host!.open("screen:tasks", AGENT);
	await host!.panes("screen:tasks", { tasks: ["1"] }, AGENT);
	const item = row(1).pane.find((n: any) => n.id === "links").children[0].items[0];
	expect(item.actions.map((a: any) => a.id)).toEqual(["edit-link"]);
	const as = { instance: AGENT, origin: "agent" as const, agent: "Claude Code" };
	await host!.event("screen:tasks", "edit-link", { rowId: "1", list: "links", item: "link:world:o5" }, as);
	await host!.event("screen:tasks", "field", { form: "link-policy", field: "preset", value: "follow" }, as);
	const preview = (await host!.preview("screen:tasks", "save", undefined, { instance: AGENT, agent: "Claude Code" })) as any;
	expect(preview.text).toBe("Changes how **#1 Pay rent** follows *Rent, Jan 2027*: it settles, fails or cancels with it · cancels when it's archived, deleted or ended · due date follows “Due” · reopens what it closed. Until now it settles with it.");
	await host!.event("screen:tasks", "save", undefined, as);
	await settle();
	expect(last().tasks[0]!.about![0]!.policy).toEqual(FOLLOW);
	// The declared map has the policy's fields for agents, the dialog's choices from the subject.
	const forms = (host as any).declarations?.forms ?? {};
	expect(Object.keys(forms["link-policy"]?.fields ?? {})).toEqual(["preset", "succeeded", "failed", "canceled", "archived", "deleted", "ended", "due", "daysBefore", "condition", "mirror"]);
});

