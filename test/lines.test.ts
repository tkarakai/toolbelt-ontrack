// OnTrack's lines in ToolBelt's popover: which tasks are sent and how they read, and what each
// button does (in place with Undo, or on the Tasks screen for the ones that ask first).
import { afterEach, describe, expect, test } from "bun:test";
import { LINE_LIMITS } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { markUnread, transition } from "../src/lifecycle";
import { addTask, addUpdate, seed, type Data, type Task } from "../src/model";
import { ontrack } from "../src/plugin";
import { taskLines } from "../src/ui";

/** Sat Nov 14 2026, 12:00. */
const START = new Date(2026, 10, 14, 12, 0).getTime();
const at = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).getTime();

/** A task in To do, read. */
function task(d: Data, name: string, due = "", more: Partial<Task> = {}, labels: Record<string, string | boolean> = {}) {
	const t = addTask(d, { name, due, desc: "", labels }, START);
	transition(d, t.id, "todo", {}, START);
	return Object.assign(t, { unread: false }, more);
}

describe("which lines", () => {
	test("overdue tasks are late, tasks due later today soon, other unread tasks say why; nothing else shows", () => {
		const d = seed();
		const quiet = task(d, "Nothing to say");
		const tomorrow = task(d, "Due tomorrow", "2026-11-15");
		const unread = task(d, "Came back");
		markUnread(unread, "Schedule ended · back after 2 days");
		const todayTimed = task(d, "Call at five", "2026-11-14T17:00");
		const today = task(d, "Sometime today", "2026-11-14");
		const yesterday = task(d, "Was due yesterday", "2026-11-13");
		const morning = task(d, "Was due this morning", "2026-11-14T09:00");
		const settled = task(d, "Done long ago", "2026-11-01");
		transition(d, settled.id, "settled", {}, START);
		const archived = task(d, "Put away", "2026-11-01", { archived: true });
		const lines = taskLines(d, START);
		// Longest overdue first, then what's due today by its time, then the rest.
		expect(lines.map((l) => [l.id, l.urgency, l.reason, l.at])).toEqual([
			[String(yesterday.id), "late", "Due yesterday", at(14, 0) - 1],
			[String(morning.id), "late", expect.stringMatching(/^Due today · 9:00\sAM$/), at(14, 9)],
			[String(todayTimed.id), "soon", expect.stringMatching(/^Due today · 5:00\sPM$/), at(14, 17)],
			[String(today.id), "soon", "Due today", undefined],
			[String(unread.id), "later", "Schedule ended · back after 2 days", undefined],
		]);
		for (const hidden of [quiet, tomorrow, settled, archived]) expect(lines.some((l) => l.id === String(hidden.id))).toBe(false);
	});

	test("an unread overdue task says both; \"Due now\" is late; Scheduled and Watching tasks have no line", () => {
		const d = seed();
		const both = task(d, "Late and ready", "2026-11-10");
		markUnread(both, "Ready: #9 is settled, nothing it needs is open");
		const now = task(d, "Due this minute", "2026-11-14T12:00");
		markUnread(now, "Due now");
		const scheduled = task(d, "Scheduled though overdue", "2026-11-10", { unread: true });
		transition(d, scheduled.id, "snoozed", { until: at(20, 9) }, START);
		const watching = task(d, "Watching though overdue", "2026-11-10", { unread: true });
		transition(d, watching.id, "watching", { watch: { on: "Anna", next: at(20, 9) } }, START);
		const marked = task(d, "No reason given", "", { unread: true });
		expect(taskLines(d, START).map((l) => [l.title, l.urgency, l.reason])).toEqual([
			["Late and ready", "late", "Due Tue, Nov 10 · Ready: #9 is settled, nothing it needs is open"],
			["Due this minute", "late", "Due now"],
			[marked.name, "later", "Unread"],
		]);
	});

	test("a line carries the task's first label, its description's first line and a few facts", () => {
		const d = seed();
		const t = task(d, "Renew certificate", "2026-11-13", { desc: "## Expires **Dec 9**\n\nMore below." }, { 2: true, 3: "High" });
		addUpdate(d, t.id, "Asked Anna\n\nfor the key", START);
		const [line] = taskLines(d, START);
		expect(line).toMatchObject({ id: String(t.id), title: "Renew certificate", tag: "isPersonal" });
		expect(line!.detail).toEqual({
			note: "Expires Dec 9",
			facts: [
				{ label: "Due", value: "Yesterday" },
				{ label: "Status", value: "To do" },
				{ label: "Labels", value: "isPersonal · High" },
				{ label: "Latest update", value: "Asked Anna" },
			],
		});
		// A task without labels or a description leaves them out.
		const bare = seed();
		task(bare, "Bare", "2026-11-13");
		const plain = taskLines(bare, START)[0]!;
		expect(plain.tag).toBeUndefined();
		expect(plain.detail).toEqual({ facts: [{ label: "Due", value: "Yesterday" }, { label: "Status", value: "To do" }] });
	});

	test("buttons follow the task's state", () => {
		const d = seed();
		const ids = (t: Task) => taskLines(d, START).find((l) => l.id === String(t.id))!.actions;
		const settle = { id: "settle", label: "Settle" };
		const tomorrow = { id: "snooze:tomorrow", label: "Until tomorrow" };
		const todo = task(d, "To do", "2026-11-13");
		expect(ids(todo)).toEqual([{ id: "work", label: "Work" }, settle, tomorrow]);
		const working = task(d, "Working", "2026-11-13");
		transition(d, working.id, "working", {}, START);
		expect(ids(working)).toEqual([{ id: "done", label: "Done for now" }, settle, tomorrow]);
		expect(taskLines(d, START + 40 * 60_000).find((l) => l.id === String(working.id))!.detail!.facts).toContainEqual({ label: "Status", value: "Working on · 40m" });
		const stalled = task(d, "Stalled", "2026-11-13");
		transition(d, stalled.id, "working", {}, START);
		transition(d, stalled.id, "stalled", {}, START);
		expect(ids(stalled)).toEqual([{ id: "resume", label: "Write the next step", leaves: true }, settle, tomorrow]);
	});

	test("at most the host's limit, the most pressing kept", () => {
		const d = seed();
		for (let i = 0; i < 25; i++) markUnread(task(d, `Unread ${i}`), "Marked unread");
		const late = task(d, "Overdue", "2026-11-13");
		const lines = taskLines(d, START);
		expect(lines.length).toBe(LINE_LIMITS.lines);
		expect(lines[0]!.id).toBe(String(late.id));
	});
});

