import { describe, expect, test } from "bun:test";
import * as life from "../src/lifecycle";
import * as m from "../src/model";
import { whyHere } from "../src/ui";

const NOW = new Date(2026, 10, 14, 12, 0).getTime();
const H = 3_600_000;

function setup(names = ["a", "b", "c"]) {
	const d = m.seed();
	const tasks = names.map((n) => m.addTask(d, { name: n, due: "", desc: "", labels: {} }, NOW));
	return { d, ids: tasks.map((t) => t.id) };
}
const names = (d: m.Data, section: life.SectionId) => life.inSection(d, section).map((t) => t.name);

describe("sections", () => {
	test("new tasks land on top of the Inbox", () => {
		const { d } = setup();
		expect(names(d, "inbox")).toEqual(["c", "b", "a"]);
	});

	test("working: start, done for now returns to the top of the Inbox unread, and sessions add up", () => {
		const { d, ids } = setup();
		const [a] = ids as [number];
		life.transition(d, a, "working", {}, NOW);
		expect(names(d, "working")).toEqual(["a"]);
		expect(life.workingSince(m.findTask(d, a))).toBe(NOW);
		life.transition(d, a, "inbox", {}, NOW + 2 * H);
		const t = m.findTask(d, a);
		expect([t.state, t.unread, t.unreadReason]).toEqual(["inbox", true, "Back from Working on"]);
		expect(names(d, "inbox")[0]).toBe("a");
		life.transition(d, a, "working", {}, NOW + 3 * H);
		expect(t.unread).toBe(false);
		expect(life.timeSpent(t, NOW + 4 * H)).toBe(3 * H);
		expect(() => life.transition(d, a, "working", {}, NOW)).toThrow(m.InvalidInput);
	});

	test("snooze hides a task until it wakes, then it's on top and unread", () => {
		const { d, ids } = setup();
		const [a] = ids as [number];
		life.transition(d, a, "snoozed", { until: NOW + H }, NOW);
		expect(names(d, "snoozed")).toEqual(["a"]);
		expect(life.nextWake(d, NOW)).toBe(NOW + H);
		expect(life.tick(d, NOW + H - 1)).toBe(false);
		expect(life.tick(d, NOW + H)).toBe(true);
		const t = m.findTask(d, a);
		// Never accepted: it comes back to the Inbox, still to review.
		expect([t.state, t.unread, t.unreadReason, t.snoozedUntil]).toEqual(["inbox", true, "Start date arrived", undefined]);
		expect(names(d, "inbox")[0]).toBe("a");
		expect(() => life.transition(d, a, "snoozed", { until: NOW - 1 }, NOW)).toThrow(m.InvalidInput);
	});

	test("an accepted task comes back to To do, saying when it's due; the Schedule dialog can say otherwise", () => {
		const { d, ids } = setup();
		const [a, b, c] = ids as [number, number, number];
		m.updateTask(d, a, { name: "a", due: "2026-11-21", desc: "", labels: {} }, NOW);
		life.transition(d, a, "todo", {}, NOW);
		life.transition(d, a, "snoozed", { until: NOW + H }, NOW);
		expect(m.findTask(d, a).accepted).toBe(true);
		// Scheduled from the Inbox, but planned: it comes back to To do.
		life.transition(d, b, "snoozed", { until: NOW + H, accept: true }, NOW);
		// Accepted, but to review again then.
		life.transition(d, c, "todo", {}, NOW);
		life.transition(d, c, "snoozed", { until: NOW + H, accept: false }, NOW);
		life.tick(d, NOW + H);
		expect(m.findTask(d, a)).toMatchObject({ state: "todo", unread: true, unreadReason: "Start date arrived · due in 7 days" });
		expect(m.findTask(d, b)).toMatchObject({ state: "todo", accepted: true });
		expect(m.findTask(d, c)).toMatchObject({ state: "inbox" });
		expect(m.findTask(d, c).accepted).toBeUndefined();
		expect(names(d, "todo")).toEqual(["b", "a"]);
	});

	test("To do: accepting reads a task, P steps back to it, and Back to Inbox un-accepts", () => {
		const { d, ids } = setup();
		const [a, b] = ids as [number, number];
		life.transition(d, a, "todo", {}, NOW);
		expect(m.findTask(d, a)).toMatchObject({ state: "todo", accepted: true, unread: false });
		life.transition(d, b, "todo", {}, NOW);
		expect(names(d, "todo")).toEqual(["b", "a"]);
		expect(life.move(d, a, -1, NOW)).toBe(true);
		expect(names(d, "todo")).toEqual(["a", "b"]);
		life.transition(d, a, "working", {}, NOW);
		life.transition(d, a, "todo", {}, NOW + H);
		expect(m.findTask(d, a)).toMatchObject({ state: "todo", unread: true, unreadReason: "Back from Working on" });
		life.drop(d, b, "todo", a, NOW);
		expect(names(d, "todo")).toEqual(["b", "a"]);
		life.transition(d, a, "inbox", {}, NOW);
		expect(m.findTask(d, a)).toMatchObject({ state: "inbox", unread: true, unreadReason: "Back from To do" });
		expect(m.findTask(d, a).accepted).toBeUndefined();
	});

	test("everything P brings back is unread, saying why, at the task's home", () => {
		const { d, ids } = setup(["a", "b", "c", "e"]);
		const [a, b, c, e] = ids as [number, number, number, number];
		life.transition(d, a, "snoozed", { until: NOW + H }, NOW);
		life.transition(d, a, "inbox", {}, NOW);
		life.transition(d, b, "settled", {}, NOW);
		life.transition(d, b, "inbox", {}, NOW);
		life.transition(d, c, "watching", { watch: {} }, NOW);
		life.transition(d, c, "todo", {}, NOW);
		life.transition(d, e, "working", {}, NOW);
		life.transition(d, e, "settled", {}, NOW);
		life.transition(d, e, "todo", {}, NOW);
		expect([a, b, c, e].map((id) => m.findTask(d, id).unreadReason)).toEqual(["Back from Scheduled", "Reopened from Settled", "Back from Watching", "Reopened from Settled"]);
		expect([a, b, c, e].map((id) => life.homeOf(m.findTask(d, id)))).toEqual(["inbox", "inbox", "todo", "todo"]);
		// Starting work reads it: you just chose it.
		life.transition(d, a, "working", {}, NOW);
		expect(m.findTask(d, a).unread).toBe(false);
	});

	test("a due date arriving wakes a snoozed task early and marks open tasks unread once", () => {
		const { d, ids } = setup();
		const [a, b] = ids as [number, number];
		m.updateTask(d, a, { name: "a", due: "2026-11-14 13:00", desc: "", labels: {} }, NOW);
		m.updateTask(d, b, { name: "b", due: "2026-11-14 13:30", desc: "", labels: {} }, NOW);
		life.transition(d, a, "snoozed", { until: NOW + 10 * H }, NOW);
		expect(life.nextWake(d, NOW)).toBe(NOW + H);
		life.tick(d, NOW + H);
		expect(m.findTask(d, a)).toMatchObject({ state: "inbox", unread: true, unreadReason: "Due now" });
		life.tick(d, NOW + 2 * H);
		expect(m.findTask(d, b)).toMatchObject({ unread: true, unreadReason: "Due now" });
		life.markRead(m.findTask(d, b));
		expect(life.tick(d, NOW + 3 * H)).toBe(false);
		// A new due date is announced again.
		m.updateTask(d, b, { name: "b", due: "2026-11-14 16:00", desc: "", labels: {} }, NOW);
		life.tick(d, NOW + 4 * H);
		expect(m.findTask(d, b).unread).toBe(true);
	});

	test("settled tasks are never marked unread, and nothing settles on its own", () => {
		const { d, ids } = setup();
		m.updateTask(d, ids[0]!, { name: "a", due: "2026-11-14", desc: "", labels: {} }, NOW);
		life.transition(d, ids[0]!, "settled", {}, NOW);
		life.tick(d, NOW + 48 * H);
		expect(m.findTask(d, ids[0]!)).toMatchObject({ state: "settled", unread: false });
		expect(names(d, "inbox")).toEqual(["c", "b"]);
	});

	test("settling marks unblocked tasks and finished parents unread", () => {
		const { d, ids } = setup(["blocker", "blocked", "parent", "child1", "child2"]);
		const [blocker, blocked, parent, c1, c2] = ids as [number, number, number, number, number];
		m.relate(d, blocker, "blocks", blocked, false, NOW);
		m.relate(d, c1, "parent", parent, false, NOW);
		m.relate(d, c2, "parent", parent, false, NOW);
		life.transition(d, blocker, "settled", {}, NOW);
		expect(m.findTask(d, blocked)).toMatchObject({ unread: true, unreadReason: `Ready: #${blocker} is settled, nothing it needs is open` });
		life.transition(d, c1, "settled", {}, NOW);
		expect(m.findTask(d, parent).unread).toBe(false);
		life.transition(d, c2, "settled", {}, NOW);
		expect(m.findTask(d, parent)).toMatchObject({ unread: true, unreadReason: "All subtasks are settled" });
	});

	test("settled shows newest first and un-settle returns to the top of the Inbox", () => {
		const { d, ids } = setup();
		const [a, b] = ids as [number, number];
		life.transition(d, a, "settled", {}, NOW);
		life.transition(d, b, "settled", {}, NOW + 1);
		expect(names(d, "settled")).toEqual(["b", "a"]);
		life.transition(d, a, "inbox", {}, NOW);
		expect(names(d, "inbox")[0]).toBe("a");
	});

	test("archive hides a task from every section", () => {
		const { d, ids } = setup();
		life.transition(d, ids[0]!, "working", {}, NOW);
		life.archive(d, ids[0]!, NOW + H);
		const t = m.findTask(d, ids[0]!);
		// Work stops: it waits in To do underneath.
		expect([t.archived, t.state, t.sessions[0]!.end]).toEqual([true, "todo", NOW + H]);
		expect(names(d, "working")).toEqual([]);
		expect(names(d, "todo")).toEqual([]);
		life.unarchive(d, ids[0]!, NOW);
		expect(names(d, "todo")[0]).toBe("a");
	});
});

