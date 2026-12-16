import { describe, expect, test } from "bun:test";
import * as life from "../src/lifecycle";
import * as m from "../src/model";
import { deleteQuestions, deleteSays, draftWithRepeat, underChoices, occurrencePeriod, periodSuffix, repeatDraft, repeatFacts, seriesNext, seriesSummary } from "../src/ui";

// Tue Dec 1 2026, noon.
const NOW = new Date(2026, 11, 1, 12, 0).getTime();
const DAY = 86_400_000;

/** A grocery list with items under it, and another task in To do below it. */
function groceries(items = ["Milk", "Eggs", "Olive oil"]) {
	const d = m.seed();
	const list = m.addTask(d, { name: "Groceries", due: "", desc: "Lidl", labels: {} }, NOW).id;
	const other = m.addTask(d, { name: "Draft the Q1 budget", due: "", desc: "", labels: {} }, NOW).id;
	life.transition(d, other, "todo", {}, NOW);
	life.transition(d, list, "todo", {}, NOW);
	const kids = items.map((name) => {
		const id = m.addTask(d, { name, due: "", desc: "", labels: {} }, NOW).id;
		m.relate(d, id, "parent", list, false, NOW);
		return id;
	});
	life.setTaskRepeat(d, list, { from: "immediate" }, NOW);
	return { d, list, other, kids, s: () => life.seriesOf(d, m.findTask(d, list))! };
}
const settle = (d: m.Data, id: number, now = NOW) => {
	life.transition(d, id, "settled", {}, now);
	return life.extendSeries(d, now);
};
const under = (d: m.Data, id: number) => d.tasks.filter((t) => m.parentOf(d, t.id) === id).map((t) => t.id);

