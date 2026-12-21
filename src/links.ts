// A World connection that follows its subject: each link of a task's `about` may hold a link
// policy (the SDK's `LinkPolicy`) and its memory (`LinkMemory`). The provider of `subjects` says
// each subject's state as record facets (`subjects` 1.7); OnTrack reads them with `get` and runs
// the SDK's level-triggered `reconcile`, which says what the task should become: settled (done,
// failed or canceled), reopened, or given the record's date. The policy only undoes its own
// changes; what the person changed stands, with a note. Every change it makes writes its reason
// line as an update. The pure part (presets, words, applying a reconciliation) is testable on
// plain data; `linkWatcher` does the reading. Contracts: docs/architecture.md, "Links that follow".
import {
	CLOSED_OUTCOMES,
	facetsProblem,
	reconcile,
	recordDateOn,
	ServiceCallError,
	type CancelWhen,
	type ClosedOutcome,
	type Context,
	type ItemOutcome,
	type LinkedItem,
	type LinkPolicy,
	type Preferences,
	type RecordDate,
	type RecordFacets,
	type TextValue,
	type TypedValue,
	typed,
} from "@toolbelt/sdk";
import { fullDate, monthDay, preferences } from "./formats";
import * as life from "./lifecycle";
import { aboutKey, addNote, setDueFromLink, type About, type Data, type Task } from "./model";

/** A linked subject's state as its provider last answered it: its facets and its name. */
export type Seen = { facets: RecordFacets; title: string };

// ── the task as the policy sees it ──────────────────────────────────────

/**
 * A task as `reconcile` sees it: Settled is the outcome it ended with (done is `succeeded`), any
 * other state is `open`; its due date is the day alone. An archived task is out of the way: no
 * policy touches it (undefined), and it catches up when it's unarchived.
 */
export function itemOf(task: Task): LinkedItem | undefined {
	if (task.archived) return undefined;
	const outcome: ItemOutcome = task.state === "settled" ? (task.outcome ?? "succeeded") : "open";
	return { outcome, ...(task.due && { due: task.due.slice(0, 10) }) };
}

/** What each of OnTrack's outcomes is called, as a settled task shows it. */
export const OUTCOME_LABELS: Record<ItemOutcome, string> = { open: "Open", succeeded: "Done", failed: "Failed", canceled: "Canceled" };

// ── presets ─────────────────────────────────────────────────────────────

/**
 * The link editor's presets, in the order it offers them, then `custom` for any other policy.
 * - `follow`: settles, fails and cancels with it, cancels when it's archived, deleted or ended,
 *   takes its main date as the due date, and reopens what it closed.
 * - `settle`: settles when it succeeds, and nothing else.
 * - `date`: only its main date as the due date.
 * - `off`: changes nothing.
 */
export const PRESETS = ["follow", "settle", "date", "off", "custom"] as const;
export type Preset = (typeof PRESETS)[number];

/** What each preset is called and does, as its card says. */
export const PRESET_CHOICES: { value: Preset; label: string; description: string }[] = [
	{ value: "follow", label: "Follow it", description: "Settles, fails or cancels with it, takes its date as the due date, and reopens if it opens again." },
	{ value: "settle", label: "Settle when it's done", description: "Settles the task when it succeeds; nothing else." },
	{ value: "date", label: "Only its date", description: "Keeps the due date on its date; you settle the task." },
	{ value: "off", label: "Don't follow", description: "Changes nothing here when it changes." },
	{ value: "custom", label: "Custom", description: "Your own choice of the details below." },
];

/** The kinds of date a task can be due on, the deadline's first: a link's main date is the first of these it has. */
const MAIN_KINDS: readonly RecordDate["kind"][] = ["due", "deadline", "cancel-by", "expires", "ends", "renews", "birthday", "anniversary"];

/** The record's date a due date follows by default: its own deadline first. */
export function mainDate(facets: RecordFacets | undefined): RecordDate | undefined {
	for (const kind of MAIN_KINDS) {
		const d = facets?.dates?.find((x) => x.kind === kind);
		if (d) return d;
	}
	return undefined;
}

/** Whether a subject has an outcome to follow: a status, or the type that always has one (an occurrence). */
export const hasStatus = (facets: RecordFacets | undefined, type?: string) => !!facets?.status || type === "occurrence";