describe("ordering", () => {
	test("move up and down within a section", () => {
		const { d, ids } = setup();
		expect(life.move(d, ids[0]!, -1, NOW)).toBe(true);
		expect(names(d, "inbox")).toEqual(["c", "a", "b"]);
		expect(life.move(d, ids[2]!, -1, NOW)).toBe(false);
		life.transition(d, ids[1]!, "snoozed", { until: NOW + H }, NOW);
		expect(() => life.move(d, ids[1]!, 1, NOW)).toThrow(m.InvalidInput);
	});

	test("drops reorder within a section and transition between sections", () => {
		const { d, ids } = setup(["a", "b", "c", "d"]);
		const [a, b, c, dd] = ids as [number, number, number, number];
		// Inbox is d c b a.
		life.drop(d, a, "inbox", c, NOW);
		expect(names(d, "inbox")).toEqual(["d", "a", "c", "b"]);
		life.drop(d, b, "working", null, NOW);
		expect(m.findTask(d, b).state).toBe("working");
		life.drop(d, c, "working", b, NOW);
		expect(names(d, "working")).toEqual(["c", "b"]);
		life.drop(d, b, "inbox", dd, NOW);
		expect(m.findTask(d, b)).toMatchObject({ state: "inbox", unread: true });
		expect(names(d, "inbox")).toEqual(["b", "d", "a"]);
		life.drop(d, a, "settled", null, NOW);
		expect(m.findTask(d, a).state).toBe("settled");
		life.drop(d, a, "inbox", b, NOW);
		expect(names(d, "inbox")[0]).toBe("a");
		expect(() => life.drop(d, a, "snoozed", null, NOW)).toThrow(m.InvalidInput);
		life.transition(d, a, "snoozed", { until: NOW + H }, NOW);
		// Strict: Scheduled can't jump to Working on; P back to its home first.
		expect(() => life.drop(d, a, "working", null, NOW)).toThrow("Bring it back to the Inbox first (P), then start working on it.");
		m.findTask(d, a).accepted = true;
		expect(() => life.drop(d, a, "working", null, NOW)).toThrow("Bring it back to To do first (P), then start working on it.");
		life.drop(d, a, "inbox", null, NOW);
		life.drop(d, a, "working", null, NOW);
		expect(m.findTask(d, a)).toMatchObject({ state: "working", unread: false });
	});
});

