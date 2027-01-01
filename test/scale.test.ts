// A thousand tasks stay within ToolBelt's limits (50,000 values a screen, 4 MiB a message):
// drawers come only for the rows asked for (`ui.lazy-panes`), and settled and archived tasks
// past the most recent `SETTLED_SHOWN` wait in Older (`ui.section-more`).
import { afterEach, expect, test } from "bun:test";
import { LIMITS, PERSON } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { addTask, addUpdate, relate, seed, setParent, type Data } from "../src/model";
import { ontrack } from "../src/plugin";
import { LISTED_MAX, OLDER_SECTION, SETTLED_SHOWN } from "../src/ui";

const NOW = new Date(2026, 11, 8, 12, 0).getTime();
let host: ReturnType<typeof fakeHost> | undefined;
afterEach(async () => {
	const invalid = host?.invalid ?? [];
	const rejected = host?.rejected ?? [];
	await host?.close();
	host = undefined;
	expect(invalid).toEqual([]);
	expect(rejected).toEqual([]);
});

/** 1,000 tasks: 300 open in every state, 500 settled and 200 archived, with labels, subtasks, relations, updates and long descriptions. */
function thousand(): Data {
	const data = seed();
	data.tasks = [];
	const states = ["inbox", "todo", "working", "snoozed", "watching", "stalled"] as const;
	for (let i = 0; i < 1000; i++) {
		const t = addTask(data, { name: `Task number ${i} with a name of ordinary length`, due: i % 4 === 0 ? "2026-12-20" : "", desc: `A description of task ${i}. `.repeat(20), labels: { 1: `Project ${i % 12}`, 3: ["High", "Medium", "Low"][i % 3]! } }, NOW - (1000 - i) * 3_600_000);
		if (i < 300) {
			t.state = states[i % states.length]!;
			if (t.state === "snoozed") t.snoozedUntil = NOW + 86_400_000;
			if (t.state === "watching") t.watch = { on: "Sam", every: "week", nextCheck: NOW + 86_400_000 } as never;
		} else {
			t.state = "settled";
			t.settledAt = NOW - (1000 - i) * 3_600_000;
			if (i >= 800) {
				t.archived = true;
				t.archivedAt = t.settledAt + 1000;
			}
		}
		for (let u = 0; u < 3; u++) addUpdate(data, t.id, `Update ${u} on task ${i}`, NOW - u * 60_000);
	}
	const ids = data.tasks.map((t) => t.id);
	for (let i = 1; i < 1000; i += 7) setParent(data, ids[i]!, ids[i - 1]!, NOW);
	for (let i = 3; i < 1000; i += 11) relate(data, ids[i]!, "blocks", ids[(i * 7) % 1000]!, false, NOW);
	return data;
}

const values = (v: unknown): number => (v && typeof v === "object" ? 1 + Object.values(v).reduce((n: number, c) => n + values(c), 0) : 1);
const tree = (instance: string = PERSON): any => (host!.messages.filter((m: any) => m.type === "render" && m.surface === "screen:tasks" && m.instance === instance).at(-1) as any)?.tree;
const allRows = (rows: any[]): any[] => rows.flatMap((r) => [r, ...allRows(r.children ?? [])]);
/** Each task listed, once: waiting ones show only as copies under what they need. */
const listed = (instance?: string) => {
	const all = allRows(tree(instance).children[0].rows).filter((r) => !r.id.startsWith("n"));
	return [...new Map([...all].reverse().map((r) => [r.context ?? r.id, r])).values()].reverse();
};
const older = (instance?: string) => tree(instance).children[0].sections?.find((s: any) => s.id === OLDER_SECTION);
const fits = (share: number) => {
	expect(values(tree())).toBeLessThan(LIMITS.nodes * share);
	expect(JSON.stringify(tree()).length).toBeLessThan(LIMITS.messageBytes / 2);
};

async function start() {
	host = fakeHost(ontrack({ load: () => thousand(), save: () => {}, now: () => NOW, readAfterMs: 50 }));
	await host.hello();
	await host.open("screen:tasks");
}

test("the default view of a thousand tasks fits, sends no drawers or catalog until asked, and draws quickly", async () => {
	await start();
	fits(0.4);
	expect(tree().tagCatalogs).toBeUndefined();
	const rows = listed();
	expect(rows.every((r) => r.lazyPane && r.pane === undefined)).toBe(true);
	// The open tasks and the most recent settled ones (archived ones are filtered out); the rest wait in Older.
	expect(rows.length).toBe(300 + SETTLED_SHOWN);
	expect(older()).toMatchObject({ label: "Older", empty: "400 settled tasks not listed, the oldest ones", more: { id: "show-older", label: "Show 100 more" } });

	const ids = rows.slice(5, 8).map((r) => r.id);
	const begun = performance.now();
	await host!.panes("screen:tasks", { tasks: ids });
	expect(performance.now() - begun).toBeLessThan(1000);
	const drawers = allRows(tree().children[0].rows).filter((r) => r.pane);
	expect(drawers.map((r) => r.id).sort()).toEqual([...ids].sort());
	// The drawer's Related pickers take the catalog's values, which now comes along.
	const related = JSON.stringify(drawers[0].pane).match(/"catalog":"tasks"/g) ?? [];
	expect(related.length).toBeGreaterThan(0);
	expect(JSON.stringify(drawers[0].pane)).not.toContain('"values":["#');
	expect(Object.keys(tree().tagCatalogs.tasks.details)).toHaveLength(1000);
	// Ninety relations too: a line, a copy and pills for each waiting task.
	fits(0.62);
});

test("every task shown, archived too, three drawers open, grouped by project: at most LISTED_MAX rows, within the limits", async () => {
	await start();
	const states = tree().filters.find((f: any) => f.id === "workflow-state").options.map((o: any) => o.value);
	expect(states).toContain("archived");
	await host!.event("screen:tasks", "filter", { filter: "workflow-state", values: states });
	for (let i = 0; i < 7; i++) await host!.event("screen:tasks", "show-older", { table: "tasks", section: OLDER_SECTION });
	await host!.panes("screen:tasks", { tasks: listed().slice(0, 3).map((r) => r.id) });
	expect(listed().length).toBe(LISTED_MAX);
	// Archived tasks went out of the way last, so they're the most recent; full now, Older says how to find the rest.
	expect(older()).toMatchObject({ empty: "300 settled tasks not listed, the oldest ones. Search or filter to find them" });
	expect(older().more).toBeUndefined();
	fits(0.85);
	await host!.event("screen:tasks", "filter-arrange", { order: ["label:1", "workflow-state", "due"], grouped: ["label:1", "workflow-state"] });
	expect(listed().length).toBe(LISTED_MAX);
	fits(0.85);
	// Search reaches a task Older left out.
	await host!.event("screen:tasks", "search", { query: "Task number 301 " });
	expect(listed().map((r) => r.cells.name.text)).toContain("Task number 301 with a name of ordinary length");
});

test("Older shows a hundred more each time, for the instance that asked", async () => {
	await start();
	await host!.open("screen:tasks", "agent:a:tasks");
	await host!.event("screen:tasks", "show-older", { table: "tasks", section: OLDER_SECTION });
	expect(listed().length).toBe(300 + 2 * SETTLED_SHOWN);
	expect(older().empty).toBe("300 settled tasks not listed, the oldest ones");
	expect(listed("agent:a:tasks").length).toBe(300 + SETTLED_SHOWN);
});
