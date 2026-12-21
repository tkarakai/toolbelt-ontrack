import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addTask, DEFAULT_DUE_SOON, seed } from "../src/model";
import { FILE, load, save } from "../src/store";

const temp = () => mkdtempSync(join(tmpdir(), "ontrack-store-"));

test("missing data loads the seed; saved data round-trips without temp files", () => {
	const dir = temp();
	try {
		expect(load(dir)).toEqual(seed());
		const d = seed();
		addTask(d, { name: "x", due: "", desc: "", labels: {} }, 1);
		save(dir, d);
		expect(load(dir)).toEqual(d);
		expect(readdirSync(dir)).toEqual([FILE]);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("a damaged file fails loudly", () => {
	const dir = temp();
	try {
		writeFileSync(join(dir, FILE), '{"schema":1}');
		expect(() => load(dir)).toThrow();
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test("migration seeds once and keeps existing data", async () => {
	const dir = temp();
	const migrate = async (from: number | null = null) => {
		const p = Bun.spawn([process.execPath, join(import.meta.dir, "../src/migrate.ts")], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
		p.stdin.write(JSON.stringify({ type: "migrate", transactionId: "t", fromVersion: null, toVersion: "0.0.1", fromSchema: from, toSchema: 17, sourceDir: dir, targetDir: dir }));
		p.stdin.end();
		expect(await p.exited).toBe(0);
		return (await new Response(p.stdout).text()).trim().split("\n").map((l) => JSON.parse(l));
	};
	try {
		expect((await migrate()).at(-1).type).toBe("migration-complete");
		expect(load(dir)).toEqual(seed());
		const d = load(dir);
		addTask(d, { name: "keep me", due: "", desc: "", labels: {} }, 1);
		save(dir, d);
		const second = await migrate();
		expect(second.map((m) => m.text).filter(Boolean)).toEqual(["Existing tasks kept"]);
		expect(load(dir).tasks[0]!.name).toBe("keep me");
		// Schema 1 data is upgraded in place.
		writeFileSync(join(dir, FILE), JSON.stringify({ ...seed(), schema: 1, nextUpdateId: undefined, order: undefined, tasks: [{ id: 1, name: "old", created: 1, updated: 1, desc: "", labels: {}, relations: [] }] }));
		expect((await migrate(1)).map((m) => m.text).filter(Boolean)).toEqual(["Tasks moved into Inbox and Settled", "Tasks can now have updates", "Tasks can now be watched", "Label values now have colors of their own", "Filters and grouping are now saved", "Subtasks can now nest under their parent", "Tasks you're working on now stall when left untouched", "Tasks you've taken on now come back to To do, not the Inbox", "Tasks can now repeat", "Repeating tasks can now repeat as soon as they're settled", "Tasks can now say what they're about", "Updates and work sessions now say who made them", "A World connection can now settle, reopen and date its task"]);
		expect(load(dir).tasks[0]).toMatchObject({ name: "old", state: "inbox", updates: [] });
		expect(load(dir).nextUpdateId).toBe(1);
		// Schema 2 data gets updates.
		const two = { ...seed(), schema: 2, nextUpdateId: undefined, tasks: [{ ...load(dir).tasks[0], updates: undefined }] };
		writeFileSync(join(dir, FILE), JSON.stringify(two));
		expect((await migrate(2)).map((m) => m.text).filter(Boolean)).toEqual(["Tasks can now have updates", "Tasks can now be watched", "Label values now have colors of their own", "Filters and grouping are now saved", "Subtasks can now nest under their parent", "Tasks you're working on now stall when left untouched", "Tasks you've taken on now come back to To do, not the Inbox", "Tasks can now repeat", "Repeating tasks can now repeat as soon as they're settled", "Tasks can now say what they're about", "Updates and work sessions now say who made them", "A World connection can now settle, reopen and date its task"]);
		expect(load(dir)).toMatchObject({ schema: 17, nextUpdateId: 1, tasks: [{ name: "old", state: "inbox", updates: [] }] });
		// Schema 3 data can be watched.
		const three = load(dir);
		writeFileSync(join(dir, FILE), JSON.stringify({ ...three, schema: 3, order: { ...three.order, pinned: [] } }));
		expect((await migrate(3)).map((m) => m.text).filter(Boolean)).toEqual(["Tasks can now be watched", "Label values now have colors of their own", "Filters and grouping are now saved", "Subtasks can now nest under their parent", "Tasks you're working on now stall when left untouched", "Tasks you've taken on now come back to To do, not the Inbox", "Tasks can now repeat", "Repeating tasks can now repeat as soon as they're settled", "Tasks can now say what they're about", "Updates and work sessions now say who made them", "A World connection can now settle, reopen and date its task"]);
		expect(load(dir)).toMatchObject({ schema: 17, tasks: [{ name: "old", state: "inbox" }] });
		// Pins become the Pinned label.
		writeFileSync(join(dir, FILE), JSON.stringify({ ...three, schema: 3, order: { ...three.order, pinned: [1] }, tasks: three.tasks.map((t) => ({ ...t, pinned: true })) }));
		expect((await migrate(3)).map((m) => m.text).filter(Boolean)).toEqual(["Tasks can now be watched", "Pinned tasks now carry the Pinned label", "Label values now have colors of their own", "Filters and grouping are now saved", "Subtasks can now nest under their parent", "Tasks you're working on now stall when left untouched", "Tasks you've taken on now come back to To do, not the Inbox", "Tasks can now repeat", "Repeating tasks can now repeat as soon as they're settled", "Tasks can now say what they're about", "Updates and work sessions now say who made them", "A World connection can now settle, reopen and date its task"]);
		const after = load(dir);
		const label = after.labels.find((l) => l.name === "Pinned")!;
		expect(after.tasks[0]!.labels[label.id]).toBe(true);
		expect(after.order).toEqual({ inbox: three.order.inbox, todo: [], working: three.order.working });
		// Schema 4 data: values get colors, and the seeded colors survive.
		writeFileSync(join(dir, FILE), JSON.stringify({ ...after, schema: 4 }));
		expect((await migrate(4)).map((m) => m.text).filter(Boolean)).toEqual(["Label values now have colors of their own", "Filters and grouping are now saved", "Subtasks can now nest under their parent", "Tasks you're working on now stall when left untouched", "Tasks you've taken on now come back to To do, not the Inbox", "Tasks can now repeat", "Repeating tasks can now repeat as soon as they're settled", "Tasks can now say what they're about", "Updates and work sessions now say who made them", "A World connection can now settle, reopen and date its task"]);
		expect(load(dir).labels).toEqual(after.labels);
		// Schema 5 data: the filter row is saved as the list looked, and archived tasks get a date.
		const { filters: _f, subtasks: _s, ...five } = load(dir);
		writeFileSync(join(dir, FILE), JSON.stringify({ ...five, schema: 5, tasks: [{ ...five.tasks[0], archived: true, updated: 42 }] }));
		expect((await migrate(5)).map((m) => m.text).filter(Boolean)).toEqual(["Filters and grouping are now saved", "Subtasks can now nest under their parent", "Tasks you're working on now stall when left untouched", "Tasks you've taken on now come back to To do, not the Inbox", "Tasks can now repeat", "Repeating tasks can now repeat as soon as they're settled", "Tasks can now say what they're about", "Updates and work sessions now say who made them", "A World connection can now settle, reopen and date its task"]);
		expect(load(dir).tasks[0]).toMatchObject({ archived: true, archivedAt: 42 });
		expect(load(dir).filters.slice(0, 2)).toEqual([{ id: "workflow-state", group: true, selected: ["inbox", "todo", "working", "snoozed", "watching", "stalled", "settled"] }, { id: "due", group: false, selected: [] }]);
		expect(load(dir).subtasks).toBe("off");
		// Schema 7 data: stalling starts on, and a task you're working on was last touched at its latest work.
		const { stall: _st, dueSoon: _ds, ...seven } = load(dir);
		const working = { ...seven.tasks[0]!, archived: false, state: "working", sessions: [{ start: 100, by: "me" }], updates: [{ id: 1, added: 50, updated: 300, text: "x" }] };
		writeFileSync(join(dir, FILE), JSON.stringify({ ...seven, schema: 7, tasks: [working], filters: [{ id: "status", group: true, selected: ["inbox", "working"] }] }));
		expect((await migrate(7)).map((m) => m.text).filter(Boolean)).toEqual(["Tasks you're working on now stall when left untouched", "Tasks you've taken on now come back to To do, not the Inbox", "Tasks can now repeat", "Repeating tasks can now repeat as soon as they're settled", "Tasks can now say what they're about", "Updates and work sessions now say who made them", "A World connection can now settle, reopen and date its task"]);
		expect(load(dir)).toMatchObject({ schema: 17, stall: { on: true, after: 4320, warnAfter: 2880, remindEvery: 1440, weekends: true }, tasks: [{ state: "working", touched: 300 }] });
		expect(load(dir).filters[0]).toEqual({ id: "workflow-state", group: true, selected: ["inbox", "todo", "working", "stalled"] });
		expect(load(dir)).toMatchObject({ dueSoon: DEFAULT_DUE_SOON, order: { todo: [] }, tasks: [{ accepted: true }] });
		// Schema 11 data: Blocks / Blocked by still named the old defaults read Needed for / Needs.
		const eleven = load(dir);
		const oldNames = eleven.relationTypes.map((t) => (t.id === "blocks" ? { ...t, name: "Blocks", inverse: "Blocked by" } : t));
		writeFileSync(join(dir, FILE), JSON.stringify({ ...eleven, schema: 11, relationTypes: oldNames }));
		expect((await migrate(11)).map((m) => m.text).filter(Boolean)).toEqual(["Blocks and Blocked by now read Needed for and Needs", "Repeating tasks can now repeat as soon as they're settled", "Tasks can now say what they're about", "Updates and work sessions now say who made them", "A World connection can now settle, reopen and date its task"]);
		expect(load(dir).relationTypes.find((t) => t.id === "blocks")).toMatchObject({ id: "blocks", name: "Needed for", inverse: "Needs" });
		// Schema 12 data: Parent / Child still named the old defaults read Child of / Parent of, its tasks called Parent and Children.
		const twelve = load(dir);
		const oldParent = twelve.relationTypes.map((t) => (t.id === "parent" ? { id: "parent", name: "Parent", inverse: "Child" } : t));
		writeFileSync(join(dir, FILE), JSON.stringify({ ...twelve, schema: 12, relationTypes: oldParent }));
		expect((await migrate(12)).map((m) => m.text).filter(Boolean)).toEqual(["Parent and Child now read Child of and Parent of, and relation types can have limits", "Repeating tasks can now repeat as soon as they're settled", "Tasks can now say what they're about", "Updates and work sessions now say who made them", "A World connection can now settle, reopen and date its task"]);
		expect(load(dir).relationTypes.find((t) => t.id === "parent")).toEqual({ id: "parent", name: "Child of", inverse: "Parent of", called: "Parent", inverseCalled: "Children", one: true });
		// Schema 15 data: its updates and sessions stay as they were, who wrote an update unknown.
		const fifteen = load(dir);
		writeFileSync(join(dir, FILE), JSON.stringify({ ...fifteen, schema: 15 }));
		expect((await migrate(15)).map((m) => m.text).filter(Boolean)).toEqual(["Updates and work sessions now say who made them", "A World connection can now settle, reopen and date its task"]);
		expect(load(dir)).toEqual({ ...fifteen, schema: 17 });
		// Schema 16 data: nothing stored changes; links have no policy until one is set.
		writeFileSync(join(dir, FILE), JSON.stringify({ ...fifteen, schema: 16 }));
		expect((await migrate(16)).map((m) => m.text).filter(Boolean)).toEqual(["A World connection can now settle, reopen and date its task"]);
		expect(load(dir)).toEqual({ ...fifteen, schema: 17 });
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