test("snooze choices are in the future and soonest first", () => {
	const noon = new Date(2026, 10, 14, 12, 0).getTime();
	const choices = life.snoozeChoices(noon);
	expect(choices.map((c) => c.id)).toEqual(["3h", "evening", "tomorrow", "monday"]);
	expect(choices.every((c) => c.until > noon)).toBe(true);
	const late = new Date(2026, 10, 14, 20, 0).getTime();
	expect(life.snoozeChoices(late).map((c) => c.id)).toEqual(["3h", "tomorrow", "monday"]);
	// 14 Nov 2026 is a Saturday: next Monday is the 16th.
	expect(new Date(choices.at(-1)!.until).getDate()).toBe(16);
});

describe("watching", () => {
	const D = 24 * H;
	const at = (day: number, hour = 9) => new Date(2026, 10, day, hour, 0).getTime();

	test("watching hides a task until its check-in, then it's on top of To do, unread with why", () => {
		const { d, ids } = setup();
		const [a] = ids as [number];
		life.transition(d, a, "working", {}, NOW);
		life.transition(d, a, "watching", { watch: { on: " Cobra team ", every: life.WEEKLY, next: at(21) } }, NOW + H);
		const t = m.findTask(d, a);
		expect(t.state).toBe("watching");
		expect(t.watch).toEqual({ on: "Cobra team", since: NOW + H, every: life.WEEKLY, anchor: at(21), next: at(21), checks: 0 });
		expect(t.sessions.at(-1)!.end).toBe(NOW + H);
		expect(names(d, "watching")).toEqual(["a"]);
		expect(names(d, "inbox")).toEqual(["c", "b"]);
		expect(life.nextWake(d, NOW + H)).toBe(at(21));
		expect(life.tick(d, at(21) - 1)).toBe(false);
		expect(life.tick(d, at(21))).toBe(true);
		expect(t).toMatchObject({ state: "todo", unread: true, unreadReason: "Time to check in · waiting on Cobra team for 6 days · not checked yet · every week" });
		expect(names(d, "todo")[0]).toBe("a");
		// Still watched, so Still waiting can send it back.
		expect(t.watch?.on).toBe("Cobra team");
		expect(life.nextWake(d, at(21))).toBeUndefined();
	});

	test("why a check-in brought it back outlasts reading, until it moves again", () => {
		const { d, ids } = setup();
		const [a] = ids as [number];
		life.transition(d, a, "watching", { watch: { on: "Cobra team", every: life.WEEKLY, next: at(21) } }, NOW);
		life.tick(d, at(21));
		const t = m.findTask(d, a);
		const reason = "Time to check in · waiting on Cobra team for 6 days · not checked yet · every week";
		expect(t.cameBack).toEqual({ reason, at: at(21) });
		life.markRead(t);
		expect(t).toMatchObject({ unread: false, cameBack: { reason } });
		expect(whyHere(t, at(21, 10))).toEqual([{ type: "text", text: `${reason} · today`, tone: "muted" }]);
		expect(whyHere(t, at(23))).toEqual([{ type: "text", text: `${reason} · 2 days ago`, tone: "muted" }]);
		// A due reminder says what's new while unread, then the reason it came back shows again.
		life.markUnread(t, "Due now");
		expect(whyHere(t, at(23))).toEqual([{ type: "text", text: "New · Due now", tone: "info" }]);
		life.markRead(t);
		expect(whyHere(t, at(23))[0]).toMatchObject({ text: `${reason} · 2 days ago` });
		// Watched again: gone, and it doesn't come back with a later move into To do from the Inbox.
		life.transition(d, a, "watching", { watch: { every: life.WEEKLY, next: at(28) } }, at(23));
		expect(t.cameBack).toBeUndefined();
		expect(whyHere(t, at(23))).toEqual([]);
		life.transition(d, a, "settled", {}, at(23));
		expect(t.cameBack).toBeUndefined();
	});

	test("watching a task a check-in brought back logs the check and keeps the schedule's day and time", () => {
		const { d, ids } = setup();
		const [a] = ids as [number];
		life.transition(d, a, "watching", { watch: { on: "Cobra team", every: life.WEEKLY, next: at(21) } }, NOW);
		life.tick(d, at(23, 15)); // seen two days late
		const t = m.findTask(d, a);
		expect(life.nextOnSchedule(t, at(23, 15))).toBe(at(28));
		life.transition(d, a, "watching", { watch: { on: "Cobra team", every: life.WEEKLY, next: at(28), note: "Emailed them again." } }, at(23, 15));
		expect(t).toMatchObject({ state: "watching", unread: false, watch: { next: at(28), anchor: at(21), since: NOW, checked: at(23, 15), checks: 1 } });
		expect(t.updates.at(-1)!.text).toBe("Checked in: still waiting on Cobra team.\n\nEmailed them again.");
		// Changing the watch while it's in Watching isn't a check.
		life.transition(d, a, "watching", { watch: { on: "Cobra support", every: life.WEEKLY, next: at(28) } }, at(24));
		expect(t.watch).toMatchObject({ on: "Cobra support", checks: 1 });
		expect(t.updates).toHaveLength(1);
		// Off the schedule: weekly from the new date.
		life.tick(d, at(28));
		life.transition(d, a, "watching", { watch: { every: life.WEEKLY, next: at(30, 14) } }, at(28, 10));
		expect(t.watch).toMatchObject({ next: at(30, 14), anchor: at(30, 14), checks: 2 });
		expect(t.updates.at(-1)!.text).toBe("Checked in: still waiting.");
		life.tick(d, at(30, 14));
		expect(t.unreadReason).toBe("Time to check in · watched for 2 weeks · last checked 2 days ago · every week");
	});

	test("monthly check-ins keep their day, clamped at month ends", () => {
		const month = { n: 1, unit: "month" } as const;
		const jan31 = new Date(2027, 0, 31, 9, 0).getTime();
		expect(life.nextCheck(jan31, month, jan31)).toBe(new Date(2027, 1, 28, 9, 0).getTime());
		expect(life.nextCheck(jan31, month, new Date(2027, 1, 28, 9, 0).getTime())).toBe(new Date(2027, 2, 31, 9, 0).getTime());
		expect(life.defaultCheck(NOW)).toBe(at(21));
		expect(life.defaultCheck(NOW, month)).toBe(new Date(2026, 11, 14, 9, 0).getTime());
	});

	test("a one-off check-in proposes a week from then; no reminders proposes none", () => {
		const { d, ids } = setup();
		const [a, b] = ids as [number, number];
		life.transition(d, a, "watching", { watch: { next: at(16) } }, NOW);
		life.tick(d, at(16));
		expect(life.nextOnSchedule(m.findTask(d, a), at(16, 10))).toBe(at(23));
		life.transition(d, b, "watching", { watch: {} }, NOW);
		life.tick(d, NOW + 365 * D);
		expect(m.findTask(d, b).state).toBe("watching");
		expect(life.nextOnSchedule(m.findTask(d, b), NOW)).toBeUndefined();
		// A task never watched proposes the default: a week from today at 9:00.
		expect(life.nextOnSchedule(m.findTask(d, ids[2]!), NOW)).toBe(at(21));
		// Watching sorts by next check-in, no reminders last.
		life.transition(d, a, "watching", { watch: { next: at(23) } }, at(16, 10));
		expect(names(d, "watching")).toEqual(["a", "b"]);
	});

	test("watching is validated", () => {
		const { d, ids } = setup();
		const [a] = ids as [number];
		expect(() => life.transition(d, a, "watching", { watch: { next: NOW - 1 } }, NOW)).toThrow(m.InvalidInput);
		expect(() => life.transition(d, a, "watching", { watch: { every: life.WEEKLY } }, NOW)).toThrow(m.InvalidInput);
		expect(() => life.transition(d, a, "watching", { watch: { every: { n: 0, unit: "week" }, next: at(21) } }, NOW)).toThrow(m.InvalidInput);
		expect(() => life.transition(d, a, "inbox", {}, NOW)).toThrow(m.InvalidInput);
		life.transition(d, a, "watching", { watch: {} }, NOW);
		expect(() => life.move(d, a, 1, NOW)).toThrow(m.InvalidInput);
		// The state machine: no Z from Watching or Settled; P brings it back first.
		expect(() => life.transition(d, a, "snoozed", { until: NOW + H }, NOW)).toThrow("Stop watching it first (P), then schedule it.");
		expect(() => life.transition(d, a, "inbox", {}, NOW)).toThrow("Stop watching it first (P), then send it back to the Inbox.");
		life.transition(d, a, "settled", {}, NOW);
		expect(() => life.transition(d, a, "snoozed", { until: NOW + H }, NOW)).toThrow("Reopen it first (P), then schedule it.");
	});

	test("starting work, settling or stopping ends the watch; watching again keeps its history", () => {
		const { d, ids } = setup();
		const [a, b, c] = ids as [number, number, number];
		for (const id of ids) life.transition(d, id, "watching", { watch: { on: "them", every: life.WEEKLY, next: at(21) } }, NOW);
		life.tick(d, at(21));
		life.transition(d, a, "watching", { watch: { on: "someone else", next: at(25) } }, at(21, 10));
		expect(m.findTask(d, a).watch).toMatchObject({ on: "someone else", since: NOW, checks: 1, checked: at(21, 10), next: at(25) });
		// Its next check-in brings it back, still watched; starting work then ends the watch.
		life.tick(d, at(25));
		expect(m.findTask(d, a).watch).toBeDefined();
		life.transition(d, a, "working", {}, at(25));
		expect(m.findTask(d, a).watch).toBeUndefined();
		life.transition(d, b, "settled", {}, at(21, 11));
		expect(m.findTask(d, b).watch).toBeUndefined();
		life.transition(d, c, "watching", { watch: { on: "them", every: life.WEEKLY, next: at(28) } }, at(21, 11));
		life.transition(d, c, "todo", {}, at(21, 12));
		expect(m.findTask(d, c)).toMatchObject({ state: "todo", unread: true, unreadReason: "Back from Watching" });
		expect(m.findTask(d, c).watch).toBeUndefined();
		expect(names(d, "todo")[0]).toBe("c");
		// From Settled: keep an eye on it after all.
		life.transition(d, b, "watching", { watch: {} }, at(21, 13));
		expect(m.findTask(d, b).state).toBe("watching");
		expect(m.findTask(d, b).settledAt).toBeUndefined();
	});

	test("a due date arriving brings a watched task back early", () => {
		const { d, ids } = setup();
		const [a] = ids as [number];
		m.updateTask(d, a, { name: "a", due: "2026-11-14 15:00", desc: "", labels: {} }, NOW);
		life.transition(d, a, "watching", { watch: { on: "Cobra team", every: life.WEEKLY, next: at(21) } }, NOW);
		expect(life.nextWake(d, NOW)).toBe(NOW + 3 * H);
		life.tick(d, NOW + 3 * H);
		expect(m.findTask(d, a)).toMatchObject({ state: "todo", unread: true, unreadReason: "Due now · waiting on Cobra team for less than a day" });
	});

	test("a drop into a state reorders its own section or makes that move", () => {
		const { d, ids } = setup(["w1", "s1"]);
		const [w1, s1] = ids as number[] as [number, number];
		life.transition(d, w1, "working", {}, NOW);
		// Reordering within Snoozed is fine; dropping into it from elsewhere isn't.
		life.transition(d, s1, "snoozed", { until: NOW + H }, NOW);
		expect(() => life.drop(d, s1, "snoozed", null, NOW)).not.toThrow();
		expect(() => life.drop(d, w1, "snoozed", null, NOW)).toThrow(m.InvalidInput);
	});

	test("drops into Watching or Scheduled need a time (the plugin asks); out of Watching stops watching", () => {
		const { d, ids } = setup();
		const [a, b] = ids as [number, number];
		expect(() => life.drop(d, a, "watching", null, NOW)).toThrow(m.InvalidInput);
		expect(() => life.drop(d, a, "snoozed", null, NOW)).toThrow(m.InvalidInput);
		life.transition(d, a, "watching", { watch: { every: life.WEEKLY, next: at(21) } }, NOW);
		expect(() => life.drop(d, a, "watching", null, NOW)).not.toThrow();
		expect(() => life.drop(d, a, "inbox", b, NOW)).toThrow(m.InvalidInput);
		life.drop(d, a, "todo", null, NOW);
		expect(m.findTask(d, a)).toMatchObject({ state: "todo", unread: true, unreadReason: "Back from Watching" });
		expect(m.findTask(d, a).watch).toBeUndefined();
		expect(names(d, "todo")).toEqual(["a"]);
	});
});

