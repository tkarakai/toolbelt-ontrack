import { describe, expect, test } from "bun:test";
import * as life from "../src/lifecycle";
import type { Recurrence } from "@toolbelt/sdk";
import * as m from "../src/model";

// Tue Dec 1 2026, noon.
const NOW = new Date(2026, 11, 1, 12, 0).getTime();
const DAY = 86_400_000;
const at = (y: number, mo: number, d: number, h = 9) => new Date(y, mo - 1, d, h, 0).getTime();
const YEARLY_DEC_10: Recurrence = { freq: "yearly", interval: 1, byMonth: [12], byMonthDay: [10] };
const WEEKLY: Recurrence = { freq: "weekly", interval: 1 };

function setup(names = ["Pay property taxes"]) {
	const d = m.seed();
	const ids = names.map((name) => m.addTask(d, { name, due: "", desc: "", labels: {} }, NOW).id);
	return { d, ids, task: (id: number) => m.findTask(d, id) };
}
const due = (d: m.Data, id: number, value: string) => {
	const t = m.findTask(d, id);
	m.updateTask(d, id, { name: t.name, due: value, desc: t.desc, labels: t.labels }, NOW);
};
/** A series' occurrences as [number, state, due, date]. */
const occurrences = (d: m.Data, id: number) => life.occurrencesOf(d, id).map((t) => [t.series!.n, t.state, t.due, t.series!.date]);
const seriesOf = (d: m.Data, id: number) => life.seriesOf(d, m.findTask(d, id))!;

