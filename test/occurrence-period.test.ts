import { describe, expect, test } from "bun:test";
import type { Recurrence } from "@toolbelt/sdk";
import * as m from "../src/model";
import { occurrencePeriod, periodSuffix, seriesCard, taskLines, taskPane } from "../src/ui";

// Thu Dec 3 2026, noon. Dates are worded as in this machine's locale (en-US, as elsewhere).
const NOW = new Date(2026, 11, 3, 12, 0).getTime();

/** A series with this rule and one occurrence per date, as `setTaskRepeat` and `extendSeries` leave it. */
function series(rule: Recurrence, dates: string[]) {
	const d = m.seed();
	d.series.push({ id: 1, rule, from: "schedule", due: true, lead: 0, anchor: dates[0]!, last: dates.length });
	const tasks = dates.map((date, i) => {
		const t = m.addTask(d, { name: "Pay property tax", due: date, desc: "", labels: {} }, NOW);
		t.series = { id: 1, n: i + 1, date };
		return t;
	});
	return dates.map((_, i) => occurrencePeriod(d, tasks[i]!, NOW));
}

describe("an occurrence's period", () => {
	test("yearly: the year, whatever the interval", () => {
		expect(series({ freq: "yearly", interval: 1, byMonth: [12], byMonthDay: [10] }, ["2026-12-10", "2027-12-10"])).toEqual(["2026", "2027"]);
		expect(series({ freq: "yearly", interval: 2 }, ["2026-03-01"])).toEqual(["2026"]);
	});

	test("yearly with several dates a year: the month and year", () => {
		expect(series({ freq: "yearly", interval: 1, byMonth: [1, 7], byMonthDay: [15] }, ["2026-01-15", "2026-07-15"])).toEqual(["Jan 2026", "Jul 2026"]);
	});

	test("monthly, quarterly: the month and year", () => {
		expect(series({ freq: "monthly", interval: 1, byMonthDay: [1] }, ["2026-11-01", "2026-12-01"])).toEqual(["Nov 2026", "Dec 2026"]);
		expect(series({ freq: "monthly", interval: 3 }, ["2026-12-03"])).toEqual(["Dec 2026"]);
		// The last business day: several days, one picked.
		expect(series({ freq: "monthly", interval: 1, byDay: [{ day: "mo" }, { day: "tu" }, { day: "we" }, { day: "th" }, { day: "fr" }], bySetPos: [-1] }, ["2026-11-30"])).toEqual(["Nov 2026"]);
	});

	test("monthly with several dates a month: the day", () => {
		expect(series({ freq: "monthly", interval: 1, byMonthDay: [1, 15] }, ["2026-12-01", "2026-12-15"])).toEqual(["Dec 1", "Dec 15"]);
		expect(series({ freq: "monthly", interval: 1, byDay: [{ day: "tu" }] }, ["2026-12-01"])).toEqual(["Dec 1"]);
	});

	test("weekly and daily: the day, with the year when it isn't this one", () => {
		expect(series({ freq: "weekly", interval: 1, byDay: [{ day: "mo" }] }, ["2026-11-30", "2027-01-04"])).toEqual(["Nov 30", "Jan 4, 2027"]);
		expect(series({ freq: "daily", interval: 1 }, ["2026-12-02T09:00"])).toEqual(["Dec 2"]);
	});

	test("two occurrences that would read alike say their full dates, then their numbers", () => {
		// The rule changed from monthly to twice a year: both made in December 2026.
		expect(series({ freq: "yearly", interval: 1 }, ["2025-06-01", "2026-12-01", "2026-12-20"])).toEqual(["2025", "Dec 1, 2026", "Dec 20, 2026"]);
		expect(series({ freq: "yearly", interval: 1 }, ["2026-12-01", "2026-12-01"])).toEqual(["Dec 1, 2026 · No. 1", "Dec 1, 2026 · No. 2"]);
	});

	test("a plain task has none", () => {
		const d = m.seed();
		const t = m.addTask(d, { name: "Renew passport", due: "", desc: "", labels: {} }, NOW);
		expect(occurrencePeriod(d, t, NOW)).toBeUndefined();
		expect(periodSuffix(d, t, NOW)).toEqual({});
	});
});

describe("where the period shows", () => {
	const d = m.seed();
	d.series.push({ id: 1, rule: { freq: "yearly", interval: 1, byMonth: [12], byMonthDay: [10] }, from: "schedule", due: true, lead: 0, anchor: "2026-12-10", last: 2 });
	const [a, b] = ["2026-12-10", "2027-12-10"].map((date, i) => {
		const t = m.addTask(d, { name: "Pay property tax", due: date, desc: "", labels: {} }, NOW);
		t.series = { id: 1, n: i + 1, date };
		t.state = i ? "snoozed" : "todo";
		t.accepted = true;
		return t;
	}) as [m.Task, m.Task];
	const plain = m.addTask(d, { name: "Renew passport", due: "", desc: "", labels: {} }, NOW);
	plain.state = "todo";
	plain.accepted = true;

	test("a line in the popover: among its facts; a plain task has none", () => {
		const unread = structuredClone(d);
		for (const t of unread.tasks) t.unread = true;
		const repeats = (id: number) => taskLines(unread, NOW).find((l) => l.id === String(id))!.detail!.facts!.find((x) => x.label === "Repeats")?.value;
		expect(repeats(a.id)).toBe("2026");
		expect(repeats(plain.id)).toBeUndefined();
	});

	test("the drawer: beside the id above the name, and on each item of the Series section", () => {
		const items = (seriesCard(d, b, NOW) as any).children[0].items;
		expect(items.filter((i: any) => i.id !== "next").map((i: any) => i.suffix.text)).toEqual(["2026", "2027"]);
		const name = JSON.stringify(taskPane(d, b, NOW)).match(/"id":"name"[^}]*"note":"([^"]*)"/)?.[1];
		expect(name).toBe("#" + b.id + " · ↻ 2027");
	});
});