/** The policy a preset stands for, on a subject with these facets. */
export function presetPolicy(preset: Preset, facets: RecordFacets | undefined, type?: string): LinkPolicy {
	const date = mainDate(facets);
	switch (preset) {
		case "follow":
			return { ...(hasStatus(facets, type) && { outcomes: [...CLOSED_OUTCOMES] }), cancelWhen: ["archived", "deleted", "ended"], ...(date && { due: { date: date.id } }), mirror: true };
		case "settle":
			return { outcomes: ["succeeded"] };
		case "date":
			return date ? { due: { date: date.id } } : {};
		default:
			return {};
	}
}

/**
 * The policy a link starts with when the person links a subject by hand: Follow it for a subject
 * that has an outcome (a payment due, a service due), none for a plain thing.
 */
export const defaultPolicy = (facets: RecordFacets | undefined, type?: string): LinkPolicy | undefined => (hasStatus(facets, type) ? presetPolicy("follow", facets, type) : undefined);

const CANCEL_ORDER: readonly CancelWhen[] = ["archived", "deleted", "ended"];
/** A policy written one way: lists in their order, nothing empty, no 0 days before, no mirror off. */
export function normalPolicy(p: LinkPolicy | undefined): LinkPolicy {
	if (!p) return {};
	const outcomes = CLOSED_OUTCOMES.filter((o) => p.outcomes?.includes(o));
	const cancel = CANCEL_ORDER.filter((c) => p.cancelWhen?.includes(c));
	return {
		...(outcomes.length && { outcomes }),
		...(cancel.length && { cancelWhen: cancel }),
		...(p.due && { due: { date: p.due.date, ...(p.due.daysBefore && { daysBefore: p.due.daysBefore }) } }),
		...(p.condition && { condition: p.condition }),
		...(p.mirror && { mirror: true }),
	};
}

/**
 * Which preset a policy is, else `custom`. A due rule matches a preset's by being there, whichever
 * date it follows, when the record's dates aren't known (its provider can't be reached).
 */
export function presetOf(policy: LinkPolicy | undefined, facets: RecordFacets | undefined, type?: string): Preset {
	const have = normalPolicy(policy);
	const { due, ...rest } = have;
	for (const preset of ["off", "follow", "settle", "date"] as const) {
		const want = normalPolicy(presetPolicy(preset, facets, type));
		const { due: wantDue, ...wantRest } = want;
		if (JSON.stringify(rest) !== JSON.stringify(wantRest)) continue;
		if (JSON.stringify(due) === JSON.stringify(wantDue)) return preset;
		if (!facets?.dates && !!due === (preset === "follow" || preset === "date") && !due?.daysBefore) return preset;
	}
	return "custom";
}

// ── words ───────────────────────────────────────────────────────────────

const listed = (words: string[], last = "or") => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} ${last} ${words.at(-1)}`);
const daysWords = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** A date as people read it in a line: "Jan 1", with the year when it isn't this one. */
export function shortDate(date: string, today: string): string {
	return date.slice(0, 4) === today.slice(0, 4) ? monthDay(date) : fullDate(date);
}

/** A record's date's name in a line: its label, or "due" for its own deadline. */
const dateName = (d: RecordDate) => (d.kind === "due" ? "due" : d.label.toLowerCase());

/** What a link's policy does, in a line for people and agents ("settles, fails or cancels with it · due date follows “Due” · reopens what it closed"). */
export function policyWords(policy: LinkPolicy | undefined, facets?: RecordFacets): string {
	const p = normalPolicy(policy);
	const parts: string[] = [];
	if (p.outcomes) {
		const verbs = p.outcomes.map((o) => (o === "succeeded" ? "settles" : o === "failed" ? "fails" : "cancels"));
		parts.push(`${listed(verbs)} with it`);
	}
	if (p.cancelWhen) parts.push(`cancels when it's ${listed(p.cancelWhen)}`);
	if (p.due) {
		const d = facets?.dates?.find((x) => x.id === p.due!.date);
		const n = p.due.daysBefore ?? 0;
		parts.push(`due date follows ${d ? `“${d.label}”` : `its date “${p.due.date}”`}${n ? `, ${daysWords(n)} before` : ""}`);
	}
	if (p.condition) {
		const c = facets?.conditions?.find((x) => x.id === p.condition);
		parts.push(`open while ${c ? `“${c.label}”` : `“${p.condition}”`} is on`);
	}
	if (p.mirror) parts.push("reopens what it closed");
	return parts.length ? parts.join(" · ") : "changes nothing";
}