describe("setting a rule", () => {
	test("the task becomes occurrence 1 right where it is; nothing else is made until a date comes", () => {
		const { d, ids, task } = setup();
		const [a] = ids as [number];
		due(d, a, "2026-12-10");
		life.transition(d, a, "snoozed", { until: at(2026, 12, 3), accept: true }, NOW);
		life.setTaskRepeat(d, a, { rule: { ...YEARLY_DEC_10 } }, NOW);
		// Scheduled a week before it's due: occurrences appear as early.
		expect(seriesOf(d, a)).toEqual({ id: 1, rule: YEARLY_DEC_10, from: "schedule", due: true, lead: 7 * 1440, anchor: "2026-12-10", last: 1, next: "2027-12-10" });
		expect(task(a)).toMatchObject({ state: "snoozed", series: { id: 1, n: 1, date: "2026-12-10" } });
		expect(d.tasks).toHaveLength(1);
		expect(life.extendSeries(d, NOW)).toEqual([]);
		// Dec 3 it appears; settling it makes nothing: next year's comes on Dec 3, 2027.
		life.tick(d, at(2026, 12, 3));
		life.transition(d, a, "settled", {}, at(2026, 12, 5));
		expect(life.extendSeries(d, at(2026, 12, 5))).toEqual([]);
		expect(life.nextWake(d, at(2026, 12, 5))).toBe(at(2027, 12, 3));
		life.tick(d, at(2027, 12, 3));
		const b = life.newestOf(d, 1);
		expect(b).toMatchObject({ name: "Pay property taxes", state: "todo", accepted: true, unread: true, unreadReason: "Repeats · occurrence 2 · due in 7 days", due: "2027-12-10", series: { id: 1, n: 2, date: "2027-12-10" } });
		expect(b.relations).toEqual([]);
		expect(seriesOf(d, a).next).toBe("2028-12-10");
	});

	test("without a due date: today is occurrence 1 and the task stays put; occurrences have no due date", () => {
		const { d, ids, task } = setup(["Water the plants"]);
		const [a] = ids as [number];
		// Every Monday, set on a Tuesday.
		life.setTaskRepeat(d, a, { rule: { freq: "weekly", interval: 1, byDay: [{ day: "mo" }] } }, NOW);
		expect(task(a)).toMatchObject({ state: "inbox", series: { n: 1, date: "2026-12-01" } });
		expect(seriesOf(d, a)).toMatchObject({ due: false, lead: 0, next: "2026-12-07" });
		life.tick(d, at(2026, 12, 7));
		expect(occurrences(d, 1)).toEqual([
			[1, "inbox", undefined, "2026-12-01"],
			[2, "todo", undefined, "2026-12-07"],
		]);
	});

	test("an overdue task's rule makes no occurrences for days already past", () => {
		const { d, ids } = setup(["Weekly report"]);
		const [a] = ids as [number];
		due(d, a, "2026-11-01");
		life.setTaskRepeat(d, a, { rule: WEEKLY }, NOW);
		expect(seriesOf(d, a).next).toBe("2026-12-06");
		expect(life.extendSeries(d, NOW)).toEqual([]);
	});

	test("a rule can't end before the task's own date", () => {
		const { d, ids } = setup();
		const [a] = ids as [number];
		due(d, a, "2026-12-10");
		expect(() => life.setTaskRepeat(d, a, { rule: { ...WEEKLY, until: "2026-12-09" } }, NOW)).toThrow("end before this task's date");
		expect(() => life.setTaskRepeat(d, a, { lead: 60 }, NOW)).toThrow("Choose how it repeats first.");
		expect(() => life.setTaskRepeat(d, a, { rule: { freq: "daily", interval: 0 } as never }, NOW)).toThrow(m.InvalidInput);
	});

	test("repeats never nest: not under a repeating task, nor above one", () => {
		const { d, ids } = setup(["Monthly close", "Reconcile", "Weekly sync"]);
		const [close, reconcile, sync] = ids as [number, number, number];
		m.setParent(d, reconcile, close, NOW);
		life.setTaskRepeat(d, close, { rule: WEEKLY }, NOW);
		expect(() => life.setTaskRepeat(d, reconcile, { rule: WEEKLY }, NOW)).toThrow(`#${close} repeats already`);
		life.setTaskRepeat(d, sync, { rule: WEEKLY }, NOW);
		expect(() => m.setParent(d, sync, reconcile, NOW)).toThrow("both repeat");
		expect(() => m.relate(d, close, "parent", sync, true, NOW)).toThrow("both repeat");
	});

	test("a series of one follows its task's due date; once there are more, a due date moves only its own", () => {
		const { d, ids, task } = setup(["Rent"]);
		const [a] = ids as [number];
		life.setTaskRepeat(d, a, { rule: { freq: "monthly", interval: 1 } }, NOW);
		expect(seriesOf(d, a)).toMatchObject({ due: false, anchor: "2026-12-01", next: "2027-01-01" });
		due(d, a, "2026-12-03");
		life.followDue(d, a, NOW);
		expect(seriesOf(d, a)).toMatchObject({ due: true, anchor: "2026-12-03", next: "2027-01-03" });
		expect(task(a).series!.date).toBe("2026-12-03");
		life.tick(d, at(2027, 1, 3));
		const b = life.newestOf(d, 1).id;
		due(d, a, "2026-12-20");
		life.followDue(d, a, NOW);
		due(d, b, "2026-12-15");
		life.followDue(d, b, NOW);
		// Out of order by due date, in order by number and date.
		expect(occurrences(d, 1)).toEqual([
			[1, "inbox", "2026-12-20", "2026-12-03"],
			[2, "todo", "2026-12-15", "2027-01-03"],
		]);
		expect(seriesOf(d, a)).toMatchObject({ anchor: "2026-12-03", next: "2027-02-03" });
	});
});

