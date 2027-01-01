// Where tasks are and how they move: one state machine, modeled on T3 Code's thread list. A task
// is in one state, which is also its section: Inbox (not reviewed yet), To do, Working on,
// Scheduled (`snoozed`), Watching, Stalled or Settled (the middle five shown together under
// Progressing, Stalled last). Archived is a flag on top. Every change of state goes through `transition`, which
// allows only the moves in `TRANSITIONS`. You play the agent's part today: starting work is
// sending the agent a message, Done for now is the agent finishing its turn. Time and relations
// mark tasks unread, and only a hidden task moves when time comes, to its home: To do once you
// accepted it, else the Inbox. Time stalls a task left untouched; nothing settles a task but you.
import { waitingIn } from "./waiting";
import { describeRecurrence, isRecurrence, type Recurrence } from "@toolbelt/sdk";
import { dayOf, firstDayOfWeek, fullDate, timeOf, timeOfDay } from "./formats";
import { ME, addTask, addUpdate, CADENCE_UNITS, copiedLabels, MAX_STALL_MINUTES, deleteTask as dropTask, descendantsOf, dueAt, findTask, InvalidInput, parentOf, repeatingIn, ruleDateAfter, shiftDate, type Cadence, type Data, type Order, type Series, type StallSettings, type Task, type TaskState, type Watch } from "./model";


export type SectionId = "inbox" | "todo" | "working" | "snoozed" | "watching" | "stalled" | "settled";

/** Where a task comes back to: To do once it's accepted, else the Inbox. */
export const homeOf = (task: Pick<Task, "accepted">): "todo" | "inbox" => (task.accepted ? "todo" : "inbox");

/** The sections whose order is the person's. */
export const ARRANGED: readonly (keyof Order)[] = ["inbox", "todo", "working"];
export const arranged = (section: string): section is keyof Order => (ARRANGED as readonly string[]).includes(section);

/** The task's section, from its state (archived tasks show in none). */
export function sectionOf(task: Task): SectionId {
	return task.state;
}

/**
 * Tasks in a section, in its order: the person's for Inbox, To do and Working on, longest stalled first for
 * Stalled, next check-in for Watching (no reminder last), start date for Scheduled, newest first for
 * Settled.
 */
export function inSection(data: Data, section: SectionId): Task[] {
	const tasks = data.tasks.filter((t) => !t.archived && sectionOf(t) === section);
	if (section === "watching") return tasks.sort((a, b) => (a.watch?.next ?? Infinity) - (b.watch?.next ?? Infinity) || (a.watch?.since ?? 0) - (b.watch?.since ?? 0) || a.id - b.id);
	if (section === "snoozed") return tasks.sort((a, b) => (a.snoozedUntil ?? 0) - (b.snoozedUntil ?? 0) || a.id - b.id);
	if (section === "settled") return tasks.sort((a, b) => (b.settledAt ?? 0) - (a.settledAt ?? 0) || b.id - a.id);
	if (section === "stalled") return tasks.sort((a, b) => (a.stalledAt ?? 0) - (b.stalledAt ?? 0) || a.id - b.id);
	const order = data.order[section as keyof Order];
	const rank = (t: Task) => {
		const i = order.indexOf(t.id);
		return i < 0 ? Number.MAX_SAFE_INTEGER : i;
	};
	return tasks.sort((a, b) => rank(a) - rank(b) || a.id - b.id);
}

const fail = (message: string): never => {
	throw new InvalidInput(message);
};

// ── order ───────────────────────────────────────────────────────────────

const without = (list: number[], id: number) => list.filter((x) => x !== id);

/** Puts `id` into an order list before `before` (the end when null or not listed), visible ids first. */
function place(data: Data, key: keyof Order, id: number, before: number | null) {
	// Keep the list in the order the person sees, so positions mean what they look like.
	const shown = inSection(data, key).map((t) => t.id).filter((x) => x !== id);
	const rest = data.order[key].filter((x) => x !== id && !shown.includes(x));
	const at = before === null ? -1 : shown.indexOf(before);
	shown.splice(at < 0 ? shown.length : at, 0, id);
	data.order[key] = [...shown, ...rest];
}

const toTop = (data: Data, key: keyof Order, id: number) => {
	data.order[key] = [id, ...without(data.order[key], id)];
};

// ── work sessions ───────────────────────────────────────────────────────

function endSession(task: Task, now: number) {
	const open = task.sessions.at(-1);
	if (open && open.end === undefined) open.end = now;
}

/** Total time worked on a task, including a session still running. */
export const timeSpent = (task: Task, now: number) => task.sessions.reduce((sum, s) => sum + Math.max(0, (s.end ?? now) - s.start), 0);

/** Time worked on a task by who worked it (`ME` or an agent's name), in the order they first did. */
export function timeBy(task: Task, now: number): Map<string, number> {
	const by = new Map<string, number>();
	for (const s of task.sessions) by.set(s.by, (by.get(s.by) ?? 0) + Math.max(0, (s.end ?? now) - s.start));
	return by;
}

/** When the current work session started, while the task is being worked on. */
export const workingSince = (task: Task) => (task.state === "working" && task.held === undefined ? task.sessions.at(-1)?.start : undefined);

// ── unread ──────────────────────────────────────────────────────────────

const touch = (task: Task, now: number) => {
	task.updated = now;
};

export function markUnread(task: Task, reason: string) {
	if (task.state === "settled" || task.archived) return;
	task.unread = true;
	task.unreadReason = reason;
}

export function markRead(task: Task) {
	task.unread = false;
	delete task.unreadReason;
}

// ── the state machine ───────────────────────────────────────────────────

/**
 * Every move a task can make, from each state; nothing else is possible. It drives the keys a
 * row offers, the drawer's Workflow, drags, the popover's lines and the clock. P starts work from the
 * Inbox and To do and otherwise goes one step back: to To do from Working on and Stalled, and to
 * the task's home from Scheduled, Watching and Settled. T accepts a task into To do; Back to Inbox
 * un-accepts one. Z, W and S put it in Scheduled, Watching or Settled; ⇧P marks a task you're
 * working on stalled (the clock does it too). A stalled task goes back to Working on when you
 * touch it: write an update or edit it. Scheduled → Scheduled and Watching → Watching pick a new time.
 */
export const TRANSITIONS: Record<TaskState, readonly TaskState[]> = {
	inbox: ["working", "todo", "snoozed", "watching", "settled"],
	todo: ["working", "inbox", "snoozed", "watching", "settled"],
	working: ["todo", "inbox", "snoozed", "watching", "stalled", "settled"],
	stalled: ["working", "todo", "inbox", "snoozed", "watching", "settled"],
	snoozed: ["todo", "inbox", "snoozed", "watching", "settled"],
	watching: ["todo", "watching", "settled"],
	settled: ["todo", "inbox", "watching"],
};

/** The states in the order the list and the drawer's Workflow show them. */
export const STATES: readonly TaskState[] = ["inbox", "todo", "working", "snoozed", "watching", "stalled", "settled"];

export const canTransition = (from: TaskState, to: TaskState) => TRANSITIONS[from].includes(to);

/** Why a task can't move to `to`, naming the key that gets it there; undefined when it can. */
export function refusal(task: Task, to: TaskState): string | undefined {
	if (task.archived) return "Unarchive it first (A).";
	if (canTransition(task.state, to)) return undefined;
	if (task.state === to) return to === "inbox" ? "Already in the Inbox." : to === "todo" ? "Already in To do." : to === "working" ? "Already working on it." : to === "stalled" ? "Already stalled." : "Already settled.";
	if (to === "stalled") return "Only a task you're working on can stall.";
	const back = homeOf(task) === "todo" ? "To do" : "the Inbox";
	if (to === "working") return `Bring it back to ${back} first (P), then start working on it.`;
	if (to === "snoozed") return task.state === "settled" ? "Reopen it first (P), then schedule it." : "Stop watching it first (P), then schedule it.";
	if (to === "inbox") return "Stop watching it first (P), then send it back to the Inbox.";
	return "That move isn't possible from here.";
}

