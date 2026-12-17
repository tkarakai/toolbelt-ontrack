// Find by meaning, through the Retrieval service another plugin provides (`services.uses` in
// toolbelt.json). OnTrack keeps the service's index in step with its tasks: each task that isn't
// archived is an item (its name, description and updates), sent again when those change and removed
// when it's archived or deleted. A search asks the service for tasks close to its words in meaning;
// the Tasks screen lists the closest it didn't already find by words under "By meaning".
//
// The person decides whether a provider is there. Until one is allowed and running, OnTrack works as
// it always did: nothing is sent and the search finds by words alone. While searching, a quiet line
// says why when a provider is there but meaning isn't: installed but not allowed (where to allow it),
// not running, its model unreachable (Retrieval's own reason, and where to fix it), or a failed call.
import { ServiceCallError, type Context, type ServiceState } from "@toolbelt/sdk";
import type { Data, Task } from "./model";

export const SERVICE = "retrieval";
/** What the Tasks screen shows of a search's meaning: the closest tasks' ids, or a line saying why it can't. */
export type Meaning = { ids: number[] } | { hint: string };
/** One of the index's entries: a task's name as its title, its description and updates as its text. */
export type Item = { id: string; title: string; text: string };

/** Retrieval's limits (API 1.0): items per `upsert`, ids per `remove`, an item's text, a query. */
const UPSERT_MAX = 200;
const REMOVE_MAX = 1000;
const TEXT_MAX = 64_000;
const QUERY_MAX = 1000;
/**
 * A call's params stay well under ToolBelt's 1 MiB (`LIMITS.serviceBytes`): a batch closes at about
 * half of it, and at `BATCH_ITEMS` items, so embedding one batch never takes the 30 s a call has.
 */
const BATCH_BYTES = 512 * 1024;
const BATCH_ITEMS = 50;
/**
 * How many hits a search asks for: Retrieval's most (`LIMITS.results`), so the 20 the screen lists
 * (`MEANING_SHOWN`) remain after the ones the filters or the words already took.
 */
export const SEARCH_LIMIT = 50;
/** A search's words must say this much before meaning is asked (one or two letters say nothing). */
const QUERY_MIN = 3;
/** Searches remembered, the most recent, so going back to one shows it at once. */
const CACHED = 20;
/** How long to wait after a failed call before trying again. */
const RETRY_MS = 30_000;

export const HINT = "Find tasks by meaning too: allow OnTrack to use it in Settings → Plugins → Services";
/** The most of a provider's reason a line shows. */
const REASON_MAX = 100;

/**
 * A provider's or ToolBelt's reason, short enough for one line: its first clause (up to a colon, a
 * parenthesis or the end of its first sentence), without a final period. Undefined: it says nothing.
 */
