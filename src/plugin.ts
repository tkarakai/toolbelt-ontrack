// Connects the SDK to the model: events change the data or open dialogs, every data change is
// saved immediately, and the open surfaces re-render. The search, filters, grouping and Subtasks
// choice are the SDK's view, one per viewer (Toolbelt saves the person's); each instance has its
// own dialog, so an agent's drafts never touch the person's. In active mode a timer brings back
// scheduled tasks and watched tasks whose check-in came, announces due dates and reminds you as
// they near, stalls tasks left untouched and reminds you of stalled ones; probe mode starts no
// timers. Every write reports what
// it changed, row by row (records.ts), and the person can revert workflow moves, schedules, label
// edits and field changes later (`onRevert`). Find by meaning (meaning.ts) keeps the Retrieval
// service's index in step after every save and adds what a search means to the Tasks screen.
import { HUES, InvalidInput as Refusal, PERSON, ServiceCallError, type Context, type EventInfo, type Hue, type PluginDefinition, type TagValue, type View as SdkView } from "@toolbelt/sdk";
import { bind, bindLinks, bindSubjects, recordsAbout, targetOf, ui } from "./declared";
import { changedLinks, defaultPolicy, editPolicy, linkWatcher, normalPolicy, presetOf, presetPolicy, reconcileAll, shortDate, type Seen } from "./links";
import { recordDateOn } from "@toolbelt/sdk";
import { aboutAnswer, canUse, createParams, recordMethod, subjects, SUBJECTS, taskChanges, TASKS, type Subject } from "./subjects";
import * as display from "./display";
import { dayOf, momentText, preferences, usePreferencesOf, weekdayAt } from "./formats";
import * as life from "./lifecycle";
import { waitingIn } from "./waiting";
import { meaning, SERVICE } from "./meaning";
import * as model from "./model";
import { InvalidInput, type Data } from "./model";
import { describe, rowTask, snoozeUntil, watchInput } from "./preview";
import * as records from "./records";
import { linkKeyOf, listedLinks, applyValues, attention, groupStart, SETTLED_SHOWN, canSettleStop, draftRepeats, draftWithRepeat, REPEAT_AT_ONCE, fieldValue, friendlyDue, fromTagValues, labelDraft, labelFacts, labelInput, newTaskStart, occurrencePeriod, RELATED_FORM, relatedEntries, pickerMeaning, relatedId, relatedItemRef, relatedValue, TASK_CATALOG, relationTypeDraft, relationTypeInput, repeatDraft, reverseRelatedKey, setRepeat, settingsScreen, snoozeDialog, stamp, taskLines, tasksScreen, updateDraft, watchDialog, type Dialog, type RepeatDraft, type View } from "./ui";
import type { Recurrence } from "@toolbelt/sdk";

export type Options = { load(): Data; save(data: Data): void; now?: () => number; readAfterMs?: number; /** How long after a change Find by meaning's index follows, and a search answered without meaning is asked again (meaning.ts). */ meaningAfterMs?: number; meaningRetryMs?: number };

/** How long an Undo stays offered: as long as Toolbelt shows a toast with a button. */
export const UNDO_MS = 8_000;
/**
 * How long a task stays selected before it counts as read. Toolbelt sends `select` once the
 * selection has rested 400 ms, so a task reads about two seconds after you land on it.
 */
export const READ_AFTER_MS = 1_600;
/** A dialog's main button: Save, and the label editor's two (the one that asks first is an action of its own). */
const SAVES = ["save", "save-label", "save-label-losing"];

/** Who sent an event: the person (`ME`), or an agent by its client name. */
const actor = (ev: EventInfo) => (ev.origin === "agent" ? ev.agent?.trim() || "An agent" : model.ME);

/** The longest wait between checks, so a sleeping Mac catches up soon after waking. */
const TICK_MS = 60_000;
/**
 * How long an agent's read of the Tasks screen waits for its search's meaning: an agent reads a
 * screen once, so the tasks found by meaning are in that read. The person's screen never waits;
 * it draws again when they come.
 */
export const MEANING_WAIT_MS = 2_000;
/**
 * How long a Related picker's search waits for its meaning: within the 2 s ToolBelt waits for the
 * answer (`TAG_SEARCH_LIMITS.ms`), so the line saying it didn't come in time still arrives.
 */
export const PICKER_MEANING_WAIT_MS = 1_500;
/** ToolBelt opens a revert's form-field edit in an instance of its own, named so. */
const REVERT_INSTANCE = "toolbelt:revert:";

