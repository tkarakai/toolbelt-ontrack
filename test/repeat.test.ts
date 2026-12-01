import { describe, expect, test } from "bun:test";
import * as life from "../src/lifecycle";
import type { Recurrence } from "@toolbelt/sdk";
import * as m from "../src/model";

// Tue Dec 1 2026, noon.
const NOW = new Date(2026, 11, 1, 12, 0).getTime();
const DAY = 86_400_000;
const at = (y: number, mo: number, d: number, h = 9) => new Date(y, mo - 1, d, h, 0).getTime();
const YEARLY_DEC_10: Recurrence = { freq: "yearly", interval: 1, byMonth: [12], byMonthDay: [10] };

function setup(names = ["Pay property taxes"]) {
	const d = m.seed();
	const ids = names.map((name) => m.addTask(d, { name, due: "", desc: "", labels: {} }, NOW).id);
	return { d, ids, task: (id: number) => m.findTask(d, id) };
}
const series = (d: m.Data, first: number) => d.tasks.filter((t) => t.repeat?.series === first).map((t) => [t.id, t.repeat!.n, t.state, t.due, t.repeat!.next]);

describe("repeating on a schedule", () => {
	test("property taxes: due Dec 10, appearing a week early; settling leaves a record and the next copy waits in Scheduled", () => {
		const { d, ids, task } = setup();
		const [a] = ids as [number];
		m.updateTask(d, a, { name: "Pay property taxes", due: "2026-12-10", desc: "Account 4411", labels: { 3: "High" } }, NOW);
		life.transition(d, a, "snoozed", { until: at(2026, 12, 3), accept: true }, NOW);
		life.setTaskRepeat(d, a, { rule: { ...YEARLY_DEC_10 } }, NOW);
		// Scheduled a week before it's due: copies appear as early.
		expect(task(a).repeat).toEqual({ rule: YEARLY_DEC_10, from: "schedule", due: true, lead: 7 * 1440, anchor: "2026-12-10", date: "2026-12-10", series: a, n: 1 });
		expect(life.extendSeries(d, NOW)).toEqual([]);
		// Dec 3: it appears in To do, and next year's copy waits in Scheduled until Dec 3, 2027.
		expect(life.nextWake(d, NOW)).toBe(at(2026, 12, 3));
		life.tick(d, at(2026, 12, 3));
		expect(task(a)).toMatchObject({ state: "todo", unread: true, unreadReason: "Start date arrived · due in 7 days" });
		const b = task(a).repeat!.next!;
		expect(task(b)).toMatchObject({ name: "Pay property taxes", desc: "Account 4411", labels: { 3: "High" }, state: "snoozed", accepted: true, due: "2027-12-10", snoozedUntil: at(2027, 12, 3) });
		expect(task(b).repeat).toMatchObject({ n: 2, date: "2027-12-10", series: a });
		expect(task(b).relations).toEqual([{ task: a, type: "previous" }]);
		expect(m.relationsOf(d, a).map((r) => r.label)).toEqual(["Next"]);
		// Settling this year's makes nothing more: next year's is already there.
		life.transition(d, a, "settled", {}, at(2026, 12, 5));
		expect(life.extendSeries(d, at(2026, 12, 5))).toEqual([]);
		// Reopening an old copy doesn't either.
		life.transition(d, a, "todo", {}, at(2026, 12, 6));
		expect(life.extendSeries(d, at(2026, 12, 6))).toEqual([]);
		expect(() => life.setTaskRepeat(d, a, { rule: null }, NOW)).toThrow(`change it on the newest copy, #${b}`);
	});

	test("nothing is skipped: after time away every copy that came is in To do, unread, and one waits", () => {
		const { d, ids, task } = setup(["Weekly report"]);
		const [a] = ids as [number];
		m.updateTask(d, a, { name: "Weekly report", due: "2026-12-04T17:00", desc: "", labels: {} }, NOW);
		life.setTaskRepeat(d, a, { rule: { freq: "weekly", interval: 1 } }, NOW);
		// Due Fridays at 5 PM, appearing on its date: a month away, then back on Jan 4.
		life.tick(d, at(2027, 1, 4));
		expect(series(d, a).map(([, n, state, due]) => [n, state, due])).toEqual([
			[1, "inbox", "2026-12-04T17:00"],
			[2, "todo", "2026-12-11T17:00"],
			[3, "todo", "2026-12-18T17:00"],
			[4, "todo", "2026-12-25T17:00"],
			[5, "todo", "2027-01-01T17:00"],
			[6, "snoozed", "2027-01-08T17:00"],
		]);
		expect(d.tasks.filter((t) => t.repeat?.n === 3)[0]).toMatchObject({ unread: true, unreadReason: "Start date arrived · overdue" });
		expect(life.nextWake(d, at(2027, 1, 4))).toBe(at(2027, 1, 8, 17));
		void task;
	});

	test("a task without a due date repeats on its start date; the rule's first date from today", () => {
		const { d, ids, task } = setup(["Weekly review"]);
		const [a] = ids as [number];
		// Every Friday, set on Tuesday: this Friday is copy 1's date, at 9:00.
		life.setTaskRepeat(d, a, { rule: { freq: "weekly", interval: 1, byDay: [{ day: "fr" }] } }, NOW);
		expect(task(a).repeat).toMatchObject({ due: false, lead: 0, date: "2026-12-04" });
		life.tick(d, at(2026, 12, 4));
		const b = task(a).repeat!.next!;
		expect(task(b)).toMatchObject({ state: "snoozed", snoozedUntil: at(2026, 12, 11) });
		expect(task(b).due).toBeUndefined();
	});

	test("an end date or count ends the series; stopping or deleting the newest copy does too", () => {
		const { d, ids, task } = setup(["a", "b", "c"]);
		const [a, b, c] = ids as [number, number, number];
		life.setTaskRepeat(d, a, { rule: { freq: "daily", interval: 1, count: 2 } }, NOW);
		life.tick(d, NOW + 5 * DAY);
		expect(series(d, a).map(([, n, , , next]) => [n, next === undefined])).toEqual([[1, false], [2, true]]);
		expect(d.tasks.find((t) => t.repeat?.series === a && t.repeat.n === 2)!.repeat!.ended).toBe(true);
		life.setTaskRepeat(d, b, { rule: { freq: "daily", interval: 1 } }, NOW);
		life.setTaskRepeat(d, b, { rule: null }, NOW);
		expect(task(b).repeat).toBeUndefined();
		life.setTaskRepeat(d, c, { rule: { freq: "daily", interval: 1 } }, NOW);
		life.tick(d, at(2026, 12, 2));
		const newest = life.newestCopy(d, task(c))!;
		m.deleteTask(d, newest.id, at(2026, 12, 2));
		expect(life.isLive(task(c))).toBe(false);
		expect(life.extendSeries(d, at(2026, 12, 9))).toEqual([]);
		expect(() => life.setTaskRepeat(d, c, { rule: null }, NOW)).toThrow("which has ended");
	});

	test("subtasks are copied fresh with the series, their due dates moved with it; the parent comes along", () => {
		const { d, ids, task } = setup(["Monthly close", "Reconcile", "Send invoices", "Finance"]);
		const [close, reconcile, invoices, finance] = ids as [number, number, number, number];
		m.updateTask(d, close, { name: "Monthly close", due: "2026-12-31", desc: "", labels: {} }, NOW);
		m.updateTask(d, invoices, { name: "Send invoices", due: "2026-12-28", desc: "", labels: {} }, NOW);
		m.setParent(d, reconcile, close, NOW);
		m.setParent(d, invoices, close, NOW);
		m.setParent(d, close, finance, NOW);
		life.transition(d, reconcile, "settled", {}, NOW);
		life.setTaskRepeat(d, close, { rule: { freq: "monthly", interval: 1, byMonthDay: [-1] } }, NOW);
		life.transition(d, close, "settled", {}, NOW);
		life.extendSeries(d, NOW);
		const next = task(task(close).repeat!.next!);
		expect(next).toMatchObject({ due: "2027-01-31", state: "snoozed" });
		expect(m.parentOf(d, next.id)).toBe(finance);
		const kids = d.tasks.filter((t) => m.parentOf(d, t.id) === next.id);
		expect(kids.map((k) => [k.name, k.due, k.state, k.repeat])).toEqual([
			["Reconcile", undefined, "snoozed", undefined],
			["Send invoices", "2027-01-28", "snoozed", undefined],
		]);
	});

	test("changing the rule on the newest copy re-dates it after the copy before; its due date and start follow", () => {
		const { d, ids, task } = setup();
		const [a] = ids as [number];
		m.updateTask(d, a, { name: "Pay property taxes", due: "2026-12-10", desc: "", labels: {} }, NOW);
		life.setTaskRepeat(d, a, { rule: { ...YEARLY_DEC_10 }, lead: 7 * 1440 }, NOW);
		life.tick(d, at(2026, 12, 3));
		const b = task(a).repeat!.next!;
		life.setTaskRepeat(d, b, { rule: { freq: "yearly", interval: 1, byMonth: [12], byMonthDay: [15] }, lead: 14 * 1440 }, at(2026, 12, 4));
		expect(task(b)).toMatchObject({ due: "2026-12-15", repeat: { date: "2026-12-15", anchor: "2026-12-15", lead: 14 * 1440 } });
		// Its start came already: the next tick brings it out and makes 2027's.
		life.tick(d, at(2026, 12, 4));
		expect(task(b).state).toBe("todo");
		expect(task(task(b).repeat!.next!).due).toBe("2027-12-15");
		expect(() => life.setTaskRepeat(d, b, { lead: -1 }, NOW)).toThrow(m.InvalidInput);
		expect(() => life.setTaskRepeat(d, a, { rule: { freq: "daily", interval: 0 } as never }, NOW)).toThrow(m.InvalidInput);
	});
});

describe("repeating from when it's settled", () => {
	test("the next copy is dated from the settle day, and only settling makes it", () => {
		const { d, ids, task } = setup(["Replace the HVAC filter"]);
		const [a] = ids as [number];
		m.updateTask(d, a, { name: "Replace the HVAC filter", due: "2026-12-05", desc: "", labels: {} }, NOW);
		life.setTaskRepeat(d, a, { rule: { freq: "monthly", interval: 3 }, from: "settled" }, NOW);
		life.tick(d, at(2027, 2, 1));
		expect(task(a).repeat!.next).toBeUndefined();
		life.transition(d, a, "settled", {}, at(2027, 2, 1, 15));
		life.extendSeries(d, at(2027, 2, 1, 15));
		const b = task(task(a).repeat!.next!);
		expect(b).toMatchObject({ due: "2027-05-01", state: "snoozed", repeat: { from: "settled", anchor: "2027-05-01", n: 2 } });
	});
});
