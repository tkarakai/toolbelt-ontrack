// Language & region (SDK 0.38): what OnTrack writes itself follows the person's preferences when
// ToolBelt gives them, screens carry typed values ToolBelt writes, and hosts without them keep the
// Mac's own formats with weeks from Monday.
import { afterEach, expect, test } from "bun:test";
import { DEFAULT_PREFERENCES, PERSON, type Node, type PluginMessage } from "@toolbelt/sdk";
import { fakeHost } from "@toolbelt/sdk/testing";
import * as f from "../src/formats";
import * as life from "../src/lifecycle";
import { addTask, seed, type Data } from "../src/model";
import { ontrack } from "../src/plugin";

const START = new Date(2026, 11, 20, 12, 0).getTime(); // Sunday, Dec 20, 2026
let host: ReturnType<typeof fakeHost> | undefined;
afterEach(async () => {
	const rejected = host?.rejected ?? [];
	const invalid = host?.invalid ?? [];
	await host?.close();
	host = undefined;
	f.setPreferences(f.systemPreferences());
	expect(rejected).toEqual([]);
	expect(invalid).toEqual([]);
});

const GB = { ...DEFAULT_PREFERENCES, region: "GB", hourCycle: "h23" as const, firstDayOfWeek: 1 as const };

test("dates and times read in the region's order, on the person's clock", () => {
	f.setPreferences(DEFAULT_PREFERENCES);
	expect([f.monthDay("2026-12-20"), f.weekdayDate("2026-12-20", false), f.weekdayDate("2027-01-01", true), f.timeOfDay(9, 0), f.timeOfDay(17, 5)]).toEqual(["Dec 20", "Sun, Dec 20", "Fri, Jan 1, 2027", "9:00 AM", "5:05 PM"]);
	f.setPreferences(GB);
	expect([f.monthDay("2026-12-20"), f.weekdayDate("2026-12-20", false), f.weekdayDate("2027-01-01", true), f.timeOfDay(9, 0), f.timeOfDay(17, 5)]).toEqual(["20 Dec", "Sun 20 Dec", "Fri 1 Jan 2027", "09:00", "17:05"]);
	expect(f.fullDate("2027-01-01")).toBe("1 Jan 2027");
	expect(f.momentText(START, START)).toBe("Sun 20 Dec, 12:00");
});

test("a week starts on the person's first day: Schedule's next week and a period counted from settling", () => {
	f.setPreferences({ ...DEFAULT_PREFERENCES, firstDayOfWeek: 0 });
	// Wednesday, Dec 16: next week starts Sunday the 20th.
	const wed = new Date(2026, 11, 16, 12, 0).getTime();
	expect(life.snoozeChoices(wed).find((c) => c.id === "monday")).toMatchObject({ label: "Next Sunday 9:00 AM", until: new Date(2026, 11, 20, 9, 0).getTime() });
	expect(life.periodAfter({ freq: "weekly", interval: 1 }, "2026-12-16")).toBe("2026-12-20");
	f.setPreferences(GB);
	expect(life.snoozeChoices(wed).find((c) => c.id === "monday")).toMatchObject({ label: "Next Monday 09:00", until: new Date(2026, 11, 21, 9, 0).getTime() });
	expect(life.periodAfter({ freq: "weekly", interval: 1 }, "2026-12-16")).toBe("2026-12-21");
});

/** The latest tree of a surface, as sent (typed values in it). */
const tree = (surface = "screen:tasks"): any => (host!.messages.filter((m): m is Extract<PluginMessage, { type: "render" }> => m.type === "render" && m.surface === surface && m.instance === PERSON).at(-1) as any)?.tree as Node;
const rowOf = (t: any, id: string) => (t.children[0].rows as any[]).find((r) => r.id === id);
const linesSent = () => host!.messages.filter((m): m is Extract<PluginMessage, { type: "lines" }> => m.type === "lines");