/** The status of a subject in a word, as its pill says it. */
export const STATUS_WORDS: Record<string, string> = { open: "Open", succeeded: "Done", failed: "Failed", canceled: "Canceled" };

/**
 * What a subject's facets say, as parts of a line: "due", a date, "€1,200 of €2,000 paid", "Paid on 3 Jan".
 * Its main date while it's open, its progress, its summary, and whether it ended or is gone (not
 * with `existence: false`, where a pill says it). `date` writes a date.
 */
function facetsParts<D extends string | TypedValue>(facets: RecordFacets, today: string, date: (d: string) => D, existence = true): (string | D)[][] {
	const parts: (string | D)[][] = [];
	if (existence && facets.existence === "deleted") parts.push(["Deleted"]);
	else if (existence && facets.existence === "archived") parts.push(["Archived"]);
	if (facets.phase?.state === "ended") parts.push(facets.phase.ends ? ["Ended ", date(facets.phase.ends)] : ["Ended"]);
	else if (facets.phase?.state === "upcoming") parts.push(facets.phase.starts ? ["Starts ", date(facets.phase.starts)] : ["Upcoming"]);
	const main = mainDate(facets);
	if (main && (!facets.status || facets.status.state === "open")) parts.push([`${dateName(main)} `, date(recordDateOn(main, today))]);
	const p = facets.progress;
	if (p) parts.push([p.text ?? `${p.value} of ${p.target}${p.unit ? ` ${p.unit}` : ""}`]);
	if (facets.summary) parts.push([facets.summary]);
	for (const c of facets.conditions ?? []) if (c.on === true) parts.push([c.label]);
	return parts;
}

/** What a subject's facets say, in a line of text: "due Jan 1 · €1,200 of €2,000 paid · Paid on 3 Jan". */
export function facetsLine(facets: RecordFacets | undefined, today: string): string {
	if (!facets) return "";
	return facetsParts(facets, today, (d) => shortDate(d, today))
		.map((p) => p.join(""))
		.join(" · ");
}

/**
 * The same line for a screen, its dates typed values ToolBelt writes by the person's preferences
 * (`ui.typed-values`; the SDK writes them out for older hosts): the Follows World list's.
 */
export function facetsText(facets: RecordFacets | undefined, today: string, existence = true): TextValue {
	if (!facets) return "";
	const parts = facetsParts(facets, today, (d) => typed.date(d.slice(0, 10)), existence);
	if (!parts.length) return "";
	return typed.text(parts.flatMap((p, i) => (i ? [" · ", ...p] : p)));
}

/**
 * The link editor's presets with what each would do for this subject, in plain words: Follow it
 * names what it follows, a preset with nothing to follow says so.
 */
export function presetChoices(facets: RecordFacets | undefined, type: string | undefined, today: string): typeof PRESET_CHOICES {
	const status = hasStatus(facets, type);
	const date = mainDate(facets);
	const when = date && shortDate(recordDateOn(date, today), today);
	// "in step with it (Dec 20)" for its own deadline, "on its “Renews” date (Mar 1)" for another.
	const keeps = !date ? "" : date.kind === "due" ? `keeps the due date in step with it (${when})` : `keeps the due date on its “${date.label}” date (${when})`;
	const ends = facets?.phase ? ", or ends" : "";
	const follow = status
		? `Settles, fails or cancels with it${keeps ? `, ${keeps}` : ""}, and reopens if it opens again.`
		: `Cancels if it's archived or deleted${ends}${keeps ? `, ${keeps}` : ""}, and reopens if it comes back.`;
	const words: Record<Preset, string> = {
		follow,
		settle: status ? "Settles the task when it's done. Nothing else changes." : "It has no outcome to follow, so nothing would change.",
		date: keeps ? `${keeps.charAt(0).toUpperCase()}${keeps.slice(1)}. You settle the task.` : "It has no date to follow, so nothing would change.",
		off: "Nothing here changes when it does.",
		custom: "Choose each rule yourself.",
	};
	return PRESET_CHOICES.map((c) => ({ ...c, description: words[c.value] }));
}

// ── applying ────────────────────────────────────────────────────────────

