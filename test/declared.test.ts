// The declaration (src/declared.ts) against the model it describes: a task's facts call for
// exactly the moves the state machine allows, and what OnTrack declares is what ToolBelt's map
// for agents is computed from.
import { expect, test } from "bun:test";
import { declarationProblem } from "@toolbelt/sdk";
import { MOVES, targetOf, taskFacts, ui } from "../src/declared";
import { STATES, TRANSITIONS } from "../src/lifecycle";
import type { Task } from "../src/model";
import { taskActions } from "../src/ui";

const task = (state: Task["state"], accepted: boolean): Task => ({ state, ...(accepted && { accepted: true }) }) as Task;

test("the declaration holds together, with a surface for each screen of the manifest", async () => {
	const manifest = await Bun.file(new URL("../toolbelt.json", import.meta.url)).json();
	expect(declarationProblem({ views: {}, ...ui.declarations }, manifest.screens.map((s: { id: string }) => s.id))).toBeNull();
	expect(manifest.capabilities.required).toContain("agent.declared-map");
	expect(ui.declarations.purpose!.length).toBeLessThanOrEqual(200);
	for (const s of Object.values(ui.declarations.surfaces!)) expect(s.purpose.length).toBeLessThanOrEqual(200);
});

test("a task's facts call for exactly the moves the state machine allows from its state", () => {
	for (const state of STATES)
		for (const accepted of [false, true]) {
			for (const stalling of [false, true]) {
				const t = task(state, accepted);
				const moves = ui.offers("tasks", taskFacts(t, stalling)).filter((id) => id in MOVES);
				const reached = [...new Set(moves.map((id) => targetOf(id, t)))].sort();
				const allowed = TRANSITIONS[state].filter((to) => to !== "stalled" || stalling).sort();
				expect({ state, accepted, stalling, reached }).toEqual({ state, accepted, stalling, reached: [...allowed] });
				// One action per state it can reach: an agent never has two ways to make the same move.
				expect(moves.length).toBe(allowed.length);
			}
		}
});

test("Accept and Back to Inbox are offered by the same rows as when accepted followed the state", () => {
	// How the accepted fact was worked out before it became the task's own flag: never in the
	// Inbox, always once taken on, the flag itself only in Scheduled and Settled. Each action then
	// had one rule over that fact; now each says its two cases as a list of rules over the flag.
	const followed = (t: Task) => (t.state === "inbox" ? false : t.state === "snoozed" || t.state === "settled" ? !!t.accepted : true);
	const before = (t: Task) => ({
		accept: !t.archived && ["inbox", "snoozed", "settled"].includes(t.state) && !followed(t),
		inbox: !t.archived && ["todo", "working", "stalled", "snoozed", "settled"].includes(t.state) && followed(t),
	});
	let rows = 0;
	for (const state of STATES)
		for (const accepted of [false, true])
			for (const archived of [false, true]) {
				const t = { ...task(state, accepted), ...(archived && { archived: true }) } as Task;
				const facts = taskFacts(t, true);
				expect(!!facts.accepted).toBe(accepted);
				const offers = ui.offers("tasks", facts);
				expect({ state, accepted, archived, accept: offers.includes("accept"), inbox: offers.includes("inbox") }).toEqual({ state, accepted, archived, ...before(t) });
				rows++;
			}
	expect(rows).toBe(STATES.length * 4);
});

test("an archived task offers only what an archived task can do", () => {
	const facts = taskFacts({ ...task("working", true), archived: true } as Task, true);
	expect(ui.offers("tasks", facts)).toEqual(["edit", "write-update", "unarchive", "delete"]);
	expect(ui.offers("tasks", taskFacts({ ...task("todo", true), unread: true } as Task, true, { freesDate: true, settleStop: true }, { canIndent: true }))).toEqual(
		["work", "settle", "settle-stop", "snooze", "watch", "inbox", "edit", "write-update", "relate", "mark-read", "indent", "up", "down", "archive", "delete-early"],
	);
});

/**
 * What a swipe reveals on a row with these facts, as ToolBelt picks it (`ui.row-swipe`): the
 * table's actions the row offers, in the table's order, with that `swipe`; the first runs on a
 * full swipe. Labels, so the test reads as the phone does.
 */
const swipes = (facts: ReturnType<typeof taskFacts>) => {
	const offers = ui.offers("tasks", facts);
	const row = taskActions(0).filter((a) => offers.includes(a.id));
	const side = (s: "leading" | "trailing") => row.filter((a) => a.swipe === s).map((a) => a.label);
	return { right: side("leading"), left: side("trailing") };
};