describe("a series that repeats as soon as it's settled", () => {
	test("is occurrence 1 with no rule, dated today, moving open subtasks on by default", () => {
		const { d, list, s } = groceries();
		expect(s()).toEqual({ id: 1, from: "immediate", due: false, lead: 0, anchor: "2026-12-01", last: 1, subtasks: "open" });
		expect(m.findTask(d, list).series).toEqual({ id: 1, n: 1, date: "2026-12-01" });
		expect(life.extendSeries(d, NOW)).toEqual([]);
		expect(life.upcoming(d, s(), NOW)).toEqual({ waiting: m.findTask(d, list) });
		// It's stored as it is and read back.
		expect(m.parseData(JSON.parse(JSON.stringify(d))).series).toEqual(d.series);
	});

	test("settling it makes the next at once: read, in its place in To do, with the open subtasks moved to it", () => {
		const { d, list, other, kids } = groceries();
		const [milk, eggs, oil] = kids as [number, number, number];
		life.transition(d, milk, "settled", {}, NOW);
		life.transition(d, eggs, "settled", {}, NOW);
		expect(d.order.todo).toEqual([list, other]);
		const made = settle(d, list, NOW + DAY);
		expect(made).toHaveLength(1);
		const next = m.findTask(d, made[0]!);
		expect(next).toMatchObject({ name: "Groceries", desc: "Lidl", state: "todo", unread: false, series: { id: 1, n: 2, date: "2026-12-02" } });
		expect(next.due).toBeUndefined();
		expect(d.order.todo).toEqual([next.id, other]);
		// What you didn't buy is on the next list; what you bought stays with the trip.
		expect(under(d, next.id)).toEqual([oil]);
		expect(under(d, list).sort()).toEqual([milk, eggs].sort());
		expect(life.seriesOf(d, next)!.moved).toEqual([oil]);
		// Nothing more: one open at a time, however often it runs.
		expect(life.extendSeries(d, NOW + DAY)).toEqual([]);
		expect(life.extendSeries(d, NOW + 2 * DAY)).toEqual([]);
	});

	test("settled from elsewhere, the next goes on top of To do", () => {
		const { d, list, other } = groceries([]);
		life.transition(d, list, "working", {}, NOW);
		const [next] = settle(d, list);
		expect(d.order.todo).toEqual([next, other]);
		expect(m.findTask(d, next!).state).toBe("todo");
	});

	test("its subtasks can be copied fresh, or none, instead", () => {
		const copy = groceries(["Passport"]);
		life.setTaskRepeat(copy.d, copy.list, { subtasks: "copy" }, NOW);
		const [a] = settle(copy.d, copy.list);
		expect(under(copy.d, a!).map((id) => m.findTask(copy.d, id).name)).toEqual(["Passport"]);
		expect(under(copy.d, copy.list)).toHaveLength(1);
		const none = groceries(["Milk"]);
		life.setTaskRepeat(none.d, none.list, { subtasks: "none" }, NOW);
		const [b] = settle(none.d, none.list);
		expect(under(none.d, b!)).toEqual([]);
		expect(under(none.d, none.list)).toEqual(none.kids);
	});

	test("reopening the one before while the newest is untouched takes the newest away and gives its subtasks back", () => {
		const { d, list, kids, s } = groceries();
		const [next] = settle(d, list);
		life.transition(d, list, "todo", {}, NOW + 1000);
		expect(d.tasks.some((t) => t.id === next)).toBe(false);
		expect(under(d, list).sort()).toEqual([...kids].sort());
		expect(s()).toMatchObject({ last: 1 });
		expect(s().moved).toBeUndefined();
		// Settled again, the next takes number 2 again.
		const [again] = settle(d, list);
		expect(m.findTask(d, again!).series!.n).toBe(2);
	});

	test("once the newest was touched, reopening the one before keeps both open", () => {
		const { d, list } = groceries(["Milk"]);
		const [next] = settle(d, list);
		const item = m.addTask(d, { name: "Rice", due: "", desc: "", labels: {} }, NOW);
		m.relate(d, item.id, "parent", next!, false, NOW);
		life.transition(d, list, "todo", {}, NOW);
		expect(m.findTask(d, next!).state).toBe("todo");
		expect(m.findTask(d, list).state).toBe("todo");
		// Settling the older one makes nothing: only the newest goes on.
		expect(settle(d, list)).toEqual([]);
		const updated = groceries([]);
		const [n2] = settle(updated.d, updated.list);
		m.addUpdate(updated.d, n2!, "Ran out of bags", NOW);
		life.transition(updated.d, updated.list, "todo", {}, NOW);
		expect(updated.d.tasks.some((t) => t.id === n2)).toBe(true);
	});

	test("archiving the open one ends the series; Repeats set again goes on, making the next if the newest is settled", () => {
		const { d, list, s } = groceries([]);
		const [next] = settle(d, list);
		expect(life.endsWithArchive(d, m.findTask(d, next!))).toBe(true);
		expect(life.endsWithArchive(d, m.findTask(d, list))).toBe(false);
		life.archive(d, next!, NOW);
		expect(s().ended).toBe("2026-12-01");
		expect(life.upcoming(d, s(), NOW)).toEqual({ ended: true });
		life.unarchive(d, next!, NOW);
		settle(d, next!);
		expect(life.extendSeries(d, NOW)).toEqual([]);
		life.setTaskRepeat(d, list, { from: "immediate" }, NOW);
		expect(s().ended).toBeUndefined();
		expect(life.extendSeries(d, NOW)).toHaveLength(1);
	});

	test("Doesn't repeat stops it with the newest; a series of one is a plain task again", () => {
		const one = groceries([]);
		life.setTaskRepeat(one.d, one.list, { rule: null }, NOW);
		expect(one.d.series).toEqual([]);
		expect(m.findTask(one.d, one.list).series).toBeUndefined();
		const { d, list, s } = groceries([]);
		const [next] = settle(d, list);
		life.setTaskRepeat(d, next!, { rule: null }, NOW);
		expect(s().ended).toBe("2026-12-01");
		expect(settle(d, next!)).toEqual([]);
		expect(seriesNext(d, m.findTask(d, next!), NOW)).toBe("Stopped on Tue, Dec 1, 2026: nothing more comes");
	});

	test("deleting the open one starts a fresh one, or with stop ends the series", () => {
		const fresh = groceries(["Milk"]);
		const [n2] = settle(fresh.d, fresh.list);
		expect(deleteSays(fresh.d, m.findTask(fresh.d, n2!), false, NOW)).toBe(`#${n2} goes for good. Its 1 settled occurrence stay.`);
		life.deleteTask(fresh.d, n2!, NOW);
		const [n3] = life.extendSeries(fresh.d, NOW);
		expect(m.findTask(fresh.d, n3!).series!.n).toBe(3);
		const stop = groceries([]);
		const [m2] = settle(stop.d, stop.list);
		life.deleteTask(stop.d, m2!, NOW, { stop: true });
		expect(stop.s().ended).toBe("2026-12-01");
		expect(life.extendSeries(stop.d, NOW)).toEqual([]);
	});

	test("switching kinds: to a schedule counts from today and keeps moving open subtasks; back again goes on at once", () => {
		const { d, list, s } = groceries([]);
		const [next] = settle(d, list);
		life.setTaskRepeat(d, next!, { rule: { freq: "weekly", interval: 1 } }, NOW);
		expect(s()).toMatchObject({ from: "schedule", rule: { freq: "weekly", interval: 1 }, anchor: "2026-12-01", next: "2026-12-08" });
		expect(s().subtasks).toBe("open");
		life.setTaskRepeat(d, next!, { subtasks: "copy" }, NOW);
		expect(s().subtasks).toBeUndefined();
		life.setTaskRepeat(d, next!, { from: "settled", subtasks: "open" }, NOW);
		expect(s()).toMatchObject({ from: "settled", subtasks: "open" });
		life.setTaskRepeat(d, next!, { from: "immediate" }, NOW);
		expect(s()).toEqual({ id: 1, from: "immediate", due: false, lead: 0, anchor: "2026-12-01", last: 2, subtasks: "open" });
	});

	test("a damaged series of this kind fails loudly", () => {
		const { d } = groceries([]);
		const bad = JSON.parse(JSON.stringify(d));
		bad.series[0].rule = { freq: "weekly", interval: 1 };
		expect(() => m.parseData(bad)).toThrow(m.InvalidInput);
		const scheduled = JSON.parse(JSON.stringify(d));
		scheduled.series[0].from = "schedule";
		expect(() => m.parseData(scheduled)).toThrow(m.InvalidInput);
		// Moving open subtasks on a schedule is kept; an unknown choice is dropped (it copies).
		const onSchedule = JSON.parse(JSON.stringify(d));
		Object.assign(onSchedule.series[0], { from: "schedule", rule: { freq: "weekly", interval: 1 } });
		expect(m.parseData(onSchedule).series[0]!.subtasks).toBe("open");
		onSchedule.series[0].subtasks = "some";
		expect(m.parseData(onSchedule).series[0]!.subtasks).toBeUndefined();
	});
});