describe("time passing", () => {
	test("nothing is skipped: after time away every occurrence that came is in To do, unread", () => {
		const { d, ids } = setup(["Weekly report"]);
		const [a] = ids as [number];
		due(d, a, "2026-12-04T17:00");
		life.setTaskRepeat(d, a, { rule: WEEKLY }, NOW);
		// Due Fridays at 5 PM, appearing on their date: a month away, then back on Jan 4.
		life.tick(d, at(2027, 1, 4));
		expect(occurrences(d, 1)).toEqual([
			[1, "inbox", "2026-12-04T17:00", "2026-12-04T17:00"],
			[2, "todo", "2026-12-11T17:00", "2026-12-11T17:00"],
			[3, "todo", "2026-12-18T17:00", "2026-12-18T17:00"],
			[4, "todo", "2026-12-25T17:00", "2026-12-25T17:00"],
			[5, "todo", "2027-01-01T17:00", "2027-01-01T17:00"],
		]);
		expect(life.occurrencesOf(d, 1)[2]).toMatchObject({ unread: true, unreadReason: "Repeats · occurrence 3 · overdue" });
		expect(seriesOf(d, a).next).toBe("2027-01-08T17:00");
		expect(life.nextWake(d, at(2027, 1, 4))).toBe(at(2027, 1, 8, 17));
	});

	test("occurrences copy the newest one: its name, description, labels, parent and fresh subtasks", () => {
		const { d, ids, task } = setup(["Monthly close", "Reconcile", "Send invoices", "Finance"]);
		const [close, reconcile, invoices, finance] = ids as [number, number, number, number];
		due(d, close, "2026-12-31");
		due(d, invoices, "2026-12-28");
		m.setParent(d, reconcile, close, NOW);
		m.setParent(d, invoices, close, NOW);
		m.setParent(d, close, finance, NOW);
		life.transition(d, reconcile, "settled", {}, NOW);
		life.setTaskRepeat(d, close, { rule: { freq: "monthly", interval: 1, byMonthDay: [-1] } }, NOW);
		m.updateTask(d, close, { name: "Close the month", due: "2026-12-31", desc: "Checklist", labels: { 3: "High" } }, NOW);
		life.tick(d, at(2027, 1, 31));
		const next = life.newestOf(d, 1);
		expect(next).toMatchObject({ name: "Close the month", desc: "Checklist", labels: { 3: "High" }, due: "2027-01-31", state: "todo" });
		expect(m.parentOf(d, next.id)).toBe(finance);
		const kids = d.tasks.filter((t) => m.parentOf(d, t.id) === next.id);
		expect(kids.map((k) => [k.name, k.due, k.state, k.series])).toEqual([
			["Reconcile", undefined, "todo", undefined],
			["Send invoices", "2027-01-28", "todo", undefined],
		]);
		void task;
	});

	test("a series that starts each occurrence empty copies no subtasks; switching back copies them again", () => {
		const { d, ids } = setup(["Groceries", "Milk", "Bread"]);
		const [list, milk, bread] = ids as [number, number, number];
		due(d, list, "2026-12-05");
		m.setParent(d, milk, list, NOW);
		m.setParent(d, bread, list, NOW);
		life.setTaskRepeat(d, list, { rule: { ...WEEKLY }, subtasks: "none" }, NOW);
		expect(seriesOf(d, list).subtasks).toBe("none");
		life.tick(d, at(2026, 12, 12));
		const second = life.newestOf(d, 1);
		expect(second.series!.n).toBe(2);
		expect(d.tasks.filter((t) => m.parentOf(d, t.id) === second.id)).toEqual([]);
		// This week's own items, then copying again: the next one copies those.
		const eggs = m.addTask(d, { name: "Eggs", due: "", desc: "", labels: {} }, NOW).id;
		m.setParent(d, eggs, second.id, NOW);
		life.setTaskRepeat(d, list, { subtasks: "copy" }, NOW);
		expect(seriesOf(d, list).subtasks).toBeUndefined();
		life.tick(d, at(2026, 12, 19));
		const third = life.newestOf(d, 1);
		expect(d.tasks.filter((t) => m.parentOf(d, t.id) === third.id).map((t) => t.name)).toEqual(["Eggs"]);
		expect(() => life.setTaskRepeat(d, list, { subtasks: "some" as any }, NOW)).toThrow();
	});

	test("counted from settling: the next date is the rule's first after the settle day, made when it comes", () => {
		const { d, ids, task } = setup(["Replace the HVAC filter"]);
		const [a] = ids as [number];
		due(d, a, "2026-12-05");
		life.setTaskRepeat(d, a, { rule: { freq: "monthly", interval: 3 }, from: "settled" }, NOW);
		const s = seriesOf(d, a);
		expect(s.next).toBeUndefined();
		expect(life.upcoming(d, s, NOW)).toEqual({ waiting: task(a) });
		life.tick(d, at(2027, 2, 1));
		expect(d.tasks).toHaveLength(1);
		life.transition(d, a, "settled", {}, at(2027, 2, 1, 15));
		expect(life.extendSeries(d, at(2027, 2, 1, 15))).toEqual([]);
		expect(s.next).toBe("2027-05-01");
		// Reopening it changes nothing in the series.
		life.transition(d, a, "todo", {}, at(2027, 2, 2));
		life.tick(d, at(2027, 5, 1));
		expect(occurrences(d, s.id)).toEqual([
			[1, "todo", "2026-12-05", "2026-12-05"],
			[2, "todo", "2027-05-01", "2027-05-01"],
		]);
		expect(s.next).toBeUndefined();
	});

	test("a count ends the series by number", () => {
		const { d, ids } = setup(["Physio"]);
		const [a] = ids as [number];
		life.setTaskRepeat(d, a, { rule: { freq: "daily", interval: 1, count: 3 } }, NOW);
		life.tick(d, NOW + 10 * DAY);
		const s = seriesOf(d, a);
		expect(occurrences(d, s.id).map(([n]) => n)).toEqual([1, 2, 3]);
		expect(life.upcoming(d, s, NOW + 10 * DAY)).toEqual({ ended: true });
	});
});