export type TransitionOptions = {
	/** Into Scheduled: when it comes back (epoch ms, in the future). */
	until?: number;
	/** Into Scheduled: where it comes back to, To do (accepted) or the Inbox; unset keeps its home. */
	accept?: boolean;
	/** Into Watching: who it waits on, the schedule, and a note for a check-in. */
	watch?: WatchInput;
	/**
	 * Into the Inbox or To do: why it's back, for its unread line (default: where it came from).
	 * Into Stalled: why it stalled; it's then unread (the clock), else read (you chose it).
	 */
	reason?: string;
	/** Into the Inbox, To do or Working on: the task it goes before (default: the top). */
	before?: number | null;
	/** Watching → To do because a check-in came due: keep the watch, so W is that check-in. */
	keepWatch?: boolean;
	/** Into Working on: who works on it (`ME`, the default, or an agent's name). */
	by?: string;
};

/** Back in the Inbox or To do: unread, saying why, and why it came back kept after it's read. */
function cameBack(task: Task, reason: string, now: number) {
	markUnread(task, reason);
	task.cameBack = { reason, at: now };
}

/** The unread reason of a move back to the Inbox or To do, by where it came from. */
const BACK: Record<TaskState, string> = {
	inbox: "",
	todo: "Back from To do",
	working: "Back from Working on",
	stalled: "Back from Stalled",
	snoozed: "Back from Scheduled",
	watching: "Back from Watching",
	settled: "Reopened from Settled",
};

/**
 * The one way a task changes state. Refuses moves not in `TRANSITIONS` and archived tasks, then:
 * - into Working on: a work session starts, it's read and touched, and any watch ends;
 * - into Stalled: counted, with when it stalled; unread with `reason`, else read;
 * - into the Inbox: unread, saying why, and no longer accepted; a work session ends;
 * - into To do: accepted; read from the Inbox (you just accepted it), else unread, saying why;
 *   leaving Watching ends the watch (unless a check-in brought it back, `keepWatch`);
 * - into Scheduled: until `until`, accepted or not as `accept` says; into Watching: the watch
 *   (`watchInto`), accepted;
 * - into Settled: read, any schedule or watch ends, and tasks it blocked or its parent may become
 *   unread.
 */
export function transition(data: Data, id: number, to: TaskState, opts: TransitionOptions, now: number) {
	const task = findTask(data, id);
	const refused = refusal(task, to);
	if (refused) fail(refused);
	if (to === "snoozed" && !(opts.until !== undefined && opts.until > now)) fail("Choose a time in the future.");
	const watching = to === "watching" ? checkWatch(opts.watch ?? {}, now) : undefined;
	const from = task.state;
	// Why it came back holds until it moves again.
	delete task.cameBack;
	delete task.anyway;
	delete task.held;
	endSession(task, now);
	if (from === "settled") delete task.settledAt;
	// How it ended goes with Settled; a link's policy sets it again after settling it so.
	delete task.outcome;
	if (from === "snoozed") delete task.snoozedUntil;
	if (from === "stalled") {
		delete task.stalledAt;
		delete task.remindedAt;
	}
	const placeAt = (key: keyof Order) => (opts.before === undefined || opts.before === null ? toTop(data, key, id) : place(data, key, id, opts.before));
	switch (to) {
		case "working":
			delete task.watch;
			task.state = "working";
			task.sessions.push({ start: now, by: opts.by ?? ME });
			task.touched = now;
			// Started with something it needs still open: it's being worked on anyway.
			if (waitingIn(data).needs.has(id)) task.anyway = true;
			markRead(task);
			placeAt("working");
			break;
		case "stalled":
			task.state = "stalled";
			task.stalledAt = task.remindedAt = now;
			task.stalls = (task.stalls ?? 0) + 1;
			if (opts.reason) markUnread(task, opts.reason);
			else markRead(task);
			break;
		case "inbox":
			delete task.accepted;
			task.state = "inbox";
			placeAt("inbox");
			cameBack(task, opts.reason ?? BACK[from], now);
			break;
		case "todo":
			if (from === "watching" && !opts.keepWatch) delete task.watch;
			task.state = "todo";
			placeAt("todo");
			if (from === "inbox" && !opts.reason) markRead(task);
			else cameBack(task, opts.reason ?? BACK[from], now);
			break;
		case "snoozed":
			task.state = "snoozed";
			task.snoozedUntil = opts.until;
			if (opts.accept === true) task.accepted = true;
			else if (opts.accept === false) delete task.accepted;
			break;
		case "watching":
			watchInto(data, task, watching!, opts.watch?.note, now);
			break;
		case "settled":
			task.state = "settled";
			task.settledAt = now;
			delete task.watch;
			markRead(task);
			rememberSpot(data, task);
			for (const key of ARRANGED) data.order[key] = without(data.order[key], id);
			afterSettle(data, task, now);
			break;
	}
	// Taking it on: To do, Working on, Stalled and Watching mean you accepted it.
	if (to === "todo" || to === "working" || to === "stalled" || to === "watching") task.accepted = true;
	touch(task, now);
	if (from === "settled") giveBack(data, task, now);
}

// ── flags and order ─────────────────────────────────────────────────────

/**
 * Archived is a flag, not a state: the task keeps its state underneath. A running work session
 * stops, so a task in Working on or Stalled waits in To do underneath.
 */
export function archive(data: Data, id: number, now: number) {
	const task = findTask(data, id);
	endSession(task, now);
	if (task.state === "working" || task.state === "stalled") task.state = "todo";
	delete task.stalledAt;
	delete task.remindedAt;
	task.archived = true;
	task.archivedAt = now;
	delete task.cameBack;
	markRead(task);
	touch(task, now);
	if (endsWithArchive(data, task)) seriesOf(data, task)!.ended = task.series!.date.slice(0, 10);
}

/**
 * Whether archiving `task` ends its series: it's the open newest occurrence of one that repeats as
 * soon as it's settled, which only settling it would go on from.
 */
export function endsWithArchive(data: Data, task: Task): boolean {
	const s = seriesOf(data, task);
	return !!s && s.from === "immediate" && !s.ended && task.state !== "settled" && newestOf(data, s.id) === task;
}

export function unarchive(data: Data, id: number, now: number) {
	const task = findTask(data, id);
	task.archived = false;
	delete task.archivedAt;
	if (task.state === "inbox" || task.state === "todo") toTop(data, task.state, id);
	touch(task, now);
}

// ── putting a workflow back (revert) ────────────────────────────────────

/** Where a task is in its workflow: its state and what goes with it. What a revert puts back. */
export type Workflow = Pick<Task, "state" | "accepted" | "snoozedUntil" | "watch" | "settledAt" | "stalledAt" | "remindedAt" | "outcome">;
const WORKFLOW_KEYS = ["accepted", "snoozedUntil", "watch", "settledAt", "stalledAt", "remindedAt", "outcome"] as const;

export function workflowOf(task: Task): Workflow {
	const w: Workflow = { state: task.state };
	for (const key of WORKFLOW_KEYS) if (task[key] !== undefined) (w as any)[key] = structuredClone(task[key]);
	return w;
}

/** Whether a task's workflow is still `w`: the same state, start date and watch. */
export const sameWorkflow = (task: Task, w: Workflow) =>
	JSON.stringify([task.state, task.snoozedUntil, task.watch?.on, task.watch?.next]) === JSON.stringify([w.state, w.snoozedUntil, w.watch?.on, w.watch?.next]);

/**
 * Puts a task's workflow back to `w`, exactly, instead of moving it through `TRANSITIONS`: the
 * revert of a change undoes that change, whichever move made it. A work session ends or starts as
 * it would; the Inbox, To do and Working on take it at the top. Refuses archived tasks, a start date or check-in
 * that has passed since (the clock would move it on at once), and Stalled while stalling is off.
 * Tasks the change made ready or marked unread stay as they are.
 */