describe("in the popover", () => {
	let clock = START;
	let host: ReturnType<typeof fakeHost> | undefined;
	afterEach(async () => {
		const problems = [...(host?.rejected ?? []), ...(host?.invalid ?? [])];
		await host?.close();
		host = undefined;
		clock = START;
		expect(problems).toEqual([]);
	});

	const CAPS = ["agent.declared-map", "ui.core", "ui.action-key", "lifecycle", "ui.row-select", "ui.row-pane", "ui.composer", "navigate", "move-on", "ui.lines"];

	/** #1 Pay rent (overdue), #2 Call Anna (due at five), #3 Read report (unread), #4 Idle (nothing to say). */
	function fixture() {
		const d = seed();
		task(d, "Pay rent", "2026-11-13");
		task(d, "Call Anna", "2026-11-14T17:00");
		markUnread(task(d, "Read report"), "Marked unread");
		task(d, "Idle");
		return d;
	}

	async function start(initial: Data = fixture(), caps = CAPS) {
		const saved: Data[] = [];
		host = fakeHost(ontrack({ load: () => structuredClone(initial), save: (x) => saved.push(structuredClone(x)), now: () => clock }));
		await host.hello(caps);
		await host.open("screen:tasks");
		return { state: (id: number) => saved.at(-1)!.tasks.find((t) => t.id === id)!.state };
	}
	const ids = () => host!.lines.map((l) => l.id);
	const dialog = () => (host!.messages.filter((m: any) => m.type === "render" && m.surface === "screen:tasks").at(-1) as any).tree.dialog;

	test("the lines are sent at start and follow every change", async () => {
		await start();
		expect(ids()).toEqual(["1", "2", "3"]);
		// Every button is a declared action that isn't destructive: none is dropped.
		expect(host!.lines.map((l) => l.actions!.map((a) => a.id))).toEqual(Array(3).fill(["work", "settle", "snooze:tomorrow"]));
		// A change on the Tasks screen shows in the lines too.
		await host!.event("screen:tasks", "mark-unread", { rowId: "4" });
		expect(ids()).toEqual(["1", "2", "4", "3"]);
		await host!.event("screen:tasks", "settle", { rowId: "1" });
		expect(ids()).toEqual(["2", "4", "3"]);
		const sent = host!.messages.filter((m) => m.type === "lines").length;
		// An event that changes nothing sends nothing.
		await host!.event("screen:tasks", "new-task");
		expect(host!.messages.filter((m) => m.type === "lines").length).toBe(sent);
	});

	test("a host without lines gets none", async () => {
		await start(fixture(), CAPS.filter((c) => c !== "ui.lines"));
		expect(host!.messages.some((m) => m.type === "lines")).toBe(false);
		// The badge is as before: the overdue task, the one whose due time nears and the unread one.
		expect(host!.messages.filter((m) => m.type === "badge").at(-1)).toMatchObject({ value: 3 });
	});

	test("Work starts the task in place, with Undo on the line", async () => {
		const { state } = await start();
		const worked = await host!.line("1", "work");
		expect(state(1)).toBe("working");
		expect(worked.navigations).toEqual([]);
		expect(worked.toasts).toMatchObject([{ text: "Working on #1", action: { id: "undo", label: "Undo" } }]);
		// Still overdue, so its line stays, now offering Done for now.
		expect(host!.lines[0]).toMatchObject({ id: "1", actions: [{ id: "done" }, { id: "settle" }, { id: "snooze:tomorrow" }] });
		// Undo arrives from the line as well.
		await host!.event("lines", "undo", (worked.toasts[0] as any).action.payload);
		expect(state(1)).toBe("todo");
		expect(host!.lines[0]!.actions![0]).toEqual({ id: "work", label: "Work" });
	});

	test("Done for now, Settle and Until tomorrow each happen in place with Undo", async () => {
		const { state } = await start();
		await host!.line("1", "work");
		expect((await host!.line("1", "done")).toasts).toMatchObject([{ text: "#1 in To do", action: { id: "undo" } }]);
		expect(state(1)).toBe("todo");

		const settled = await host!.line("1", "settle");
		expect(settled.toasts).toMatchObject([{ text: "Settled #1", action: { id: "undo" } }]);
		expect(state(1)).toBe("settled");
		expect(ids()).toEqual(["2", "3"]);
		await host!.event("lines", "undo", (settled.toasts[0] as any).action.payload);
		expect(ids()).toEqual(["1", "2", "3"]);

		const scheduled = await host!.line("3", "snooze:tomorrow");
		expect(scheduled.toasts).toMatchObject([{ text: expect.stringMatching(/^Scheduled #3 until Sun,? 9:00\sAM$/), action: { id: "undo" } }]);
		expect(scheduled.navigations).toEqual([]);
		expect(state(3)).toBe("snoozed");
		// Scheduled out of the way: its line is gone.
		expect(ids()).toEqual(["1", "2"]);
	});

	test("a stalled task's next step is written on the Tasks screen", async () => {
		const d = fixture();
		const t = d.tasks.find((x) => x.id === 1)!;
		transition(d, t.id, "working", {}, START);
		transition(d, t.id, "stalled", {}, START);
		const { state } = await start(d);
		const pressed = await host!.line("1", "resume");
		expect(pressed.navigations).toEqual([{ screen: "tasks", select: "1" }]);
		expect(pressed.toasts).toEqual([]);
		expect(dialog()).toMatchObject({ id: "updates", title: "Next step · #1 Pay rent" });
		// Nothing moved yet, so the line stays until the step is saved there.
		expect(ids()).toContain("1");
		clock += 60_000;
		await host!.event("screen:tasks", "field", { form: "update-new", field: "text-1", value: "Next: find the invoice" });
		await host!.event("screen:tasks", "save", { dialog: "updates" });
		expect(state(1)).toBe("working");
		expect(host!.lines[0]).toMatchObject({ id: "1", actions: [{ id: "done" }, { id: "settle" }, { id: "snooze:tomorrow" }] });
	});

	test("without navigation the dialog can't follow: the button says to open OnTrack", async () => {
		const d = fixture();
		transition(d, 1, "working", {}, START);
		transition(d, 1, "stalled", {}, START);
		await start(d, CAPS.filter((c) => c !== "navigate"));
		const pressed = await host!.line("1", "resume");
		expect(pressed.error).toBe("Open OnTrack to choose when.");
		expect(dialog()).toBeUndefined();
	});

	test("the lines follow the clock: a task due today turns late when its time passes", async () => {
		await start();
		expect(host!.lines.find((l) => l.id === "2")).toMatchObject({ urgency: "soon", at: at(14, 17) });
		clock = at(14, 17, 1);
		// Any look catches up with the clock.
		await host!.event("screen:tasks", "mark-read", { rowId: "3" });
		expect(host!.lines.find((l) => l.id === "2")).toMatchObject({ urgency: "late", reason: expect.stringMatching(/^Due today · 5:00\sPM$/) });
	});
});
