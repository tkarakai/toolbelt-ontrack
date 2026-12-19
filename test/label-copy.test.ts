import { describe, expect, test } from "bun:test";
import * as life from "../src/lifecycle";
import * as m from "../src/model";
import { labelDraft, labelInput, subtasksDialog } from "../src/ui";

// Tue Dec 1 2026, noon.
const NOW = new Date(2026, 11, 1, 12, 0).getTime();
const DAY = 86_400_000;

/** The seed's labels plus Completion (copies into neither) and Size (not into subtasks). */
function setup() {
	const d = m.seed();
	const completion = m.addLabel(d, { name: "Completion", type: "string", color: "green", values: [{ text: "Done" }, { text: "Half" }], freeform: false, copySubtasks: false, copySeries: false });
	const size = m.addLabel(d, { name: "Size", type: "string", color: "teal", values: [{ text: "S" }, { text: "L" }], freeform: false, copySubtasks: false });
	return { d, completion: String(completion.id), size: String(size.id) };
}

describe("which new tasks a label copies into", () => {
	test("a label stores only what it doesn't copy into; the editor reads it back and turns it on again", () => {
		const { d, completion, size } = setup();
		expect(m.findLabel(d, Number(completion)).noCopy).toEqual(["subtasks", "series"]);
		expect(m.findLabel(d, Number(size)).noCopy).toEqual(["subtasks"]);
		// The seed's labels copy into both and store nothing.
		expect(d.labels[0]!.noCopy).toBeUndefined();
		const draft = labelDraft(m.findLabel(d, Number(size)));
		expect([draft.copySubtasks, draft.copySeries]).toEqual([false, true]);
		expect([labelDraft().copySubtasks, labelDraft().copySeries]).toEqual([true, true]);
		m.updateLabel(d, Number(size), labelInput({ ...draft, copySubtasks: true }), NOW);
		expect(m.findLabel(d, Number(size)).noCopy).toBeUndefined();
	});

	test("subtasks added under a task get its labels that copy into subtasks", () => {
		const { d, completion, size } = setup();
		const parent = m.addTask(d, { name: "Offsite", due: "", desc: "", labels: { 3: "High", [completion]: "Half", [size]: "L" } }, NOW);
		const [venue] = m.addSubtasks(d, parent.id, [{ name: "Venue", depth: 0 }], NOW);
		expect(venue!.labels).toEqual({ 3: "High" });
		// The dialog for a pasted list names the labels it leaves off.
		const text = JSON.stringify(subtasksDialog(d, { kind: "subtasks", id: parent.id, lines: [{ name: "Venue", depth: 0 }], out: [] } as never, NOW));
		expect(text).toContain("Each starts in the Inbox with #1's labels, except Completion and Size.");
	});

	test("a series' next occurrence and its subtasks' copies keep the labels that copy into a series", () => {
		const { d, completion, size } = setup();
		const list = m.addTask(d, { name: "Groceries", due: "", desc: "", labels: { 3: "High", [completion]: "Done", [size]: "L" } }, NOW).id;
		const milk = m.addTask(d, { name: "Milk", due: "", desc: "", labels: { [completion]: "Done", [size]: "S" } }, NOW).id;
		m.relate(d, milk, "parent", list, false, NOW);
		life.transition(d, list, "todo", {}, NOW);
		life.setTaskRepeat(d, list, { from: "immediate", subtasks: "copy" }, NOW);
		life.transition(d, list, "settled", {}, NOW + DAY);
		const [next] = life.extendSeries(d, NOW + DAY);
		expect(m.findTask(d, next!).labels).toEqual({ 3: "High", [size]: "L" });
		// The subtask's copy keeps its own Size: Size doesn't copy into subtasks, but this is a copy of Milk.
		const copy = d.tasks.find((t) => m.parentOf(d, t.id) === next)!;
		expect(copy.labels).toEqual({ [size]: "S" });
	});

	test("the next occurrence, made without the labels that don't copy, still counts as untouched: reopening takes it away", () => {
		const { d, completion } = setup();
		const list = m.addTask(d, { name: "Groceries", due: "", desc: "", labels: { [completion]: "Done" } }, NOW).id;
		life.transition(d, list, "todo", {}, NOW);
		life.setTaskRepeat(d, list, { from: "immediate" }, NOW);
		life.transition(d, list, "settled", {}, NOW);
		const [next] = life.extendSeries(d, NOW);
		expect(m.findTask(d, next!).labels).toEqual({});
		life.transition(d, list, "todo", {}, NOW + 1000);
		expect(d.tasks.some((t) => t.id === next)).toBe(false);
	});

	test("a damaged list of what it doesn't copy into is repaired on load", () => {
		const { d, completion, size } = setup();
		const raw = JSON.parse(JSON.stringify(d));
		raw.labels.find((l: m.Label) => String(l.id) === completion).noCopy = ["series", "nonsense", "series"];
		raw.labels.find((l: m.Label) => String(l.id) === size).noCopy = "subtasks";
		raw.labels[0].noCopy = [];
		const read = m.parseData(raw);
		expect(m.findLabel(read, Number(completion)).noCopy).toEqual(["series"]);
		expect(m.findLabel(read, Number(size)).noCopy).toBeUndefined();
		expect(read.labels[0]!.noCopy).toBeUndefined();
	});
});
