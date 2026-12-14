// The declaration (src/declared.ts) against the model it describes: a task's facts call for
// exactly the moves the state machine allows, and what OnTrack declares is what ToolBelt's map
// for agents is computed from.
import { expect, test } from "bun:test";
import { declarationProblem } from "@toolbelt/sdk";
import { MOVES, targetOf, taskFacts, ui } from "../src/declared";
import { STATES, TRANSITIONS } from "../src/lifecycle";
import type { Task } from "../src/model";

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
			// The state decides accepted where it can: never in the Inbox, always once taken on.
			if ((state === "inbox" && accepted) || (["todo", "working", "stalled", "watching"].includes(state) && !accepted)) continue;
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

test("an archived task offers only what an archived task can do", () => {
	const facts = taskFacts({ ...task("working", true), archived: true } as Task, true);
	expect(ui.offers("tasks", facts)).toEqual(["edit", "write-update", "unarchive", "delete"]);
	expect(ui.offers("tasks", taskFacts({ ...task("todo", true), unread: true } as Task, true, { freesDate: true, settleStop: true }, { canIndent: true }))).toEqual(
		["work", "settle", "settle-stop", "snooze", "watch", "inbox", "edit", "write-update", "relate", "mark-read", "indent", "up", "down", "archive", "delete-early"],
	);
});

test("agents get one way to make each change", () => {
	const { actions, dialogs, forms } = ui.declarations;
	// The Edit, Relate, Updates and label dialogs are the person's; their openers too.
	for (const id of ["edit", "write-update", "relate", "resume", "edit-update", "new-related", "add-related", "new-label", "edit-label"]) expect(actions[id]!.agent).toBe(false);
	for (const id of ["task-edit", "relate", "updates", "label"]) expect(dialogs![id]!.agent).toBe(false);
	// What they use instead.
	expect(actions["new-task"]).toMatchObject({ opens: "task", on: ["toolbar:tasks"] });
	expect(actions["add-update"]).toMatchObject({ text: true, on: ["details:tasks"] });
	expect(forms["task-related"]!.fields!.related).toMatchObject({ keys: { vocabulary: "relations" }, values: { rows: "tasks" } });
	expect(actions.snooze).toMatchObject({ opens: "snooze", alternates: ["snooze:3h", "snooze:evening", "snooze:tomorrow", "snooze:monday"] });
});