export function shortReason(text: unknown): string | undefined {
	if (typeof text !== "string") return undefined;
	const s = text.replace(/\s+/g, " ").trim().split(/: | \(|\. /)[0]!.replace(/[.\s]+$/, "");
	if (!s) return undefined;
	return s.length > REASON_MAX ? `${s.slice(0, REASON_MAX - 1).trimEnd()}…` : s;
}

/** The quiet line for a search found by words only: why, then where to fix it (if anywhere). */
const wordsOnly = (why: string, fix?: string) => `Finding by words only: ${why}${fix ? `. ${fix}` : ""}`;

/**
 * Why a search found by words only, as the Tasks screen says it. `answered`: the provider answered by
 * words (`mode: "words"`) with its `reason`; otherwise the call failed (a `ServiceCallError`, or
 * `"late"` when an agent's read stopped waiting for it).
 */
export function unansweredHint(provider: string, why: { answered: true; reason?: unknown } | { answered: false; error: unknown }): string {
	if (why.answered) {
		const reason = shortReason(why.reason);
		return reason ? wordsOnly(reason, `Fix it on ${provider}'s screen`) : wordsOnly(`${provider} isn't finding by meaning now`, `See ${provider}'s screen`);
	}
	const code = why.error === "late" ? "timeout" : why.error instanceof ServiceCallError ? why.error.code : "failed";
	if (code === "timeout") return wordsOnly(`${provider} didn't answer in time`);
	if (code === "busy") return wordsOnly(`${provider} is busy`);
	if (code === "unavailable") return wordsOnly(`${provider} isn't running`, "See Settings → Plugins");
	return wordsOnly(`${provider}'s search failed`, `See ${provider}'s screen`);
}

/**
 * The line for a provider OnTrack had that can't be used now (ToolBelt's `unavailable` reason): not
 * running, or the wrong API version. None when no plugin provides the service at all.
 */
export function unavailableHint(reason: string): string | undefined {
	const short = shortReason(reason);
	return short && !/^No installed plugin provides /.test(reason) ? wordsOnly(short, "See Settings → Plugins") : undefined;
}

/** The index's entry for a task, or none for a task that's out of the way (archived). */
export function itemOf(task: Task): Item | undefined {
	if (task.archived) return undefined;
	const text = [task.desc, ...task.updates.map((u) => u.text)].map((s) => s.trim()).filter(Boolean).join("\n\n");
	return { id: String(task.id), title: task.name, text: text.length > TEXT_MAX ? text.slice(0, TEXT_MAX) : text };
}

/** What a search's words ask of meaning, or nothing: too short, or only a task's number. */
export function queryOf(search: string): string | undefined {
	const q = search.trim().slice(0, QUERY_MAX);
	return q.length < QUERY_MIN || /^#?\d+$/.test(q) ? undefined : q;
}

/** The parts of `items` that fit one call each. */
export function batches<T>(items: T[], most: number, bytes = Infinity): T[][] {
	const out: T[][] = [];
	let batch: T[] = [];
	let size = 0;
	for (const item of items) {
		const n = JSON.stringify(item).length + 1;
		if (batch.length && (batch.length >= most || size + n > bytes)) (out.push(batch), (batch = []), (size = 0));
		batch.push(item);
		size += n;
	}
	if (batch.length) out.push(batch);
	return out;
}

const hashOf = (item: Item) => Bun.hash(`${item.title}\u0000${item.text}`).toString(36);

type Search = { mode?: string; reason?: unknown; hits?: { id?: unknown }[] };

export type Options = {
	/** The tasks as they are now. */
	data: () => Data;
	/** How long after a change the index is brought in step, so a burst of edits is one call. */
	syncAfterMs?: number;
	/** Tells the screens to draw again: a search's meaning came, or what it can offer changed. */
	invalidate: () => void;
	/**
	 * How long a search answered without meaning (the provider's model down, a failed call) stays
	 * answered. Then the screens draw again and ask again, still showing why until the new answer
	 * comes, so meaning comes back with the model without a change to the tasks.
	 */
	unansweredMs?: number;
};

/**
 * Keeps the index in step and answers searches. One call at a time keeps the index's order
 * (an upsert never overtakes a removal) and leaves the other 15 of ToolBelt's 16 for searches.
 */
export function meaning({ data, syncAfterMs = 1_000, invalidate, unansweredMs = 10_000 }: Options) {
	let ctx: Context | undefined;
	let state: ServiceState = { state: "unavailable", reason: "" };
	/** The provider's name, for the lines that say why a search found by words only. */
	let provider = "Retrieval";
	/**
	 * Whether a provider was there (available or not allowed) since OnTrack started. Only then does
	 * `unavailable` say why on the screen: without one, the search is as it always was.
	 */
	let seen = false;
	/** What the index holds, as far as OnTrack knows: task id → its item's hash. */
	const sent = new Map<string, string>();
	/** Whether the index has been checked against the tasks since the provider became available. */
	let reconciled = false;
	let running: Promise<void> | undefined;
	let again = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	/**
	 * Search words → the ids the service answered by meaning, most recent last. An answer without
	 * meaning has no ids and a `hint` saying why: `recheck` makes those `stale` a while later.
	 */
	type Answer = { ids: number[]; hint?: string; stale?: true };
	const found = new Map<string, Answer>();
	const answer = (query: string) => found.get(query);
	const shown = (a: Answer | undefined): Meaning | undefined => (!a ? undefined : a.hint ? { hint: a.hint } : a.ids.length ? { ids: a.ids } : undefined);
	let recheck: ReturnType<typeof setTimeout> | undefined;
	/**
	 * A while from now, marks the answers without meaning stale and draws again: a stale answer still
	 * shows, so the line doesn't blink, and asks again; the new answer draws when it shows otherwise.
	 */
	function recheckLater() {
		if (recheck) return;
		recheck = setTimeout(() => {
			recheck = undefined;
			let had = false;
			for (const a of found.values()) if (a.hint && !a.stale) ((a.stale = true), (had = true));
			if (had && available()) invalidate();
		}, unansweredMs);
	}
	const asking = new Map<string, Promise<void>>();

	const available = () => state.state === "available" && ctx?.mode === "active";
	const call = <T>(method: string, params?: unknown) => ctx!.services.call<T>(SERVICE, method, params);

	/** Brings the index in step after `ms`, unless a sync is already waiting. */
	function later(ms = syncAfterMs) {
		if (!available() || timer) return;
		timer = setTimeout(() => {
			timer = undefined;
			void sync();
		}, ms);
	}

	function sync(): Promise<void> {
		if (!available()) return Promise.resolve();
		if (running) {
			again = true;
			return running;
		}
		running = step()
			.catch((e) => {
				// The provider went away or stopped allowing it: its state says so and starts over.
				if (e instanceof ServiceCallError && (e.code === "unavailable" || e.code === "unauthorized")) return;
				console.error(`ontrack: keeping Find by meaning in step failed (${e instanceof ServiceCallError ? e.code : "error"}): ${(e as Error)?.message ?? e}`);
				later(RETRY_MS);
			})
			.finally(() => {
				running = undefined;
				if (again) {
					again = false;
					void sync();
				}
			});
		return running;
	}

	/** Sends what changed since the last call: removals first, then new and changed tasks. */
	async function step() {
		const fresh = !reconciled;
		// After a start or a new provider, everything goes again: what a sync running across the
		// change sent may have reached only the provider before.
		if (fresh) sent.clear();
		const wanted = new Map<string, Item>();
		for (const task of data().tasks) {
			const item = itemOf(task);
			if (item) wanted.set(item.id, item);
		}
		const gone = [...sent.keys()].filter((id) => !wanted.has(id));
		const changed = [...wanted.values()].filter((item) => sent.get(item.id) !== hashOf(item));
		let touched = false;
		for (const ids of batches(gone, REMOVE_MAX)) {
			await call("remove", { ids });
			for (const id of ids) sent.delete(id);
			touched = true;
		}
		for (const items of batches(changed, Math.min(UPSERT_MAX, BATCH_ITEMS), BATCH_BYTES)) {
			// The provider skips items whose words it already has, so sending one again costs little.
			await call("upsert", { items });
			for (const item of items) sent.set(item.id, hashOf(item));
			touched = true;
		}
		if (fresh) {
			// After a start or a new provider, every task was sent; tasks deleted while the index wasn't
			// reachable may still be in it. More entries than tasks: start it over.
			const status = await call<{ items?: number }>("status");
			if (typeof status?.items === "number" && status.items > wanted.size) {
				await call("clear");
				sent.clear();
				again = true;
			}
			reconciled = true;
		}
		if (touched) {
			// Searches answered before this change may miss it: ask again when they're shown. One
			// answered without meaning keeps its line meanwhile, so the line doesn't blink.
			for (const [query, a] of found) a.hint ? (a.stale = true) : found.delete(query);
			invalidate();
		}
	}

	/** Asks the service for tasks close to `query` in meaning; remembers the answer. */
	function ask(query: string): Promise<void> {
		const waiting = asking.get(query);
		if (waiting) return waiting;
		const done = call<Search>("search", { query, limit: SEARCH_LIMIT })
			.then(
				(r): Answer =>
					r?.mode === "meaning" && Array.isArray(r.hits)
						? { ids: r.hits.map((h) => Number(h?.id)).filter(Number.isSafeInteger) }
						: // Its model down or unreachable: Retrieval found by words, which OnTrack's own search does.
							{ ids: [], hint: unansweredHint(provider, { answered: true, reason: r?.reason }) },
				// Down, busy or refused: the search finds by words, as without the service, for now.
				(e): Answer => {
					if (!(e instanceof ServiceCallError && (e.code === "busy" || e.code === "unavailable" || e.code === "unauthorized")))
						console.error(`ontrack: Find by meaning's search failed (${e instanceof ServiceCallError ? e.code : "error"}): ${(e as Error)?.message ?? e}`);
					return { ids: [], hint: unansweredHint(provider, { answered: false, error: e }) };
				},
			)
			.then((a) => {
				asking.delete(query);
				if (!available()) return;
				const before = shown(found.get(query));
				found.delete(query);
				found.set(query, a);
				for (const old of found.keys()) if (found.size > CACHED) found.delete(old);
				if (a.hint) recheckLater();
				// Draw again when the screen shows something else now: tasks, a line, or the line gone.
				if (JSON.stringify(shown(a)) !== JSON.stringify(before)) invalidate();
			});
		asking.set(query, done);
		return done;
	}

	return {
		start(c: Context) {
			ctx = c;
			state = c.services.state(SERVICE);
			if ("provider" in state) ((provider = state.provider.name), (seen = true));
			if (available()) later(0);
		},
		stop() {
			clearTimeout(timer);
			clearTimeout(recheck);
			timer = recheck = undefined;
		},
		/** ToolBelt says whether OnTrack can use the service now (`onServiceState`). */
		onState(c: Context, status: ServiceState) {
			ctx = c;
			const was = state;
			state = status;
			if ("provider" in status) ((provider = status.provider.name), (seen = true));
			found.clear();
			// A provider (again, or another one): it may hold nothing of OnTrack's, so all goes again.
			if (status.state === "available") {
				sent.clear();
				reconciled = false;
				clearTimeout(timer);
				timer = undefined;
				later(0);
			}
			if (was.state !== status.state || (status.state === "unavailable" && was.state === "unavailable" && was.reason !== status.reason)) invalidate();
		},
		/** The tasks changed: the index follows a moment later. */
		changed: () => later(),
		/**
		 * What the Tasks screen shows of a search's meaning now, starting the search when it isn't
		 * answered yet (or its answer without meaning is stale); the screen draws again when the answer
		 * shows otherwise. `late`: an agent's read that stopped waiting, so a search still unanswered
		 * says so. Undefined: nothing (yet).
		 */
		lookup(search: string, late = false): Meaning | undefined {
			const query = queryOf(search);
			if (!query) return undefined;
			if (state.state === "unauthorized") return { hint: HINT };
			if (state.state === "unavailable") {
				const hint = seen ? unavailableHint(state.reason) : undefined;
				return hint ? { hint } : undefined;
			}
			if (!available()) return undefined;
			const a = answer(query);
			if (!a || a.stale) void ask(query);
			if (a) return shown(a);
			return late ? { hint: unansweredHint(provider, { answered: false, error: "late" }) } : undefined;
		},
		/**
		 * Whether a search can say anything by meaning now: tasks (a provider available) or why it can't
		 * (not allowed, or a provider OnTrack had can't be used). The Related pickers ask only then.
		 */
		offered(): boolean {
			if (state.state === "unauthorized") return true;
			if (state.state === "unavailable") return seen && !!unavailableHint(state.reason);
			return available();
		},
		/** Whether a search's meaning is still to come: an agent's read waits for it (`wait`). */
		pending: (search: string) => {
			const query = queryOf(search);
			return !!query && available() && !answer(query);
		},
		/** Waits for a search's meaning, at most `ms`. */
		wait(search: string, ms: number): Promise<void> {
			const query = queryOf(search);
			if (!query || !available() || answer(query)) return Promise.resolve();
			let timeout: ReturnType<typeof setTimeout> | undefined;
			return Promise.race([ask(query), new Promise<void>((resolve) => (timeout = setTimeout(resolve, ms)))]).finally(() => clearTimeout(timeout));
		},
		/** Waits until the index is in step (tests). */
		async settled() {
			while (timer || running) {
				if (timer) {
					clearTimeout(timer);
					timer = undefined;
					void sync();
				}
				await running;
			}
		},
	};
}

export type MeaningIndex = ReturnType<typeof meaning>;