describe("the state machine", () => {
	/** A fresh task put in `state` by allowed moves only. */
	function inState(state: m.TaskState) {
		const { d, ids } = setup(["t"]);
		const id = ids[0]!;
		// Stalled is reached from Working on.
		if (state === "stalled") life.transition(d, id, "working", {}, NOW);
		if (state !== "inbox") life.transition(d, id, state, { until: NOW + H, watch: {} }, NOW);
		return { d, id };
	}
	const opts = { until: NOW + 2 * H, watch: {} };

	test("every move in TRANSITIONS works, and every other one is refused without changing anything", () => {
		for (const from of life.STATES)
			for (const to of life.STATES) {
				const { d, id } = inState(from);
				const before = structuredClone(d);
				if (life.canTransition(from, to)) {
					life.transition(d, id, to, opts, NOW + H);
					expect([from, to, m.findTask(d, id).state]).toEqual([from, to, to]);
				} else {
					expect(() => life.transition(d, id, to, opts, NOW + H)).toThrow(m.InvalidInput);
					expect(d).toEqual(before);
				}
			}
	});

	test("the table: To do and the Inbox are reachable, Z/W/S go in, only Working on stalls, and only Scheduled and Watching move to themselves", () => {
		for (const from of life.STATES) {
			const moves = life.TRANSITIONS[from];
			// Back to the Inbox from anywhere but Watching (stop watching first).
			expect(moves.includes("inbox")).toBe(from !== "inbox" && from !== "watching");
			expect(moves.includes("todo")).toBe(from !== "todo");
			// Starting work from the Inbox or To do, or going back to it from Stalled (through the next step).
			expect(moves.includes("working")).toBe(from === "inbox" || from === "todo" || from === "stalled");
			expect(moves.includes("stalled")).toBe(from === "working");
			expect(moves.includes(from)).toBe(from === "snoozed" || from === "watching");
			expect(moves.includes("watching")).toBe(true);
		}
		expect(life.TRANSITIONS.settled).toEqual(["todo", "inbox", "watching"]);
		expect(life.TRANSITIONS.watching).toEqual(["todo", "watching", "settled"]);
	});

	test("refusals say which key helps; archived tasks don't move", () => {
		const t = (state: m.TaskState) => m.findTask(inState(state).d, 1);
		expect(life.refusal(t("snoozed"), "working")).toBe("Bring it back to the Inbox first (P), then start working on it.");
		expect(life.refusal(t("settled"), "snoozed")).toBe("Reopen it first (P), then schedule it.");
		expect(life.refusal(t("watching"), "snoozed")).toBe("Stop watching it first (P), then schedule it.");
		expect(life.refusal(t("todo"), "todo")).toBe("Already in To do.");
		expect(life.refusal(t("settled"), "settled")).toBe("Already settled.");
		expect(life.refusal(t("inbox"), "stalled")).toBe("Only a task you're working on can stall.");
		expect(life.refusal(t("stalled"), "stalled")).toBe("Already stalled.");
		const { d, id } = inState("inbox");
		life.archive(d, id, NOW);
		for (const to of life.STATES) expect(() => life.transition(d, id, to, opts, NOW)).toThrow("Unarchive it first (A).");
	});
});