export function restoreWorkflow(data: Data, id: number, w: Workflow, now: number) {
	const task = findTask(data, id);
	if (task.archived) fail("Unarchive it first (A).");
	if (w.state === "snoozed" && !(w.snoozedUntil !== undefined && w.snoozedUntil > now)) fail("Its snooze would have ended already: snooze it again (Z).");
	if (w.state === "watching" && w.watch?.next !== undefined && w.watch.next <= now) fail("Its check-in has passed since: watch it again (W).");
	if (w.state === "stalled" && !data.stall.on) fail("Stalling is off in Settings.");
	endSession(task, now);
	for (const key of WORKFLOW_KEYS) delete task[key];
	Object.assign(task, structuredClone(w));
	// Recorded before To do existed, a workflow lacks the flag its state implies.
	if (task.state === "todo" || task.state === "working" || task.state === "stalled" || task.state === "watching") task.accepted = true;
	if (task.state === "working") {
		task.sessions.push({ start: now, by: ME });
		task.touched = now;
	}
	// Stalled since no earlier than its last touch, or it would resume at once.
	if (task.state === "stalled") task.stalledAt = Math.max(task.stalledAt ?? now, task.touched ?? 0);
	for (const key of ARRANGED) data.order[key] = without(data.order[key], id);
	if (arranged(task.state)) toTop(data, task.state, id);
	touch(task, now);
}

/** Up or down one place within the Inbox, To do or Working on. */
export function move(data: Data, id: number, by: -1 | 1, now: number) {
	const task = findTask(data, id);
	const section = sectionOf(task);
	if (!arranged(section))
		return fail(
			section === "snoozed"
				? "Scheduled tasks are ordered by start date."
				: section === "watching"
					? "Watched tasks are ordered by their next check-in."
					: section === "stalled"
						? "Stalled tasks are ordered by when they stalled."
						: "Settled tasks are ordered by when they were settled.",
		);
	const ids = inSection(data, section).map((t) => t.id);
	// Past the tasks that show under what they need instead of here.
	const { waits } = waitingIn(data);
	const i = ids.indexOf(id);
	let j = i + by;
	while (j >= 0 && j < ids.length && waits.has(ids[j]!)) j += by;
	if (j < 0 || j >= ids.length) return false;
	ids.splice(j, 0, ...ids.splice(i, 1));
	data.order[section] = [...ids, ...data.order[section].filter((x) => !ids.includes(x))];
	touch(task, now);
	return true;
}

/**
 * A drag into `section` before task `before`: within its own section it reorders (Inbox, To do,
 * Working on); into another it's that `transition`. Scheduled and Watching need a time, so a
 * drop into them is refused here; the plugin opens the Schedule or Watch dialog instead. A stalled
 * task goes back to Working on through an update, so that drop is refused too; the plugin opens
 * the update box for the next step.
 */
export function drop(data: Data, id: number, section: SectionId, before: number | null, now: number) {
	const task = findTask(data, id);
	if (section === task.state) {
		if (arranged(section)) place(data, section, id, before);
		return touch(task, now);
	}
	const refused = refusal(task, section);
	if (refused) fail(refused);
	if (section === "snoozed") fail("Choose Schedule to pick a start date.");
	if (section === "watching") fail("Choose Watch to pick when to check in.");
	if (section === "working" && task.state === "stalled") fail(NEXT_STEP);
	transition(data, id, section, { before: arranged(section) ? before : null }, now);
}

// ── watching ────────────────────────────────────────────────────────────

export const WEEKLY: Cadence = { n: 1, unit: "week" };

/** `ms` moved on by `k` cadences on the local calendar, keeping the time of day; month ends clamp. */
export function addCadence(ms: number, every: Cadence, k: number): number {
	const d = new Date(ms);
	if (every.unit === "month") {
		const month = d.getMonth() + every.n * k;
		const last = new Date(d.getFullYear(), month + 1, 0).getDate();
		return new Date(d.getFullYear(), month, Math.min(d.getDate(), last), d.getHours(), d.getMinutes()).getTime();
	}
	const days = every.n * k * (every.unit === "week" ? 7 : 1);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, d.getHours(), d.getMinutes()).getTime();
}

/** The first check-in of a repeating schedule after `after`, counted from `anchor`. */
export function nextCheck(anchor: number, every: Cadence, after: number): number {
	for (let k = 0; k < 100_000; k++) {
		const at = addCadence(anchor, every, k);
		if (at > after) return at;
	}
	return fail("That check-in schedule never comes round.");
}

/** The default first check-in: one cadence (a week) from today, at 9:00. */
export function defaultCheck(now: number, every: Cadence = WEEKLY): number {
	const d = new Date(now);
	return addCadence(new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 0).getTime(), every, 1);
}

/** "Every week", "Every 2 weeks", "Every month". */
export function cadenceLabel(every: Cadence) {
	return every.n === 1 ? `Every ${every.unit}` : `Every ${every.n} ${every.unit}s`;
}

/** A rough length of time: "less than a day", "3 days", "2 weeks", "4 months", "1 year". */
export function duration(ms: number) {
	const days = Math.floor(ms / 86_400_000);
	const n = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"}`;
	if (days < 1) return "less than a day";
	if (days < 14) return n(days, "day");
	if (days < 60) return n(Math.floor(days / 7), "week");
	if (days < 365) return n(Math.floor(days / 30), "month");
	return n(Math.floor(days / 365), "year");
}

/** "waiting on Cobra team for 3 weeks", or "watched for 3 weeks". */
export const watchingFor = (w: Watch, now: number) => (w.on ? `waiting on ${w.on} for ${duration(now - w.since)}` : `watched for ${duration(now - w.since)}`);

/** Why a check-in brought a task back, spelled out for its unread line. */
export function checkInReason(w: Watch, now: number) {
	return [
		"Time to check in",
		watchingFor(w, now),
		w.checked !== undefined ? `last checked ${duration(now - w.checked)} ago` : "not checked yet",
		w.every ? cadenceLabel(w.every).toLowerCase() : undefined,
	]
		.filter(Boolean)
		.join(" · ");
}

export type WatchInput = { on?: string; every?: Cadence; next?: number; note?: string };

function checkCadence(every: Cadence | undefined) {
	if (every === undefined) return undefined;
	if (!Number.isInteger(every.n) || every.n < 1 || every.n > 366 || !CADENCE_UNITS.includes(every.unit)) fail("Choose how often to check in.");
	return { n: every.n, unit: every.unit };
}

type CheckedWatch = { on?: string; every?: Cadence; next?: number };

/** A watch's input, checked before anything changes. */
function checkWatch(input: WatchInput, now: number): CheckedWatch {
	const every = checkCadence(input.every);
	if (input.next !== undefined && input.next <= now) fail("Choose a check-in time in the future.");
	if (every && input.next === undefined) fail("Choose when to check in first.");
	const on = input.on?.trim().slice(0, 200);
	return { ...(on && { on }), ...(every && { every }), ...(input.next !== undefined && { next: input.next }) };
}

/**
 * Into Watching (the `transition`). With `next` it comes back to To do then (and, with
 * `every`, on that schedule); without, only when you look. Watching → Watching changes the
 * watch. Watching a task a check-in brought back is that check: it's counted and logged as an
 * update, with `note` if any, and it keeps when watching started.
 */
function watchInto(data: Data, task: Task, input: CheckedWatch, note: string | undefined, now: number) {
	const was = task.watch;
	const checked = was !== undefined && task.state !== "watching";
	const w: Watch = { since: was?.since ?? now, checks: (was?.checks ?? 0) + (checked ? 1 : 0) };
	if (input.on) w.on = input.on;
	if (input.every) w.every = input.every;
	if (input.next !== undefined) {
		// A date on the old schedule keeps its anchor, so the day and time never drift.
		const every = input.every;
		const same = every && was?.every && was.anchor !== undefined && was.every.n === every.n && was.every.unit === every.unit;
		w.anchor = same && nextCheck(was!.anchor!, every!, input.next - 1) === input.next ? was!.anchor! : input.next;
		w.next = input.next;
	}
	if (checked) w.checked = now;
	else if (was?.checked !== undefined) w.checked = was.checked;
	task.watch = w;
	if (checked) {
		const text = `Checked in: still waiting${w.on ? ` on ${w.on}` : ""}.`;
		const extra = note?.trim();
		addUpdate(data, task.id, extra ? `${text}\n\n${extra}` : text, now);
	}
	task.state = "watching";
	markRead(task);
}

/**
 * The check-in a watched task proposes when it's watched again: the next date on its schedule,
 * a week from today for a one-off or a fresh watch, none when it had no reminders.
 */
export function nextOnSchedule(task: Task, now: number): number | undefined {
	const w = task.watch;
	if (w?.every && w.anchor !== undefined) return nextCheck(w.anchor, w.every, now);
	return w && w.next === undefined ? undefined : defaultCheck(now);
}

// ── stalling ────────────────────────────────────────────────────────────

