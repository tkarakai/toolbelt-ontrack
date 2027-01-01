// Which tasks wait on the tasks they need (the built-in Needs relation, `blocks` held by the
// needed task), and where the list shows them: a waiting task leaves its own section and stands,
// as a copy, under each open task it needs, two layers deep. Nothing here changes a task's state:
// it comes back to its place by itself. No I/O.
import { descendantsOf, isReading, type Data, type Task } from "./model";

/** How many layers of waiting tasks the list shows under a task; what waits further on is in the drawer. */
export const WAITING_LAYERS = 2;

const open = (t: Task) => !t.archived && t.state !== "settled";

export type Waiting = {
	/** Task → the open tasks it needs, in the order of their ids. */
	needs: Map<number, Task[]>;
	/** Task → the open tasks that need it and are held up by it (not a parent needing its own subtask, nor tasks in a loop). */
	holds: Map<number, Task[]>;
	/** Tasks whose needs go round in a loop: none could come first, so each keeps its own row. */
	looped: Set<number>;
	/** Tasks that leave their own section: To do and Working on ones held up, unless started anyway. */
	waits: Set<number>;
};

const caches = new WeakMap<Data, Waiting>();

/** The waiting tasks in `data`; worked out once for a read-only copy (`forReading`). */
export function waitingIn(data: Data): Waiting {
	const had = caches.get(data);
	if (had) return had;
	const byId = new Map(data.tasks.map((t) => [t.id, t]));
	const needs = new Map<number, Task[]>();
	for (const t of data.tasks) {
		if (!open(t)) continue;
		for (const r of t.relations) {
			const by = r.type === "blocks" ? byId.get(r.task) : undefined;
			if (by && open(by)) needs.set(by.id, [...(needs.get(by.id) ?? []), t]);
		}
	}
	// What holds a task up: a parent that needs its own subtask stays above it.
	const heldBy = new Map<number, number[]>();
	for (const [id, list] of needs) {
		const under = new Set(descendantsOf(data, id).map((u) => u.task.id));
		const by = list.filter((n) => !under.has(n.id)).map((n) => n.id);
		if (by.length) heldBy.set(id, by);
	}
	const looped = loops(heldBy);
	const holds = new Map<number, Task[]>();
	const waits = new Set<number>();
	for (const t of data.tasks) {
		const by = heldBy.get(t.id);
		if (!by || looped.has(t.id)) continue;
		for (const n of by) holds.set(n, [...(holds.get(n) ?? []), t]);
		if ((t.state === "todo" || t.state === "working") && !t.anyway) waits.add(t.id);
	}
	const out = { needs, holds, looped, waits };
	if (isReading(data)) caches.set(data, out);
	return out;
}

/**
 * The tasks on a loop: what's left after taking away, again and again, tasks that need nothing
 * left and tasks nothing left needs.
 */
function loops(heldBy: Map<number, number[]>): Set<number> {
	const left = new Set(heldBy.keys());
	for (let changed = true; changed; ) {
		changed = false;
		const needed = new Set([...left].flatMap((id) => heldBy.get(id)!.filter((n) => left.has(n))));
		for (const id of left)
			if (!needed.has(id) || !heldBy.get(id)!.some((n) => left.has(n))) {
				left.delete(id);
				changed = true;
			}
	}
	return left;
}

/** Where a list's tasks show: `own` in their sections, and `under` each task the shown ones waiting on it. */
export type Arranged = { own: Task[]; under: Map<number, Task[]> };

/**
 * `shown` (what passes the search and filters, in order) arranged. A waiting task leaves its
 * section only when a task it needs is shown too, so a filter never makes it vanish. Past the
 * second layer it isn't listed, except in a search (`searching`), which found it: there it has a
 * row of its own. Waiting tasks in the Inbox, Stalled, Scheduled and Watching, and ones started
 * anyway, show in both places. `room`: the most copies the list may add; past it, nothing moves.
 */
export function arrange(shown: Task[], w: Waiting, searching: boolean, room: number): Arranged {
	const ids = new Set(shown.map((t) => t.id));
	const rank = new Map(shown.map((t, i) => [t.id, i]));
	const under = new Map<number, Task[]>();
	const away = new Set<number>();
	for (const t of shown) {
		const held = (w.holds.get(t.id) ?? []).filter((d) => ids.has(d.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
		if (!held.length) continue;
		under.set(t.id, held);
		for (const d of held) if (w.waits.has(d.id)) away.add(d.id);
	}
	if (!under.size) return { own: shown, under };
	const listed = new Set<number>();
	let copies = 0;
	const walk = (id: number, layer: number) => {
		for (const d of layer < WAITING_LAYERS ? (under.get(id) ?? []) : []) {
			listed.add(d.id);
			if (++copies > room) return;
			walk(d.id, layer + 1);
		}
	};
	for (const t of shown) if (!away.has(t.id)) walk(t.id, 0);
	if (copies > room) return { own: shown, under: new Map() };
	return { own: shown.filter((t) => !away.has(t.id) || (searching && !listed.has(t.id))), under };
}

/** Every shown task waiting on `id`, directly or further on, each once. */
export function allUnder(under: Map<number, Task[]>, id: number): Task[] {
	const out = new Map<number, Task>();
	const walk = (at: number) => {
		for (const t of under.get(at) ?? [])
			if (!out.has(t.id)) {
				out.set(t.id, t);
				walk(t.id);
			}
	};
	walk(id);
	return [...out.values()];
}