describe("how it reads", () => {
	test("its pill is its number; its Series line says the next comes as soon as it's settled", () => {
		const { d, list, s } = groceries([]);
		const [next] = settle(d, list);
		const task = m.findTask(d, next!);
		expect(occurrencePeriod(d, task, NOW)).toBe("No. 2");
		expect(periodSuffix(d, task, NOW).suffix).toMatchObject({ text: "No. 2", tooltip: "Repeats as soon as it's settled · started Dec 1" });
		expect(seriesSummary(d, s(), task, NOW)).toBe("No. 2 · next as soon as you settle this one");
		expect(seriesSummary(d, s(), m.findTask(d, list), NOW)).toBe(`No. 1 · next as soon as you settle #${next}`);
		expect(seriesNext(d, task, NOW)).toBe("Next: as soon as you settle this one");
		expect(life.repeatWords(s())).toBe("As soon as it's settled");
	});

	test("the Repeats field: As soon as I settle it hides Next one and Appears, and offers moving open subtasks", () => {
		const { d, list } = groceries([]);
		const r = repeatDraft(d, m.findTask(d, list));
		expect(r).toEqual({ rule: null, from: "immediate", lead: 0, subtasks: "open" });
		expect(repeatFacts(r, true)).toEqual({ repeats: true, scheduled: false, appears: false });
		// A plain task picking it starts moving open subtasks on; a rule after it counts on schedule, still moving them.
		const plain = repeatDraft();
		expect(draftWithRepeat(plain, "immediate")).toEqual({ rule: null, from: "immediate", lead: 0, subtasks: "open" });
		const weekly = draftWithRepeat(r, { freq: "weekly", interval: 1 });
		expect(weekly).toEqual({ rule: { freq: "weekly", interval: 1 }, from: "schedule", lead: 0, subtasks: "open" });
		expect(repeatFacts(weekly, false)).toEqual({ repeats: true, scheduled: true, appears: false });
	});
});

