import { expect, test } from "bun:test";
import { addTask, seed, type Task } from "../src/model";
import { archive, transition } from "../src/lifecycle";
import { dueDistance, tasksScreen } from "../src/ui";

const HOUR = 3_600_000;
// Monday, Dec 7 2026, 2:00 PM.
const NOW = new Date(2026, 11, 7, 14, 0).getTime();

const rowsAt = (data: ReturnType<typeof seed>, now: number) => {
	const table = (tasksScreen(data, { search: "", filters: { "workflow-state": [] }, arrange: null }, now) as any).children[0];
	const flat = (rows: any[]): any[] => rows.flatMap((r) => [r, ...flat(r.children ?? [])]);
	return new Map(flat(table.rows).map((r) => [r.id, r]));
};

const open = (due: string) => ({ due, state: "todo", archived: false }) as Task;
const done = (due: string) => ({ due, state: "settled", archived: false }) as Task;

test("the Due cell's first line says how far off it is, in the largest unit that reads well", () => {
	expect(dueDistance(open("2026-12-07"), NOW)).toBe("Today");
	expect(dueDistance(open("2026-12-08"), NOW)).toBe("Tomorrow");
	expect(dueDistance(open("2026-12-10"), NOW)).toBe("In 3 days");
	expect(dueDistance(open("2026-12-20"), NOW)).toBe("In 13 days");
	expect(dueDistance(open("2026-12-21"), NOW)).toBe("In 2 weeks");
	expect(dueDistance(open("2027-03-07"), NOW)).toBe("In 3 months");
	expect(dueDistance(open("2027-03-06"), NOW)).toBe("In 2 months");
	expect(dueDistance(open("2027-02-01"), NOW)).toBe("In 8 weeks");
	expect(dueDistance(open("2027-12-10"), NOW)).toBe("In 1 year");
	expect(dueDistance(open("2027-12-06"), NOW)).toBe("In 11 months");
	// A set time today counts hours.
	expect(dueDistance(open("2026-12-07T19:30"), NOW)).toBe("In 5 hours");
	expect(dueDistance(open("2026-12-07T14:40"), NOW)).toBe("Within the hour");
	expect(dueDistance(open("2026-12-08T09:00"), NOW)).toBe("Tomorrow");
	// Past it: overdue while open, ago once done with.
	expect(dueDistance(open("2026-12-07T11:00"), NOW)).toBe("3 hours overdue");
	expect(dueDistance(open("2026-12-07T13:30"), NOW)).toBe("Just overdue");
	expect(dueDistance(open("2026-12-06"), NOW)).toBe("1 day overdue");
	expect(dueDistance(open("2026-11-20"), NOW)).toBe("2 weeks overdue");
	expect(dueDistance(done("2026-12-07T11:00"), NOW)).toBe("Earlier today");
	expect(dueDistance(done("2026-12-06"), NOW)).toBe("Yesterday");
	expect(dueDistance(done("2026-11-30"), NOW)).toBe("7 days ago");
});

test("every due date shows its day first, how far off under it, so a phone can fold it into the row", () => {
	const data = seed();
	addTask(data, { name: "Dayton Property Tax", due: "2026-12-10", desc: "", labels: {} }, NOW);
	addTask(data, { name: "Call", due: "2027-01-15 17:00", desc: "", labels: {} }, NOW);
	addTask(data, { name: "No date", due: "", desc: "", labels: {} }, NOW);
	addTask(data, { name: "Today", due: "2026-12-07T19:30", desc: "", labels: {} }, NOW);
	addTask(data, { name: "Tomorrow", due: "2026-12-08", desc: "", labels: {} }, NOW);
	addTask(data, { name: "Late", due: "2026-12-04", desc: "", labels: {} }, NOW);
	const rows = rowsAt(data, NOW);
	// The date is a typed value ToolBelt writes by the person's preferences: this year's without its year.
	expect(rows.get("1").cells.due).toMatchObject({ text: { typed: "date", date: "2026-12-10", style: "day" }, sub: "In 3 days" });
	expect(rows.get("2").cells.due).toMatchObject({ text: { typed: "date", date: "2027-01-15T17:00", style: "medium" }, sub: "In 5 weeks" });
	expect(rows.get("3").cells.due).toBeNull();
	// Today and Tomorrow by name, with the time; under them, the hours left or the date.
	expect(rows.get("4").cells.due).toMatchObject({ text: "Today, 7:30 PM", sub: "In 5 hours" });
	expect(rows.get("5").cells.due).toMatchObject({ text: "Tomorrow", sub: { typed: "date", date: "2026-12-08", style: "weekday" } });
	// Days late: the date says overdue itself, for the phone's folded line ("Due Dec 4 · overdue", red: the fold keeps the tone), and how long ago under it.
	expect(rows.get("6").cells.due).toMatchObject({ text: { typed: "text", parts: [{ typed: "date", date: "2026-12-04", style: "day" }, " · overdue"] }, sub: "3 days ago", tone: "danger", icon: "alarm-clock" });
});