describe("changing a series", () => {
	test("the rule is the series': changed from any occurrence, it applies to occurrences still to come", () => {
		const { d, ids, task } = setup(["Weekly report"]);
		const [a] = ids as [number];
		due(d, a, "2026-12-04");
		life.setTaskRepeat(d, a, { rule: WEEKLY }, NOW);
		life.tick(d, at(2026, 12, 11));
		const b = life.newestOf(d, 1).id;
		// From the first occurrence: every other Tuesday, counted from the newest (Fri Dec 11, whose
		// week's Tuesday is past): the week after next.
		life.setTaskRepeat(d, a, { rule: { freq: "weekly", interval: 2, byDay: [{ day: "tu" }] }, lead: 1440 }, at(2026, 12, 11, 12));
		const s = seriesOf(d, b);
		expect(s).toMatchObject({ anchor: "2026-12-11", lead: 1440, next: "2026-12-22" });
		expect(seriesOf(d, a)).toBe(s);
		expect(task(b).due).toBe("2026-12-11");
		// Its end can't cut off an occurrence that's there.
		expect(() => life.setTaskRepeat(d, a, { rule: { ...WEEKLY, count: 1 } }, NOW)).toThrow("can end after 2 at the earliest");
		expect(() => life.setTaskRepeat(d, a, { rule: { ...WEEKLY, until: "2026-12-10" } }, NOW)).toThrow("can't end before that");
		expect(() => life.setTaskRepeat(d, b, { lead: -1 }, NOW)).toThrow(m.InvalidInput);
	});

	test("stopping ends the series with its newest occurrence; extending it later makes nothing for the gap", () => {
		const { d, ids, task } = setup(["Weekly report"]);
		const [a] = ids as [number];
		due(d, a, "2026-12-04");
		life.setTaskRepeat(d, a, { rule: WEEKLY }, NOW);
		life.tick(d, at(2026, 12, 11));
		life.setTaskRepeat(d, a, { rule: null }, at(2026, 12, 11));
		const s = seriesOf(d, a);
		expect(s.rule).toEqual({ ...WEEKLY, until: "2026-12-11" });
		expect(s.next).toBeUndefined();
		expect(life.upcoming(d, s, at(2026, 12, 11))).toEqual({ ended: true });
		// Two months on, it goes on again: the next Friday from today, none for the weeks between.
		life.setTaskRepeat(d, a, { rule: WEEKLY }, at(2027, 2, 9));
		expect(s.next).toBe("2027-02-12");
		expect(life.extendSeries(d, at(2027, 2, 9))).toEqual([]);
		expect(task(a).series).toEqual({ id: s.id, n: 1, date: "2026-12-04" });
	});

	test("stopping a series of one makes its task a plain task again", () => {
		const { d, ids, task } = setup(["Gym"]);
		const [a] = ids as [number];
		life.setTaskRepeat(d, a, { rule: WEEKLY }, NOW);
		life.setTaskRepeat(d, a, { rule: null }, NOW);
		expect(task(a).series).toBeUndefined();
		expect(d.series).toEqual([]);
	});
});

describe("deleting occurrences", () => {
	test("the series goes on without the one deleted; its number isn't reused; it goes with its last", () => {
		const { d, ids } = setup(["Daily standup"]);
		const [a] = ids as [number];
		life.setTaskRepeat(d, a, { rule: { freq: "daily", interval: 1 } }, NOW);
		life.tick(d, at(2026, 12, 3));
		const [, two, three] = life.occurrencesOf(d, 1).map((t) => t.id);
		m.deleteTask(d, three!, at(2026, 12, 3));
		expect(seriesOf(d, a)).toMatchObject({ last: 3, next: "2026-12-04" });
		life.tick(d, at(2026, 12, 4));
		expect(occurrences(d, 1).map(([n]) => n)).toEqual([1, 2, 4]);
		for (const t of life.occurrencesOf(d, 1)) m.deleteTask(d, t.id, at(2026, 12, 4));
		expect(d.series).toEqual([]);
		void two;
	});
});

