import { expect, test } from "bun:test";
import type { Recurrence } from "@toolbelt/sdk";
import * as life from "../src/lifecycle";
import * as m from "../src/model";

// Counting from settling: the period you settle in counts as done; the next falls a full period on.
test("after the last one is settled, the next occurrence falls a full period on", () => {
	const settled = new Date(2026, 11, 2, 15, 0).getTime(); // Wed Dec 2 2026
	const next = (rule: Recurrence) => {
		const d = m.seed();
		const a = m.addTask(d, { name: "x", due: "", desc: "", labels: {} }, settled).id;
		life.setTaskRepeat(d, a, { rule, from: "settled" }, settled);
		life.transition(d, a, "settled", {}, settled);
		life.extendSeries(d, settled);
		return life.seriesOf(d, m.findTask(d, a))!.next;
	};
	expect(next({ freq: "monthly", interval: 3 })).toBe("2027-03-02");
	expect(next({ freq: "monthly", interval: 1, byMonthDay: [1] })).toBe("2027-01-01");
	expect(next({ freq: "weekly", interval: 1, byDay: [{ day: "mo" }, { day: "th" }] })).toBe("2026-12-07");
	expect(next({ freq: "weekly", interval: 2, byDay: [{ day: "fr" }] })).toBe("2026-12-18");
	expect(next({ freq: "monthly", interval: 2, byDay: [{ day: "tu", nth: 2 }] })).toBe("2027-02-09");
	expect(next({ freq: "daily", interval: 1 })).toBe("2026-12-03");
	expect(next({ freq: "yearly", interval: 1, byMonth: [12], byMonthDay: [10] })).toBe("2027-12-10");
	expect(life.periodAfter({ freq: "weekly", interval: 1 }, "2026-12-06")).toBe("2026-12-07");
});