test("overdue stays in words where the column folds: yesterday and today by name, older dates with \"overdue\"", () => {
	const data = seed();
	addTask(data, { name: "Yesterday", due: "2026-12-06T17:00", desc: "", labels: {} }, NOW - 7 * 86_400_000);
	addTask(data, { name: "This morning", due: "2026-12-07T08:00", desc: "", labels: {} }, NOW - 7 * 86_400_000);
	addTask(data, { name: "Last year", due: "2025-11-20T09:00", desc: "", labels: {} }, NOW - 400 * 86_400_000);
	const rows = rowsAt(data, NOW);
	expect(rows.get("1").cells.due).toMatchObject({ text: expect.stringMatching(/^Yesterday, /), sub: "21 hours overdue", tone: "danger" });
	expect(rows.get("2").cells.due).toMatchObject({ text: expect.stringMatching(/^Today, /), sub: expect.stringMatching(/hours? overdue$/), tone: "danger" });
	expect(rows.get("3").cells.due).toMatchObject({ text: { typed: "text", parts: [{ typed: "date", date: "2025-11-20", style: "medium" }, " · overdue"] }, sub: "1 year ago" });
});

test("the Due column folds into the row's second line when a phone hides it", () => {
	const table = (tasksScreen(seed(), { search: "", filters: { "workflow-state": [] }, arrange: null }, NOW) as any).children[0];
	expect(table.columns.find((c: any) => c.key === "due")).toMatchObject({ title: "Due", fold: true });
});

test("the title and the Due cell always share one color, whatever the state, until the task is settled", () => {
	const data = seed();
	for (const name of ["Soon", "Late", "Later", "Settled", "Archived"]) addTask(data, { name, due: "", desc: "", labels: {} }, NOW - 30 * 24 * HOUR);
	data.tasks[0]!.due = "2026-12-10";
	data.tasks[1]!.due = "2026-12-05";
	data.tasks[2]!.due = "2027-03-01";
	data.tasks[3]!.due = "2026-12-09";
	data.tasks[4]!.due = "2026-12-05";
	const tones = () => {
		const rows = rowsAt(data, NOW);
		return Object.fromEntries([...rows].map(([id, r]) => [id, [r.cells.name.tone, r.cells.due.tone]]));
	};
	const before = tones();
	expect(before["1"]).toEqual(["warning", "warning"]);
	expect(before["2"]).toEqual(["danger", "danger"]);
	expect(before["3"]).toEqual([undefined, undefined]);
	// Moved around, the colors stay.
	for (const to of ["working", "todo", "inbox", "working"] as const) {
		transition(data, 1, to, {}, NOW);
		transition(data, 2, to, {}, NOW);
		expect(tones()["1"]).toEqual(["warning", "warning"]);
		expect(tones()["2"]).toEqual(["danger", "danger"]);
	}
	transition(data, 4, "working", {}, NOW);
	expect(tones()["4"]).toEqual(["warning", "warning"]);
	transition(data, 4, "settled", {}, NOW);
	expect(tones()["4"]).toEqual([undefined, undefined]);
	archive(data, 5, NOW);
	expect(tones()["5"]).toEqual(["muted", "muted"]);
});