/** What a stalled task needs to go back to Working on. */
export const NEXT_STEP = "Write the next step (↵) to get back to it.";

const MINUTE = 60_000;

/** The local midnight after `ms`. */
const nextMidnight = (ms: number) => {
	const d = new Date(ms);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
};
const weekend = (ms: number) => new Date(ms).getDay() % 6 === 0;

/** Time from `from` to `to` that counts: all of it, or without Saturdays and Sundays. */
export function elapsed(from: number, to: number, s: Pick<StallSettings, "weekends">): number {
	if (to <= from) return 0;
	if (s.weekends) return to - from;
	let ms = 0;
	for (let at = from; at < to; ) {
		const end = Math.min(to, nextMidnight(at));
		if (!weekend(at)) ms += end - at;
		at = end;
	}
	return ms;
}

/** The moment `ms` of counted time has passed since `from`. */
export function afterElapsed(from: number, ms: number, s: Pick<StallSettings, "weekends">): number {
	if (s.weekends) return from + ms;
	let left = ms;
	let at = from;
	// Weekdays at most a little over 1,000 days ahead: the settings stop at 30 days.
	for (let i = 0; i < 2_000; i++) {
		const end = nextMidnight(at);
		if (!weekend(at)) {
			if (at + left <= end) return at + left;
			left -= end - at;
		}
		at = end;
	}
	return at;
}

/** When a task you're working on was last touched (starting work counts). */
const touchedAt = (task: Task) => task.touched ?? workingSince(task) ?? task.updated;

/** When a task you're working on stalls if nobody touches it, while stalling is on. */
export function stallsAt(data: Data, task: Task): number | undefined {
	if (!data.stall.on || task.archived || task.state !== "working" || task.held !== undefined) return undefined;
	return afterElapsed(touchedAt(task), data.stall.after * MINUTE, data.stall);
}

/** Counted time since a task was last touched, in ms. */
export const untouched = (data: Data, task: Task, now: number) => elapsed(touchedAt(task), now, data.stall);

/** A task you're working on, untouched long enough to warn about (its row turns amber). */
export const stallWarning = (data: Data, task: Task, now: number) => data.stall.on && !task.archived && task.state === "working" && task.held === undefined && untouched(data, task, now) >= data.stall.warnAfter * MINUTE;

/** A length of time, roughly: "less than a minute", "45 minutes", "3 hours", "2 days". */
export function span(ms: number) {
	const n = (count: number, unit: string) => `${count} ${unit}${count === 1 ? "" : "s"}`;
	const minutes = Math.floor(ms / MINUTE);
	if (minutes < 1) return "less than a minute";
	if (minutes < 60) return n(minutes, "minute");
	if (minutes < 1440) return n(Math.floor(minutes / 60), "hour");
	return n(Math.floor(minutes / 1440), "day");
}

/** Why it stalled, for its unread line: "Stalled · untouched 3 days · stalled 2× before". */
export function stallReason(data: Data, task: Task, now: number) {
	const before = task.stalls ?? 0;
	return ["Stalled", `untouched ${span(untouched(data, task, now))}`, before ? `stalled ${before}× before` : undefined].filter(Boolean).join(" · ");
}

/** A reminder's unread line: "Still stalled · untouched 5 days · stalled for 2 days". */
export function reminderReason(data: Data, task: Task, now: number) {
	return ["Still stalled", `untouched ${span(untouched(data, task, now))}`, `stalled for ${span(elapsed(task.stalledAt ?? now, now, data.stall))}`].join(" · ");
}

/** When a stalled task is next marked unread to remind you, while reminders are on. */
export function remindsAt(data: Data, task: Task): number | undefined {
	if (!data.stall.on || data.stall.remindEvery === null || task.archived || task.state !== "stalled") return undefined;
	return afterElapsed(task.remindedAt ?? task.stalledAt ?? task.updated, data.stall.remindEvery * MINUTE, data.stall);
}

/**
 * Stalled tasks touched since they stalled (an update written or edited, the task edited) go back
 * to the top of Working on. Returns their ids.
 */
export function resumeTouched(data: Data, now: number): number[] {
	const resumed: number[] = [];
	for (const task of data.tasks)
		if (task.state === "stalled" && !task.archived && task.touched !== undefined && task.touched > (task.stalledAt ?? Infinity)) {
			transition(data, task.id, "working", {}, now);
			resumed.push(task.id);
		}
	return resumed;
}

// ── waiting ─────────────────────────────────────────────────────────────

/**
 * Tasks in Working on that wait for something they need (waiting.ts) stop counting: their work
 * session ends and they don't stall. Once nothing holds them up, work goes on from there, by whoever
 * worked on it, as if just touched. Returns whether anything changed.
 */
export function syncHeld(data: Data, now: number): boolean {
	const { waits } = waitingIn(data);
	let changed = false;
	for (const task of data.tasks) {
		const held = task.state === "working" && waits.has(task.id);
		if (held === (task.held !== undefined)) continue;
		changed = true;
		if (held) {
			endSession(task, now);
			task.held = now;
		} else {
			delete task.held;
			if (task.state !== "working" || task.archived) continue;
			task.sessions.push({ start: now, by: task.sessions.at(-1)?.by ?? ME });
			task.touched = now;
		}
	}
	return changed;
}

// ── settling ────────────────────────────────────────────────────────────

/** What a task needs (`blocks` relations held by the needed task), and its children. */
const blockersOf = (data: Data, id: number) => data.tasks.filter((t) => t.relations.some((r) => r.type === "blocks" && r.task === id));
const childrenOf = (data: Data, id: number) => data.tasks.filter((t) => t.relations.some((r) => r.type === "parent" && r.task === id));

function afterSettle(data: Data, settled: Task, now: number) {
	// Tasks that needed it, now that everything they need is settled.
	for (const r of settled.relations.filter((r) => r.type === "blocks")) {
		const blocked = data.tasks.find((t) => t.id === r.task);
		if (blocked && blockersOf(data, blocked.id).every((b) => b.state === "settled")) markUnread(blocked, `Ready: #${settled.id} is settled, nothing it needs is open`);
	}
	// Its parent: a settled subtask is work on it; once every child is settled, it's unread.
	for (const r of settled.relations.filter((r) => r.type === "parent")) {
		const parent = data.tasks.find((t) => t.id === r.task);
		if (parent) parent.touched = now;
		if (parent && childrenOf(data, parent.id).every((c) => c.state === "settled")) markUnread(parent, "All subtasks are settled");
	}
}

// ── due dates ───────────────────────────────────────────────────────────

