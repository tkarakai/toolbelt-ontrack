// Approval previews: what OnTrack tells the person an agent's run would do, and that describing
// it changes nothing and sends nothing (the fake host's `preview()` throws if anything is sent).
import { afterEach, expect, test } from "bun:test";
import { PERSON, PREVIEW_LIMITS, type PluginMessage } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import { RELATIONS, RELATION_MEANS, WORKFLOW_ACTIONS, KEPT_AS_A_TASK } from "../src/declared";
import { addTask, seed, type Data } from "../src/model";
import { ontrack } from "../src/plugin";
import { moment } from "../src/preview";
import { friendlyDue, relatedKeys } from "../src/ui";

const START = new Date(2026, 10, 14, 12, 0).getTime(); // Saturday noon
const AGENT = "agent:s1:screen:tasks";
const SETTINGS_AGENT = "agent:s1:screen:labels";
let host: ReturnType<typeof fakeHost> | undefined;

afterEach(async () => {
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	await host?.close();
	host = undefined;
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

const CAPS = ["agent.declared-map", "ui.core", "ui.action-key", "lifecycle", "ui.split-action", "ui.rich-fields", "ui.row-select", "ui.row-reorder", "ui.modifier-keys", "ui.timeline", "ui.row-pane", "ui.composer", "navigate", "agent.preview-summary", "agent.summary-choices"];

/** Inbox: Fix login bug (#3), Reply to Anna (#2), Write spec (#1); #4 is snoozed, #5 watched, #6 settled. */
function fixture(): Data {
	const d = seed();
	for (const name of ["Write spec", "Reply to Anna", "Fix login bug", "Call the bank", "Contract from Cobra", "Old report"]) addTask(d, { name, due: "", desc: "", labels: {} }, START - 3_600_000);
	const task = (id: number) => d.tasks.find((t) => t.id === id)!;
	Object.assign(task(4), { state: "snoozed", snoozedUntil: START + 86_400_000 });
	Object.assign(task(5), { state: "watching", watch: { on: "Cobra team", since: START - 86_400_000, every: { n: 1, unit: "week" }, next: START + 3 * 86_400_000, checks: 0 } });
	Object.assign(task(6), { state: "settled", settledAt: START - 86_400_000 });
	d.order.inbox = [3, 2, 1];
	return d;
}

async function start(initial: Data = fixture()) {
	const saved: Data[] = [];
	host = fakeHost(ontrack({ load: () => structuredClone(initial), save: (d) => saved.push(structuredClone(d)), now: () => START, readAfterMs: 50 }));
	await host.hello(CAPS);
	await host.open("screen:tasks");
	await host.open("screen:labels");
	await host.open("screen:tasks", AGENT);
	await host.open("screen:labels", SETTINGS_AGENT);
	return saved;
}

const agent = (name: string, payload?: unknown, surface = "screen:tasks", instance = AGENT) => host!.event(surface, name, payload, { instance, origin: "agent", agent: "Claude Code" });
const preview = (name: string, payload?: unknown, surface = "screen:tasks", instance = AGENT) => host!.preview(surface, name, payload, { instance, agent: "Claude Code" });
const tree = (surface: string, instance: string = PERSON): any =>
	(host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === surface && m.instance === instance).at(-1) as any)?.tree;
const rows = (): any[] => tree("screen:tasks").children[0].rows;
/** The drawer's Workflow field label for where a task is now, as the person's screen shows it. */
const workflow = (id: number) => {
	const form = rows().find((r) => r.id === String(id)).pane.find((n: any) => n.type === "form" && n.id === "task");
	const field = form.fields.find((f: any) => f.id === "state");
	return field.options.find((o: any) => o.value === field.value).label as string;
};

test("what a subtask and the other relations are is declared for agents, by relation type id", async () => {
	await start();
	const { actions, forms } = host!.declarations;
	// The Related field of the New task dialog and of the drawer adds to the task's Related list; agents may fill it.
	const related = { label: "Related", type: "tags" as const, keys: { vocabulary: "relations" }, values: { rows: "tasks" }, adds: "related", describe: RELATIONS };
	expect(forms["task-draft"]).toMatchObject({ effect: "view", fields: { related } });
	expect(forms["task-related"]).toEqual({ effect: "write", fields: { related } });
	// It names relation types by the keys the Related field takes (a type's id, "~" for its other side), which stay when the person renames a type.
	const keys = relatedKeys(seed()).map((k) => k.key);
	// What each does is said with its name in the vocabulary: whether it makes a subtask, and any limit.
	const named = Object.keys(RELATION_MEANS);
	expect(named).toEqual(["parent", "~parent", "blocks", "~blocks", "supersedes", "~supersedes"]);
	for (const key of named) expect(keys).toContain(key);
	const words = Object.fromEntries(host!.vocabularies.relations.map((e) => [e.id, e.describe]));
	// With its limit, what the task calls the other, and when to use it (said on the holding side only).
	expect(words.parent).toBe("makes this task a subtask of that one; a task has one at most; the task shows the other as its Parent. Use when this task is one step of a bigger task.");
	expect(words["~parent"]).toBe("makes that task a subtask of this one; that task must not have its Parent yet (it takes one); the task shows the other as its Children; the other side of Child of");
	expect(words.relatedTo).toBe("a plain link. Use when the tasks are connected but neither depends on the other.");
	for (const key of keys) expect(words[key]).toBeTruthy();
	expect(host!.declarations.vocabularies!.relations.describe).toContain("Only the parent type (key parent, ~parent) makes subtasks; each relation says its limit, if it has one");
	// ToolBelt's map gives 400 characters of a field's describe, and the first sentence of an action's, up to 110.
	expect(RELATIONS.length).toBeLessThanOrEqual(400);
	const first = (actions["new-task"] as any).describe.split(/(?<=[.!?])\s/)[0];
	expect(first).toBe('Adds a task; a subtask of X takes Related {"parent": "<the person\'s words for X>"}, with no read to find X.');
	expect(first.length - 1).toBeLessThanOrEqual(110);
});

test("the New task dialog's Name says a list or a reminder is one task", async () => {
	await start();
	// Without it a small model asked to start a shopping list looks for a plugin of that kind, asks first, or makes a label.
	expect(host!.declarations.forms["task-draft"]!.fields!.name).toEqual({ label: "Name", type: "text", describe: KEPT_AS_A_TASK });
	expect(KEPT_AS_A_TASK).toContain("adding one task named for the list");
	expect(KEPT_AS_A_TASK.length).toBeLessThanOrEqual(400);
});

test("the previewed actions and the person-only Workflow field are declared", async () => {
	await start();
	const { actions, forms } = host!.declarations;
	const previewed = Object.entries(actions).filter(([, a]) => (a as any).preview).map(([id]) => id).sort();
	expect(previewed).toEqual(["accept", "add-subtasks", "add-update", "delete-task", "done", "inbox", "reopen", "save", "save-label", "save-label-losing", "schedule-for-its-time", "settle", "settle-stop", "snooze:3h", "snooze:evening", "snooze:monday", "snooze:tomorrow", "stall", "unstall", "unwatch", "wake", "work"]);
	// The drawer's Workflow field is the person's: ToolBelt refuses agents filling it and points them to the moves.
	expect(forms.task).toMatchObject({ effect: "write", fields: { state: { agent: false, describe: WORKFLOW_ACTIONS } } });
	// Every action the describe names is one OnTrack declares, not a view-only opener disguised as a move.
	for (const id of ["work", "done", "stall", "unstall", "snooze:3h", "snooze:evening", "snooze:tomorrow", "snooze:monday", "snooze", "watch", "wake", "unwatch", "settle", "reopen"]) {
		expect(WORKFLOW_ACTIONS).toContain(` ${id}`);
		expect(actions[id]).toBeDefined();
	}
	// The rest of the form stays open to agents.
	expect(Object.entries((forms.task as any).fields).filter(([, f]: any) => f.agent === false).map(([id]) => id)).toEqual(["state"]);
});

test("each workflow move says the task, from and to, and marks the Workflow field as it will read", async () => {
	const d = fixture();
	// #1 blocks #2: settling #1 unblocks it. #3 is being worked on.
	d.tasks.find((t) => t.id === 1)!.relations.push({ task: 2, type: "blocks" });
	Object.assign(d.tasks.find((t) => t.id === 3)!, { state: "working", sessions: [{ start: START - 60_000, by: "me" }] });
	d.order = { inbox: [2, 1], todo: [], working: [3] };
	// #6 was taken on before it was settled: reopening brings it to To do. #4 never was.
	d.tasks.find((t) => t.id === 6)!.accepted = true;
	const saved = await start(d);
	const cases: [string, number, string, string, string][] = [
		["work", 2, "Starts working on **#2 Reply to Anna**", "Inbox", "Working on"],
		["stall", 3, "Marks **#3 Fix login bug** stalled", "Working on", "Stalled"],
		["unstall", 3, "Takes **#3 Fix login bug** out of Stalled", "Stalled", "To do"],
		["wake", 4, "Brings **#4 Call the bank** back now", "Scheduled", "Inbox"],
		["unwatch", 5, "Stops watching **#5 Contract from Cobra**", "Watching", "To do"],
		["reopen", 6, "Reopens **#6 Old report**", "Settled", "To do"],
		["settle", 1, "Settles **#1 Write spec**", "Inbox", "Settled"],
		["done", 2, "Stops working on **#2 Reply to Anna** for now", "Working on", "To do"],
		["inbox", 2, "Sends **#2 Reply to Anna** back to the Inbox", "To do", "Inbox"],
		["accept", 2, "Accepts **#2 Reply to Anna**", "Inbox", "To do"],
	];
	for (const [name, id, opening, from, to] of cases) {
		const before = workflow(id);
		const writes = saved.length;
		const p = await preview(name, { table: "tasks", rowId: String(id) });
		expect(saved.length).toBe(writes);
		expect(p.text).toStartWith(`${opening}: it moves from *${from}* to *${to}*.`);
		expect(p.marks).toHaveLength(1);
		expect(p.marks![0]).toMatchObject({ kind: "change", row: String(id), form: "task", field: "state", from: before });
		// Then the agent's run does what the preview said: the field reads as the mark's `to`.
		await agent(name, { table: "tasks", rowId: String(id) });
		expect(workflow(id)).toBe(p.marks![0]!.to!);
		if (name === "unwatch") expect(p.text).toContain("Watching for Cobra team ends.");
		// Settling #1 unblocks #2, which shows as new.
		if (name === "settle") expect(p.text).toContain("- **#2 Reply to Anna** shows as new: *Ready: #1 is settled, nothing it needs is open*");
	}
});

test("moves the event would refuse are declined with its reason", async () => {
	const d = fixture();
	Object.assign(d.tasks.find((t) => t.id === 3)!, { state: "stalled", stalledAt: START - 60_000 });
	d.tasks.find((t) => t.id === 2)!.archived = true;
	await start(d);
	expect(await preview("settle", { rowId: "6" })).toEqual({ unavailable: "Already settled." });
	expect(await preview("work", { rowId: "3" })).toEqual({ unavailable: "It's stalled: writing its next step (resume, or add-update) brings it back to Working on." });
	expect(await preview("work", { rowId: "2" })).toEqual({ unavailable: "Unarchive it first (A)." });
	// A task that's gone since the agent read the screen.
	expect(await preview("settle", { rowId: "99" })).toEqual({ unavailable: "Task #99 no longer exists." });
	expect(await preview("delete-task", { dialog: "delete" })).toEqual({ unavailable: "The Delete dialog isn't open; read the screen again." });
	// Actions OnTrack doesn't describe get no preview.
	expect(await preview("archive", { rowId: "1" })).toEqual({});
	// With stalling off, stall can't run.
	await agent("field", { form: "stall", field: "on", value: false }, "screen:labels", SETTINGS_AGENT);
	await agent("work", { rowId: "1" });
	expect(await preview("stall", { rowId: "1" })).toEqual({ unavailable: "Stalling is off in Settings." });
});

test("a snooze time says the concrete local time and marks the Workflow field", async () => {
	await start();
	const p = await preview("snooze:tomorrow", { rowId: "1" });
	const tomorrow = new Date(2026, 10, 15, 9, 0).getTime();
	expect(p.text).toBe(`Schedules **#1 Write spec** until *${moment(tomorrow)}*: it moves from *Inbox* to *Scheduled*. It comes back to the Inbox then, or sooner when its due date arrives.`);
	expect(p.marks).toEqual([{ kind: "change", row: "1", form: "task", field: "state", from: "Inbox", to: expect.stringContaining("Scheduled until") }]);
	await agent("snooze:tomorrow", { rowId: "1" });
	expect(workflow(1)).toBe(p.marks![0]!.to!);
	// A snoozed task snoozed again stays in Scheduled with the new time.
	const again = await preview("snooze:monday", { rowId: "1" });
	expect(again.text).toContain(`until *${moment(new Date(2026, 10, 16, 9, 0).getTime())}*: it stays in *Scheduled*.`);
	expect(again.marks![0]).toMatchObject({ from: p.marks![0]!.to });
	// "This evening" is offered until 17:30; at noon it's ahead, so it's described.
	expect((await preview("snooze:evening", { rowId: "2" })).text).toContain(moment(new Date(2026, 10, 14, 18, 0).getTime()));
});

test("a snooze time that has passed is declined", async () => {
	const saved: Data[] = [];
	host = fakeHost(ontrack({ load: () => fixture(), save: (d) => saved.push(d), now: () => new Date(2026, 10, 14, 19, 0).getTime() }));
	await host.hello(CAPS);
	await host.open("screen:tasks", AGENT);
	expect(await preview("snooze:evening", { rowId: "1" })).toEqual({ unavailable: "That time has passed; read the screen again." });
});

test("add-update quotes the agent's text as a value; on a stalled task it's the next step", async () => {
	const d = fixture();
	Object.assign(d.tasks.find((t) => t.id === 3)!, { state: "stalled", stalledAt: START - 60_000 });
	const saved = await start(d);
	const p = await preview("add-update", { rowId: "1", text: "Sent the **draft** to Anna\n\n- waiting\n" });
	expect(p.text).toBe("Adds an update to **#1 Write spec**:\n\n```\nSent the **draft** to Anna\n\n- waiting\n```");
	expect(p.marks).toBeUndefined();
	// Backticks in the text get a fence they can't close.
	expect((await preview("add-update", { rowId: "1", text: "Ran ```bun test```" })).text).toContain("````\nRan ```bun test```\n````");
	// A stalled task's update brings it back to Working on, and the Workflow field says so.
	const stalled = await preview("add-update", { rowId: "3", text: "Next: call Anna" });
	expect(stalled.text).toEndWith("It's the stalled task's next step: it moves from *Stalled* to *Working on*.");
	expect(stalled.marks).toEqual([{ kind: "change", row: "3", form: "task", field: "state", from: workflow(3), to: expect.stringContaining("Working on") }]);
	// What the model would refuse, and a payload without text, are declined.
	expect(await preview("add-update", { rowId: "1", text: "   " })).toEqual({ unavailable: "Write what happened first." });
	expect(await preview("add-update", { rowId: "1" })).toEqual({ unavailable: "There's no update text." });
	// Long text is cut to the host's limit.
	const long = await preview("add-update", { rowId: "1", text: "x".repeat(5_000) });
	expect(long.text!.length).toBeLessThanOrEqual(PREVIEW_LIMITS.text);
	expect(saved).toEqual([]);
});

test("delete says what goes, with its relations; subtasks stay, and the row is marked removed", async () => {
	const d = fixture();
	const task = (id: number) => d.tasks.find((t) => t.id === id)!;
	task(2).relations.push({ task: 1, type: "parent" });
	task(3).relations.push({ task: 1, type: "parent" });
	task(1).relations.push({ task: 5, type: "blocks" });
	task(1).updates.push({ id: 1, added: START, updated: START, text: "One" }, { id: 2, added: START, updated: START, text: "Two" });
	await start(d);
	await agent("delete", { rowId: "1" });
	await agent("field", { form: "delete", field: "subtasks", value: "keep" });
	const p = await preview("delete-task", { dialog: "delete" });
	expect(p.text).toBe(
		"Deletes **#1 Write spec** for good, with its 2 updates.\n\nIts relations go too:\n\n- Needed for **#5 Contract from Cobra**\n\nIts subtasks stay, without a parent:\n\n- **#2 Reply to Anna**\n- **#3 Fix login bug**",
	);
	expect(p.marks).toEqual([{ kind: "remove", row: "1" }]);
	// The approval: the task alone, without its subtasks on chips; the answer in the dialog's words with the tasks it reaches; the scope says only what the choice doesn't.
	expect(p.summary!.verb).toBe("Delete");
	expect(p.summary!.subjects.map((s) => s.ref)).toEqual(["#1"]);
	expect(p.summary!.subjects[0]!.context!.filter((c) => c.icon === "link").map((c) => `${c.label} ${c.text}`)).toEqual(["Needed for #5 Contract from Cobra"]);
	expect(p.summary!.choices).toEqual([{ question: "#1 has 2 tasks under it. What happens to them?", answer: "Keep them", description: "#2 and #3 move to the top level.", items: [{ title: "Reply to Anna", ref: "#2" }, { title: "Fix login bug", ref: "#3" }] }]);
	expect(p.summary!.scope).toBe("Its relations go too.");
	await agent("delete", { rowId: "4" });
	expect((await preview("delete-task", { dialog: "delete" })).text).toBe("Deletes **#4 Call the bank** for good.");
});

test("an agent deleting a task with the tasks under it: the preview lists the branch, nested, and marks every row", async () => {
	const d = fixture();
	const task = (id: number) => d.tasks.find((t) => t.id === id)!;
	task(2).relations.push({ task: 1, type: "parent" });
	task(3).relations.push({ task: 2, type: "parent" });
	task(3).relations.push({ task: 5, type: "blocks" });
	task(3).updates.push({ id: 1, added: START, updated: START, text: "One" });
	const saved = await start(d);
	await agent("delete", { rowId: "1" });
	// The question is the dialog's: an agent answers it as a field before the button. Nothing is picked until it does.
	expect(tree("screen:tasks", AGENT).dialog.children.find((n: any) => n.id === "delete").fields[0]).toMatchObject({ id: "subtasks", value: "", label: "#1 has 2 tasks under it. What happens to them?" });
	await agent("field", { form: "delete", field: "subtasks", value: "delete" });
	const p = await preview("delete-task", { dialog: "delete" });
	expect(p.text).toBe("Deletes **#1 Write spec** and the 2 tasks under it for good, with their 1 update:\n\n- **#2 Reply to Anna**\n  - **#3 Fix login bug**\n\nIts relations go too:\n\n- **#3 Fix login bug**: Needed for **#5 Contract from Cobra**");
	expect(p.marks).toEqual([{ kind: "remove", row: "1" }, { kind: "remove", row: "2" }, { kind: "remove", row: "3" }]);
	expect(p.summary).toMatchObject({ verb: "Delete 3 tasks", tone: "danger" });
	// The task under the headline is #1 alone; the ones going with it are the answer's, nested and red.
	expect(p.summary!.subjects.map((s) => s.ref)).toEqual(["#1"]);
	expect(p.summary!.choices).toEqual([
		{ question: "#1 has 2 tasks under it. What happens to them?", answer: "Delete them too", description: "Both go with #1, at every level: 3 tasks in all.", tone: "danger", items: [{ title: "Reply to Anna", ref: "#2" }, { title: "Fix login bug", ref: "#3", depth: 1 }] },
	]);
	// Run, it takes all three; #5 stays.
	await agent("delete-task", { dialog: "delete" });
	expect(saved.at(-1)!.tasks.map((t) => t.id).sort()).toEqual([4, 5, 6]);
});

test("Saving a label edit that removes values lists the tasks that lose each value", async () => {
	const d = fixture();
	d.tasks.find((t) => t.id === 1)!.labels[3] = "High";
	d.tasks.find((t) => t.id === 2)!.labels[3] = "High";
	d.tasks.find((t) => t.id === 3)!.labels[3] = "Low";
	d.tasks.find((t) => t.id === 4)!.labels[3] = "Medium";
	const saved = await start(d);
	await agent("edit-label", { rowId: "l3" }, "screen:labels", SETTINGS_AGENT);
	/** The label editor's values list, in the agent's dialog. */
	const values = (): any[] => {
		let found: any;
		const walk = (n: any): void => {
			if (found || !n || typeof n !== "object") return;
			if (n.id === "values" && Array.isArray(n.value)) found = n.value;
			else Object.values(n).forEach(walk);
		};
		walk(tree("screen:labels", SETTINGS_AGENT).dialog);
		return found;
	};
	// High and Low go; Medium stays.
	await agent("field", { form: "label-values", field: "values", value: values().filter((v: any) => v.text === "Medium") }, "screen:labels", SETTINGS_AGENT);
	const writes = saved.length;
	const p = await preview("save-label-losing", { dialog: "label" }, "screen:labels", SETTINGS_AGENT);
	expect(saved.length).toBe(writes);
	expect(p.text).toBe("Saves the label **Priority**:\n\n- Removes *High*, *Low*\n\n3 tasks lose their value:\n\n- *High*: **#1 Write spec**, **#2 Reply to Anna**\n- *Low*: **#3 Fix login bug**");
	expect(p.marks).toEqual([{ kind: "change", form: "label-values", field: "values", from: "High, Medium, Low", to: "Medium" }]);
	// Saving does what it said.
	await agent("save-label-losing", { dialog: "label" }, "screen:labels", SETTINGS_AGENT);
	expect(saved.at(-1)!.tasks.filter((t) => t.labels[3] !== undefined).map((t) => t.id)).toEqual([4]);
	// A rename keeps every task's value.
	await agent("edit-label", { rowId: "l3" }, "screen:labels", SETTINGS_AGENT);
	await agent("field", { form: "label-values", field: "values", value: values().map((v: any) => ({ ...v, text: "Normal" })) }, "screen:labels", SETTINGS_AGENT);
	expect((await preview("save-label", { dialog: "label" }, "screen:labels", SETTINGS_AGENT)).text).toBe("Saves the label **Priority**:\n\n- Renames *Medium* → *Normal*");
});

test("the label editor's copy switches: the preview says what stops copying, and Save stores it", async () => {
	const saved = await start(fixture());
	await agent("edit-label", { rowId: "l3" }, "screen:labels", SETTINGS_AGENT);
	await agent("field", { form: "label-copy", field: "copySubtasks", value: false }, "screen:labels", SETTINGS_AGENT);
	const p = await preview("save-label", { dialog: "label" }, "screen:labels", SETTINGS_AGENT);
	expect(p.text).toBe("Saves the label **Priority**:\n\n- No longer copies into new subtasks");
	expect(p.marks).toEqual([{ kind: "change", form: "label-copy", field: "copySubtasks", from: "On", to: "Off" }]);
	// One summary row for both switches, short enough not to be cut.
	expect(p.summary!.changes).toEqual([{ field: "Copies to", kind: "set", from: "Subtasks and series", to: "Series" }]);
	await agent("save-label", { dialog: "label" }, "screen:labels", SETTINGS_AGENT);
	expect(saved.at(-1)!.labels.find((l) => l.id === 3)!.noCopy).toEqual(["subtasks"]);
});

test("each dialog's Save describes the draft as it will be saved", async () => {
	const d = fixture();
	d.tasks.find((t) => t.id === 1)!.due = "2026-11-20";
	await start(d);
	// New task, starting in Working on, with a label and a relation.
	await agent("new-task");
	await agent("field", { form: "task-draft", field: "name", value: "Plan *the* launch" });
	await agent("field", { form: "task-draft", field: "labels", value: [{ key: "3", value: "High" }] });
	await agent("field", { form: "task-draft", field: "related", value: [{ key: "blocks", value: "#2 Reply to Anna" }] });
	await agent("field", { form: "task-draft", field: "state", value: "working" });
	const created = await preview("save", { dialog: "task" });
	expect(created.text).toBe("Adds **#7 Plan \\*the\\* launch** and moves it to *Working on*.\n\n- Labels: *Priority: High*\n- Needed for **#2 Reply to Anna**");
	// Its summary: the task by its name (it has no number yet), its facts on chips and everything it will have.
	const summary = created.summary!;
	expect(summary).toMatchObject({ verb: "Create a task", icon: "plus", tone: "add", noun: "tasks", item: "task", changes: [] });
	const made = summary.subjects[0]!;
	expect(made).toMatchObject({ title: "Plan *the* launch", new: true });
	expect(made.ref).toBeUndefined();
	expect(made.context).toEqual([
		{ text: "Working on", icon: "play" },
		{ text: "No due date", icon: "calendar", muted: true },
		{ label: "Priority", text: "High", color: expect.any(String) },
		{ label: "Needed for", text: "#2 Reply to Anna", icon: "link" },
	]);
	expect(made.details).toEqual([
		{
			rows: [
				{ label: "Workflow", value: "Working on" },
				{ label: "Due", value: "None", muted: true },
				{ label: "Labels", value: "Priority: High", chips: [{ label: "Priority", text: "High", color: expect.any(String) }] },
				{ label: "Needed for", value: "#2 Reply to Anna" },
			],
		},
	]);
	// A description is what the headline shows changing, and the last row of the details.
	await agent("field", { form: "task-draft", field: "desc", value: "Outline **first**" });
	const described = (await preview("save", { dialog: "task" })).summary!;
	expect(described.changes).toEqual([{ field: "Description", kind: "set", to: "Outline **first**", long: true }]);
	expect(described.subjects[0]!.details![0]!.rows.at(-1)).toEqual({ label: "Description", value: "Outline **first**", long: true });
	await agent("dialog-close");
	// A new task without a name is declined with the dialog's own message.
	await agent("new-task");
	expect(await preview("save", { dialog: "task" })).toEqual({ unavailable: "A task needs a name." });
	await agent("dialog-close");
	// Edit: each change, marked on the dialog's fields.
	await agent("edit", { rowId: "1" });
	await agent("field", { form: "task-draft", field: "name", value: "Write the spec" });
	await agent("field", { form: "task-draft", field: "due", value: "" });
	await agent("field", { form: "task-draft", field: "desc", value: "Outline first" });
	const edit = await preview("save", { dialog: "task" });
	expect(edit.text).toBe("Saves **#1 Write spec**:\n\n- Name: *Write spec* → *Write the spec*\n- Due: *Fri, Nov 20* → *none*\n- The description changes");
	expect(edit.marks).toEqual([
		{ kind: "change", form: "task-draft", field: "name", from: "Write spec", to: "Write the spec" },
		{ kind: "change", form: "task-draft", field: "due", from: "Fri, Nov 20", to: "none" },
		{ kind: "change", form: "task-draft", field: "desc" },
	]);
	await agent("dialog-close");
	// A repeating shopping list: New task says each occurrence starts without subtasks.
	await agent("new-task");
	await agent("field", { form: "task-draft", field: "name", value: "Groceries" });
	await agent("field", { form: "task-draft", field: "repeat", value: { freq: "weekly", interval: 1 } });
	await agent("field", { form: "task-draft", field: "repeatSubtasks", value: "none" });
	expect((await preview("save", { dialog: "task" })).text).toBe("Adds **#7 Groceries** to the Inbox.\n\n- Repeats *Every week, each one starts without subtasks*");
	await agent("save", { dialog: "task" });
	// Edit: a change to the series' repeat is marked on Repeats.
	await agent("edit", { rowId: "7" });
	await agent("field", { form: "task-draft", field: "repeatSubtasks", value: "copy" });
	const repeatEdit = await preview("save", { dialog: "task" });
	expect(repeatEdit.text).toBe("Saves **#7 Groceries**:\n\n- Repeats: *Every week, each one starts without subtasks* → *Every week*");
	expect(repeatEdit.marks).toEqual([{ kind: "change", form: "task-draft", field: "repeat", from: "Every week, each one starts without subtasks", to: "Every week" }]);
	await agent("dialog-close");
	// Snooze dialog: its time, and the Workflow field.
	await agent("snooze", { rowId: "2" });
	await agent("field", { form: "snooze", field: "until", value: "2026-11-18T14:30" });
	const snooze = await preview("save", { dialog: "snooze" });
	expect(snooze.text).toStartWith(`Schedules **#2 Reply to Anna** until *${moment(new Date(2026, 10, 18, 14, 30).getTime())}*: it moves from *Inbox* to *Scheduled*.`);
	expect(snooze.text).toEndWith("It comes back to the Inbox then, or sooner when its due date arrives.");
	// Planned: it comes back to To do.
	await agent("field", { form: "snooze", field: "then", value: "todo" });
	expect((await preview("save", { dialog: "snooze" })).text).toEndWith("It comes back to To do then, or sooner when its due date arrives.");
	expect(snooze.marks).toEqual([{ kind: "change", row: "2", form: "task", field: "state", from: "Inbox", to: expect.stringContaining("Scheduled until") }]);
	await agent("dialog-close");
	// Watch dialog: who, how often, when.
	await agent("watch", { rowId: "3" });
	await agent("field", { form: "watch", field: "on", value: "Anna" });
	await agent("field", { form: "watch", field: "next", value: "2026-11-21T09:00" });
	const watch = await preview("save", { dialog: "watch" });
	expect(watch.text).toBe(`Watches **#3 Fix login bug**: it moves from *Inbox* to *Watching*.\n\n- Waiting on *Anna*\n- Every week; next check-in *${moment(new Date(2026, 10, 21, 9, 0).getTime())}*`);
	expect(watch.marks![0]).toMatchObject({ row: "3", field: "state", from: "Inbox" });
	await agent("dialog-close");
	// Relate: which way the relation reads.
	await agent("relate", { rowId: "3" });
	await agent("field", { form: "relate", field: "type", value: "blocks" });
	await agent("field", { form: "relate", field: "to", value: "1" });
	expect((await preview("save", { dialog: "relate" })).text).toBe("Relates **#3 Fix login bug** to **#1 Write spec**: **#3 Fix login bug** *needed for* **#1 Write spec**.");
	await agent("dialog-close");
	// No dialog open in the agent's instance: declined.
	expect(await preview("save", { dialog: "relate" })).toEqual({ unavailable: "No dialog is open; read the screen again." });
});

test("describing changes nothing: no message, no save, the same screens and dialogs", async () => {
	const saved = await start();
	await agent("snooze", { rowId: "2" });
	const screens = () => JSON.stringify([tree("screen:tasks"), tree("screen:tasks", AGENT), tree("screen:labels")]);
	const shown = screens();
	const sent = host!.messages.length;
	for (const [name, payload] of [
		["work", { rowId: "1" }],
		["settle", { rowId: "1" }],
		["reopen", { rowId: "6" }],
		["snooze:tomorrow", { rowId: "1" }],
		["add-update", { rowId: "1", text: "Hello" }],
		["save", { dialog: "snooze" }],
	] as [string, unknown][])
		expect(await preview(name, payload)).toHaveProperty("text");
	// Only the previews' answers were sent (the fake host throws on anything else), and nothing was saved.
	expect(host!.messages.slice(sent).every((m) => m.type === "preview")).toBe(true);
	expect(saved).toEqual([]);
	// The next render shows the same data and the agent's dialog as it was.
	await agent("field", { form: "nothing", field: "x", value: 1 });
	expect(screens()).toBe(shown);
	expect(tree("screen:tasks", AGENT).dialog).toMatchObject({ id: "snooze" });
});

test("previews of a repeating task: settling makes nothing ahead of time; stopping and deleting say what happens to the series", async () => {
	const d = fixture();
	const yearly = { freq: "yearly", interval: 1, byMonth: [12], byMonthDay: [10] } as const;
	d.series = [
		{ id: 1, rule: { ...yearly, byMonth: [12], byMonthDay: [10] }, from: "schedule", due: true, lead: 7 * 1440, anchor: "2026-12-10", last: 1, next: "2027-12-10" },
		// Daily from settling, appearing a day early: settling it today makes tomorrow's at once.
		{ id: 2, rule: { freq: "daily", interval: 1 }, from: "settled", due: true, lead: 1440, anchor: "2026-11-14", last: 1 },
	];
	d.nextSeriesId = 3;
	Object.assign(d.tasks.find((t) => t.id === 1)!, { due: "2026-12-10", series: { id: 1, n: 1, date: "2026-12-10" } });
	Object.assign(d.tasks.find((t) => t.id === 2)!, { due: "2026-11-14", series: { id: 2, n: 1, date: "2026-11-14" } });
	const saved = await start(d);
	const writes = saved.length;
	expect((await preview("settle", { rowId: "1" })).text).toBe("Settles **#1 Write spec**: it moves from *Inbox* to *Settled*.");
	expect((await preview("settle", { rowId: "2" })).text).toContain(`- Makes occurrence 2 of its series, **#7 Reply to Anna**: due *${friendlyDue("2026-11-15", START)}*, in *To do*`);
	expect((await preview("settle-stop", { rowId: "1" })).text).toBe("Settles **#1 Write spec** and stops it repeating: it moves from *Inbox* to *Settled*. It's the series' only occurrence, so it's a plain task again.");
	await agent("delete", { rowId: "1" });
	expect((await preview("delete-task", { dialog: "delete" })).text).toContain("It's the only occurrence of its repeating series (*Yearly on December 10*): the series and its rule go with it.");
	expect(saved.length).toBe(writes);
	expect(await preview("settle-stop", { rowId: "3" })).toEqual({ unavailable: "It isn't repeating." });
});

test("previews of an occurrence made ahead of its time: Schedule for its time schedules it until then; deleting says its date comes round", async () => {
	const d = fixture();
	d.series = [{ id: 1, rule: { freq: "yearly", interval: 1, byMonth: [12], byMonthDay: [10] }, from: "schedule", due: true, lead: 7 * 1440, anchor: "2026-12-10", last: 2, next: "2028-12-10" }];
	d.nextSeriesId = 2;
	const task = (id: number) => d.tasks.find((t) => t.id === id)!;
	Object.assign(task(1), { due: "2026-12-10", series: { id: 1, n: 1, date: "2026-12-10" } });
	Object.assign(task(2), { state: "todo", accepted: true, due: "2027-12-10", series: { id: 1, n: 2, date: "2027-12-10" } });
	d.order.inbox = d.order.inbox.filter((x) => x !== 2);
	d.order.todo.unshift(2);
	const saved = await start(d);
	const scheduled = await preview("schedule-for-its-time", { rowId: "2" });
	expect(scheduled.text).toMatch(/^Schedules \*\*#2 Reply to Anna\*\* until \*.+\*: it moves from \*To do\* to \*Scheduled\*\./);
	expect(await preview("schedule-for-its-time", { rowId: "1" })).toEqual({ unavailable: "Its time has come already, or it can't be scheduled from here." });
	expect(await preview("schedule-for-its-time", { rowId: "3" })).toEqual({ unavailable: "It isn't repeating." });
	await agent("delete-early", { rowId: "2" });
	const del = await preview("delete-task", { dialog: "delete" });
	expect(del.text).toContain("It was made ahead of its time, so its date comes round again: a fresh occurrence 2, copied from **#1 Write spec**, appears *");
	expect(saved).toEqual([]);
});

test("each action's summary: a verb, the task as it is with what changes marked, each change, and what stays", async () => {
	const d = fixture();
	Object.assign(d.tasks.find((t) => t.id === 1)!, { due: "2026-11-20", desc: "Outline", labels: { 3: "High" } });
	d.tasks.find((t) => t.id === 2)!.relations.push({ type: "parent", task: 1 });
	await start(d);
	const sum = async (name: string, payload?: unknown, surface?: string, instance?: string) => (await preview(name, payload, surface, instance)).summary!;
	const groups = (s: Awaited<ReturnType<typeof sum>>) => s.subjects[0]!.details!.map((g) => `${g.title}: ${g.rows.map((r) => r.label ?? "-").join(", ")}`);
	const marked = (s: Awaited<ReturnType<typeof sum>>) => s.subjects[0]!.context!.filter((c) => c.will).map((c) => `${c.will} ${c.text}`);

	// A move: the Workflow change, the state chip marked, and the other tasks it brings up as its scope.
	const settle = await sum("settle", { rowId: "2" });
	expect(settle).toMatchObject({ verb: "Settle", icon: "circle-check", tone: "change", noun: "tasks", item: "task", scope: "#1 Write spec shows as new: All subtasks are settled." });
	expect(settle.subjects[0]).toMatchObject({ title: "Reply to Anna", ref: "#2" });
	expect(settle.changes).toEqual([{ field: "Workflow", kind: "set", from: "Inbox", to: "Settled", icon: "circle-check" }]);
	expect(marked(settle)).toEqual(["change Inbox"]);
	expect(groups(settle)).toEqual(["Task: Due, Created", "Relations: Parent"]);
	const accept = await sum("accept", { rowId: "1" });
	expect(accept).toMatchObject({ verb: "Accept into To do", icon: "circle-dot" });
	expect(accept.scope).toBeUndefined();
	expect(groups(accept)).toEqual(["Task: Due, Created", "Labels: -", "Relations: Children", "Description: -"]);

	// Scheduling: when it comes back, and where to.
	const snooze = await sum("snooze:tomorrow", { rowId: "1" });
	expect(snooze).toMatchObject({ verb: "Schedule", icon: "alarm-clock", scope: "It comes back to the Inbox then, or sooner when its due date arrives." });
	expect(snooze.changes.map((c) => c.field)).toEqual(["Workflow", "Comes back"]);

	// An update is an addition; nothing of the task is marked.
	const update = await sum("add-update", { rowId: "1", text: "Sent it" });
	expect(update).toMatchObject({ verb: "Add an update", tone: "add", changes: [{ field: "Update", kind: "add", to: "Sent it", long: true }] });
	expect(marked(update)).toEqual([]);

	// Deleting: no changes, the whole task as what goes, and what happens around it.
	await agent("delete", { rowId: "1" });
	await agent("field", { form: "delete", field: "subtasks", value: "keep" });
	const gone = await sum("delete-task", { dialog: "delete" });
	// Its subtask is the answer's to show, not a relation's or the scope's.
	expect(gone).toMatchObject({ verb: "Delete", icon: "trash-2", tone: "danger", changes: [], choices: [{ answer: "Keep it", items: [{ ref: "#2" }] }] });
	expect(gone.scope).toBeUndefined();
	expect(groups(gone)).toEqual(["Task: Workflow, Due, Created", "Labels: -", "Description: -"]);

	// Ending a watch removes it.
	const unwatch = await sum("unwatch", { rowId: "5" });
	expect(unwatch.changes).toEqual([
		{ field: "Workflow", kind: "set", from: "Watching", to: "To do", icon: "circle-dot" },
		{ field: "Watch", kind: "remove", to: "Waiting on Cobra team", icon: "eye" },
	]);
	expect(marked(unwatch)).toEqual(["change Watching", "remove Waiting on Cobra team"]);

	// The Edit dialog: named for what it changes; a removed label is a removal, in its color.
	await agent("edit", { rowId: "1" });
	await agent("field", { form: "task-draft", field: "labels", value: [] });
	const unlabel = await sum("save", { dialog: "task" });
	expect(unlabel).toMatchObject({ verb: "Remove a label", icon: "tag", tone: "remove", changes: [{ field: "Priority", kind: "remove", to: "High", color: expect.any(String) }] });
	expect(marked(unlabel)).toEqual(["remove High"]);
	expect(groups(unlabel)).toEqual(["Task: Workflow, Due, Created", "Relations: Children", "Description: -"]);
	await agent("field", { form: "task-draft", field: "desc", value: "Outline **first**" });
	await agent("field", { form: "task-draft", field: "due", value: "" });
	const edit = await sum("save", { dialog: "task" });
	expect(edit).toMatchObject({ verb: "Edit", icon: "pencil", tone: "change" });
	expect(edit.changes).toEqual([
		{ field: "Due", kind: "set", from: "Fri, Nov 20", to: "None", icon: "calendar" },
		{ field: "Priority", kind: "remove", to: "High", color: expect.any(String) },
		{ field: "Description", kind: "set", from: "Outline", to: "Outline **first**", long: true },
	]);
	expect(groups(edit)).toEqual(["Task: Workflow, Created", "Relations: Children"]);
	await agent("dialog-close");
	// Saving without a change says so.
	await agent("edit", { rowId: "1" });
	expect(await sum("save", { dialog: "task" })).toMatchObject({ verb: "Save unchanged", changes: [] });
	await agent("dialog-close");

	// Settings: a new label is a new item with its type and values.
	await agent("new-label", undefined, "screen:labels", SETTINGS_AGENT);
	await agent("field", { form: "label", field: "name", value: "Area" }, "screen:labels", SETTINGS_AGENT);
	const label = await sum("save-label", { dialog: "label" }, "screen:labels", SETTINGS_AGENT);
	expect(label).toMatchObject({ verb: "Add a label", tone: "add", item: "label", changes: [], subjects: [{ title: "Area", new: true }] });
});

test("an agent tightening a relation type is told what goes, and each task keeps its first relation", async () => {
	const d = fixture();
	const one = d.tasks.find((t) => t.id === 1)!;
	one.relations.push({ type: "supersedes", task: 2 }, { type: "supersedes", task: 3 });
	const saved = await start(d);
	await agent("edit-relation-type", { rowId: "rsupersedes" }, "screen:labels", SETTINGS_AGENT);
	await agent("field", { form: "relationType", field: "one", value: "one" }, "screen:labels", SETTINGS_AGENT);
	await agent("field", { form: "relationType", field: "called", value: "Replaced" }, "screen:labels", SETTINGS_AGENT);
	const said = await preview("save", { dialog: "relationType" }, "screen:labels", SETTINGS_AGENT);
	expect(said.text).toBe("Saves the relation type *Supersedes* (the other way: *Superseded by*) and removes 1 relation over its new limit.");
	expect(said.summary).toMatchObject({ verb: "Tighten a relation type", tone: "remove", changes: [{ field: "Called on this task", from: "—", to: "Replaced" }, { field: "How many", from: "Supersedes many · Superseded by many", to: "Supersedes one · Superseded by many" }] });
	await agent("save", { dialog: "relationType" }, "screen:labels", SETTINGS_AGENT);
	expect(saved.at(-1)!.tasks.find((t) => t.id === 1)!.relations).toEqual([{ type: "supersedes", task: 2 }]);
	expect(saved.at(-1)!.relationTypes.find((t) => t.id === "supersedes")).toMatchObject({ called: "Replaced", one: true });
});

test("adding subtasks names the task they go under and nests the new ones, as the approval shows them", async () => {
	const d = fixture();
	d.tasks.find((t) => t.id === 1)!.labels[3] = "High";
	const saved = await start(d);
	const p = await preview("add-subtasks", { rowId: "1", text: "- Outline\n  - Goals\n- Draft" });
	expect(p.text).toBe("Adds 3 subtasks under **#1 Write spec**, in the Inbox, with its labels (Priority: High):\n\n- Outline\n  - Goals\n- Draft");
	expect(p.summary).toMatchObject({ verb: "Add 3 subtasks", tone: "add", subjects: [{ title: "Write spec" }], choices: [{ question: "Under it", answer: "3 new subtasks", items: [{ title: "Outline" }, { title: "Goals", depth: 1 }, { title: "Draft" }] }] });
	expect(await preview("add-subtasks", { rowId: "1", text: " \n " })).toEqual({ unavailable: "Write a subtask's name." });
	expect(await preview("add-subtasks", { rowId: "1" })).toEqual({ unavailable: "There are no subtask names." });
	expect(saved).toEqual([]);
});