/** What reconciling needs to know beyond the data: the provider's name, today (`YYYY-MM-DD`) and now. */
/**
 * What a pass of reconcile works with: the provider's name, today and now on OnTrack's clock, and
 * the preferences its reason lines' dates are written by (`ctx.preferences` from a host that sends
 * them; OnTrack's own copy, the Mac's formats, before ToolBelt 0.49).
 */
export type LinkContext = { source: string; today: string; now: number; prefs?: Preferences };

/**
 * Moves a task to the outcome a policy asked for: Settled (done, failed or canceled, `outcome`
 * recording the last two), or back to its home (To do once accepted, else the Inbox) with the
 * reason as why it came back. Throws `InvalidInput` when the move isn't possible.
 */
function applyOutcome(data: Data, task: Task, to: ItemOutcome, reason: string, source: string, now: number) {
	if (to === "open") {
		if (task.state !== "settled") return;
		life.transition(data, task.id, life.homeOf(task), { reason }, now);
	} else {
		if (task.state !== "settled") life.transition(data, task.id, "settled", {}, now);
		if (to === "succeeded") delete task.outcome;
		else task.outcome = to as Exclude<ClosedOutcome, "succeeded">;
	}
	// Why it's where it is and who moved it, until it moves again: its row and drawer say so
	// (a settled task is never unread; a reopened one is, saying why).
	task.cameBack = { reason, at: now, by: source };
	task.updated = now;
}

/** What reconciling a link changed: the task (its state, due date, a note), only the link's memory, or nothing. */
export type LinkChange = "task" | "memory" | undefined;

/**
 * Reconciles one link of a task (one with a policy) against its subject's state now: applies the
 * outcome and due date `reconcile` asks for, writes their reason lines and its notes as one update
 * (a note also marks the task unread, saying it), and keeps the memory it returns. A move the task
 * can't make leaves everything, memory too, as it was.
 */
export function reconcileLink(data: Data, task: Task, link: About, seen: Seen, ctx: LinkContext): LinkChange {
	if (!link.policy) return undefined;
	const item = itemOf(task);
	if (!item) return undefined;
	let r: ReturnType<typeof reconcile>;
	try {
		r = reconcile(seen.facets, link.policy, link.memory ?? {}, item, { title: seen.title.replace(/\s+/g, " ").trim().slice(0, 200) || undefined, source: ctx.source.slice(0, 200) || undefined, today: ctx.today, prefs: ctx.prefs ?? preferences() });
	} catch (e) {
		console.error(`ontrack: #${task.id}'s link to ${link.name} can't be followed: ${String((e as Error)?.message ?? e)}`);
		return undefined;
	}
	// The SDK writes the lines' dates by the person's region ("Due Jan 5, 2027: …").
	const lines: string[] = [];
	if (r.outcome) {
		const reason = r.outcome.reason;
		try {
			applyOutcome(data, task, r.outcome.to, reason, ctx.source, ctx.now);
		} catch {
			return undefined;
		}
		lines.push(reason);
	}
	if (r.due) {
		setDueFromLink(data, task.id, r.due.to, ctx.now);
		// A series of one starts where its task's due date is.
		life.followDue(data, task.id, ctx.now);
		lines.push(r.due.reason);
	}
	if (r.notes.length) {
		const notes = r.notes;
		lines.push(...notes);
		life.markUnread(task, notes.at(-1)!);
	}
	// Written by what it follows ("World"), as the updates' timeline names it.
	if (lines.length) addNote(data, task.id, lines.length === 1 ? lines[0]! : lines.map((l) => `- ${l}`).join("\n"), ctx.now, ctx.source || undefined);
	const memory = Object.keys(r.memory).length ? r.memory : undefined;
	const remembered = JSON.stringify(memory) !== JSON.stringify(link.memory);
	if (memory) link.memory = memory;
	else delete link.memory;
	return lines.length ? "task" : remembered ? "memory" : undefined;
}

/**
 * Reconciles every link with a policy to `provider`'s subjects that `seen` holds (what its `get`
 * just answered), on tasks that aren't archived. Returns the tasks that changed, and whether only
 * links' memory did on others.
 */