const startOfDay = (ms: number) => {
	const d = new Date(ms);
	return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** How soon a due date comes, in words: "due today at 5:00 PM", "due tomorrow", "due in 7 days", "overdue". */
export function dueIn(due: string, now: number): string {
	if (dueAt(due) < now) return "overdue";
	const [y, m, d] = due.split("T")[0]!.split("-").map(Number);
	const days = Math.round((new Date(y!, m! - 1, d!).getTime() - startOfDay(now)) / 86_400_000);
	const time = timeOf(due);
	const at = time ? ` at ${time}` : "";
	return days <= 0 ? `due today${at}` : days === 1 ? `due tomorrow${at}` : `due in ${days} days`;
}

/** Why a schedule ending brought a task back: "Start date arrived · due in 7 days". */
const startReason = (task: Task, now: number) => ["Start date arrived", task.due ? dueIn(task.due, now) : undefined].filter(Boolean).join(" · ");

/** A due-date reminder's unread line: "Due in 3 days · not started". */
export const dueReason = (task: Task, now: number) => `${capital(dueIn(task.due!, now))} · not started`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * When a task not started yet (in the Inbox or To do) is next reminded that its due date nears,
 * while reminders are on: once it's `before` ahead of the due moment, then every `remindEvery`,
 * never at or after the due moment itself (its arrival is announced instead).
 */
export function dueRemindsAt(data: Data, task: Task): number | undefined {
	const s = data.dueSoon;
	if (!s.on || !task.due || task.archived || (task.state !== "inbox" && task.state !== "todo")) return undefined;
	const due = dueAt(task.due);
	const start = dueWindowStart(task.due, warnWindow(data, task));
	const last = task.dueRemindedAt;
	const at = last === undefined || last < start ? start : s.remindEvery === null ? undefined : last + s.remindEvery * MINUTE;
	return at !== undefined && at < due ? at : undefined;
}

/**
 * When a due date's reminder window opens, `before` minutes ahead: of its time, or for a date
 * without one, of the start of its day, counting whole days on the calendar (3 days before
 * Dec 10 opens Dec 7 at midnight, as the row says "In 3 days").
 */
export function dueWindowStart(due: string, before: number): number {
	const [day, time] = due.split("T") as [string, string?];
	if (time) return dueAt(due) - before * MINUTE;
	const [y, m, d] = day.split("-").map(Number);
	const days = Math.floor(before / DAY_MINUTES);
	return new Date(y!, m! - 1, d! - days).getTime() - (before - days * DAY_MINUTES) * MINUTE;
}
const DAY_MINUTES = 24 * 60;

/**
 * How long before its due date a task starts warning, in minutes: its own `warnBefore`, else
 * halfway from when it got that date (`dueSince`, else `created`) to the date, but never less than
 * Settings' Start warning nor more than 30 days. For a date without a time, whole days (rounded), counted to
 * the start of its day. A task that's been in front of you 2 weeks warns for the last week.
 */
export function warnWindow(data: Data, task: Task): number {
	if (task.warnBefore !== undefined) return task.warnBefore;
	return autoWarnWindow(data, task);
}

/** The window `warnWindow` works out when the task sets none. */
export function autoWarnWindow(data: Data, task: Task): number {
	const min = data.dueSoon.before;
	if (!task.due) return min;
	const timed = task.due.includes("T");
	const since = task.dueSince ?? task.created;
	const target = timed ? dueAt(task.due) : dueWindowStart(task.due, 0);
	let half = Math.floor((target - since) / 2 / MINUTE);
	if (!timed) half = Math.round(half / DAY_MINUTES) * DAY_MINUTES;
	return Math.min(MAX_STALL_MINUTES, Math.max(min, half));
}

/** When a task's warning starts (its title and Due cell turn amber), with reminders on and a due date. */
export function warnsAt(data: Data, task: Task): number | undefined {
	return data.dueSoon.on && task.due ? dueWindowStart(task.due, warnWindow(data, task)) : undefined;
}

/**
 * An open task whose due date is near (inside the reminder window): its title and Due cell turn
 * amber, in every workflow state, until it's settled (or archived) or overdue.
 */
export function dueWarning(data: Data, task: Task, now: number): boolean {
	const s = data.dueSoon;
	if (!s.on || !task.due || task.archived || task.state === "settled") return false;
	return now < dueAt(task.due) && now >= warnsAt(data, task)!;
}

/** Whether an open task's due date started nearing after `from`, up to `to`: its row needs drawing again. */
export function warnsSince(data: Data, from: number, to: number): boolean {
	return data.tasks.some((t) => {
		const at = !t.archived && t.state !== "settled" ? warnsAt(data, t) : undefined;
		return at !== undefined && at > from && at <= to;
	});
}

// ── things that happen on their own ─────────────────────────────────────

/**
 * Schedules that ended, check-ins that came due, due dates that arrived or near, tasks that
 * stalled and stall reminders since the last look, and stalled tasks touched again. Only hidden
 * tasks move: a schedule ending (or a due date arriving early) brings a task to its home, and a
 * check-in to To do, still watched; everything else is marked unread, saying why. Returns whether
 * anything changed.
 */
export function tick(data: Data, now: number): boolean {
	let changed = resumeTouched(data, now).length > 0;
	// Before anything stalls: what waits doesn't.
	if (syncHeld(data, now)) changed = true;
	for (const task of data.tasks) {
		if (task.archived || task.state === "settled") continue;
		const due = task.due && task.dueAnnounced !== task.due && dueAt(task.due) <= now ? task.due : undefined;
		if (task.state === "snoozed" && (task.snoozedUntil! <= now || due)) {
			transition(data, task.id, homeOf(task), { reason: due ? "Due now" : startReason(task, now) }, now);
			// Its reason already says how soon it's due: that counts as this reminder.
			if (task.due) task.dueRemindedAt = now;
			changed = true;
		} else if (task.state === "watching" && ((task.watch?.next !== undefined && task.watch.next <= now) || due)) {
			const reason = due ? `Due now · ${watchingFor(task.watch!, now)}` : checkInReason(task.watch!, now);
			transition(data, task.id, "todo", { reason, keepWatch: true }, now);
			changed = true;
		} else if (due) {
			markUnread(task, "Due now");
			changed = true;
		}
		if (due) task.dueAnnounced = due;
		const nears = dueRemindsAt(data, task);
		if (!due && nears !== undefined && nears <= now) {
			markUnread(task, dueReason(task, now));
			task.dueRemindedAt = now;
			changed = true;
		}
		const stalls = stallsAt(data, task);
		const reminds = remindsAt(data, task);
		if (stalls !== undefined && stalls <= now) {
			transition(data, task.id, "stalled", { reason: stallReason(data, task, now) }, now);
			changed = true;
		} else if (reminds !== undefined && reminds <= now) {
			markUnread(task, reminderReason(data, task, now));
			task.remindedAt = now;
			changed = true;
		}
	}
	// Repeating tasks whose next date came get that occurrence.
	if (extendSeries(data, now).length) changed = true;
	return changed;
}

/** The next moment `tick` has something to do, if any. */
export function nextWake(data: Data, now: number): number | undefined {
	let next: number | undefined;
	for (const t of data.tasks) {
		if (t.archived || t.state === "settled") continue;
		const times = [
			t.state === "snoozed" ? t.snoozedUntil : undefined,
			t.state === "watching" ? t.watch?.next : undefined,
			t.due && t.dueAnnounced !== t.due ? dueAt(t.due) : undefined,
			dueRemindsAt(data, t),
			// Its title and Due cell turn amber.
			warnsAt(data, t),
			stallsAt(data, t),
			remindsAt(data, t),
		];
		for (const at of times) if (at !== undefined && at > now && (next === undefined || at < next)) next = at;
	}
	for (const s of data.series) {
		const at = s.next ? appearsAt(s, s.next) : undefined;
		if (at !== undefined && at > now && (next === undefined || at < next)) next = at;
	}
	return next;
}

// ── repeating tasks ─────────────────────────────────────────────────────
//
// A series holds the rule; each occurrence is a task of its own naming its series, number and
// date. Nothing is made ahead of time: an occurrence is made when its date comes (its lead
// earlier, with due dates), copied from the newest one, and the series' next date moves on in
// the same step, so no date makes two. While the series runs, every date that comes gets its
// occurrence (after time away they're all there). Setting, changing or extending a rule never
// makes occurrences for days already past.

const pad2 = (n: number) => String(n).padStart(2, "0");
/** A local moment as a date like due dates: `YYYY-MM-DD`, with `THH:MM` when `time`. */
export function localStamp(ms: number, time: boolean): string {
	const d = new Date(ms);
	return time ? `${dayOf(ms)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}` : dayOf(ms);
}

const dayNumber = (date: string) => {
	const [y, m, d] = date.slice(0, 10).split("-").map(Number);
	return Math.round(Date.UTC(y!, m! - 1, d!) / 86_400_000);
};

/** When a date begins: its time, or 9:00 on a date alone. */
export const startOf = (date: string) => dueAt(date.includes("T") ? date : `${date}T09:00`);
/** When the series' occurrence on `date` appears: its start, `lead` earlier when occurrences are due on their date. */
export const appearsAt = (s: Series, date: string) => startOf(date) - (s.due ? s.lead : 0) * MINUTE;

/** The task's series, when it's an occurrence of one. */
export const seriesOf = (data: Data, task: Task): Series | undefined => (task.series ? data.series.find((s) => s.id === task.series!.id) : undefined);
/** A series' occurrences, by number. */
export const occurrencesOf = (data: Data, id: number): Task[] => data.tasks.filter((t) => t.series?.id === id).sort((a, b) => a.series!.n - b.series!.n);
/** A series' newest occurrence (the highest number): what the next one copies. */
export const newestOf = (data: Data, id: number): Task => occurrencesOf(data, id).at(-1)!;

/** A rule's pattern, without its end: what decides which dates, not when they stop. */
const pattern = (rule: Recurrence) => {
	const { until: _until, count: _count, ...rest } = rule;
	return JSON.stringify(rest);
};

/**
 * What comes next in a series: a date (`next`), the newest occurrence still to settle before the
 * next is dated (counting from settling), or nothing (`ended`: the rule has no dates left).
 */
export type Upcoming = { next: string } | { waiting: Task } | { ended: true };
export function upcoming(data: Data, s: Series, now: number): Upcoming {
	if (s.from === "immediate") return s.ended ? { ended: true } : { waiting: newestOf(data, s.id) };
	if (s.next) return { next: s.next };
	if (s.from === "settled") {
		const newest = newestOf(data, s.id);
		const day = `${localStamp(now, false)}${s.anchor.slice(10)}`;
		if (newest.state !== "settled" && ruleDateAfter(ruleOf(s), day, s.last, day)) return { waiting: newest };
	}
	return { ended: true };
}

/** How a series repeats, in words: its rule ("Every week"), or "As soon as it's settled". */
export const repeatWords = (s: Pick<Series, "rule">): string => (s.rule ? describeRecurrence(s.rule) : "As soon as it's settled");

/** A scheduled series' rule (every series but an `immediate` one has one). */
export const ruleOf = (s: Series): Recurrence => s.rule ?? fail("It repeats as soon as it's settled, not on a schedule.");

/**
 * The first day of the period `interval` periods after the one `day` is in (days; weeks from
 * the person's first day of the week; months; years): counting from settling, the period you settle in counts as done, and
 * the next occurrence falls in that one. "Every other Friday", settled on a Wednesday, is the
 * Friday two weeks on; "monthly on the 1st", the 1st of next month.
 */
export function periodAfter(rule: Recurrence, day: string): string {
	const [y, m, d] = day.slice(0, 10).split("-").map(Number) as [number, number, number];
	const n = rule.interval;
	const at = (yy: number, mm: number, dd: number) => localStamp(new Date(yy, mm - 1, dd).getTime(), false);
	if (rule.freq === "daily") return at(y, m, d + n);
	if (rule.freq === "weekly") return at(y, m, d - ((new Date(y, m - 1, d).getDay() - firstDayOfWeek() + 7) % 7) + 7 * n);
	if (rule.freq === "monthly") return at(y, m + n, 1);
	return at(y + n, 1, 1);
}

/**
 * Works the series' next date out afresh, never on a day already past: the schedule's first date
 * after its newest occurrence's, or, counting from settling, the rule's first date in the period
 * `interval` periods after the one the newest occurrence was settled in (none while it's open).
 */
function planNext(data: Data, s: Series, now: number) {
	if (s.from === "immediate") return void delete s.next;
	const rule = ruleOf(s);
	const newest = newestOf(data, s.id);
	const today = localStamp(now, false);
	let next: string | undefined;
	if (s.from === "schedule") next = ruleDateAfter(rule, s.anchor, s.last, newest.series!.date, today);
	else if (newest.state === "settled") {
		const day = `${localStamp(newest.settledAt ?? now, false)}${s.anchor.slice(10)}`;
		const from = periodAfter(rule, day);
		next = ruleDateAfter(rule, day, s.last, day, from > today ? from : today);
	}
	if (next) s.next = next;
	else delete s.next;
}

/**
 * A fresh task like `src` (name, description, the labels that copy into a series), due `due`, in
 * To do and unread for `reason`.
 */
function freshCopy(data: Data, src: Task, due: string | undefined, reason: string, now: number): Task {
	const t = addTask(data, { name: src.name, due: due ?? "", desc: src.desc, labels: copiedLabels(data, src.labels, "series") }, now);
	// Occurrences and their subtasks warn as early as the one they're copied from was set to.
	if (src.warnBefore !== undefined) t.warnBefore = src.warnBefore;
	// Its reason says how soon it's due: that counts as a reminder.
	if (t.due) t.dueRemindedAt = now;
	transition(data, t.id, "todo", { reason: [reason, t.due ? dueIn(t.due, now) : undefined].filter(Boolean).join(" · ") }, now);
	return t;
}

/** `from`'s subtasks (not archived), fresh, under `to`, their due dates moved by `shift` days; and theirs. */
function copySubtasks(data: Data, from: number, to: number, shift: number, reason: string, now: number, depth = 0) {
	if (depth > 32) return;
	for (const child of data.tasks.filter((t) => !t.archived && parentOf(data, t.id) === from)) {
		const kid = freshCopy(data, child, child.due ? shiftDate(child.due, shift) : undefined, reason, now);
		kid.relations.push({ task: to, type: "parent" });
		copySubtasks(data, child.id, kid.id, shift, reason, now, depth + 1);
	}
}

/**
 * The newest one's open subtasks (not settled, not archived) move under `to`, keeping everything
 * they have: what you didn't buy goes on the next list. Returns them.
 */
function moveOpenSubtasks(data: Data, from: number, to: number, now: number): number[] {
	const open = data.tasks.filter((t) => !t.archived && t.state !== "settled" && parentOf(data, t.id) === from);
	for (const t of open) {
		for (const r of t.relations) if (r.type === "parent" && r.task === from) r.task = to;
		t.updated = now;
	}
	return open.map((t) => t.id);
}

/**
 * The series' next occurrence: a fresh copy of its newest occurrence (name, description, the
 * labels that copy into a series, parent, and its subtasks: fresh, none, or its open ones moved over, as the series says), due on
 * its date when the series is, in To do and unread. Its date is the next one's, or today for a
 * series that makes it as soon as the newest is settled. The next date moves on: the schedule's
 * following date (even one already past, so none is skipped), or, counting from settling, none
 * until this one is settled.
 */
function makeOccurrence(data: Data, s: Series, now: number): Task {
	const from = newestOf(data, s.id);
	const date = s.next ?? localStamp(now, false);
	const n = s.last + 1;
	const reason = `Repeats · occurrence ${n}`;
	const copy = freshCopy(data, from, s.due ? date : undefined, reason, now);
	copy.series = { id: s.id, n, date };
	s.last = n;
	const parent = parentOf(data, from.id);
	if (parent !== undefined) copy.relations.push({ task: parent, type: "parent" });
	delete s.moved;
	const moved = s.subtasks === "open" ? moveOpenSubtasks(data, from.id, copy.id, now) : [];
	if (moved.length) s.moved = moved;
	if (s.subtasks === undefined) copySubtasks(data, from.id, copy.id, dayNumber(date) - dayNumber(from.series!.date), reason, now);
	const next = s.from === "schedule" ? ruleDateAfter(ruleOf(s), s.anchor, s.last, date) : undefined;
	if (next) s.next = next;
	else delete s.next;
	return copy;
}

/**
 * Where a settled occurrence stood in To do, by series, until its series makes the next one (in
 * the same change): the next takes its place. Not stored: after a restart it goes on top.
 */
const spots = new Map<number, number | null>();
function rememberSpot(data: Data, task: Task) {
	const s = seriesOf(data, task);
	if (!s || s.from !== "immediate") return;
	const at = data.order.todo.indexOf(task.id);
	if (at < 0) spots.delete(s.id);
	else spots.set(s.id, data.order.todo[at + 1] ?? null);
}

/**
 * The next occurrence of a series that repeats as soon as it's settled, made now its newest is:
 * read (settling it made it), where the settled one stood in To do or on top.
 */
function makeAtOnce(data: Data, s: Series, now: number): Task {
	const made = makeOccurrence(data, s, now);
	markRead(made);
	const before = spots.get(s.id);
	spots.delete(s.id);
	if (before !== undefined && (before === null || data.order.todo.includes(before))) place(data, "todo", made.id, before);
	return made;
}

/** Whether a series makes its next occurrence now: it repeats as soon as it's settled, goes on, and its newest is settled. */
const settledAndGoesOn = (data: Data, s: Series) => s.from === "immediate" && !s.ended && newestOf(data, s.id).state === "settled";

/**
 * Whether the newest occurrence of a series that repeats as soon as it's settled is still as it was
 * made: in To do, never worked on, no update, its name, description and labels the ones before
 * it has (those of its labels that copy into a series), nothing under it or related to it but the
 * subtasks it took over, each still open.
 */
function asMade(data: Data, s: Series, newest: Task, before: Task): boolean {
	const moved = s.moved ?? [];
	if (newest.archived || newest.state !== "todo" || newest.sessions.length || newest.updates.length) return false;
	if (newest.name !== before.name || newest.desc !== before.desc || JSON.stringify(newest.labels) !== JSON.stringify(copiedLabels(data, before.labels, "series"))) return false;
	if (newest.relations.some((r) => r.type !== "parent")) return false;
	return data.tasks.every((t) => t.id === newest.id || !t.relations.some((r) => r.task === newest.id) || (moved.includes(t.id) && !t.archived && t.state !== "settled"));
}

/**
 * Reopening the occurrence before the newest of a series that repeats as soon as it's settled,
 * while the newest is untouched, takes the newest away and gives its subtasks back: settled too
 * early. The series takes its number back.
 */
function giveBack(data: Data, task: Task, now: number) {
	const s = seriesOf(data, task);
	if (!s || s.from !== "immediate") return;
	const all = occurrencesOf(data, s.id);
	const newest = all.at(-1)!;
	if (all.at(-2) !== task || !asMade(data, s, newest, task)) return;
	for (const id of s.moved ?? []) for (const r of data.tasks.find((t) => t.id === id)?.relations ?? []) if (r.type === "parent" && r.task === newest.id) r.task = task.id;
	dropTask(data, newest.id, now);
	s.last = task.series!.n;
	delete s.moved;
}

/**
 * Every series whose next date came gets that occurrence, and so on until each next date is
 * ahead: after time away, every one that came is there. Counting from settling, a settled newest
 * occurrence dates the next. Returns the tasks made (at most 1,000 per call, so a rule can't run
 * away).
 */
export function extendSeries(data: Data, now: number): number[] {
	const made: number[] = [];
	for (const s of data.series) {
		if (s.from === "immediate") {
			if (settledAndGoesOn(data, s)) made.push(makeAtOnce(data, s, now).id);
			continue;
		}
		if (s.from === "settled" && !s.next) planNext(data, s, now);
		while (s.next && appearsAt(s, s.next) <= now && made.length < 1_000) made.push(makeOccurrence(data, s, now).id);
	}
	spots.clear();
	return made;
}

/**
 * Makes the series' next occurrence now, ahead of its date (Make now): the same occurrence its
 * date would make, still due on that date, read (the person made it); the next date moves on as
 * usual. Refused while there's no next date (counting from settling, until the newest is settled).
 */
export function makeNextNow(data: Data, id: number, now: number): Task {
	const s = seriesOf(data, findTask(data, id)) ?? fail("It isn't repeating.");
	const u = upcoming(data, s, now);
	if ("waiting" in u) fail(s.from === "immediate" ? `The next one comes as soon as you settle #${u.waiting.id}.` : `The next one is dated when you settle #${u.waiting.id}.`);
	if ("ended" in u) fail("Its series has nothing more to come.");
	const made = makeOccurrence(data, s, now);
	markRead(made);
	return made;
}

/**
 * When an occurrence made ahead of its time (Make now, or a long lead) would have appeared:
 * `appearsAt` its date, while that's still ahead and the occurrence can be scheduled until then
 * (not archived, settled or watched, nor scheduled until then already). Undefined otherwise, and
 * for occurrence 1, the task the series started from, which wasn't made.
 */
export function itsTime(data: Data, task: Task, now: number): number | undefined {
	const s = seriesOf(data, task);
	if (!s || s.from === "immediate" || task.series!.n === 1 || refusal(task, "snoozed")) return undefined;
	const at = appearsAt(s, task.series!.date);
	return at > now && !(task.state === "snoozed" && task.snoozedUntil === at) ? at : undefined;
}

/**
 * Schedule for its time: an occurrence made ahead of its time goes to Scheduled until it would have
 * appeared, keeping its number, date and everything added to it. Refused when `itsTime` has none.
 */
export function scheduleForItsTime(data: Data, id: number, now: number): number {
	const task = findTask(data, id);
	const at = itsTime(data, task, now);
	if (at === undefined) fail(seriesOf(data, task) ? "Its time has come already, or it can't be scheduled from here." : "It isn't repeating.");
	transition(data, id, "snoozed", { until: at }, now);
	return at!;
}

/**
 * Whether deleting `task` frees its date: it's the newest occurrence of a series that has others,
 * and its time hasn't come (it was made ahead). Then the date comes round again (`deleteTask`).
 */
export function freesItsDate(data: Data, task: Task, now: number): boolean {
	const s = seriesOf(data, task);
	if (!s || s.from === "immediate") return false;
	const all = occurrencesOf(data, s.id);
	return all.length > 1 && all.at(-1) === task && appearsAt(s, task.series!.date) > now;
}

/**
 * What Delete must be told before it can delete `id`, as the questions its dialog asks: whether
 * the tasks under it go too (when it has any), and, for the open one of a series that repeats as
 * soon as it's settled, whether a fresh one takes its place. Neither has a default: a choice that
 * reaches past the task named is the person's to make. Undefined when nothing is missing.
 */
export function deleteNeeds(data: Data, id: number, opts: { subtasks?: boolean; stop?: boolean }): string | undefined {
	const task = findTask(data, id);
	const under = descendantsOf(data, id).length;
	const atOnce = endsWithArchive(data, task) && occurrencesOf(data, task.series!.id).length > 1;
	const missing = [
		under && opts.subtasks === undefined ? `what happens to the ${under === 1 ? "task" : `${under} tasks`} under it (keep or delete)` : "",
		atOnce && opts.stop === undefined ? "whether its series starts a fresh one or stops" : "",
	].filter(Boolean);
	return missing.length ? `Pick ${missing.join(", and ")} before deleting #${id}.` : undefined;
}

/**
 * Deleting the newest occurrence ahead of its time (`freesItsDate`), keeping what's under it: the
 * open subtasks moved to it when it was made (`moved`) go back to the one before.
 */
export function goesBack(data: Data, task: Task, now: number): { to: number; ids: number[] } | undefined {
	if (!freesItsDate(data, task, now)) return undefined;
	const s = seriesOf(data, task)!;
	const ids = (s.moved ?? []).filter((id) => data.tasks.some((t) => t.id === id) && parentOf(data, id) === task.id);
	return ids.length ? { to: occurrencesOf(data, s.id).at(-2)!.id, ids } : undefined;
}

/**
 * Deletes a task (`model.deleteTask`). When that frees an occurrence's date (`freesItsDate`), the
 * series takes its number back (`last` is the newest remaining one's) and works its next date out
 * afresh, so that date makes a fresh occurrence, copied from the newest remaining one, when it
 * comes; a date whose time came while a later occurrence stood isn't made at once. Returns the
 * occurrence to come then, `{ n, date }`. `subtasks`: every task under it goes too, at every
 * level; otherwise its own subtasks stay, without a parent, and theirs stay under them.
 */
export function deleteTask(data: Data, id: number, now: number, opts: { subtasks?: boolean; stop?: boolean } = {}): { n: number; date: string } | undefined {
	const task = findTask(data, id);
	// The open newest one of a series that repeats as soon as it's settled: a fresh one takes its
	// place (made once the change is done, from the newest left), or with `stop` it ends there.
	const atOnce = endsWithArchive(data, task) && occurrencesOf(data, task.series!.id).length > 1 ? seriesOf(data, task) : undefined;
	const s = freesItsDate(data, task, now) ? seriesOf(data, task) : undefined;
	const back = opts.subtasks ? undefined : goesBack(data, task, now);
	for (const t of data.tasks) if (back?.ids.includes(t.id)) for (const r of t.relations) if (r.type === "parent" && r.task === id) (r.task = back.to), (t.updated = now);
	if (s) delete s.moved;
	// One under it may repeat (a repeating task has no repeating one above or below it): each goes
	// as Delete takes it alone, so a series ends with its last occurrence, or its date comes round.
	if (opts.subtasks) for (const { task: under } of descendantsOf(data, id).reverse()) deleteTask(data, under.id, now);
	dropTask(data, id, now);
	if (atOnce && opts.stop) atOnce.ended = newestOf(data, atOnce.id).series!.date.slice(0, 10);
	if (atOnce) delete atOnce.moved;
	if (!s) return undefined;
	s.last = newestOf(data, s.id).series!.n;
	planNext(data, s, now);
	for (let i = 0; s.from === "schedule" && s.next && appearsAt(s, s.next) <= now && i < 1_000; i++) {
		const next = ruleDateAfter(ruleOf(s), s.anchor, s.last, s.next);
		if (next) s.next = next;
		else delete s.next;
	}
	return s.next ? { n: s.last + 1, date: s.next } : undefined;
}

/**
 * What the repeat fields change: the rule (null stops it), what it counts from (`immediate`:
 * as soon as the newest is settled, without a rule), how early occurrences appear, and what
 * becomes of the newest one's subtasks (copied fresh, none, or its open ones moved over).
 */
export type RepeatInput = { rule?: Recurrence | null; from?: Series["from"]; lead?: number; subtasks?: "copy" | "none" | "open" };
export const REPEAT_SUBTASKS = ["copy", "none", "open"] as const;

/** Keeps the series' subtasks choice: copying is the default, so it isn't stored. */
function setSubtasks(s: Series, choice: RepeatInput["subtasks"]) {
	if (choice === "copy") delete s.subtasks;
	else if (choice) s.subtasks = choice;
}

/** The longest lead: occurrences appear at most a year early. */
export const MAX_LEAD = 366 * 1440;

const shortDate = fullDate;

/**
 * Sets, changes or stops a task's repeat.
 * - A first rule makes the task occurrence 1 of a new series, right where it is: dated its due
 *   date (or its start, or today), with the next date the rule's first after that, not already
 *   past. With a due date, occurrences get due dates, and appear as early as this one does.
 * - On an occurrence, it changes the series (every occurrence shows the same rule): a new
 *   pattern counts from the newest occurrence; the next date is worked out afresh, never on a day
 *   already past. The end can't come before an occurrence that exists.
 * - Null stops it: a series of one goes (the task is a plain task again); otherwise the rule
 *   ends with the newest occurrence, which can be changed again later.
 */
export function setTaskRepeat(data: Data, id: number, input: RepeatInput, now: number) {
	const task = findTask(data, id);
	if (input.rule !== undefined && input.rule !== null && !isRecurrence(input.rule)) fail("That isn't a rule OnTrack can repeat by.");
	if (input.from !== undefined && input.from !== "schedule" && input.from !== "settled" && input.from !== "immediate") fail("Count from the schedule or from settling, or repeat as soon as it's settled.");
	if (input.lead !== undefined && !(Number.isInteger(input.lead) && input.lead >= 0 && input.lead <= MAX_LEAD)) fail("Occurrences appear on their date or up to a year early.");
	if (input.subtasks !== undefined && !(REPEAT_SUBTASKS as readonly string[]).includes(input.subtasks)) fail("Copy all subtasks fresh, have no subtasks, or move the open ones only.");
	// A rule given with as soon as it's settled would mean two things: that choice has no rule.
	const atOnce = input.from === "immediate" && input.rule !== null;
	const s = seriesOf(data, task);
	if (!s) {
		if (input.rule === null) return;
		const clash = repeatingIn(data, parentOf(data, id) ?? id, "above") ?? repeatingIn(data, id, "below");
		if (clash) fail(`#${clash.id} repeats already: subtasks repeat with their parent, so one can't sit under the other.`);
		if (atOnce) {
			// No dates: it's dated today, and the next is made when it's settled. A list starts moving what's left open on.
			const date = localStamp(now, false);
			const series: Series = { id: data.nextSeriesId++, from: "immediate", due: false, lead: 0, anchor: date, last: 1 };
			setSubtasks(series, input.subtasks ?? "open");
			data.series.push(series);
			task.series = { id: series.id, n: 1, date };
			task.updated = now;
			return;
		}
		const rule = input.rule ?? fail("Choose how it repeats first.");
		const due = !!task.due;
		const date = task.due ?? (task.state === "snoozed" && task.snoozedUntil ? localStamp(task.snoozedUntil, true) : localStamp(now, false));
		if (rule.until && rule.until < date.slice(0, 10)) fail(`It would end before this task's date, ${shortDate(date)}.`);
		const early = due && task.state === "snoozed" && task.snoozedUntil ? Math.max(0, Math.round((startOf(task.due!) - task.snoozedUntil) / MINUTE)) : 0;
		const series: Series = { id: data.nextSeriesId++, rule, from: input.from ?? "schedule", due, lead: due ? (input.lead ?? Math.min(early, MAX_LEAD)) : 0, anchor: date, last: 1 };
		setSubtasks(series, input.subtasks);
		data.series.push(series);
		task.series = { id: series.id, n: 1, date };
		task.updated = now;
		planNext(data, series, now);
		return;
	}
	const all = occurrencesOf(data, s.id);
	const newest = all.at(-1)!;
	if (input.rule === null) {
		task.updated = now;
		if (all.length === 1) {
			delete task.series;
			data.series = data.series.filter((x) => x !== s);
			return;
		}
		if (s.from === "immediate") s.ended = newest.series!.date.slice(0, 10);
		else {
			const { count: _count, ...rule } = ruleOf(s);
			s.rule = { ...rule, until: newest.series!.date.slice(0, 10) };
		}
		delete s.next;
		return;
	}
	if (atOnce) {
		// No schedule from here on: the next comes when the newest is settled (at once, when it is).
		delete s.rule;
		delete s.next;
		delete s.ended;
		s.from = "immediate";
		s.due = false;
		s.lead = 0;
		setSubtasks(s, input.subtasks);
		task.updated = now;
		return;
	}
	if (input.rule) {
		if (input.rule.count !== undefined && input.rule.count < s.last) fail(`It already has occurrence ${s.last}: it can end after ${s.last} at the earliest.`);
		if (input.rule.until && input.rule.until < newest.series!.date.slice(0, 10)) fail(`Its newest occurrence, #${newest.id}, is on ${shortDate(newest.series!.date)}: it can't end before that.`);
		// From as soon as it's settled to a schedule: the rule counts from the newest, nothing made for the time before.
		if (!s.rule || pattern(input.rule) !== pattern(s.rule)) s.anchor = newest.series!.date;
		s.rule = input.rule;
		delete s.ended;
		if (s.from === "immediate") s.from = input.from === "settled" ? "settled" : "schedule";
	}
	if (input.from !== undefined && s.rule) s.from = input.from;
	if (input.lead !== undefined) s.lead = s.due ? input.lead : 0;
	setSubtasks(s, input.subtasks);
	task.updated = now;
	planNext(data, s, now);
}

/**
 * A series of one follows its task's due date: while occurrence 1 is all there is, its due date
 * is where the schedule starts (a new one moves the start; none means occurrences have no due
 * date). Once there are more, a due date moves only its own occurrence.
 */
export function followDue(data: Data, id: number, now: number) {
	const task = findTask(data, id);
	const s = seriesOf(data, task);
	if (!s || s.from === "immediate" || s.last !== 1 || task.series!.n !== 1) return;
	s.due = !!task.due;
	if (!s.due) s.lead = 0;
	if (task.due && task.due !== task.series!.date) task.series!.date = s.anchor = task.due;
	planNext(data, s, now);
}

// ── schedule choices ────────────────────────────────────────────────────

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/**
 * Schedule menu choices, soonest first; "this evening" only while it's still ahead. `monday` (its
 * id kept) is the start of next week: the person's first day of the week, at 9:00.
 */
export function snoozeChoices(now: number): { id: string; label: string; until: number; values?: Record<string, string> }[] {
	const d = new Date(now);
	const at = (days: number, hour: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, hour, 0).getTime();
	const first = firstDayOfWeek();
	const weekStart = (first - d.getDay() + 7) % 7 || 7;
	type Choice = { id: string; label: string; until: number; values?: Record<string, string> };
	const choices: Choice[] = [
		{ id: "3h", label: "3 hours", until: now + 3 * 3_600_000 },
		{ id: "evening", label: "This evening", until: at(0, 18) },
		{ id: "tomorrow", label: `Tomorrow ${timeOfDay(9, 0)}`, until: at(1, 9), values: { time: timeOfDay(9, 0) } },
		{ id: "monday", label: `Next ${WEEKDAY_NAMES[first]} ${timeOfDay(9, 0)}`, until: at(weekStart, 9), values: { weekday: WEEKDAY_NAMES[first]!, time: timeOfDay(9, 0) } },
	];
	return choices.filter((c) => c.until > now + 30 * 60_000 || c.id === "3h").sort((a, b) => a.until - b.until);
}