describe("stalling", () => {
	// NOW is Saturday, Nov 14 2026, at noon.
	const day = (n: number, hour = 12, minute = 0) => new Date(2026, 10, 14 + n, hour, minute).getTime();

	function working() {
		const { d, ids } = setup(["t"]);
		const id = ids[0]!;
		life.transition(d, id, "working", {}, NOW);
		return { d, id, t: m.findTask(d, id) };
	}

	test("untouched for 3 days, a task stalls, unread; its row warns from 2 days", () => {
		const { d, id, t } = working();
		expect(t.touched).toBe(NOW);
		expect(life.stallsAt(d, t)).toBe(day(3));
		expect(life.nextWake(d, NOW)).toBe(day(3));
		expect(life.stallWarning(d, t, day(2) - 1)).toBe(false);
		expect(life.stallWarning(d, t, day(2))).toBe(true);
		expect(life.tick(d, day(3) - 1)).toBe(false);
		expect(life.tick(d, day(3))).toBe(true);
		expect(t).toMatchObject({ state: "stalled", unread: true, unreadReason: "Stalled · untouched 3 days", stalledAt: day(3), stalls: 1 });
		// Its work session ended when it stalled.
		expect(t.sessions.at(-1)!.end).toBe(day(3));
		expect(life.inSection(d, "stalled").map((x) => x.id)).toEqual([id]);
	});

	test("thresholds go down to minutes", () => {
		const { d, t } = working();
		m.setStall(d, { after: 45, warnAfter: 20 });
		expect(life.stallsAt(d, t)).toBe(day(0, 12, 45));
		expect(life.stallWarning(d, t, day(0, 12, 20))).toBe(true);
		life.tick(d, day(0, 12, 45));
		expect(t).toMatchObject({ state: "stalled", unreadReason: "Stalled · untouched 45 minutes" });
	});

	test("updates and edits put the clock back; labels, relations and order don't", () => {
		const { d, id, t } = working();
		m.addUpdate(d, id, "drafted it", day(1));
		expect(life.stallsAt(d, t)).toBe(day(4));
		m.updateTask(d, id, { name: "t", due: "", desc: "", labels: { 3: "High" } }, day(2));
		expect(t.touched).toBe(day(1));
		m.updateTask(d, id, { name: "t", due: "", desc: "more", labels: { 3: "High" } }, day(2));
		expect(t.touched).toBe(day(2));
		const other = m.addTask(d, { name: "o", due: "", desc: "", labels: {} }, day(3));
		m.relate(d, id, "relatedTo", other.id, false, day(3));
		expect(t.touched).toBe(day(2));
		// A new subtask is work on its parent; so is a subtask settled.
		m.setParent(d, other.id, id, day(3));
		expect(t.touched).toBe(day(3));
		life.transition(d, other.id, "settled", {}, day(4));
		expect(t.touched).toBe(day(4));
	});

	test("touching a stalled task brings it back to the top of Working on; the count stays", () => {
		const { d, id, t } = working();
		life.tick(d, day(3));
		m.addUpdate(d, id, "Next: write the first paragraph", day(3, 13));
		expect(life.resumeTouched(d, day(3, 13))).toEqual([id]);
		expect(t).toMatchObject({ state: "working", unread: false, stalls: 1, touched: day(3, 13) });
		expect(t.stalledAt).toBeUndefined();
		expect(t.sessions.at(-1)).toEqual({ start: day(3, 13), by: "me" });
		// It stalls again three days later, saying it did before.
		life.tick(d, day(6, 13));
		expect(t).toMatchObject({ state: "stalled", unreadReason: "Stalled · untouched 3 days · stalled 1× before", stalls: 2 });
	});

	test("a stalled task reminds you every day, or as often as set, or never", () => {
		const { d, t } = working();
		life.tick(d, day(3));
		life.markRead(t);
		expect(life.remindsAt(d, t)).toBe(day(4));
		expect(life.tick(d, day(4) - 1)).toBe(false);
		expect(life.tick(d, day(4))).toBe(true);
		expect(t).toMatchObject({ state: "stalled", unread: true, unreadReason: "Still stalled · untouched 4 days · stalled for 1 day", remindedAt: day(4) });
		m.setStall(d, { remindEvery: 90 });
		expect(life.remindsAt(d, t)).toBe(day(4, 13, 30));
		m.setStall(d, { remindEvery: null });
		expect(life.remindsAt(d, t)).toBeUndefined();
	});

	test("without weekends, time on Saturdays and Sundays doesn't count", () => {
		const { d, t } = working();
		m.setStall(d, { weekends: false });
		// Started Saturday noon: the clock starts Monday at midnight, so 3 days end Thursday at midnight.
		expect(life.stallsAt(d, t)).toBe(new Date(2026, 10, 19).getTime());
		expect(life.untouched(d, t, day(1))).toBe(0);
		expect(life.stallWarning(d, t, new Date(2026, 10, 18).getTime())).toBe(true);
		// Friday noon to Tuesday noon: Friday's afternoon and Monday counted, the weekend not.
		expect(life.elapsed(day(-1), day(3), { weekends: false })).toBe(48 * H);
	});

	test("⇧P stalls it by hand, read; P brings it to To do; it can't go back to work by a drop; archiving clears it", () => {
		const { d, id, t } = working();
		life.transition(d, id, "stalled", {}, NOW + H);
		expect(t).toMatchObject({ state: "stalled", unread: false, stalls: 1 });
		expect(() => life.drop(d, id, "working", null, NOW + H)).toThrow(life.NEXT_STEP);
		expect(() => life.move(d, id, 1, NOW)).toThrow("Stalled tasks are ordered by when they stalled.");
		life.transition(d, id, "todo", {}, NOW + 2 * H);
		expect(t).toMatchObject({ state: "todo", unread: true, unreadReason: "Back from Stalled" });
		life.transition(d, id, "working", {}, NOW + 3 * H);
		life.transition(d, id, "stalled", {}, NOW + 4 * H);
		life.archive(d, id, NOW + 5 * H);
		expect(t).toMatchObject({ state: "todo", archived: true, stalls: 2 });
		expect(t.stalledAt).toBeUndefined();
	});

	test("with stalling off, nothing stalls, warns or reminds", () => {
		const { d, t } = working();
		m.setStall(d, { on: false });
		expect(life.stallsAt(d, t)).toBeUndefined();
		expect(life.stallWarning(d, t, day(10))).toBe(false);
		expect(life.tick(d, day(10))).toBe(false);
		expect(t.state).toBe("working");
	});
});