export function reconcileAll(data: Data, provider: string, seen: ReadonlyMap<string, Seen>, ctx: LinkContext): { tasks: number[]; memory: boolean } {
	const tasks: number[] = [];
	let memory = false;
	for (const task of [...data.tasks]) {
		if (task.archived || !task.about?.some((a) => a.policy)) continue;
		let changed = false;
		for (const link of task.about ?? []) {
			const s = link.provider === provider ? seen.get(aboutKey(link)) : undefined;
			const r = s && reconcileLink(data, task, link, s, ctx);
			if (r === "task") changed = true;
			else if (r === "memory") memory = true;
		}
		if (changed) tasks.push(task.id);
	}
	return { tasks, memory };
}

/** The subject ids whose links were made, removed or given another policy between two data. */
export function changedLinks(before: Data, after: Data): string[] {
	const look = (d: Data) => new Map(d.tasks.flatMap((t) => (t.about ?? []).map((a) => [`${t.id}\u0000${aboutKey(a)}`, { id: a.id, policy: JSON.stringify(a.policy ?? null) }] as const)));
	const was = look(before);
	const is = look(after);
	const ids = new Set<string>();
	for (const [k, v] of is) if (was.get(k)?.policy !== v.policy) ids.add(v.id);
	for (const [k, v] of was) if (!is.has(k)) ids.add(v.id);
	return [...ids];
}

/** The "no date" and "no condition" choices of the link editor. */
export const NO_CHOICE = "none";

/**
 * A link editor's draft after the person changed one of its fields (`link-policy`): a preset
 * sets every detail for this subject; each switch adds or removes its outcome or what cancels;
 * a date, how early, a condition or mirror sets that rule.
 */
export function editPolicy(draft: LinkPolicy, field: string, value: unknown, facets: RecordFacets | undefined, type?: string): LinkPolicy {
	const p = normalPolicy(draft);
	const on = value === true;
	const toggle = <T extends string>(list: T[] | undefined, item: T) => (on ? [...new Set([...(list ?? []), item])] : (list ?? []).filter((x) => x !== item));
	switch (field) {
		case "preset":
			return (PRESETS as readonly unknown[]).includes(value) && value !== "custom" ? presetPolicy(value as Preset, facets, type) : p;
		case "succeeded":
		case "failed":
		case "canceled":
			return normalPolicy({ ...p, outcomes: toggle(p.outcomes, field) });
		case "archived":
		case "deleted":
		case "ended":
			return normalPolicy({ ...p, cancelWhen: toggle(p.cancelWhen, field) });
		case "due": {
			const { due: _, ...rest } = p;
			return typeof value === "string" && value && value !== NO_CHOICE ? normalPolicy({ ...rest, due: { date: value, ...(p.due?.daysBefore && { daysBefore: p.due.daysBefore }) } }) : rest;
		}
		case "daysBefore": {
			const n = Number(value);
			return p.due && Number.isInteger(n) && n >= 0 ? normalPolicy({ ...p, due: { date: p.due.date, daysBefore: n } }) : p;
		}
		case "condition": {
			const { condition: _, ...rest } = p;
			return typeof value === "string" && value && value !== NO_CHOICE ? { ...rest, condition: value } : rest;
		}
		case "mirror":
			return normalPolicy({ ...p, mirror: on });
	}
	return p;
}

// ── reading the subjects' state ─────────────────────────────────────────

/** The most ids one `get` asks for. */
export const GET_BATCH = 50;
/** The most linked subjects one pass reads: those with a policy first, then those open tasks show. */
export const LINKED_MAX = 1000;

/**
 * A subject as `get` answered it, as reconcile reads it: its facets (none before `subjects` 1.7,
 * when an archived one is `archived`), or undefined when its facets are malformed (skipped, never
 * taken as deleted).
 */
export function seenOf(s: { name?: unknown; label?: unknown; archived?: unknown; facets?: unknown }): Seen | undefined {
	const title = typeof s.name === "string" ? s.name : typeof s.label === "string" ? s.label : "";
	if (s.facets === undefined) return { facets: s.archived === true ? { existence: "archived" } : {}, title };
	if (facetsProblem(s.facets)) return undefined;
	return { facets: s.facets as RecordFacets, title };
}