describe("loading", () => {
	test("occurrences must name a series that gave out their number; a series without one is dropped", () => {
		const { d, ids } = setup(["a"]);
		const [a] = ids as [number];
		life.setTaskRepeat(d, a, { rule: WEEKLY }, NOW);
		expect(() => m.parseData(structuredClone(d))).not.toThrow();
		expect(() => m.parseData({ ...structuredClone(d), series: [] })).toThrow("damaged");
		const twice = structuredClone(d);
		twice.tasks.push({ ...structuredClone(twice.tasks[0]!), id: 99 });
		expect(() => m.parseData(twice)).toThrow("damaged");
		const empty = structuredClone(d);
		empty.series.push({ ...empty.series[0]!, id: 2 });
		empty.nextSeriesId = 3;
		expect(m.parseData(empty).series.map((s) => s.id)).toEqual([1]);
	});

	test("schema 10 → 11: each chain of copies becomes one series; Previous / Next relations go", () => {
		const repeat = (n: number, date: string, extra = {}) => ({ rule: WEEKLY, from: "schedule", due: true, lead: 0, anchor: "2026-11-20", date, series: 1, n, ...extra });
		const task = (id: number, extra: object) => ({ id, name: `t${id}`, created: NOW, updated: NOW, desc: "", labels: {}, relations: [], state: "todo", archived: false, unread: false, sessions: [], updates: [], ...extra });
		const ten = {
			...m.seed(),
			schema: 10,
			nextTaskId: 6,
			relationTypes: [...m.seed().relationTypes, { id: "previous", name: "Previous", inverse: "Next" }],
			tasks: [
				task(1, { due: "2026-11-20", repeat: repeat(1, "2026-11-20", { next: 2 }) }),
				task(2, { due: "2026-11-27", repeat: repeat(2, "2026-11-27", { next: 3 }), relations: [{ task: 1, type: "previous" }] }),
				task(3, { due: "2026-12-04", repeat: repeat(3, "2026-12-04"), relations: [{ task: 2, type: "previous" }] }),
				// A chain whose newest copy was deleted: it ended there.
				task(4, { repeat: { ...repeat(1, "2026-11-01", { next: 9 }), series: 4, due: false } }),
				task(5, {}),
			],
		} as never;
		const { series, nextSeriesId, ...eleven } = m.upgrade16to17(m.upgrade15to16(m.upgrade14to15(m.upgrade13to14(m.upgrade12to13(m.upgrade11to12(m.upgrade10to11(ten)))))));
		delete (eleven as Partial<m.Data>).series;
		const data = m.parseData({ ...eleven, series, nextSeriesId });
		expect(series).toEqual([
			{ id: 1, rule: WEEKLY, from: "schedule", due: true, lead: 0, anchor: "2026-11-20", last: 3, next: "2026-12-11" },
			{ id: 2, rule: { ...WEEKLY, until: "2026-11-01" }, from: "schedule", due: false, lead: 0, anchor: "2026-11-20", last: 1 },
		]);
		expect(data.tasks.map((t) => [t.id, t.series, t.relations, "repeat" in t])).toEqual([
			[1, { id: 1, n: 1, date: "2026-11-20" }, [], false],
			[2, { id: 1, n: 2, date: "2026-11-27" }, [], false],
			[3, { id: 1, n: 3, date: "2026-12-04" }, [], false],
			[4, { id: 2, n: 1, date: "2026-11-01" }, [], false],
			[5, undefined, [], false],
		]);
		expect(data.relationTypes.some((t) => t.id === "previous")).toBe(false);
		expect(() => m.upgrade10to11(data)).toThrow(m.InvalidInput);
	});
});