describe("due-date reminders", () => {
	// NOW is Saturday, Nov 14 2026, at noon; due Wednesday the 18th at 17:00.
	const at = (day: number, hour = 12) => new Date(2026, 10, day, hour, 0).getTime();
	function due(state: m.TaskState = "todo") {
		const { d, ids } = setup(["taxes"]);
		const id = ids[0]!;
		m.updateTask(d, id, { name: "taxes", due: "2026-11-18 17:00", desc: "", labels: {} }, NOW);
		if (state !== "inbox") life.transition(d, id, state, { until: at(30) }, NOW);
		return { d, id, t: m.findTask(d, id) };
	}

	test("a task not started is reminded from 3 days before, every day, until it's due; then Due now takes over", () => {
		const { d, t } = due();
		expect(life.dueRemindsAt(d, t)).toBe(at(15, 17));
		expect(life.dueWarning(d, t, at(15, 17) - 1)).toBe(false);
		expect(life.nextWake(d, NOW)).toBe(at(15, 17));
		expect(life.tick(d, at(15, 17) - 1)).toBe(false);
		expect(life.tick(d, at(15, 17))).toBe(true);
		expect(t).toMatchObject({ unread: true, unreadReason: "Due in 3 days · not started", dueRemindedAt: at(15, 17) });
		expect(life.dueWarning(d, t, at(15, 17))).toBe(true);
		life.markRead(t);
		life.tick(d, at(17, 17));
		expect(t.unreadReason).toBe("Due tomorrow at 5:00 PM · not started");
		// The next would be at the due moment itself: its arrival is announced instead.
		expect(life.dueRemindsAt(d, t)).toBeUndefined();
		life.tick(d, at(18, 17));
		expect(t.unreadReason).toBe("Due now");
		expect(life.dueWarning(d, t, at(18, 17))).toBe(false);
	});

	test("only the Inbox and To do remind, but every open task warns until it's settled; a new due date starts over; settings change or stop it", () => {
		expect(life.dueRemindsAt(due("inbox").d, due("inbox").t)).toBe(at(15, 17));
		for (const state of ["working", "snoozed", "watching"] as const) {
			const { d, t } = due(state);
			expect(life.dueRemindsAt(d, t)).toBeUndefined();
			expect(life.dueWarning(d, t, at(17))).toBe(true);
		}
		const settled = due("settled");
		expect(life.dueRemindsAt(settled.d, settled.t)).toBeUndefined();
		expect(life.dueWarning(settled.d, settled.t, at(17))).toBe(false);
		const { d, id, t } = due();
		life.tick(d, at(16));
		expect(t.dueRemindedAt).toBe(at(16));
		m.updateTask(d, id, { name: "taxes", due: "2026-11-25", desc: "", labels: {} }, at(16));
		expect(t.dueRemindedAt).toBeUndefined();
		// A date without a time, set 8½ days ahead: halfway, in whole days (4), before the start of its day.
		expect(life.dueRemindsAt(d, t)).toBe(new Date(2026, 10, 21).getTime());
		m.setDueSoon(d, { before: 7 * 24 * 60, remindEvery: null });
		life.tick(d, at(19));
		expect(t.unreadReason).toBe("Due in 6 days · not started");
		expect(life.dueRemindsAt(d, t)).toBeUndefined();
		m.setDueSoon(d, { on: false });
		expect(life.dueWarning(d, t, at(24))).toBe(false);
		expect(() => m.setDueSoon(d, { before: 30 })).toThrow("Reminders start 1 hour to 30 days before a task is due.");
	});
});

