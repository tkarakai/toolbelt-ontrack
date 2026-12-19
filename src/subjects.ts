// What tasks are about: OnTrack uses the `subjects` service (World provides it: the person's
// people, things and places) for a task's About field, and provides `tasks` so World can list the
// tasks about its subjects and make one. Both are optional (capability `services`): without a
// provider, About still shows what tasks were about, by the names last seen. The contracts are in
// docs/architecture.md, "What tasks are about".
import { InvalidInput as Refusal, ServiceCallError, type Context, type VocabularyEntry } from "@toolbelt/sdk";
import { STATUS_LABELS } from "./display";
import { aboutKey, InvalidInput, type About, type Data, type Task } from "./model";

export const SUBJECTS = "subjects";
export const TASKS = "tasks";
/** The most subjects a catalog holds: `subjects.list`'s most, and a vocabulary's. */
export const CATALOG_LIMIT = 500;
/** How long the catalog is fresh: a render after it asks again (and draws again if it changed). */
export const CATALOG_FRESH_MS = 30_000;

/** A subject as `subjects.list` answers it (what OnTrack reads of it). */
export type Subject = { id: string; name: string; label: string; kindLabel?: string };
type Catalog = { provider: string; name: string; subjects: Subject[]; at: number };

/** Whether the `subjects` service can be used now. */
export const canUse = (c: Context, service: string) => c.capabilities.has("services") && c.services.state(service).state === "available";

/**
 * The provider's catalog of subjects, asked for when the service becomes available, when OnTrack
 * comes into view and when a render finds it stale; `invalidate` draws the screen again when it changes.
 */
export function subjects(options: { now: () => number; invalidate: () => void }) {
	let catalog: Catalog | undefined;
	let asking: Promise<void> | undefined;

	async function ask(c: Context) {
		const state = c.services.state(SUBJECTS);
		if (state.state !== "available") return;
		try {
			const r = await c.services.call<{ subjects?: unknown }>(SUBJECTS, "list", { limit: CATALOG_LIMIT });
			const list = Array.isArray(r?.subjects) ? r.subjects.filter(isSubject).slice(0, CATALOG_LIMIT) : [];
			const before = catalog && JSON.stringify([catalog.provider, catalog.subjects]);
			catalog = { provider: state.provider.id, name: state.provider.name, subjects: list, at: options.now() };
			if (before !== JSON.stringify([catalog.provider, catalog.subjects])) options.invalidate();
		} catch (e) {
			// Kept as it was: a task's About still reads by the names it holds.
			if (!(e instanceof ServiceCallError)) console.error(`ontrack: listing subjects failed: ${String((e as Error)?.message ?? e)}`);
		}
	}

	/** Asks for the catalog (once at a time); `wait` for the answer. */
	function refresh(c: Context): Promise<void> {
		asking ??= ask(c).finally(() => (asking = undefined));
		return asking;
	}

	return {
		refresh,
		/** ToolBelt said the service's state changed: ask again, or forget the catalog. */
		onState(c: Context) {
			if (canUse(c, SUBJECTS)) void refresh(c);
			else if (catalog) {
				catalog = undefined;
				options.invalidate();
			}
		},
		/** Before a render: a stale catalog is asked for again (the screen draws again if it changed). */
		touch(c: Context) {
			if (canUse(c, SUBJECTS) && (!catalog || options.now() - catalog.at > CATALOG_FRESH_MS)) void refresh(c);
		},
		/** The provider's plugin id and name while there is a catalog. */
		provider: () => catalog && { id: catalog.provider, name: catalog.name },
		/**
		 * The `subjects` vocabulary: the catalog's subjects, then those tasks are about that it
		 * doesn't hold (another provider's, or gone), by the names they hold, at most `CATALOG_LIMIT`.
		 */
		entries(data: Data): VocabularyEntry[] {
			const out = new Map<string, VocabularyEntry>();
			for (const s of catalog?.subjects ?? []) out.set(aboutKey({ provider: catalog!.provider, id: s.id }), { id: aboutKey({ provider: catalog!.provider, id: s.id }), label: s.label, flag: true });
			const taken = new Set([...out.values()].map((e) => e.label.toLowerCase()));
			for (const t of data.tasks)
				for (const a of t.about ?? []) {
					const key = aboutKey(a);
					if (out.has(key)) continue;
					// A name the catalog already uses says whose it was, so a choice names one subject.
					const gone = catalog?.provider === a.provider ? ` (not in ${catalog.name})` : "";
					let label = `${a.name}${gone}`;
					if (taken.has(label.toLowerCase())) label = `${a.name} (${a.provider} ${a.id})`;
					taken.add(label.toLowerCase());
					out.set(key, { id: key, label, flag: true });
				}
			return [...out.values()].slice(0, CATALOG_LIMIT);
		},
		/**
		 * What an About field's keys name: the catalog's subjects by their names, or what a task is
		 * about already. A key neither knows is refused.
		 */
		resolve(data: Data, keys: string[]): About[] {
			return keys.map((key) => {
				if (catalog && key.startsWith(`${catalog.provider}:`)) {
					const s = catalog.subjects.find((x) => aboutKey({ provider: catalog!.provider, id: x.id }) === key);
					if (s) return { provider: catalog.provider, id: s.id, name: s.name };
				}
				for (const t of data.tasks) for (const a of t.about ?? []) if (aboutKey(a) === key) return a;
				throw new InvalidInput("That isn't one of the people and things tasks can be about.");
			});
		},
		/** A subject's name from the catalog, for a provider's id; undefined when it doesn't hold it. */
		nameOf(provider: string, id: string) {
			return catalog?.provider === provider ? catalog.subjects.find((s) => s.id === id)?.name : undefined;
		},
	};
}
export type Subjects = ReturnType<typeof subjects>;