describe("occurrences made ahead of their time", () => {
	/** A yearly series due Dec 10, appearing a week early, with occurrences for 2027-2029 made now (Make now). */
	function ahead() {
		const { d, ids, task } = setup();
		const [a] = ids as [number];
		due(d, a, "2026-12-10");
		life.setTaskRepeat(d, a, { rule: { ...YEARLY_DEC_10 }, lead: 7 * 1440 }, NOW);
		const made = [life.makeNextNow(d, a, NOW), life.makeNextNow(d, a, NOW), life.makeNextNow(d, a, NOW)];
		return { d, a, task, made: made.map((t) => t.id) as [number, number, number] };
	}

	test("Schedule for its time schedules one until it would have appeared, keeping it as it is", () => {
		const { d, a, task, made } = ahead();
		const [y27, y28] = made;
		m.addUpdate(d, y28, "Ask the accountant early", NOW);
		expect(life.itsTime(d, task(y28), NOW)).toBe(at(2028, 12, 3));
		expect(life.scheduleForItsTime(d, y28, NOW)).toBe(at(2028, 12, 3));
		expect(task(y28)).toMatchObject({ state: "snoozed", snoozedUntil: at(2028, 12, 3), series: { n: 3, date: "2028-12-10" } });
		expect(task(y28).updates).toHaveLength(1);
		// Hidden already; occurrence 1's time has come; a plain task doesn't repeat.
		expect(life.itsTime(d, task(y28), NOW)).toBeUndefined();
		expect(life.itsTime(d, task(a), NOW)).toBeUndefined();
		expect(() => life.scheduleForItsTime(d, y28, NOW)).toThrow(m.InvalidInput);
		// A settled one isn't offered; once its time comes, it's back in To do with its update.
		life.transition(d, y27, "settled", {}, NOW);
		expect(life.itsTime(d, task(y27), NOW)).toBeUndefined();
		life.tick(d, at(2028, 12, 3));
		expect(task(y28)).toMatchObject({ state: "todo", series: { n: 3 } });
		expect(task(y28).updates).toHaveLength(1);
	});

	test("deleting the newest frees its date: the number comes back, and its time makes a fresh one", () => {
		const { d, a, task, made } = ahead();
		const [y27, y28, y29] = made;
		expect(seriesOf(d, a)).toMatchObject({ last: 4, next: "2030-12-10" });
		// Not the newest: deleting it is a skip, as long as a later one stands.
		expect(life.freesItsDate(d, task(y28), NOW)).toBe(false);
		expect(life.freesItsDate(d, task(y29), NOW)).toBe(true);
		expect(life.deleteTask(d, y28, NOW)).toBeUndefined();
		expect(seriesOf(d, a)).toMatchObject({ last: 4, next: "2030-12-10" });
		// The newest: the series takes back every number after the newest one left, and dates from it.
		expect(life.deleteTask(d, y29, NOW)).toEqual({ n: 3, date: "2028-12-10" });
		expect(seriesOf(d, a)).toMatchObject({ last: 2, next: "2028-12-10" });
		// Dec 3, 2028: a fresh occurrence 3, copied from 2027's.
		m.findTask(d, y27).desc = "Bring the letter";
		life.tick(d, at(2028, 12, 3));
		expect(occurrences(d, 1).map((o) => o.slice(0, 1).concat(o.slice(3)))).toEqual([
			[1, "2026-12-10"],
			[2, "2027-12-10"],
			[3, "2028-12-10"],
		]);
		expect(life.newestOf(d, 1).desc).toBe("Bring the letter");
		expect(() => m.parseData(structuredClone(d))).not.toThrow();
	});

	test("a date whose time has come doesn't free, nor does the series' only occurrence", () => {
		const { d, task, made } = ahead();
		expect(life.freesItsDate(d, task(made[2]), at(2029, 12, 3))).toBe(false);
		const { d: d2, ids } = setup(["Alone"]);
		life.setTaskRepeat(d2, ids[0]!, { rule: { ...YEARLY_DEC_10 } }, NOW);
		expect(life.freesItsDate(d2, m.findTask(d2, ids[0]!), NOW)).toBe(false);
		expect(life.deleteTask(d2, ids[0]!, NOW)).toBeUndefined();
		expect(d2.series).toEqual([]);
	});

	test("dates whose time came while a later occurrence stood aren't made at once", () => {
		const { d, ids } = setup(["Water the plants"]);
		const [a] = ids as [number];
		// Daily from Dec 1; Dec 2, 3 and 4 made now.
		life.setTaskRepeat(d, a, { rule: { freq: "daily", interval: 1 } }, NOW);
		const [, y3, y4] = [life.makeNextNow(d, a, NOW), life.makeNextNow(d, a, NOW), life.makeNextNow(d, a, NOW)];
		// Dec 3 at noon: Dec 3's is deleted (a skip: its time came), then Dec 4's (made early).
		const now = at(2026, 12, 3, 12);
		expect(life.deleteTask(d, y3!.id, now)).toBeUndefined();
		expect(life.deleteTask(d, y4!.id, now)).toEqual({ n: 3, date: "2026-12-04" });
		expect(life.extendSeries(d, now)).toEqual([]);
	});
});