export function ontrack({ load, save: store, now = Date.now, readAfterMs = READ_AFTER_MS, meaningAfterMs, meaningRetryMs }: Options): PluginDefinition {
	let data: Data = model.seed();
	let context: Context | undefined;
	/** Set by `stop`: work still in flight then (a pass reading World) changes and saves nothing. */
	let stopped = false;
	/** Find by meaning: the Retrieval service's index of the tasks, and what searches mean. */
	const index = meaning({ data: () => data, syncAfterMs: meaningAfterMs, unansweredMs: meaningRetryMs, invalidate: () => context?.invalidate("screen:tasks") });
	/** What tasks can be about: the `subjects` provider's catalog (World's people and things). */
	const about = subjects({ now, invalidate: () => context?.invalidate("screen:tasks") });
	/** Tells World (or another consumer of `tasks`) which of its tasks a save changed. */
	const changes = taskChanges();
	/** The state of the World subjects tasks are connected to, which links with a policy follow (links.ts). */
	const follow = linkWatcher({ data: () => data, service: SUBJECTS, invalidate: () => context?.invalidate("screen:tasks"), apply: applyLinks });
	/** The local day the links last followed: a new day moves dates and yearly rollovers on. */
	let followedDay = dayOf(now());
	/** Every change is saved at once; the index follows it a moment later, and consumers of `tasks` hear of it at once. */
	const save = (d: Data) => {
		// Tasks that began or stopped waiting on what they need, whatever changed it.
		life.syncHeld(d, now());
		store(d);
		index.changed();
		changes.saved(d, context);
	};
	/** Per agent instance: the view its latest render was asked for (a render waiting for meaning draws that). */
	const latestView = new Map<string, SdkView>();
	let loaded = false;
	/**
	 * Loads the data file once. The view declarations come from it and are read at the handshake,
	 * before `start`, so whichever comes first loads it.
	 */
	const loadOnce = () => {
		if (!loaded) {
			data = load();
			// The view declarations come from the stored row, which follows the labels.
			data.filters = display.normalizeFilters(data);
			changes.loaded(data);
			loaded = true;
		}
		return data;
	};
	/**
	 * Each instance's open dialog: every person's screen shares `PERSON`'s; an agent acting on a
	 * screen fills dialogs in an instance of its own, which closes with it.
	 */
	const dialogs = new Map<string, Dialog>();
	/** Per screen instance: the series whose Series section lists every occurrence (Show all). */
	const wholeSeries = new Map<string, Set<number>>();
	/** Instance → how many settled and archived tasks past the most recent `SETTLED_SHOWN` it shows (the Older section's button). */
	const olderShown = new Map<string, number>();
	/**
	 * The task the person went to that their view doesn't list, which then shows in a section of
	 * its own. It goes once they've been on it (`seen`) and select another, or change the view.
	 */
	let peek: { id: number; seen: boolean } | undefined;
	/** The view declarations last sent, to send them again only when they change. */
	let declared = "";
	/**
	 * The latest change's Undo: the data before it, until when, and the token its toast carries.
	 * Only that toast can use it, and any later change (but opening a task) withdraws it, so Undo
	 * never reverts the wrong change or discards work done since.
	 */
	let undo: { data: Data; until: number; token: number; text?: string } | undefined;
	let undoToken = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	/** Marks the selected task read once it has stayed selected; a new selection cancels it. */
	let reading: ReturnType<typeof setTimeout> | undefined;
	let readingId: number | undefined;
	/** What the event being handled returns to whoever sent it (`{ data }`), such as a created task's id. */
	let answer: Record<string, unknown> | undefined;
	/** The event being handled names nothing OnTrack does (not handled). */
	let unknown = false;
	/** The event asked for what is so already (a relation the task has): answered `unchanged`. */
	let same = false;
	/** The event being handled already said, in its own toast, which occurrence it made. */
	let saidMade = false;
	/** The hour the list was last drawn for: due groups move on at midnight, the Idle column's words ("5 hours") by the hour. */
	const hourOf = (ms: number) => Math.floor(ms / 3_600_000);
	let drawnHour = hourOf(now());
	/** When the clock last looked: a due date nearing since then turns its task amber. */
	let drawnAt = now();

	/** The lines last sent, to send them again only when they change. */
	let sentLines = "";
	/**
	 * The badge and the lines (the tasks that need a look, in ToolBelt's popover) follow the data:
	 * sent at start, after every change, and when the hour turns (a due date passes into "yesterday").
	 */
	const badge = (c: Context) => {
		c.badge(attention(data, now()) || null);
		const lines = taskLines(data, now());
		const next = JSON.stringify(lines);
		if (next !== sentLines && c.lines(lines)) sentLines = next;
	};

	/** The occurrences of repeating tasks there are now: what's new since `ids` was taken was just made. */
	const occurrenceIds = () => new Set(data.tasks.filter((t) => t.series).map((t) => t.id));

	/** Names as a sentence lists them: "Milk", "Milk and Eggs", "Milk, Eggs and Bread". */
	const listed = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

	/**
	 * Says which occurrences of repeating tasks were just made (`made`, oldest first), with a
	 * button that goes to the newest: they arrive in To do, maybe out of view.
	 */
	function announce(c: Context, made: number[], withUndo?: { text?: string; token: number }) {
		const tasks = made.map((id) => data.tasks.find((t) => t.id === id)).filter((t): t is model.Task => !!t?.series);
		const newest = tasks.at(-1);
		if (!newest) return;
		const due = newest.due ? `, due ${friendlyDue(newest.due, now())}` : "";
		const names = new Set(tasks.map((t) => t.name));
		// A list made as soon as the last one was settled: ready, with what moved onto it.
		const atOnce = tasks.length === 1 && data.series.find((s) => s.id === newest.series!.id)?.from === "immediate";
		const moved = atOnce ? data.tasks.filter((t) => model.parentOf(data, t.id) === newest.id && t.state !== "settled" && !t.archived) : [];
		const text = atOnce
			? `${newest.name} ${occurrencePeriod(data, newest, now())} is ready in To do${moved.length ? `, with ${moved.length <= 3 ? listed(moved.map((t) => t.name)) : `${moved.length} open subtasks`}` : ""}`
			: tasks.length === 1
				? `Repeats: made #${newest.id} ${newest.name} (${occurrencePeriod(data, newest, now())}), occurrence ${newest.series!.n}${due}`
				: names.size === 1
					? `Repeats: made ${tasks.length} occurrences of ${newest.name}, the newest #${newest.id}${due}`
					: `Repeats: made ${tasks.length} occurrences of repeating tasks, the newest #${newest.id} ${newest.name}`;
		// A change that offered Undo keeps it (one toast shows at a time): it says what was made too.
		if (withUndo) c.toast(`${withUndo.text ?? "Done"} · ${text}`, "default", { id: "undo", label: "Undo", key: "cmd+z", payload: { token: withUndo.token } });
		else c.toast(text, "default", { id: "go-to-task", label: "Show", payload: { id: newest.id } });
	}

	/**
	 * Asks for the linked subjects' state (all, or these ids) and reconciles the links that follow
	 * them: while active (never in probe mode) and while the subjects service can be used.
	 */
	function followLinks(c: Context, ids?: Iterable<string>) {
		if (c.mode === "active" && canUse(c, SUBJECTS)) void follow.request(c, ids);
	}

	/**
	 * What the provider answered for linked subjects, reconciled with the links' policies (links.ts):
	 * a change to a task is the plugin's own, saved at once like the clock's, withdrawing the standing
	 * Undo (which would discard it); a change to links' memory only is saved and keeps it. No toast:
	 * each change writes its reason line in the task's updates.
	 */
	function applyLinks(provider: { id: string; name: string }, seen: Map<string, Seen>) {
		// A pass still reading World when ToolBelt stopped the plugin changes nothing.
		if (stopped) return;
		const t = now();
		// `dayOf(t)`, not `ctx.today()`: the same day (the SDK's `localToday` with the person's zone),
		// but on OnTrack's injectable clock, which tests set.
		const prefs = context?.capabilities.has("preferences") ? context.preferences : preferences();
		const r = reconcileAll(data, provider.id, seen, { source: provider.name, today: dayOf(t), now: t, prefs });
		if (!r.tasks.length && !r.memory) return;
		if (r.tasks.length) {
			// A repeating task settled this way may make its next occurrence.
			life.extendSeries(data, t);
			undo = undefined;
		}
		save(data);
		if (!context) return;
		badge(context);
		schedule();
		context.invalidate();
	}

	/** What a linked subject last said of itself: its provider's `get`, else the catalog's `list`. */
	const seenFor = (a: model.About): Seen | undefined => {
		const read = follow.seen(model.aboutKey(a));
		if (read) return read;
		const s = about.subject(a.provider, a.id);
		return s?.facets ? { facets: s.facets, title: s.name } : undefined;
	};

	/** Subjects linked by hand: one new to the task starts with the default policy (Follow it for a subject with an outcome). */
	const withDefaults = (task: model.Task | undefined, list: model.About[]): model.AboutInput[] =>
		list.map((a) => {
			if (task?.about?.some((x) => model.aboutKey(x) === model.aboutKey(a))) return a;
			const policy = defaultPolicy(seenFor(a)?.facets, a.type);
			return policy ? { ...a, policy } : a;
		});

	/** The open link dialogs (any instance), with the link and what its subject said: the link editor's choices read them. */
	const openLinks = () =>
		[...dialogs.values()].flatMap((d) => {
			if (d.kind !== "link") return [];
			const link = data.tasks.find((t) => t.id === d.id)?.about?.find((a) => model.aboutKey(a) === d.key);
			return link ? [{ dialog: d, link, seen: seenFor(link) }] : [];
		});

	/** A new day, seen by the clock or the next event: dates that repeat roll over, and days before a date count again. */
	function newDay(c: Context) {
		if (dayOf(now()) === followedDay) return;
		followedDay = dayOf(now());
		followLinks(c);
	}

	/** Saves, updates the badge and re-renders after a change that came from the clock. */
	function onTime() {
		if (context) newDay(context);
		const had = occurrenceIds();
		if (life.tick(data, now()) && context) {
			announce(context, [...occurrenceIds()].filter((id) => !had.has(id)));
			undo = undefined;
			save(data);
			badge(context);
			context.invalidate();
		} else if (context && (hourOf(now()) !== drawnHour || life.warnsSince(data, drawnAt, now()))) {
			badge(context);
			context.invalidate();
		}
		drawnHour = hourOf(now());
		drawnAt = now();
		schedule();
	}
	/**
	 * Marks a task read once it has stayed selected. Opening a task only marks it read, so a
	 * standing Undo keeps it read too instead of being withdrawn.
	 */
	function markReadLater(id: number) {
		clearTimeout(reading);
		readingId = id;
		reading = setTimeout(() => {
			readingId = undefined;
			const task = data.tasks.find((x) => x.id === id);
			if (!task?.unread || !context) return;
			life.markRead(task);
			const opened = undo?.data.tasks.find((x) => x.id === id);
			if (opened) life.markRead(opened);
			save(data);
			badge(context);
			context.invalidate();
		}, readAfterMs);
	}
	function schedule() {
		if (!context || context.mode !== "active" || stopped) return;
		clearTimeout(timer);
		const next = life.nextWake(data, now());
		timer = setTimeout(onTime, Math.max(1_000, Math.min(TICK_MS, (next ?? Infinity) - now())));
	}

	/** "next check-in Mon, Dec 1, 9:00 AM", or "no reminders": where a watched task stands. */
	const nextCheckIn = (id: number) => {
		const next = model.findTask(data, id).watch?.next;
		return next === undefined ? "no reminders" : `next check-in ${momentText(next, next)}`;
	};

	/** Offers Undo for a change that's easy to make by accident. */
	function offerUndo(c: Context, text: string, before: Data) {
		undo = { data: before, until: now() + UNDO_MS, token: ++undoToken, text };
		c.toast(text, "default", { id: "undo", label: "Undo", key: "cmd+z", payload: { token: undo.token } });
	}

	/** Adds subtasks under `parentId` and offers Undo; the drawer stays on the parent. */
	function addSubtasks(parentId: number, lines: model.SubtaskLine[], c: Context, before: Data): boolean {
		const made = model.addSubtasks(data, parentId, lines, now());
		answer = { tasks: made.map((t) => t.id) };
		offerUndo(c, made.length === 1 ? `Added #${made[0]!.id} ${made[0]!.name} under #${parentId}` : `Added ${made.length} subtasks under #${parentId}`, before);
		return true;
	}

	/** What a move offers to undo, by where the task went. */
	const moved = (id: number, to: model.TaskState) =>
		to === "working" ? `Working on #${id}` : to === "inbox" ? `#${id} back in the Inbox` : to === "todo" ? `#${id} in To do` : to === "settled" ? `Settled #${id}` : to === "stalled" ? `#${id} is stalled` : `Moved #${id}`;

	/** The update box for a stalled task's next step: saving it brings the task back to Working on. */
	const nextStep = (task: model.Task) => ({ kind: "updates" as const, id: task.id, draft: "", resume: true });

	/**
	 * Moves a task to `to`, the way every entry point does (keys, drags, the drawer's Status, the
	 * lines in the popover): Scheduled and Watching open their dialog to pick the time, and a stalled task
	 * going back to Working on opens the update box for its next step; any other state is a
	 * `transition` now. Refused moves throw before anything opens. Returns whether data changed.
	 */
	function moveTo(task: model.Task, to: model.TaskState, c: Context, surface: string, instance: string, before: Data, at: number | null = null): boolean {
		const t = now();
		const refused = to === task.state && (to === "snoozed" || to === "watching") ? undefined : life.refusal(task, to);
		if (refused) throw new InvalidInput(refused);
		if (to === "stalled" && !data.stall.on) throw new InvalidInput("Stalling is off in Settings.");
		const resume = to === "working" && task.state === "stalled";
		if (to === "snoozed" || to === "watching" || resume) {
			dialogs.set(instance, resume ? nextStep(task) : to === "snoozed" ? snoozeDialog(task, t) : watchDialog(task, t));
			// From a line in the popover, the dialog opens on the Tasks screen, on the task.
			if (surface === "lines" && !c.navigate("tasks", { select: String(task.id) })) {
				dialogs.delete(instance);
				throw new InvalidInput("Open OnTrack to choose when.");
			}
			return false;
		}
		life.transition(data, task.id, to, { before: at }, t);
		offerUndo(c, moved(task.id, to), before);
		if (to === "settled") doneWith(c, task.id);
		return true;
	}

	/**
	 * The person is done with task `id` (settled, scheduled, watched, archived): where its row is
	 * selected, the list moves on to the next task, and a phone's details sheet closes. Hosts
	 * without `move-on` leave the selection where it is.
	 */
	const doneWith = (c: Context, id: number) => void c.moveOn(String(id));

	/**
	 * Where a drop lands in `section`'s order: before task `at` when it's there; when `at` lives
	 * elsewhere and only stands in the section as its tasks' context row, before the first of
	 * those tasks, which is where the context row shows; at the end otherwise.
	 */
	function placeBefore(id: number, section: "inbox" | "todo" | "working", at: number | null): number | null {
		if (at === null) return null;
		const shown = life.inSection(data, section).map((t) => t.id).filter((x) => x !== id);
		if (shown.includes(at)) return at;
		const under = (x: number) => {
			for (let p = model.parentOf(data, x), depth = 0; p !== undefined && depth < 64; p = model.parentOf(data, p), depth++) if (p === at) return true;
			return false;
		};
		return shown.find(under) ?? null;
	}

	/**
	 * A drag into a group: the drop means every value along the group's path. Labels and the due
	 * date change first; then Archived archives (out of it unarchives), and a state is that move,
	 * like its key (`moveTo`, so Scheduled and Watching open their dialog). Within the task's own
	 * Inbox, To do or Working on the drop reorders. One Undo covers it all.
	 */
	function dropInto(task: model.Task, section: string, at: number | null, c: Context, surface: string, instance: string, before: Data): boolean {
		const t = now();
		const target = display.dropTarget(section);
		if (!target.size) throw new InvalidInput("Group the list to move tasks by dragging.");
		const labels = { ...task.labels };
		let due = task.due ?? "";
		let edited = false;
		for (const [id, value] of target) {
			if (id === display.STATUS || value === display.valueOf(data, id, task, t)) continue;
			if (id === display.DUE) {
				if (value === "today") {
					const day = dayOf(t);
					due = due.includes("T") ? `${day}${due.slice(10)}` : day;
				} else if (value === "none") due = "";
				else throw new InvalidInput("Set its due date in the details to move it there.");
			} else {
				const label = data.labels.find((l) => display.labelFilterId(l) === id);
				if (!label) throw new InvalidInput("That label no longer exists.");
				if (value === display.NO_VALUE) delete labels[label.id];
				else labels[label.id] = label.type === "bool" ? true : value;
			}
			edited = true;
		}
		if (edited) model.updateTask(data, task.id, { name: task.name, due, desc: task.desc, labels }, t);
		const wasArchived = task.archived;
		const status = target.get(display.STATUS);
		if (status === "archived") {
			if (!wasArchived) life.archive(data, task.id, t), doneWith(c, task.id);
			if (!wasArchived || edited) offerUndo(c, wasArchived ? `Moved #${task.id}` : `Archived #${task.id}`, before);
			return !wasArchived || edited;
		}
		const to = status === undefined ? undefined : display.stateOf(status);
		// Out of Archived into a state: unarchived first, then that move.
		if (wasArchived && to) life.unarchive(data, task.id, t);
		const place = to === "inbox" || to === "todo" || to === "working" ? placeBefore(task.id, to, at) : null;
		if (!to || to === task.state) {
			// Its own state: a drop reorders the Inbox, To do and Working on.
			if (to) life.drop(data, task.id, to, place, t);
			if (edited || (wasArchived && to)) offerUndo(c, wasArchived && to ? `Unarchived #${task.id}` : `Moved #${task.id}`, before);
			return true;
		}
		return moveTo(task, to, c, surface, instance, before, place) || edited || wasArchived;
	}

	/**
	 * A field of the drawer's property sheet. Status moves the task (`moveTo`); the rest saves
	 * through the same checks as the Edit dialog.
	 */
	function editInPlace(task: model.Task, field: string, value: unknown, c: Context, instance: string, before: Data): boolean {
		const t = now();
		if (field === "state") {
			const to = String(value) as model.TaskState;
			if (to === task.state) return (same = true), false;
			if (!life.STATES.includes(to)) return false;
			const asks = to === "snoozed" || to === "watching" || (to === "working" && task.state === "stalled");
			// ToolBelt reverting a Workflow field edit can't fill the dialog these open.
			if (asks && instance.startsWith(REVERT_INSTANCE))
				throw new InvalidInput(to === "snoozed" ? "Schedule it again with Schedule… (Z): its old time isn't kept here." : to === "watching" ? "Watch it again with Watch… (W): its old check-ins aren't kept here." : "Write its next step (↵) to get back to Working on.");
			const moved = moveTo(task, to, c, "screen:tasks", instance, before);
			// Only a dialog opened: nothing changed yet (its Save records the move), so ToolBelt keeps no record of the field.
			if (asks) unknown = true;
			return moved;
		}
		// The repeat's fields, its series': the rule (null stops it), what it counts from, how early occurrences appear, their subtasks.
		// Repeats is a rule, null, or As soon as I settle it (`immediate`, no rule).
		if (field === "repeat") return life.setTaskRepeat(data, task.id, value === REPEAT_AT_ONCE ? { from: "immediate" } : { rule: (value || null) as Recurrence | null }, t), true;
		if (field === "repeatFrom") return life.setTaskRepeat(data, task.id, { from: value === "settled" ? "settled" : "schedule" }, t), true;
		if (field === "repeatLead") return life.setTaskRepeat(data, task.id, { lead: Number(value) }, t), true;
		if (field === "repeatSubtasks") return life.setTaskRepeat(data, task.id, { subtasks: value as "copy" | "none" | "open" }, t), true;
		if (field === "warnBefore") return model.setWarnBefore(data, task.id, value === null || value === undefined ? null : Number(value), t), true;
		if (field === "about") return model.setAbout(data, task.id, withDefaults(task, about.resolve(data, tagValues(value))), t), true;
		const input = { name: task.name, due: task.due ?? "", desc: task.desc, labels: { ...task.labels } };
		if (field === "related") return addRelations(task, Array.isArray(value) ? (value as TagValue[]) : [], c, before);
if (field === "labels") input.labels = fromTagValues(Array.isArray(value) ? value : []);
		else if (field === "name" || field === "due") input[field] = String(value);
		// `description` (unlabeled, so ToolBelt's records name it by its id); `desc` before 0.18.1.
		else if (field === "description" || field === "desc") input.desc = String(value);
		else return false;
		model.updateTask(data, task.id, input, t);
		// A series of one starts where its task's due date is.
		if (field === "due") life.followDue(data, task.id, t);
		return true;
	}

	/**
	 * The drawer's Related field, which only adds to the Related list: each tag it sends is a
	 * relation to make. One this task already has stays as it is, and the sender is told nothing
	 * changed (`same`); a second Parent is refused (model.relate), never a replacement. One
	 * Undo covers it.
	 */
	function addRelations(task: model.Task, tags: TagValue[], c: Context, before: Data): boolean {
		const t = now();
		const current = relatedEntries(data, task.id);
		const added = tags.filter((n) => typeof n?.key === "string" && !current.some((e) => e.value.key === n.key && relatedId(e.value.value) === relatedId(n.value)));
		for (const n of added) {
			const to = relatedId(n.value);
			if (to === undefined) throw new InvalidInput("Choose a task.");
			model.relate(data, task.id, n.key.replace(/^~/, ""), to, n.key.startsWith("~"), t);
		}
		if (!added.length) return (same = tags.length > 0), false;
		offerUndo(c, `Changed the relations of #${task.id}`, before);
		return true;
	}

	/** Remove relation, on a row of a relation's section (`rel:<id>@<key>`): that one relation goes, with an Undo. */
	function removeRelation(task: model.Task, item: string, c: Context, before: Data): boolean {
		const ref = relatedItemRef(item);
		const entry = relatedEntries(data, task.id).find((e) => e.relation.task === ref.id && e.value.key === ref.key);
		if (!entry) throw new InvalidInput("That relation no longer exists.");
		const r = entry.relation;
		model.unrelate(data, r.holder, r.type, r.inverse ? task.id : r.task, now());
		offerUndo(c, `Removed #${ref.id} from the relations of #${task.id}`, before);
		return true;
	}

	/** The Edit dialog's repeat, saved when it changed: a new rule, what it counts from, how early it appears or its subtasks. */
	function saveRepeat(id: number, r: RepeatDraft, t: number) {
		const task = model.findTask(data, id);
		const was = repeatDraft(data, task);
		if (JSON.stringify(r) === JSON.stringify(was)) return;
		if (!draftRepeats(r)) return void (draftRepeats(was) && life.setTaskRepeat(data, id, { rule: null }, t));
		if (r.from === "immediate") return void life.setTaskRepeat(data, id, { from: "immediate", subtasks: r.subtasks }, t);
		life.setTaskRepeat(data, id, { rule: r.rule, from: r.from, lead: r.lead, subtasks: r.subtasks }, t);
	}

	/** Every row id of the Tasks table, nested rows included. */
	function rowIds(screen: any): string[] {
		const table = (screen?.children ?? []).find((n: any) => n?.type === "table" && n.id === "tasks");
		const walk = (rows: any[]): string[] => rows.flatMap((r) => [r.id, ...walk(r.children ?? [])]);
		return walk(table?.rows ?? []);
	}

	/** The row a task has in a view of the Tasks list, if it shows there. */
	function shownRow(v: SdkView, id: number, t: number): string | undefined {
		const shown = rowIds(tasksScreen(data, v, t));
		return shown.find((r) => r === String(id)) ?? shown.find((r) => r.startsWith(`c${id}@`));
	}

	/**
	 * Shows the sender's view at a task: its row, or a copy of it. One the person's view doesn't
	 * list joins it in a section of its own, so its details open; an agent is told it's hidden.
	 */
	function goTo(c: Context, ev: EventInfo, id: number, t: number) {
		let row = shownRow(ev.view, id, t);
		if (!row) {
			if (ev.instance !== PERSON) throw new InvalidInput(`#${id} is hidden by the search or filters.`);
			row = String(id);
		}
		if (!c.navigate("tasks", { select: row })) throw new InvalidInput(`Find #${id} in the list.`);
		if (ev.instance === PERSON && !shownRow(ev.view, id, t)) {
			peek = { id, seen: false };
			c.invalidate();
		}
	}

	/** What a screen renders with: the instance's view and its dialog. */
	const screenView = (v: SdkView): View => {
		const subtasks = v.controls.subtasks as model.SubtaskMode | undefined;
		const dialog = dialogs.get(v.instance);
		const whole = wholeSeries.get(v.instance);
		const older = olderShown.get(v.instance);
		return { search: v.search, filters: v.filters, arrange: v.arrange, ...(subtasks && model.SUBTASK_MODES.includes(subtasks) && { subtasks }), ...(dialog && { dialog }), ...(whole?.size && { allSeries: [...whole] }), ...(older && { older }), ...(peek && v.instance === PERSON && { peek: peek.id }) };
	};

	/** Saves and updates after a change the clock made since the last look. */
	function catchUp(c: Context) {
		newDay(c);
		const had = occurrenceIds();
		if (!life.tick(data, now())) return;
		announce(c, [...occurrenceIds()].filter((id) => !had.has(id)));
		undo = undefined;
		save(data);
		badge(c);
		schedule();
		c.invalidate();
	}

	/** Reports records; only a revertible action's keep what puts them back. */
	function record(c: Context, changes: ReturnType<typeof records.changes>, revertible: boolean) {
		for (const { revert, ...change } of changes) c.recorded(revertible && revert !== undefined ? { ...change, revert } : change);
	}

	/** The view declarations follow the labels (a filter each, with their values): sent again when they change. */
	function redeclare(c: Context) {
		if (JSON.stringify(display.viewDeclaration(data)) !== declared) c.declare();
	}

	/**
	 * Handles an event from `ev.instance`, whose dialog it works on. Returns true when the data
	 * changed; sets `answer` for what the sender gets back and `unknown` when it names nothing.
	 */
	function onEvent(surface: string, name: string, p: any, c: Context, before: Data, ev: EventInfo): boolean {
		const { instance } = ev;
		const dialog = dialogs.get(instance);
		const setDialog = (next: Dialog | undefined) => (next ? dialogs.set(instance, next) : dialogs.delete(instance));
		const rowId = () => rowTask(p);
		const t = now();
		const name2 = (id: number) => `#${id}`;
		/** The task and update an update action is about: from the timeline or a drawer item. */
		const updateRef = () => {
			const taskId = p?.timeline && dialog?.kind === "updates" ? dialog.id : rowId();
			const task = model.findTask(data, taskId);
			return { task, update: model.findUpdate(task, Number(p?.entryId ?? p?.target)) };
		};
		if (name.startsWith("snooze:")) {
			const choice = life.snoozeChoices(t).find((x) => `snooze:${x.id}` === name);
			if (!choice) throw new InvalidInput("That time has passed.");
			life.transition(data, rowId(), "snoozed", { until: choice.until }, t);
			offerUndo(c, `Scheduled ${name2(rowId())} until ${weekdayAt(choice.until)}`, before);
			doneWith(c, rowId());
			return true;
		}
		switch (name) {
			// The search and filter row are the SDK's view (`views`): their events never come here.
			case "dialog-close":
				setDialog(undefined);
				return false;
			case "select": {
				// Opening a task marks it read once it has stayed open a moment, for the person only:
				// an agent looking at a task hasn't read it for them.
				if (ev.origin !== "person") return false;
				clearTimeout(reading);
				readingId = undefined;
				const task = p?.rowId ? data.tasks.find((x) => x.id === rowId()) : undefined;
				if (peek && task?.id === peek.id) peek.seen = true;
				else if (peek?.seen && task) {
					peek = undefined;
					c.invalidate();
				}
				if (task?.unread) markReadLater(task.id);
				return false;
			}
			case "reorder": {
				// Onto a task: it becomes that task's subtask.
				if (p?.onto !== undefined && p.onto !== null) {
					const parent = Number(p.onto);
					model.setParent(data, rowId(), parent, t);
					offerUndo(c, `#${rowId()} is now a subtask of #${parent}`, before);
					return true;
				}
				// `before` may be a context row (`c<id>@<group>`): a parent standing in this group.
				const next = p?.before ? Number(/^c(\d+)@/.exec(String(p.before))?.[1] ?? p.before) : null;
				return dropInto(model.findTask(data, rowId()), String(p?.section ?? ""), Number.isInteger(next) ? next : null, c, surface, instance, before);
			}
			// ⌥→ goes under the task above; ⌥← moves out to the parent's parent.
			case "indent": {
				const under = Number(p?.target);
				if (!Number.isInteger(under)) throw new InvalidInput("There's no task above to go under.");
				model.setParent(data, rowId(), under, t);
				offerUndo(c, `#${rowId()} is now a subtask of #${under}`, before);
				return true;
			}
			case "outdent": {
				const parent = model.parentOf(data, rowId());
				if (parent === undefined) throw new InvalidInput("It's not a subtask.");
				model.setParent(data, rowId(), model.parentOf(data, parent) ?? null, t);
				offerUndo(c, `Moved #${rowId()} out a level`, before);
				return true;
			}
			case "undo":
				if (!undo || undo.until < t || p?.token !== undo.token) throw new InvalidInput(undo && undo.until >= t ? "Only the latest change can be undone." : "Too late to undo.");
				data = undo.data;
				undo = undefined;
				return true;
			case "field": {
				const value = fieldValue(p?.value);
				// The details drawer edits the task in place: each field saves on its own.
				if ((p?.form === "task" || p?.form === RELATED_FORM) && p?.rowId !== undefined) return editInPlace(model.findTask(data, rowId()), String(p.field), value, c, instance, before);
				// Settings' Stalling card: each setting saves on its own.
				if (p?.form === "stall") {
					model.setStall(data, { [String(p.field)]: value });
					return true;
				}
				// Settings' Due dates card, the same way.
				if (p?.form === "dueSoon") {
					model.setDueSoon(data, { [String(p.field)]: value });
					return true;
				}
				// Dialog drafts: only this instance's dialog, nothing saved until its Save.
				if (dialog?.kind === "task" && p?.form === "task-draft") {
					if (p.field === "labels") dialog.draft.labels = fromTagValues(Array.isArray(value) ? value : []);
else if (p.field === "state" && life.STATES.includes(value as model.TaskState)) dialog.start = { ...(dialog.start ?? newTaskStart()), state: value as model.TaskState };
else if (p.field === "related") {
						const related = Array.isArray(value) ? (value as TagValue[]).filter((v) => typeof v?.key === "string") : [];
						// A task has one parent: the draft never holds two, so Save has nothing to choose between.
						const parents = related.filter((v) => v.key === "parent");
						if (parents.length > 1) throw new InvalidInput(`A task has one parent: Related names ${parents.length} (${parents.map((v) => v.value).join(", ")}). Give Parent one task.`);
						dialog.start = { ...(dialog.start ?? newTaskStart()), related };
					}
					else if (p.field === "about") {
						const tags = tagValues(value);
						about.resolve(data, tags);
						dialog.start = { ...(dialog.start ?? newTaskStart()), about: tags };
					}
					else if (dialog.repeat && p.field === "repeat") dialog.repeat = draftWithRepeat(dialog.repeat, value);
					else if (dialog.repeat && p.field === "repeatFrom") dialog.repeat = { ...dialog.repeat, from: value === "settled" ? "settled" : "schedule" };
					else if (dialog.repeat && p.field === "repeatLead" && Number.isInteger(Number(value))) dialog.repeat = { ...dialog.repeat, lead: Number(value) };
					else if (dialog.repeat && p.field === "repeatSubtasks") dialog.repeat = { ...dialog.repeat, subtasks: value === "none" ? "none" : value === "open" ? "open" : "copy" };
					else if (p.field === "name" || p.field === "due" || p.field === "desc") dialog.draft[p.field as "name"] = String(value);
				} else if (dialog?.kind === "link" && p?.form === "link-policy") {
					const link = model.findTask(data, dialog.id).about?.find((a) => model.aboutKey(a) === dialog.key);
					dialog.draft = editPolicy(dialog.draft, String(p.field), value, link && seenFor(link)?.facets, link?.type);
					// Custom shows the details, whatever they match; another preset sets and hides them. Its
					// details start from the saved policy (or Follow it's), not from the presets passed on the way.
					if (p.field === "preset") {
						if (value === "custom" && !dialog.custom) {
							const saved = normalPolicy(dialog.saved);
							dialog.draft = Object.keys(saved).length ? saved : presetPolicy("follow", link && seenFor(link)?.facets, link?.type);
							dialog.custom = true;
						} else if (value !== "custom") delete dialog.custom;
					}
					dialog.error = undefined;
				} else if (dialog?.kind === "relate" && p?.form === "relate") {
					if (p.field === "type") dialog.type = String(value);
					if (p.field === "to") dialog.to = String(value);
				} else if (dialog?.kind === "snooze" && p?.form === "snooze") {
					if (p.field === "then") dialog.then = value === "inbox" ? "inbox" : "todo";
					else dialog.until = String(value);
				} else if (dialog?.kind === "watch" && p?.form === "watch") {
					if (p.field === "on") dialog.on = String(value);
					if (p.field === "repeat") setRepeat(dialog, String(value), t);
					if (p.field === "next") (dialog.next = String(value)), (dialog.nextSet = true);
					if (p.field === "note") dialog.note = String(value);
				} else if (dialog?.kind === "label" && typeof p?.form === "string" && p.form.startsWith("label")) {
					const d = dialog.draft;
					if (p.field === "name" || p.field === "shades") d[p.field as "name"] = String(value);
					if (p.field === "color" && (HUES as readonly unknown[]).includes(value)) d.color = value as Hue;
					if (p.field === "type") d.type = value === "bool" ? "bool" : "string";
					if (p.field === "freeform") d.freeform = value === true;
					if (p.field === "valueColors") d.valueColors = value === "each";
					if (p.field === "copySubtasks" || p.field === "copySeries") d[p.field as "copySubtasks"] = value === true;
					if (p.field === "values") applyValues(d, value);
				} else if (dialog?.kind === "delete" && p?.form === "delete" && p.field === "subtasks") {
					dialog.subtasks = value === "delete" ? true : value === "keep" ? false : undefined;
				} else if (dialog?.kind === "delete" && p?.form === "delete-series" && p.field === "then") {
					dialog.stop = value === "stop" ? true : value === "fresh" ? false : undefined;
				} else if (dialog?.kind === "relationType" && (p?.form === "relationType" || p?.form === "relationType-other")) {
					const d = dialog.draft;
					const field = String(p.field);
					if (field === "name" || field === "inverse" || field === "called" || field === "inverseCalled" || field === "use") d[field] = String(value);
					else if (field === "one" || field === "inverseOne") d[field] = value === "one";
					else if (field === "both") d.both = value === true;
					else unknown = true;
				} else if (dialog?.kind === "relationType" && p?.form === "relationType-keep") {
					dialog.keep[String(p.field)] = Number(value);
				} else if (dialog?.kind === "updates" && p?.form === "update-new") {
					dialog.draft = String(value);
				} else if (dialog?.kind === "updates" && dialog.editing && p?.form === "update-edit") {
					const field = String(p.field);
					if (field.startsWith("edit-text")) dialog.editing.text = String(value);
					if (field === "edit-added") dialog.editing.added = String(value);
					if (field === "edit-updated") dialog.editing.updated = String(value);
				} else unknown = true;
				return false;
			}
			// ── the state machine: each move's action, through `moveTo` ──
			// `work` (a write) and `resume` (a view) each do only their own job, even on a tree drawn
			// before the task stalled or came back: on a stalled task `work` would only open the next
			// step, and on any other task `resume` would move it.
			case "work":
			case "resume":
				if ((name === "resume") !== (model.findTask(data, rowId()).state === "stalled")) return (unknown = true), false;
				return moveTo(model.findTask(data, rowId()), targetOf(name, model.findTask(data, rowId())), c, surface, instance, before);
			case "accept":
			case "inbox":
			case "stall":
			case "unstall":
			case "done":
			case "wake":
			case "unwatch":
			case "reopen":
			case "snooze":
			case "watch":
			case "settle": {
				const task = model.findTask(data, rowId());
				return moveTo(task, targetOf(name, task), c, surface, instance, before);
			}
			// An occurrence of a repeating task, settled, and its series stopped: it ends with its newest occurrence.
			case "settle-stop": {
				const task = model.findTask(data, rowId());
				if (!canSettleStop(data, task, t)) throw new InvalidInput(task.series ? "Its series has nothing more to come." : "It isn't repeating.");
				life.setTaskRepeat(data, task.id, { rule: null }, t);
				return moveTo(task, "settled", c, surface, instance, before);
			}
			case "archive": {
				// The open one of a series that repeats as soon as it's settled: archiving it ends the series.
				const ends = life.endsWithArchive(data, model.findTask(data, rowId()));
				life.archive(data, rowId(), t);
				offerUndo(c, `Archived ${name2(rowId())}${ends ? " · its series stops here" : ""}`, before);
				doneWith(c, rowId());
				return true;
			}
			case "unarchive":
				life.unarchive(data, rowId(), t);
				return true;
			case "mark-unread":
				life.markUnread(model.findTask(data, rowId()), "Marked unread");
				return true;
			case "mark-read":
				life.markRead(model.findTask(data, rowId()));
				return true;
			case "up":
			case "down":
				return life.move(data, rowId(), name === "up" ? -1 : 1, t);
			// ── editing ──
			case "new-task":
				setDialog({ kind: "task", draft: { name: "", due: "", desc: "", labels: {} }, start: newTaskStart(), repeat: repeatDraft() });
				return false;
			// A group header's +: New task starting in that group (its state and labels).
			case "new-task-in": {
				const groups = Array.isArray(p?.groups) ? p.groups.filter((g: unknown): g is string => typeof g === "string") : [];
				const { start, labels } = groupStart(data, groups);
				setDialog({ kind: "task", draft: { name: "", due: "", desc: "", labels }, start, repeat: repeatDraft() });
				return false;
			}
			// New task under the drawer's Related picker: the new task starts related to this one,
			// read from its side, and named what was typed in the picker.
			case "new-related": {
				const from = model.findTask(data, rowId());
				const key = reverseRelatedKey(data, String(p?.key ?? ""));
				if (!key) throw new InvalidInput("That relation type no longer exists.");
				const name = typeof p?.text === "string" ? p.text.trim() : "";
				setDialog({ kind: "task", draft: { name, due: "", desc: "", labels: {} }, start: { ...newTaskStart(), related: [{ key, value: relatedValue(from) }], from: from.id }, repeat: repeatDraft() });
				return false;
			}
			case "edit":
			// Connect to World… goes to the drawer's World connection field; without the drawer, the Edit dialog holds it.
			case "connect": {
				const task = model.findTask(data, rowId());
				// Its series' repeat (or none yet) can change here too, as in the drawer.
				setDialog({ kind: "task", id: task.id, draft: { name: task.name, due: task.due ?? "", desc: task.desc, labels: { ...task.labels } }, repeat: repeatDraft(data, task) });
				return false;
			}
			// ── updates ──
			case "add-update":
				// Written in the drawer's composer, which always sends text. A write
				// never only opens a dialog: without text it isn't handled.
				if (typeof p?.text !== "string") return (unknown = true), false;
				answer = { task: rowId(), update: model.addUpdate(data, rowId(), p.text, t).id };
				return true;
			// ── subtasks ──
			// The Children section's box: a name adds one; a list (pasted, or an agent's lines) one per
			// line. A person's pasted list is looked at first, in a dialog; an agent's approval is that look.
			case "add-subtasks": {
				if (typeof p?.text !== "string") return (unknown = true), false;
				const parent = model.findTask(data, rowId());
				const lines = model.subtaskLines(p.text);
				if (!lines.length) throw new InvalidInput("Write a subtask's name.");
				if (lines.length > 1 && ev.origin === "person") {
					const shown = lines.slice(0, model.MAX_SUBTASKS_AT_ONCE);
					setDialog({ kind: "subtasks", id: parent.id, lines: shown, more: lines.length - shown.length, out: shown.flatMap((_, i) => (model.leftOutWhy(data, parent.id, shown, i) ? [i] : [])) });
					return false;
				}
				return addSubtasks(parent.id, lines, c, before);
			}
			case "subtask-leave-out":
			case "subtask-put-back": {
				if (dialog?.kind !== "subtasks") return (unknown = true), false;
				const i = Number(String(p?.rowId ?? "").replace(/^l/, ""));
				if (!Number.isInteger(i) || !dialog.lines[i]) throw new InvalidInput("That line is no longer in the list.");
				const out = new Set(dialog.out);
				if (name === "subtask-leave-out") out.add(i);
				else out.delete(i);
				setDialog({ ...dialog, out: [...out].sort((a, b) => a - b), error: undefined });
				return false;
			}
			case "add-listed": {
				if (dialog?.kind !== "subtasks") return (unknown = true), false;
				const kept = model.keptLines(dialog.lines, new Set(dialog.out));
				if (!kept.length) throw new InvalidInput("Every line is left out: put one back to add it.");
				const changed = addSubtasks(dialog.id, kept, c, before);
				setDialog(undefined);
				return changed;
			}
			case "write-update":
				// A row's Add update when the drawer can't take it: the Updates dialog.
				{
					// On a stalled task, the update is its next step.
					const task = model.findTask(data, rowId());
					setDialog(task.state === "stalled" && !task.archived ? nextStep(task) : { kind: "updates", id: task.id, draft: "" });
				}
				return false;
			case "edit-update-text": {
				const { task, update } = updateRef();
				model.editUpdate(data, task.id, update.id, { text: String(p?.text ?? "") }, t);
				return true;
			}
			case "edit-update": {
				const { task, update } = updateRef();
				const fromDrawer = !(dialog?.kind === "updates" && dialog.id === task.id);
				setDialog({ kind: "updates", id: task.id, draft: dialog?.kind === "updates" ? dialog.draft : "", editing: updateDraft(update, fromDrawer) });
				return false;
			}
			case "update-back":
				if (dialog?.kind !== "updates") return (unknown = true), false;
				setDialog(dialog.editing?.closeAfter ? undefined : { kind: "updates", id: dialog.id, draft: dialog.draft });
				return false;
			case "delete-update": {
				const { task, update } = updateRef();
				model.deleteUpdate(data, task.id, update.id, t);
				// Deleting the update being edited goes back to the list.
				if (dialog?.kind === "updates" && dialog.editing?.update === update.id) setDialog({ kind: "updates", id: dialog.id, draft: dialog.draft });
				offerUndo(c, `Deleted an update on ${name2(task.id)}`, before);
				return true;
			}
			// A World connection's link policy (Follows World): its dialog, whose Save sets it.
			case "edit-link":
			// L on a row: how it follows the newest World subject its Follows World section lists.
			case "follow-link": {
				const task = model.findTask(data, rowId());
				const key = name === "follow-link" ? listedLinks(task).map((a) => model.aboutKey(a)).at(-1) : linkKeyOf(String(p?.item ?? ""));
				const link = key === undefined ? undefined : task.about?.find((a) => model.aboutKey(a) === key);
				if (!link || key === undefined) throw new InvalidInput(`#${task.id} is no longer connected to that.`);
				const custom = presetOf(link.policy, seenFor(link)?.facets, link.type) === "custom";
				setDialog({ kind: "link", id: task.id, key, draft: structuredClone(link.policy ?? {}), saved: structuredClone(link.policy ?? {}), ...(custom && { custom: true as const }) });
				return false;
			}
			case "relate":
			// A section's Add button, where the drawer's Related field can't take it.
			case "add-related":
				setDialog({ kind: "relate", from: model.findTask(data, rowId()).id, type: data.relationTypes[0]?.id ?? "", to: "" });
				return false;
			case "unrelate":
				return removeRelation(model.findTask(data, rowId()), String(p?.item ?? ""), c, before);
			// A relation followed from the drawer: select that task in the table.
			// The Series section's planned next occurrence: made now, ahead of its date.
			case "series-make-next": {
				const made = life.makeNextNow(data, rowId(), t);
				offerUndo(c, `Made #${made.id} ${made.name} (${occurrencePeriod(data, made, t)}) early, occurrence ${made.series!.n}${made.due ? `, due ${friendlyDue(made.due, t)}` : ""}`, before);
				saidMade = true;
				return true;
			}
			// An occurrence made ahead of its time: Scheduled until it would have appeared, as it is.
			case "schedule-for-its-time": {
				const until = life.scheduleForItsTime(data, rowId(), t);
				offerUndo(c, `Scheduled ${name2(rowId())} for its time, ${stamp(until, t)}`, before);
				return true;
			}
			// A long Series section, whole or around the task shown (this instance's view only).
			case "series-all":
			case "series-fewer": {
				const task = model.findTask(data, rowId());
				if (!task.series) return false;
				const whole = wholeSeries.get(instance) ?? new Set<number>();
				if (name === "series-all") whole.add(task.series.id);
				else whole.delete(task.series.id);
				wholeSeries.set(instance, whole);
				return false;
			}
			// The Older section's button: more of the settled and archived tasks (this instance's view only).
			case "show-older":
				olderShown.set(instance, (olderShown.get(instance) ?? 0) + SETTLED_SHOWN);
				return false;
			// A toast's Show: the occurrence it announced.
			case "open-connection": {
				// A World connection value: shown where its provider shows it, selected there.
				const place = about.place(data, { key: String(p?.key ?? ""), value: String(p?.value ?? "") });
				if (!place) throw new InvalidInput("World can't show that from here: update World, or find it there.");
				if (!c.navigate(place.screen, { plugin: place.provider, select: place.id })) throw new InvalidInput("This ToolBelt can't open World from here: update ToolBelt.");
				return false;
			}
			case "go-to-task": {
				const task = model.findTask(data, Number(p?.id));
				// Waiting on what it needs, it shows only under that.
				if (!c.navigate("tasks", { select: shownRow(ev.view, task.id, t) ?? String(task.id) })) throw new InvalidInput(`Find #${task.id} in the list.`);
				return false;
			}
			// To an open task this one needs; the row's menu asks which when there are several.
			case "go-to-need":
			case "open-need": {
				// `tag`: a row's pill, pressed.
				const target = name === "open-need" ? Number(p?.tag) : p?.target === undefined ? waitingIn(data).needs.get(rowId())?.[0]?.id : Number(p.target);
				if (target === undefined) throw new InvalidInput("Everything it needs is settled.");
				const task = model.findTask(data, target);
				goTo(c, ev, task.id, t);
				return false;
			}
			case "open-task": {
				const { id } = relatedItemRef(String(p?.item ?? ""));
				// The occurrence the drawer already shows: nothing to go to.
				if (p?.list === "series" && id === rowId()) return false;
				const task = model.findTask(data, id);
				goTo(c, ev, task.id, t);
				return false;
			}
			// Delete asks in its dialog what goes: on the newest occurrence made ahead of its time
			// (`delete-early`) it says its date comes round again, and the toast says when.
			case "delete":
			case "delete-early":
				setDialog({ kind: "delete", id: model.findTask(data, rowId()).id });
				return false;
			case "delete-task": {
				if (dialog?.kind !== "delete") return (unknown = true), false;
				const task = model.findTask(data, dialog.id);
				// What the dialog asks has no default: nothing goes until it's answered.
				const needs = life.deleteNeeds(data, task.id, dialog);
				if (needs) throw new InvalidInput(needs);
				const under = dialog.subtasks ? model.descendantsOf(data, task.id).length : 0;
				const series = task.series && life.occurrencesOf(data, task.series.id).length === 1;
				const atOnce = life.endsWithArchive(data, task) && !series;
				const back = life.deleteTask(data, task.id, t, { subtasks: dialog.subtasks, stop: dialog.stop });
				const s = back && data.series.find((x) => x.id === task.series?.id);
				const comes = back && s ? ` · its date comes round: a fresh occurrence ${back.n} appears ${stamp(life.appearsAt(s, back.date), t)}` : atOnce && dialog.stop ? " · its series stops here" : "";
				const with_ = `${under ? ` and the ${under === 1 ? "task" : `${under} tasks`} under it` : ""}${series ? `${under ? "," : ""} and its repeat` : ""}`;
				setDialog(undefined);
				offerUndo(c, `Deleted ${name2(task.id)}${with_}${comes}`, before);
				return true;
			}
			case "new-label":
				setDialog({ kind: "label", draft: labelDraft() });
				return false;
			case "edit-label": {
				const l = model.findLabel(data, rowId());
				setDialog({ kind: "label", id: l.id, draft: labelDraft(l) });
				return false;
			}
			case "delete-label": {
				const label = model.findLabel(data, rowId());
				model.deleteLabel(data, label.id, t);
				offerUndo(c, `Deleted the label “${label.name}”`, before);
				return true;
			}
			case "new-relation-type":
				setDialog({ kind: "relationType", draft: relationTypeDraft(), keep: {} });
				return false;
			case "edit-relation-type": {
				const rt = model.findRelationType(data, String(p?.rowId ?? "").slice(1));
				setDialog({ kind: "relationType", id: rt.id, draft: relationTypeDraft(rt), keep: {} });
				return false;
			}
			case "delete-relation-type": {
				const rt = model.findRelationType(data, String(p?.rowId ?? "").slice(1));
				model.deleteRelationType(data, rt.id);
				offerUndo(c, `Deleted the relation type “${rt.name}”`, before);
				return true;
			}
			// The label editor's two Saves (the one that asks first, and the one that needn't) are Save too.
			case "save-label":
			case "save-label-losing":
			case "save":
				// The label editor is saved by its own two actions, every other dialog by Save.
				if (!dialog || dialog.kind === "delete" || dialog.kind === "subtasks" || (dialog.kind === "label") !== (name !== "save")) return (unknown = true), false;
				// Each of the two is the Save of its own case: the plain one never saves what should have asked.
				if (dialog.kind === "label" && (name === "save-label-losing") !== labelFacts(data, dialog).loses) return (unknown = true), false;
				if (dialog.kind === "task") {
					if (dialog.id) {
						model.updateTask(data, dialog.id, dialog.draft, t);
						life.followDue(data, dialog.id, t);
						if (dialog.repeat) saveRepeat(dialog.id, dialog.repeat, t);
					}
					else {
						// Land on the new task in the list once the dialog closes.
						const start = dialog.start ?? newTaskStart();
						const related = start.related.map((r) => ({ type: r.key.replace(/^~/, ""), inverse: r.key.startsWith("~"), to: relatedId(r.value) }));
						if (related.some((r) => r.to === undefined || !data.tasks.some((x) => x.id === r.to))) throw new InvalidInput("A related task no longer exists.");
						const subjectsOf = start.about?.length ? withDefaults(undefined, about.resolve(data, start.about)) : [];
						const task = model.addTask(data, dialog.draft, t);
						if (subjectsOf.length) model.setAbout(data, task.id, subjectsOf, t);
						for (const r of related) model.relate(data, task.id, r.type, r.to!, r.inverse, t);
						if (dialog.repeat?.from === "immediate") life.setTaskRepeat(data, task.id, { from: "immediate", subtasks: dialog.repeat.subtasks }, t);
						else if (dialog.repeat?.rule) life.setTaskRepeat(data, task.id, { ...dialog.repeat, lead: task.due ? dialog.repeat.lead : 0 }, t);
						answer = { task: task.id };
						setDialog(undefined);
						// Started from a task's Related picker: that task stays selected, now showing the relation.
						if (start.from === undefined || !data.tasks.some((x) => x.id === start.from)) c.navigate("tasks", { select: shownRow(ev.view, task.id, t) ?? String(task.id) });
						// Its starting state: Scheduled and Watching ask when, in their dialog, on the new task.
						// Scheduling a task as you create it is planning it: it comes back to To do.
						if (start.state === "snoozed") setDialog(snoozeDialog(task, t, "todo"));
						else if (start.state === "watching") setDialog(watchDialog(task, t));
						else if (start.state !== "inbox") life.transition(data, task.id, start.state, {}, t);
						return true;
					}
				} else if (dialog.kind === "link") {
					const policy = normalPolicy(dialog.draft);
					model.setLinkPolicy(data, dialog.id, dialog.key, Object.keys(policy).length ? policy : null, t);
				} else if (dialog.kind === "relate") {
					if (!dialog.to) throw new InvalidInput("Choose a task.");
					const inverse = dialog.type.startsWith("~");
					model.relate(data, dialog.from, dialog.type.replace(/^~/, ""), Number(dialog.to), inverse, t);
				} else if (dialog.kind === "snooze") {
					const until = snoozeUntil(dialog);
					life.transition(data, dialog.id, "snoozed", { until, accept: dialog.then === "todo" }, t);
					setDialog(undefined);
					doneWith(c, dialog.id);
					offerUndo(c, `Scheduled ${name2(dialog.id)} until ${weekdayAt(until)}`, before);
					return true;
				} else if (dialog.kind === "watch") {
					life.transition(data, dialog.id, "watching", { watch: watchInput(dialog) }, t);
					setDialog(undefined);
					doneWith(c, dialog.id);
					offerUndo(c, `${dialog.checkIn ? "Still watching" : "Watching"} ${name2(dialog.id)} · ${nextCheckIn(dialog.id)}`, before);
					return true;
				} else if (dialog.kind === "updates") {
					const e = dialog.editing;
					if (!e) {
						answer = { task: dialog.id, update: model.addUpdate(data, dialog.id, dialog.draft, t).id };
						// Stay for the next one: the composer comes back empty (a new field id) and focused.
						// A next step closes: the task is back to work.
						setDialog(dialog.resume ? undefined : { kind: "updates", id: dialog.id, draft: "" });
						return true;
					}
					const was = model.findUpdate(model.findTask(data, dialog.id), e.update);
					const added = model.fromLocalInput(e.added, was.added, "Added");
					// Last updated follows the text unless the person set it.
					const setUpdated = e.updated !== model.toLocalInput(was.updated);
					model.editUpdate(data, dialog.id, e.update, { text: e.text, added, ...(setUpdated && { updated: model.fromLocalInput(e.updated, was.updated, "Last updated") }) }, t);
					setDialog(e.closeAfter ? undefined : { kind: "updates", id: dialog.id, draft: dialog.draft });
					return true;
				} else if (dialog.kind === "label") {
					const input = labelInput(dialog.draft);
					if (dialog.id) {
						// Values taken off tasks (removed, or the label made yes/no) can be undone.
						const id = dialog.id;
						const had = data.tasks.filter((task) => task.labels[id] !== undefined).length;
						const label = model.updateLabel(data, id, input, t);
						const lost = had - data.tasks.filter((task) => task.labels[id] !== undefined).length;
						if (lost) {
							setDialog(undefined);
							offerUndo(c, `Saved ${label.name}; ${lost} task${lost === 1 ? " lost its value" : "s lost their values"}`, before);
							return true;
						}
					} else answer = { label: model.addLabel(data, input).id };
				} else if (dialog.kind === "relationType") {
					// A tightened limit removes relations: Undo brings them back with the old limit.
					const { type, removed } = model.saveRelationType(data, relationTypeInput(dialog.id, dialog.draft), t, dialog.keep);
					if (removed) {
						setDialog(undefined);
						offerUndo(c, `Saved ${type.name}; removed ${removed} relation${removed === 1 ? "" : "s"}`, before);
						return true;
					}
				}
				setDialog(undefined);
				return true;
		}
		unknown = true;
		return false;
	}


	/** A tags field's values. */
	const tagValues = (value: unknown): TagValue[] => (Array.isArray(value) ? (value as TagValue[]).filter((v) => typeof v?.key === "string" && (v.value === undefined || typeof v.value === "string")).map((v) => ({ key: v.key, ...(v.value !== undefined && { value: v.value }) })) : []);

	/**
	 * What the caller's subjects are, for `tasks.create`: as the subjects catalog holds them, else
	 * as the caller's `subjects.get` answers (an event the catalog didn't take, one just made).
	 */
	async function namedSubjects(caller: string, ids: string[], c: Context): Promise<model.About[]> {
		const known = new Map(ids.flatMap((id) => (about.subject(caller, id) ? [[id, about.subject(caller, id)!] as const] : [])));
		const missing = ids.filter((id) => !known.has(id));
		if (missing.length && about.provider()?.id === caller && canUse(c, SUBJECTS))
			try {
				const r = await c.services.call<{ subjects?: unknown }>(SUBJECTS, "get", { ids: missing });
				for (const s of Array.isArray(r?.subjects) ? (r.subjects as Subject[]) : []) if (typeof s?.id === "string" && typeof s.name === "string" && missing.includes(s.id)) known.set(s.id, s);
			} catch (e) {
				if (!(e instanceof ServiceCallError)) throw e;
			}
		return ids.map((id) => {
			const s = known.get(id);
			const type = typeof s?.type === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(s.type) ? model.subjectType(s.type) : undefined;
			return { provider: caller, id, name: s?.name ?? `#${id}`, ...(type && { type }) };
		});
	}

	/**
	 * `tasks.create`: a task in To do about the caller's subjects, named as the subjects catalog
	 * names them (or the caller's `subjects.get`, for one it doesn't hold). Saved before it answers.
	 */
	async function createTask(params: unknown, caller: string, c: Context) {
		loadOnce();
		const p = createParams(params);
		// Each subject as the caller names it, with the link policy it gave (tasks 1.3), else none.
		const named = await namedSubjects(caller, p.subjects.map((s) => s.id), c);
		const subjectsOf = named.map((a, i): model.AboutInput => (p.subjects[i]!.policy ? { ...a, policy: p.subjects[i]!.policy! } : a));
		const before = structuredClone(data);
		try {
			const t = now();
			const task = model.addTask(data, { name: p.title, due: p.due, desc: p.notes, labels: {} }, t);
			if (subjectsOf.length) model.setAbout(data, task.id, subjectsOf, t);
			life.transition(data, task.id, "todo", {}, t);
			// A change from elsewhere withdraws the standing Undo, which would discard it.
			undo = undefined;
			save(data);
			badge(c);
			schedule();
			c.invalidate("screen:tasks");
			// Its links with a policy follow their subjects from the start (its date, an outcome already reached).
			if (p.subjects.some((s) => s.policy)) followLinks(c, p.subjects.filter((s) => s.policy).map((s) => s.id));
			return { id: String(task.id), number: task.id };
		} catch (e) {
			data = before;
			if (e instanceof InvalidInput) throw new Refusal(e.message);
			throw e;
		}
	}

	/**
	 * Record what happened: asks the subjects provider to add an event, today, about the task's
	 * subjects there: `recordEvent` from subjects 1.6, `recordHappening` from an older World.
	 */
	async function recordEvent(payload: Record<string, unknown> | undefined, c: Context) {
		const task = data.tasks.find((x) => x.id === rowTask(payload as never));
		const provider = about.provider();
		const state = c.services.state(SUBJECTS);
		if (!task) throw new Refusal("That task no longer exists.");
		if (!provider || !canUse(c, SUBJECTS) || state.state !== "available") throw new Refusal("World can't be reached: allow OnTrack to use it in Settings → Plugins → Services.");
		const ids = (task.about ?? []).filter((a) => a.provider === provider.id && recordsAbout(a)).map((a) => a.id);
		if (!ids.length) throw new Refusal(`It isn't about anything in ${provider.name}.`);
		try {
			await c.services.call(SUBJECTS, recordMethod(state.provider.api), { title: task.name, subjects: ids, notes: `From OnTrack #${task.id}.` });
		} catch (e) {
			if (!(e instanceof ServiceCallError)) throw e;
			throw new Refusal(e.code === "invalid" ? e.message : `${provider.name} didn't record it (${e.code}).`);
		}
		c.toast(`Recorded in ${provider.name}: ${task.name}`, "success");
	}

	return {
		views: () => {
			const declaration = display.viewDeclaration(loadOnce());
			declared = JSON.stringify(declaration);
			return { "screen:tasks": declaration };
		},
		// Everything the screens offer, declared once: the map for agents and the screens both come from it.
		declared: ui,
		start(c) {
			context = c;
			// Dates and times OnTrack writes itself follow the person's language and region.
			usePreferencesOf(c);
			loadOnce();
			// The vocabularies (labels, relation types) are read from this plugin's data.
			bind(() => data);
			bindSubjects({
				entries: () => about.entries(data),
				keys: () => about.keys(data),
				catalogs: () => about.catalogs(data),
				tags: (list) => about.tags(data, list),
				on: () => !!context && canUse(context, SUBJECTS) && !!about.provider(),
				opens: () => !!context && context.capabilities.has("ui.tag-open") && context.capabilities.has("navigate.plugins") && canUse(context, SUBJECTS) && about.opens(),
			});
			// The Follows World section and the link editor: what each subject said, and the open editors' choices.
			bindLinks({
				seen: seenFor,
				source: () => about.provider()?.name ?? "World",
				dates: () => {
					const today = dayOf(now());
					const out = new Map<string, string>();
					for (const { dialog, seen } of openLinks()) {
						for (const d of seen?.facets.dates ?? []) if (!out.has(d.id)) out.set(d.id, `${d.label} · ${shortDate(recordDateOn(d, today), today)}`);
						if (dialog.draft.due && !out.has(dialog.draft.due.date)) out.set(dialog.draft.due.date, dialog.draft.due.date);
					}
					return [...out].map(([id, label]) => ({ id, label }));
				},
				conditions: () => {
					const out = new Map<string, string>();
					for (const { dialog, seen } of openLinks()) {
						for (const x of seen?.facets.conditions ?? []) if (!out.has(x.id)) out.set(x.id, x.label);
						if (dialog.draft.condition && !out.has(dialog.draft.condition)) out.set(dialog.draft.condition, dialog.draft.condition);
					}
					return [...out].map(([id, label]) => ({ id, label }));
				},
				days: () => openLinks().flatMap(({ dialog }) => (dialog.draft.due?.daysBefore !== undefined ? [dialog.draft.due.daysBefore] : [])),
			});
			// Catch up on start dates and due dates that passed while closed (saved on the next change).
			life.tick(data, now());
			badge(c);
			schedule();
			index.start(c);
			followLinks(c);
		},
		// The person changed their language or region: the SDK draws the screens again; the
		// popover's lines and the badge are OnTrack's own, so they go again in the new formats.
		onPreferences(_p, c) {
			// Formats, the week's first day and the time zone "today" counts in.
			usePreferencesOf(c);
			badge(c);
		},
		onServiceState(service, status, c) {
			if (service === SERVICE) index.onState(c, status);
			if (service === SUBJECTS) {
				about.onState(c);
				// Available again: anything may have changed while it wasn't (no signals are kept).
				followLinks(c);
			}
		},
		// World says when its people and things change (`services.changes`, subjects 1.3): the
		// catalog is asked for again, even after OnTrack's own Record what happened, whose new
		// event it doesn't hold yet. Coming into view asks again too, for hosts and Worlds that
		// don't say.
		onServiceChange(service, change, c) {
			if (service !== SUBJECTS) return;
			// The links following the subjects it names (all of them when it doesn't say) reconcile.
			followLinks(c, change.ids);
			return about.changed(c);
		},
		onInView(inView, c) {
			if (inView?.plugin !== "ontrack") return;
			void about.refresh(c);
			followLinks(c);
		},
		// World (or another plugin) lists the tasks about its subjects and makes one (subjects.ts).
		services: {
			[TASKS]: {
				methods: {
					about: (params, { caller }) => aboutAnswer(loadOnce(), caller.plugin, params),
					create: (params, { caller }, c) => createTask(params, caller.plugin, c),
				},
				// What tasks are about is the person's: it stays, by the names it holds.
				forget: () => {},
			},
		},
		// Every change is written before its event returns, so there is never pending work.
		prepare: () => ({ ready: true }),
		stop() {
			stopped = true;
			clearTimeout(timer);
			clearTimeout(reading);
			index.stop();
		},
		render: {
			// The drawer shows the task's history where ToolBelt offers the history element.
			// The search finds by meaning too, where the person allows it (meaning.ts).
			"screen:tasks": (c, v) => {
				about.touch(c);
				const draw = (view: SdkView, late = false) => tasksScreen(data, { ...screenView(view), history: c.capabilities.has("ui.history"), createRelated: c.capabilities.has("ui.tag-create"), groupAdd: c.capabilities.has("ui.group-add"), needLinks: c.capabilities.has("ui.cell-tag-open"), meaning: index.lookup(view.search, late), meaningSearch: index.offered() }, now());
				if (v.instance === PERSON || !index.pending(v.search)) return draw(v);
				// An agent's read waits briefly for its search's meaning, then draws the instance's latest view
				// (saying so if the meaning still hasn't come).
				latestView.set(v.instance, v);
				return index.wait(v.search, MEANING_WAIT_MS).then(() => draw(latestView.get(v.instance) ?? v, true));
			},
			// The screen id stays `labels` (renderer state and shortcuts key on it); it's titled Settings.
			"screen:labels": (_c, v) => settingsScreen(data, screenView(v), now()),
		},
		onView(surface, v, c) {
			catchUp(c);
			if (surface !== "screen:tasks") return;
			// The list nests at most MAX_LEVELS deep; the toolbar won't group further, and no view may.
			if (display.requestedLevels(data, v) > display.MAX_LEVELS) return false;
			// Not before they've been on it: ToolBelt clears the search as it goes to a row.
			if (v.instance === PERSON && peek?.seen) peek = undefined;
			// A task the person filters or searches away before it reads stays unread.
			if (v.instance === PERSON && readingId !== undefined && !shownRow(v, readingId, now())) {
				clearTimeout(reading);
				readingId = undefined;
			}
		},
		// A Related picker over the task catalog finds by meaning too (`ui.tag-search`), with the search
		// the Tasks screen uses: the tasks closest to what the person typed, or why it can't.
		async onTagSearch(catalog, query) {
			if (catalog !== TASK_CATALOG) return null;
			loadOnce();
			await index.wait(query, PICKER_MEANING_WAIT_MS);
			return pickerMeaning(data, index.lookup(query, true));
		},
		// What an agent's run would do, for the person to read before allowing it (preview.ts):
		// computed on a copy, so nothing changes and nothing is sent.
		onPreview(_surface, name, payload, _c, ev) {
			return describe(loadOnce(), dialogs.get(ev.instance), name, payload, now());
		},
		/**
		 * The person reverts a record of a revertible action: put it back if the row still shows the
		 * record's change, report what changed, and refuse with the reason otherwise.
		 */
		onRevert(change, c) {
			loadOnce();
			catchUp(c);
			const before = structuredClone(data);
			try {
				records.revertChange(data, change, now());
				data.filters = display.normalizeFilters(data);
			} catch (e) {
				data = before;
				if (e instanceof InvalidInput) throw new Refusal(e.message);
				throw e;
			}
			// A revert is a change of its own, which can be reverted in turn.
			record(c, records.changes(before, data, now(), Number(change.row)), true);
			undo = undefined;
			save(data);
			badge(c);
			schedule();
			redeclare(c);
			c.invalidate();
		},
		// An agent's instance closes with its dialog; the person's dialog stays for their next look.
		onClose(_surface, _c, { instance, origin }) {
			if (origin === "agent") dialogs.delete(instance);
			olderShown.delete(instance);
			latestView.delete(instance);
		},
		onEvent(surface, name, payload, c, ev) {
			newDay(c);
			// Nothing of OnTrack's changes: it asks World to record what happened.
			if (name === "record-event") return recordEvent(payload, c);
			// Work on a copy so a rejected change leaves the data exactly as it was.
			const before = structuredClone(data);
			const offered = undo;
			answer = undefined;
			unknown = false;
			same = false;
			saidMade = false;
			try {
				// Catch up with the clock first (a start date may have come since the last timer).
				const had = occurrenceIds();
				const timed = life.tick(data, now());
				// What this event changes is recorded against the data after the clock's catch-up.
				const base = timed ? structuredClone(data) : before;
				const at = now();
				let changed = onEvent(surface, name, payload, c, before, ev);
				// A stalled task touched by this change (its next step written, or edited) is back to work.
				for (const id of life.resumeTouched(data, now())) {
					c.toast(`#${id} is back in Working on`, "success");
					changed = true;
				}
				// What it wrote and the work it started are signed by whoever sent it.
				if (changed) model.sign(data, base, actor(ev), at);
				// A repeating task whose next date came (settled, counting from settling): that occurrence, now, so it's recorded.
				if (life.extendSeries(data, now()).length) changed = true;
				// Occurrences the clock or this change made: said in a toast, with a way there.
				const made = [...occurrenceIds()].filter((id) => !had.has(id));
				// Labels come and go; the stored filter row follows them.
				data.filters = display.normalizeFilters(data);
				// What it changed, row by row. ToolBelt records form fields itself.
				// A form field's own change is ToolBelt's to record; what it did elsewhere is ours (a
				// series' rule changed from one occurrence shows on the others, an occurrence it made,
				// a relation's other task). ToolBelt records the field only when we report nothing, so
				// once something elsewhere is reported, the field's own row is ours to report too.
				if (changed) {
					const list = records.changes(base, data, now(), payload?.rowId !== undefined ? rowTask(payload) : undefined);
					const own = name === "field" && (payload?.form === "task" || payload?.form === RELATED_FORM) && payload?.rowId !== undefined ? String(rowTask(payload)) : undefined;
					const elsewhere = name === "field" ? list.filter((r) => r.kind === "add" || r.kind === "remove" || (own !== undefined && r.row !== own)) : list;
					record(c, own !== undefined && elsewhere.length ? list : elsewhere, ui.declarations.actions[name]?.revertible === true);
				}
				// A later change withdraws the standing Undo, which would discard it.
				if (undo && undo === offered && (changed || timed)) undo = undefined;
				if (changed || timed) {
					life.tick(data, now());
					save(data);
					badge(c);
					schedule();
					// Links made or given another policy follow their subjects at once.
					const relinked = changedLinks(base, data);
					if (relinked.length) followLinks(c, relinked);
				}
				if (made.length && !saidMade) announce(c, made, undo && undo !== offered ? undo : undefined);
				if (unknown) return false;
				// Understood, and so already: ToolBelt tells an agent nothing changed and records nothing.
				if (same && !changed) return { unchanged: true };
				return answer && { data: answer };
			} catch (e) {
				data = before;
				undo = offered;
				if (!(e instanceof InvalidInput)) throw e;
				// The message shows where the sender acted: in the open dialog on Save, else as a toast
				// (an agent gets it in the result instead), and the event reports it as its error.
				const dialog = dialogs.get(ev.instance);
				if (dialog && SAVES.includes(name)) dialog.error = e.message;
				else if (ev.origin === "person") c.toast(e.message, "error");
				throw new Error(e.message);
			} finally {
				// So do the view declarations (a filter per label), whether the change held or was rejected.
				redeclare(c);
				c.invalidate();
			}
		},
	};
}