const isSubject = (s: unknown): s is Subject => {
	const x = s as Subject;
	return !!x && typeof x.id === "string" && typeof x.name === "string" && typeof x.label === "string";
};

// ── tasks, as OnTrack provides it ───────────────────────────────────────

/** A task as `tasks.about` answers it. */
export type TaskAnswer = { id: string; number: number; title: string; state: string; stateLabel: string; done: boolean; due: string; subjects: string[] };

/** The params of `tasks.create`, checked. */
export type CreateParams = { title: string; subjects: string[]; due: string; notes: string };

const object = (params: unknown): Record<string, unknown> => {
	if (params !== undefined && (typeof params !== "object" || params === null || Array.isArray(params))) throw new Refusal("Params must be an object.");
	return (params ?? {}) as Record<string, unknown>;
};
const ids = (v: unknown, field: string): string[] => {
	if (!Array.isArray(v) || v.length > 50 || !v.every((x) => typeof x === "string" && x.length > 0 && x.length <= 64)) throw new Refusal(`${field} must be a list of at most 50 subject ids.`);
	return v as string[];
};

/** `tasks.about`: the caller's subjects' tasks, by due date then number; open ones only unless `open: false`. */
export function aboutAnswer(data: Data, caller: string, params: unknown): { tasks: TaskAnswer[] } {
	const p = object(params);
	const wanted = p.subjects === undefined ? undefined : new Set(ids(p.subjects, "subjects"));
	if (p.open !== undefined && typeof p.open !== "boolean") throw new Refusal("open must be true or false.");
	const open = p.open !== false;
	const mine = (t: Task) => (t.about ?? []).filter((a) => a.provider === caller && (!wanted || wanted.has(a.id)));
	const tasks = data.tasks
		.filter((t) => mine(t).length && (!open || (!t.archived && t.state !== "settled")))
		.sort((a, b) => (a.due ?? "~").localeCompare(b.due ?? "~") || a.id - b.id)
		.slice(0, 1000)
		.map((t) => ({ id: String(t.id), number: t.id, title: t.name, state: t.archived ? "archived" : t.state, stateLabel: t.archived ? STATUS_LABELS.archived : STATUS_LABELS[t.state], done: t.state === "settled", due: t.due ?? "", subjects: (t.about ?? []).filter((a) => a.provider === caller).map((a) => a.id) }));
	return { tasks };
}

/** `tasks.create`'s params, checked as untrusted input. */
export function createParams(params: unknown): CreateParams {
	const p = object(params);
	if (typeof p.title !== "string" || !p.title.trim()) throw new Refusal("A task needs a name (title).");
	if (p.title.length > 1000) throw new Refusal("A task's name can be at most 1000 characters.");
	if (p.due !== undefined && typeof p.due !== "string") throw new Refusal("due must be a date, YYYY-MM-DD or YYYY-MM-DDTHH:MM.");
	if (p.notes !== undefined && (typeof p.notes !== "string" || p.notes.length > 100_000)) throw new Refusal("notes must be text of at most 100,000 characters.");
	return { title: p.title.trim(), subjects: ids(p.subjects ?? [], "subjects"), due: (p.due as string | undefined) ?? "", notes: (p.notes as string | undefined) ?? "" };
}