/** Which linked subjects of `provider` a pass reads: with a policy first (any task not archived), then the open tasks' others. */
export function linkedIds(data: Data, provider: string, only?: ReadonlySet<string>): string[] {
	const first = new Set<string>();
	const then = new Set<string>();
	for (const t of data.tasks) {
		if (t.archived) continue;
		for (const a of t.about ?? []) {
			if (a.provider !== provider || (only && !only.has(a.id))) continue;
			if (a.policy) first.add(a.id);
			else if (t.state !== "settled") then.add(a.id);
		}
	}
	return [...first, ...[...then].filter((id) => !first.has(id))].slice(0, LINKED_MAX);
}

/**
 * Reads the linked subjects' facets with the provider's `get` (`subjects` service), in batches of
 * `GET_BATCH`, one pass at a time, and hands what it read to `apply`. An id `get` leaves out is
 * deleted; a call that fails (provider unavailable, not allowed, failing) says nothing, and its
 * ids are skipped. A request during a pass runs another after it. Keeps what it read for the
 * drawer (`seen`), which draws again when that changes.
 */
export function linkWatcher(options: { data: () => Data; apply: (provider: { id: string; name: string }, seen: Map<string, Seen>) => void; invalidate: () => void; service: string }) {
	const seen = new Map<string, Seen>();
	let running: Promise<void> | undefined;
	let wanted: Set<string> | "all" | undefined;

	async function read(c: Context, provider: { id: string }, ids: string[]): Promise<Map<string, Seen>> {
		const out = new Map<string, Seen>();
		for (let i = 0; i < ids.length; i += GET_BATCH) {
			const batch = ids.slice(i, i + GET_BATCH);
			let answer: { subjects?: unknown } | undefined;
			try {
				answer = await c.services.call<{ subjects?: unknown }>(options.service, "get", { ids: batch });
			} catch (e) {
				if (!(e instanceof ServiceCallError)) console.error(`ontrack: reading linked subjects failed: ${String((e as Error)?.message ?? e)}`);
				break;
			}
			if (!Array.isArray(answer?.subjects)) continue;
			const answered = new Map<string, Seen | undefined>();
			for (const s of answer.subjects as Record<string, unknown>[]) if (s && typeof s.id === "string" && batch.includes(s.id)) answered.set(s.id, seenOf(s));
			for (const id of batch) {
				const key = aboutKey({ provider: provider.id, id });
				if (!answered.has(id)) out.set(key, { facets: { existence: "deleted" }, title: "" });
				else if (answered.get(id)) out.set(key, answered.get(id)!);
			}
		}
		return out;
	}

	async function pass(c: Context, only: Set<string> | "all") {
		const state = c.services.state(options.service);
		if (!c.capabilities.has("services") || state.state !== "available") return;
		const provider = { id: state.provider.id, name: state.provider.name };
		const ids = linkedIds(options.data(), provider.id, only === "all" ? undefined : only);
		if (!ids.length) return;
		const got = await read(c, provider, ids);
		// A deleted subject keeps the name the link holds.
		for (const [key, s] of got) if (!s.title) s.title = options.data().tasks.flatMap((t) => t.about ?? []).find((a) => aboutKey(a) === key)?.name ?? "";
		const before = JSON.stringify([...got].map(([k]) => [k, seen.get(k)]));
		for (const [k, s] of got) seen.set(k, s);
		options.apply(provider, got);
		if (JSON.stringify([...got].map(([k]) => [k, seen.get(k)])) !== before) options.invalidate();
	}

	/** Asks for a pass over every linked subject, or only these ids; one runs at a time. */
	function request(c: Context, ids?: Iterable<string>): Promise<void> {
		const add = ids === undefined ? "all" : new Set(ids);
		if (add !== "all" && !add.size) return running ?? Promise.resolve();
		wanted = wanted === "all" || add === "all" ? "all" : new Set([...(wanted ?? []), ...add]);
		running ??= (async () => {
			while (wanted !== undefined) {
				const now = wanted;
				wanted = undefined;
				try {
					await pass(c, now);
				} catch (e) {
					console.error(`ontrack: following linked subjects failed: ${String((e as Error)?.message ?? e)}`);
				}
			}
		})().finally(() => (running = undefined));
		return running;
	}

	return {
		request,
		/** What the provider last said of a linked subject, by `aboutKey`. */
		seen: (key: string): Seen | undefined => seen.get(key),
		/** Resolves once no pass is running (tests). */
		idle: () => running ?? Promise.resolve(),
	};
}
export type LinkWatcher = ReturnType<typeof linkWatcher>;
