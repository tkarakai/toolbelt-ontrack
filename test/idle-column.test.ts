import { expect, test } from "bun:test";
import { addTask, seed } from "../src/model";
import { archive, transition } from "../src/lifecycle";
import { idleText, tasksScreen } from "../src/ui";

const HOUR = 3_600_000;
const NOW = new Date(2026, 10, 14, 12, 0).getTime();

const rowsAt = (data: ReturnType<typeof seed>, now: number) => {
	// Every state, Archived too.
	const table = (tasksScreen(data, { search: "", filters: { "workflow-state": [] }, arrange: null }, now) as any).children[0];
	const flat = (rows: any[]): any[] => rows.flatMap((r) => [r, ...flat(r.children ?? [])]);
	return new Map(flat(table.rows).map((r) => [r.id, r]));
};

test("Idle says how long in words that keep for an hour", () => {
	expect(idleText(0)).toBe("under an hour");
	expect(idleText(59 * 60_000)).toBe("under an hour");
	expect(idleText(HOUR)).toBe("1 hour");
	expect(idleText(23 * HOUR)).toBe("23 hours");
	expect(idleText(24 * HOUR)).toBe("1 day");
	expect(idleText(20 * 24 * HOUR)).toBe("2 weeks");
});

test("Idle counts from the last real work on every open row; settled and archived have none", () => {
	const data = seed();
	for (const name of ["Triage me", "Edited", "Settled", "Archived"]) addTask(data, { name, due: "", desc: "Call Bob first", labels: {} }, NOW);
	transition(data, 3, "settled", {}, NOW + HOUR);
	archive(data, 4, NOW);
	// Renaming is real work: it moves #2's clock.
	data.tasks[1]!.touched = NOW + 2 * 24 * HOUR;
	const rows = rowsAt(data, NOW + 3 * 24 * HOUR);
	expect(rows.get("1").cells.idle).toBe("3 days");
	expect(rows.get("2").cells.idle).toBe("1 day");
	expect(rows.get("3").cells.idle).toBeNull();
	expect(rows.get("4").cells.idle).toBeNull();
	// Settled says when on its second line, before the description's first line.
	expect(rows.get("3").cells.name.sub).toMatch(/^Settled Sat, Nov 14, 1:00\sPM · Call Bob first$/);
	expect(rows.get("1").cells.name.sub).toBe("Call Bob first");
});