async function start(initial: Data, caps: string[]) {
	host = fakeHost(ontrack({ load: () => structuredClone(initial), save: () => {}, now: () => START }), { preferences: GB });
	await host.hello(caps);
	await host.open("screen:tasks");
}
const BASE = ["agent.declared-map", "ui.core", "ui.action-key", "lifecycle", "ui.split-action", "ui.rich-fields", "ui.row-select", "ui.row-reorder", "ui.modifier-keys", "ui.timeline", "ui.row-pane", "ui.composer", "navigate", "move-on", "ui.lines", "agent.lists", "event.unchanged"];

test("with ToolBelt's preferences the Schedule menu, the Due column and the popover's lines follow them, and change with them", async () => {
	const d = seed();
	addTask(d, { name: "Call the bank", due: "2026-12-20T17:00", desc: "", labels: {} }, START - 1000);
	await start(d, [...BASE, "preferences", "ui.typed-values"]);
	const menu = () => (tree().children[0].actions as any[]).find((a) => a.id === "snooze").menu.map((a: any) => a.label);
	expect(menu()).toEqual(["3 hours", "This evening", "Tomorrow 09:00", "Next Monday 09:00"]);
	// The due date is a typed value: ToolBelt writes it.
	expect(rowOf(tree(), "1").cells.due).toMatchObject({ text: "Today, 17:00", sub: "In 5 hours" });
	expect(JSON.stringify(linesSent().at(-1))).toContain("Today · 17:00");
	// The person picks a 12-hour clock and weeks from Sunday: the screen and the lines go again.
	await host!.preferences({ hourCycle: "h12", firstDayOfWeek: 0, region: "US" });
	expect(menu()).toEqual(["3 hours", "This evening", "Tomorrow 9:00 AM", "Next Sunday 9:00 AM"]);
	expect(JSON.stringify(linesSent().at(-1))).toContain("Today · 5:00 PM");
});

test("an older host without preferences keeps the Mac's formats and weeks from Monday; typed values arrive as text", async () => {
	const d = seed();
	addTask(d, { name: "Call the bank", due: "2026-12-22", desc: "", labels: {} }, START - 1000);
	await start(d, BASE);
	const menu = (tree().children[0].actions as any[]).find((a) => a.id === "snooze").menu.map((a: any) => a.label);
	expect(menu.at(-1)).toMatch(/^Next Monday 9:00/);
	expect(typeof rowOf(tree(), "1").cells.due.sub).toBe("string");
	expect(typeof rowOf(tree(), "1").cells.due.text).toBe("string");
});

test("today is the person's: in Auckland, already Monday while the process's clock says Sunday", async () => {
	const d = seed();
	addTask(d, { name: "Call the bank", due: "2026-12-21", desc: "", labels: {} }, START - 1000);
	addTask(d, { name: "Pay the plumber", due: "2026-12-20", desc: "", labels: {} }, START - 1000);
	// 12:00 UTC on Sunday the 20th is 1:00 on Monday the 21st in Auckland.
	host = fakeHost(ontrack({ load: () => structuredClone(d), save: () => {}, now: () => START }), { preferences: { ...GB, timeZone: "Pacific/Auckland" } });
	await host.hello([...BASE, "preferences", "ui.typed-values", "ui.date-styles"]);
	await host.open("screen:tasks");
	expect(f.dayOf(START)).toBe("2026-12-21");
	expect(rowOf(tree(), "1").cells.due.text).toBe("Today");
	expect(rowOf(tree(), "2").cells.due).toMatchObject({ text: "Yesterday", sub: "1 day overdue" });
	// The snooze menu counts from 1:00 on Monday too.
	expect((tree().children[0].actions as any[]).find((a) => a.id === "snooze").menu.map((a: any) => a.label)).toContain("Tomorrow 09:00");
	// Back to UTC: Sunday again.
	await host.preferences({ timeZone: "UTC" });
	expect(rowOf(tree(), "1").cells.due.text).toBe("Tomorrow");
	expect(rowOf(tree(), "2").cells.due.text).toBe("Today");
	// With ToolBelt's date styles the day's date is a typed value ToolBelt writes; this one is today's.
	expect(rowOf(tree(), "2").cells.due.sub).toEqual({ typed: "date", date: "2026-12-20", style: "weekday" });
});