describe("due-date warning window", () => {
	test("a date without a time counts whole days back from the start of its day; a time, from that time", () => {
		expect(life.dueWindowStart("2026-12-10", 3 * 24 * 60)).toBe(new Date(2026, 11, 7).getTime());
		expect(life.dueWindowStart("2026-12-10", 14 * 24 * 60)).toBe(new Date(2026, 10, 26).getTime());
		expect(life.dueWindowStart("2026-12-10", 4 * 60)).toBe(new Date(2026, 11, 9, 20).getTime());
		expect(life.dueWindowStart("2026-12-10T17:00", 3 * 24 * 60)).toBe(new Date(2026, 11, 7, 17).getTime());
		// Across the end of daylight saving time (Nov 1 2026), still midnight.
		expect(life.dueWindowStart("2026-11-03", 3 * 24 * 60)).toBe(new Date(2026, 9, 31).getTime());
	});

	test("automatic: a task in front of you 2 weeks warns for the last week; its own Warn wins; the clock wakes for it", () => {
		const { d, ids } = setup(["Dayton Property Tax"]);
		const id = ids[0]!;
		const day = (n: number, h = 0) => new Date(2026, 11, n, h).getTime();
		// Appeared Nov 26, 14 days before it's due on Dec 10.
		m.updateTask(d, id, { name: "Dayton Property Tax", due: "2026-12-10", desc: "", labels: {} }, new Date(2026, 10, 26, 9).getTime());
		const t = m.findTask(d, id);
		expect(life.warnWindow(d, t)).toBe(7 * 24 * 60);
		expect(life.warnsAt(d, t)).toBe(day(3));
		expect(life.dueWarning(d, t, day(3) - 1)).toBe(false);
		expect(life.dueWarning(d, t, day(3))).toBe(true);
		life.transition(d, id, "working", {}, day(5));
		expect(life.dueWarning(d, t, day(8))).toBe(true);
		expect(life.warnsSince(d, day(2, 23), day(3))).toBe(true);
		expect(life.warnsSince(d, day(3), day(3, 1))).toBe(false);
		// Its own: 3 days, from Dec 7 at midnight.
		m.setWarnBefore(d, id, 3 * 24 * 60, day(1));
		expect(life.warnsAt(d, t)).toBe(day(7));
		m.setWarnBefore(d, id, null, day(1));
		expect(life.warnsAt(d, t)).toBe(day(3));
		expect(() => m.setWarnBefore(d, id, 30, day(1))).toThrow("A task warns 1 hour to 30 days before it's due.");
		// Never less than Settings' Start warning, never more than 30 days.
		m.updateTask(d, id, { name: "Dayton Property Tax", due: "2026-12-11", desc: "", labels: {} }, day(9));
		expect(life.warnWindow(d, t)).toBe(3 * 24 * 60);
		m.updateTask(d, id, { name: "Dayton Property Tax", due: "2027-12-10", desc: "", labels: {} }, day(9));
		expect(life.warnWindow(d, t)).toBe(30 * 24 * 60);
	});
});

describe("what Delete must be told", () => {
	test("whether the tasks under it go, only when it has some; neither answer is a default", () => {
		const { d, ids } = setup();
		const [a, b] = ids as [number, number];
		m.findTask(d, b).relations.push({ task: a, type: "parent" });
		expect(life.deleteNeeds(d, a, {})).toBe(`Pick what happens to the task under it (keep or delete) before deleting #${a}.`);
		expect(life.deleteNeeds(d, a, { subtasks: false })).toBeUndefined();
		expect(life.deleteNeeds(d, a, { subtasks: true })).toBeUndefined();
		// No subtasks: nothing to ask.
		expect(life.deleteNeeds(d, b, {})).toBeUndefined();
	});
});