test("a swipe right reveals a row's main move, a swipe left Settle, Schedule… and Watch…", () => {
	const of = (state: Task["state"], accepted = true, archived = false) => swipes(taskFacts({ ...task(state, accepted), ...(archived && { archived: true }) } as Task, true));
	const putOff = ["Settle", "Schedule…", "Watch…"];
	expect(of("inbox", false)).toEqual({ right: ["Start working on it", "Accept"], left: putOff });
	expect(of("todo")).toEqual({ right: ["Start working on it"], left: putOff });
	expect(of("working")).toEqual({ right: ["Done for now"], left: putOff });
	expect(of("stalled")).toEqual({ right: ["Back to To do", "Write the next step"], left: putOff });
	expect(of("snoozed")).toEqual({ right: ["Bring back now"], left: putOff });
	expect(of("snoozed", false)).toEqual({ right: ["Accept", "Bring back now"], left: putOff });
	expect(of("watching")).toEqual({ right: ["Stop watching"], left: ["Settle", "Watch…"] });
	expect(of("settled")).toEqual({ right: ["Reopen"], left: ["Watch…"] });
	expect(of("settled", false)).toEqual({ right: ["Accept", "Reopen"], left: ["Watch…"] });
	expect(of("todo", true, true)).toEqual({ right: ["Unarchive"], left: [] });
});

test("every row reveals at most three a side, its main move first, and never Delete", () => {
	for (const state of STATES)
		for (const accepted of [false, true])
			for (const archived of [false, true])
				for (const stalling of [false, true])
					for (const more of [false, true]) {
						const t = { ...task(state, accepted), ...(archived && { archived: true }) } as Task;
						const facts = taskFacts(t, stalling, { settleStop: more, scheduleForItsTime: more, freesDate: more }, { canIndent: more, canOutdent: more });
						const { right, left } = swipes(facts);
						expect(right.length).toBeLessThanOrEqual(3);
						expect(left.length).toBeLessThanOrEqual(3);
						// The full swipe right is the row's main move: the first workflow move it offers, as its dock shows it.
						const main = taskActions(0).find((a) => a.group === "flow" && a.inline && ui.offers("tasks", facts).includes(a.id));
						expect(right[0]).toBe(archived ? "Unarchive" : main!.label);
						if (!archived) expect(left[0]).toBe(state === "settled" ? "Watch…" : "Settle");
					}
	// Swiping is a shortcut to what is safe in one gesture: nothing destructive, nothing that asks first.
	for (const a of taskActions(0).filter((a) => a.swipe)) {
		expect(a.tone).toBeUndefined();
		expect(a.confirm).toBeUndefined();
	}
	for (const id of ["delete", "delete-early"]) expect(taskActions(0).find((a) => a.id === id)!.swipe).toBeUndefined();
});

test("agents get one way to make each change", () => {
	const { actions, dialogs, forms } = ui.declarations;
	// The Edit, Relate and Updates dialogs are the person's; their openers too.
	for (const id of ["edit", "write-update", "relate", "resume", "edit-update", "new-related", "add-related"]) expect(actions[id]!.agent).toBe(false);
	for (const id of ["task-edit", "relate", "updates"]) expect(dialogs![id]!.agent).toBe(false);
	// The label editor is agents' too. Its Save asks only when tasks would lose a value, and one id
	// asks always or never, so the asking Save is an action of its own and the dialog's facts choose.
	expect(actions["new-label"]).toMatchObject({ opens: "label", on: ["page:labels"] });
	expect(actions["edit-label"]).toMatchObject({ opens: "label", on: ["rows:labels"] });
	expect(dialogs!.label).toMatchObject({ submit: ["save-label", "save-label-losing"], forms: ["label", "label-values", "label-color", "label-copy"] });
	expect(actions["save-label"]).toMatchObject({ when: { loses: [false] } });
	expect(actions["save-label"]!.confirm).toBeUndefined();
	expect(actions["save-label-losing"]).toMatchObject({ when: { loses: [true] }, confirm: true });
	// What they use instead.
	expect(actions["new-task"]).toMatchObject({ opens: "task", on: ["toolbar:tasks"] });
	expect(actions["add-update"]).toMatchObject({ text: true, on: ["details:tasks"] });
	expect(forms["task-related"]!.fields!.related).toMatchObject({ keys: { vocabulary: "relations" }, values: { rows: "tasks" } });
	expect(actions.snooze).toMatchObject({ opens: "snooze", alternates: ["snooze:3h", "snooze:evening", "snooze:tomorrow", "snooze:monday"] });
});

test("a drawer's actions follow what the task's drawer holds", () => {
	const { actions } = ui.declarations;
	const ruled = Object.entries(actions).filter(([, a]) => a.on?.includes("details:tasks") && a.when).map(([id, a]) => [id, Object.keys(a.when!)]);
	expect(ruled).toEqual([
		["open-task", ["linked"]],
		["series-make-next", ["nextPlanned"]],
		["series-all", ["seriesCut"]],
		["series-fewer", ["seriesWhole"]],
	]);
	// A task with nothing in its drawer has none of them true.
	const facts = taskFacts(task("todo", true), false);
	for (const [, keys] of ruled) for (const k of keys as string[]) expect(facts[k] ?? false).toBe(false);
});

test("Delete's questions have no default: required, so an agent takes the answer from the person's words or asks", () => {
	const { forms } = ui.declarations;
	expect(forms.delete!.fields!.subtasks).toMatchObject({ required: true });
	expect(forms["delete-series"]!.fields!.then).toMatchObject({ required: true });
	expect(forms.delete!.fields!.subtasks!.describe).toContain("if their words don't say, ask them");
});