describe("moving open subtasks on a schedule", () => {
	/** A weekly review due Tue Dec 1, its items under it, moving the open ones on. */
	function weekly() {
		const d = m.seed();
		const review = m.addTask(d, { name: "Weekly review", due: "2026-12-01", desc: "", labels: {} }, NOW).id;
		life.transition(d, review, "todo", {}, NOW);
		const kids = ["Inbox zero", "Plan the week", "Expenses"].map((name) => {
			const id = m.addTask(d, { name, due: "", desc: "", labels: {} }, NOW).id;
			m.relate(d, id, "parent", review, false, NOW);
			return id;
		});
		life.setTaskRepeat(d, review, { rule: { freq: "weekly", interval: 1 }, subtasks: "open" }, NOW);
		return { d, review, kids, s: () => life.seriesOf(d, m.findTask(d, review))! };
	}

	test("the next one, made on its date, takes the open subtasks even while the last one is open; settled ones stay", () => {
		const { d, review, kids, s } = weekly();
		const [inbox, plan, expenses] = kids as [number, number, number];
		expect(s()).toMatchObject({ from: "schedule", subtasks: "open", next: "2026-12-08" });
		life.transition(d, inbox, "settled", {}, NOW);
		const [next] = life.extendSeries(d, new Date(2026, 11, 8, 9, 0).getTime());
		expect(m.findTask(d, review).state).toBe("todo");
		expect(under(d, review)).toEqual([inbox]);
		expect(under(d, next!)).toEqual([plan, expenses]);
		expect(s().moved).toEqual([plan, expenses]);
		// Nothing is copied.
		expect(d.tasks).toHaveLength(5);
	});

	test("after time away the open subtasks are on the newest one only", () => {
		const { d, kids } = weekly();
		const made = life.extendSeries(d, new Date(2026, 11, 22, 9, 0).getTime());
		expect(made).toHaveLength(3);
		expect(under(d, made[0]!)).toEqual([]);
		expect(under(d, made[1]!)).toEqual([]);
		expect(under(d, made.at(-1)!)).toEqual(kids);
	});

	test("deleting the next one ahead of its date gives them back; deleting its subtasks too deletes them", () => {
		const { d, review, kids } = weekly();
		const next = life.makeNextNow(d, review, NOW).id;
		expect(under(d, next)).toEqual(kids);
		expect(life.goesBack(d, m.findTask(d, next), NOW)).toEqual({ to: review, ids: kids });
		expect(underChoices(d, m.findTask(d, next), NOW).keep).toBe(`Its 3 open subtasks go back to #${review}.`);
		// Delete still asks, and its Keep card (and so an agent's approval) says where they go.
		expect(life.deleteNeeds(d, next, {})).toBe(`Pick what happens to the 3 tasks under it (keep or delete) before deleting #${next}.`);
		expect(deleteQuestions(d, m.findTask(d, next), NOW).under?.keep.description).toBe(`Its 3 open subtasks go back to #${review}.`);
		life.deleteTask(d, next, NOW);
		expect(under(d, review)).toEqual(kids);
		const again = life.makeNextNow(d, review, NOW).id;
		life.deleteTask(d, again, NOW, { subtasks: true });
		expect(d.tasks.map((t) => t.id)).toEqual([review]);
	});
});
