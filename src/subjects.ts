// What tasks are about: OnTrack uses the `subjects` service (World provides it: the person's
// people and things, arrangements and events) for a task's World connection field, and
// provides `tasks` so World can list the tasks about its subjects and make one. Both are optional
// (capability `services`): without a provider, World connection still shows what tasks were
// about, by the names last seen. With `services.changes`, each side says when its data changed:
// OnTrack which tasks (`taskChanges`), World its subjects (`changed`). The contracts are in
// docs/architecture.md, "What tasks are about".
import { facetsProblem, InvalidInput as Refusal, linkPolicyProblem, ServiceCallError, type Context, type LinkPolicy, type RecordFacets, type TagCatalog, type TagKey, type TagValue, type TagValueDetail, type VocabularyEntry } from "@toolbelt/sdk";
import { STATUS_LABELS } from "./display";
import { aboutKey, EVENT_TYPE, InvalidInput, OLD_EVENT_TYPE, type About, type Data, type Task } from "./model";
import { fullDate } from "./formats";

export const SUBJECTS = "subjects";
export const TASKS = "tasks";
/** The most subjects a catalog holds: `subjects.list`'s most, and a vocabulary's. */
export const CATALOG_LIMIT = 500;
/** How long the catalog is fresh: a render after it asks again (and draws again if it changed). */
export const CATALOG_FRESH_MS = 30_000;

/**
 * A subject as `subjects.list` answers it (what OnTrack reads of it). `type` and `typeLabel` come
 * from a provider of `subjects` 1.1 (World's people and things, arrangements and events); a 1.0
 * provider's subjects are all people and things. `icon` is a Lucide icon name, when it gives one.
 * `screen` (1.2) is the provider's screen that shows it, where `id` selects it. `facets` (1.7, the
 * SDK's `RecordFacets`) say its state; malformed ones are left out.
 */
export type Subject = { id: string; name: string; label: string; kindLabel?: string; type?: string; typeLabel?: string; icon?: string; archived?: boolean; date?: string; screen?: string; facets?: RecordFacets };
type Catalog = { provider: string; name: string; subjects: Subject[]; at: number };

/** The types of subject `subjects` 1.1 names, in the order World connection offers them, with their names and icons. */
export const SUBJECT_TYPES: Record<string, { label: string; icon: string }> = {
	thing: { label: "Person or thing", icon: "box" },
	arrangement: { label: "Arrangement", icon: "handshake" },
	event: { label: "Event", icon: "history" },
	occurrence: { label: "Occurrence", icon: "calendar-check" },
};
/** A due point of an arrangement's term (`subjects` 1.7): a rent payment due, a service due. */
export const OCCURRENCE_TYPE = "occurrence";
/** What a subject of no known type is: a person or thing, as `subjects` 1.0 has only those. */
export const DEFAULT_TYPE = "thing";
/** The prefix of the page's catalogs of subjects, one per type (`ui.rich-tag-picker`): `subjects-thing`. */
export const SUBJECT_CATALOG = "subjects-";

/** Whether a provider's `subjects` API (its version, "1.1.0") is at least `want` ("1.6"). */
const apiAtLeast = (api: string, want: string) => {
	const [major, minor] = api.split(".").map(Number);
	const [x, y] = want.split(".").map(Number);
	return major! > x! || (major === x && (minor ?? 0) >= y!);
};
/** Whether a provider's `subjects` API (its version, "1.1.0") answers types. */
export const answersTypes = (api: string) => apiAtLeast(api, "1.1");
/**
 * Whether a provider's `subjects` API names events `event` and records one with `recordEvent`
 * (1.6). Before 1.6 World called them happenings: `types` names `happening` and `recordHappening`
 * records one, and its answers' `happening` reads as `event` here (`isSubject`).
 */
export const answersEvents = (api: string) => apiAtLeast(api, "1.6");
/** Whether a provider's `subjects` API answers facets and occurrences (1.7). */
export const answersFacets = (api: string) => apiAtLeast(api, "1.7");
/**
 * The `types` to ask a provider's `list` for: SUBJECT_TYPES, with events by the name its API
 * knows, and occurrences only from 1.7 (an older provider refuses a type it doesn't know).
 */
export const askedTypes = (api: string) =>
	Object.keys(SUBJECT_TYPES)
		.filter((t) => t !== OCCURRENCE_TYPE || answersFacets(api))
		.map((t) => (t === EVENT_TYPE && !answersEvents(api) ? OLD_EVENT_TYPE : t));
/** The provider's method that records what happened: `recordEvent` from 1.6, `recordHappening` before. */
export const recordMethod = (api: string) => (answersEvents(api) ? "recordEvent" : "recordHappening");
const typeOf = (x: { type?: string }) => x.type ?? DEFAULT_TYPE;
const typeLabel = (type: string, given?: string) => SUBJECT_TYPES[type]?.label ?? given ?? type;

/** What World connection offers: its keys (types) with their values (labels), and what each value names. */
type Index = { entries: VocabularyEntry[]; byTag: Map<string, About>; tagOf: Map<string, TagValue>; details: Map<string, Record<string, TagValueDetail>> };
const tagId = (type: string, label: string) => `${type}\u0000${label.toLowerCase()}`;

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
			const types = answersTypes(state.provider.api) ? { types: askedTypes(state.provider.api) } : {};
			const r = await c.services.call<{ subjects?: unknown }>(SUBJECTS, "list", { limit: CATALOG_LIMIT, ...types });
			const list = Array.isArray(r?.subjects) ? r.subjects.filter(isSubject).slice(0, CATALOG_LIMIT) : [];
			const before = catalog && JSON.stringify([catalog.provider, catalog.subjects]);
			catalog = { provider: state.provider.id, name: state.provider.name, subjects: list, at: options.now() };
			if (before !== JSON.stringify([catalog.provider, catalog.subjects])) options.invalidate();
		} catch (e) {
			// Kept as it was: a task's World connection still reads by the names it holds.
			if (!(e instanceof ServiceCallError)) console.error(`ontrack: listing subjects failed: ${String((e as Error)?.message ?? e)}`);
		}
	}

	/** Asks for the catalog (once at a time); `wait` for the answer. */
	function refresh(c: Context): Promise<void> {
		asking ??= ask(c).finally(() => (asking = undefined));
		return asking;
	}

	/**
	 * The provider said its subjects changed (`services.changes`): ask for the whole catalog again,
	 * after any ask already under way, which may have been answered before the change.
	 */
	async function changed(c: Context): Promise<void> {
		if (!canUse(c, SUBJECTS)) return;
		await asking;
		return refresh(c);
	}

	/**
	 * World connection's choices, by type: the catalog's subjects, then those tasks are about that
	 * it doesn't hold (another provider's, or gone), by the names they hold, at most `CATALOG_LIMIT`.
	 * A label is unique in its type, so a choice names one subject.
	 */
	function index(data: Data): Index {
		const byType = new Map<string, { label: string; values: string[]; details: Record<string, TagValueDetail> }>();
		const byTag = new Map<string, About>();
		const tagOf = new Map<string, TagValue>();
		let count = 0;
		const add = (type: string, given: string | undefined, label: string, a: About, detail: TagValueDetail) => {
			if (count >= CATALOG_LIMIT || tagOf.has(aboutKey(a))) return;
			const entry = byType.get(type) ?? { label: typeLabel(type, given), values: [], details: {} };
			byType.set(type, entry);
			let value = label;
			if (byTag.has(tagId(type, value))) value = `${label} (${a.provider} ${a.id})`;
			if (byTag.has(tagId(type, value))) return;
			entry.values.push(value);
			entry.details[value] = { title: value, ...detail };
			byTag.set(tagId(type, value), a);
			tagOf.set(aboutKey(a), { key: type, value });
			count++;
		};
		for (const s of catalog?.subjects ?? []) {
			const type = typeOf(s);
			// A record's date as the person reads it ("Sep 15, 2026"); a picker's line is plain text.
			const meta = s.archived ? (type === "arrangement" ? "Ended" : "Archived") : s.date && fullDate(s.date);
			add(type, s.typeLabel, s.label, { provider: catalog!.provider, id: s.id, name: s.name, ...(s.type && { type: s.type }) }, { icon: s.icon ?? SUBJECT_TYPES[type]?.icon ?? "circle", ...(s.kindLabel && { sub: s.kindLabel }), ...(meta && { meta }) });
		}
		for (const t of data.tasks)
			for (const a of t.about ?? []) {
				// A name the catalog already uses says whose it was, so a choice names one subject.
				const gone = catalog?.provider === a.provider ? ` (not in ${catalog.name})` : "";
				const type = typeOf(a);
				add(type, undefined, `${a.name}${gone}`, a, { icon: SUBJECT_TYPES[type]?.icon ?? "circle", ...(gone && { meta: `Not in ${catalog!.name}`, metaTone: "warning" as const }) });
			}
		// Known types first, in their order; then any other a provider names.
		const order = Object.keys(SUBJECT_TYPES);
		const types = [...byType.keys()].sort((x, y) => (order.indexOf(x) + 1 || order.length + 1) - (order.indexOf(y) + 1 || order.length + 1));
		return {
			entries: types.map((type) => ({ id: type, label: byType.get(type)!.label, values: byType.get(type)!.values })),
			byTag,
			tagOf,
			details: new Map(types.map((type) => [type, byType.get(type)!.details])),
		};
	}

	return {
		refresh,
		changed,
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
		/** The `subjects` vocabulary: a key per type of subject, its values the subjects' labels. */
		entries: (data: Data): VocabularyEntry[] => index(data).entries,
		/** World connection's keys as a field draws them: several of each type, each type's rich catalog. */
		keys(data: Data): TagKey[] {
			return index(data).entries.map((e) => ({ key: e.id, label: e.label, values: (e.values ?? []) as string[], multiple: true, catalog: `${SUBJECT_CATALOG}${e.id}` }));
		},
		/** The page's catalogs of subjects, one per type: icon, kind and whether it's archived or ended. */
		catalogs(data: Data): Record<string, TagCatalog> {
			return Object.fromEntries([...index(data).details].map(([type, details]) => [`${SUBJECT_CATALOG}${type}`, { details }]));
		},
		/** A task's World connection as a field's values: each subject by its type and label. */
		tags(data: Data, about: About[]): TagValue[] {
			const { tagOf } = index(data);
			return about.flatMap((a) => tagOf.get(aboutKey(a)) ?? []);
		},
		/**
		 * What a World connection field's values name: the catalog's subjects by their types and
		 * labels, or what a task is about already. A value neither knows is refused.
		 */
		resolve(data: Data, tags: TagValue[]): About[] {
			const { byTag, entries } = index(data);
			return tags.map((t) => {
				const a = byTag.get(tagId(t.key, t.value ?? ""));
				if (a) return a;
				const type = entries.find((e) => e.id === t.key);
				throw new InvalidInput(type ? `${type.label} has no "${t.value ?? ""}" to choose.` : `Choose ${entries.map((e) => e.label.toLowerCase()).join(" or ") || "something World holds"}.`);
			});
		},
		/** Whether some subject says the screen that shows it (`subjects` 1.2): World connection's values can open there. */
		opens: () => !!catalog?.subjects.some((s) => s.screen),
		/**
		 * Where a World connection value is shown: its provider, its id there and the provider's
		 * screen for it; undefined when the catalog doesn't hold it or it names no screen.
		 */
		place(data: Data, tag: TagValue): { provider: string; id: string; screen: string } | undefined {
			const a = index(data).byTag.get(tagId(tag.key, tag.value ?? ""));
			const screen = a && catalog?.provider === a.provider ? catalog.subjects.find((s) => s.id === a.id)?.screen : undefined;
			return a && screen ? { provider: a.provider, id: a.id, screen } : undefined;
		},
		/** A subject from the catalog, for a provider's id; undefined when it doesn't hold it. */
		subject(provider: string, id: string): Subject | undefined {
			return catalog?.provider === provider ? catalog.subjects.find((s) => s.id === id) : undefined;
		},
	};
}
export type Subjects = ReturnType<typeof subjects>;

export const isSubject = (s: unknown): s is Subject => {
	const x = s as Subject;
	if (!x || typeof x.id !== "string" || typeof x.name !== "string" || typeof x.label !== "string") return false;
	// What isn't as the contract says is left out of the subject, not the subject out of the catalog.
	if (x.type !== undefined && !(typeof x.type === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(x.type))) delete x.type;
	// A World before subjects 1.6 answers events as happenings.
	if (x.type === OLD_EVENT_TYPE) {
		x.type = EVENT_TYPE;
		if (x.kindLabel === "Happening") x.kindLabel = SUBJECT_TYPES.event!.label;
		if (x.typeLabel === "Happening") x.typeLabel = SUBJECT_TYPES.event!.label;
	}
	if (x.typeLabel !== undefined && typeof x.typeLabel !== "string") delete x.typeLabel;
	if (x.icon !== undefined && !(typeof x.icon === "string" && /^[a-z0-9-]{1,64}$/.test(x.icon))) delete x.icon;
	if (x.kindLabel !== undefined && typeof x.kindLabel !== "string") delete x.kindLabel;
	if (x.date !== undefined && typeof x.date !== "string") delete x.date;
	if (x.screen !== undefined && !(typeof x.screen === "string" && /^[a-z0-9][a-z0-9-]{0,63}$/.test(x.screen))) delete x.screen;
	if (x.archived !== undefined && typeof x.archived !== "boolean") delete x.archived;
	if (x.facets !== undefined && facetsProblem(x.facets)) delete x.facets;
	return true;
};

// ── tasks, as OnTrack provides it ───────────────────────────────────────

/** The version of `tasks` OnTrack provides (toolbelt.json's `services.provides`). */
export const TASKS_API = "1.3.0";
/** OnTrack's screen that shows a task, where its `id` selects it (`tasks` 1.1). */
export const TASKS_SCREEN = "tasks";
/**
 * A task as `tasks.about` answers it; `screen` since 1.1. From 1.3, `outcome` says how a settled
 * task ended (`succeeded`, `failed`, `canceled`) and `policies` the link policy of each of the
 * caller's subjects that has one, by subject id.
 */
export type TaskAnswer = { id: string; number: number; title: string; state: string; stateLabel: string; done: boolean; due: string; subjects: string[]; screen: string; outcome?: string; policies?: Record<string, LinkPolicy> };

/** One subject `tasks.create` makes the task about, with its link policy when the caller gave one (1.3). */
export type CreateSubject = { id: string; policy?: LinkPolicy };
/** The params of `tasks.create`, checked. */
export type CreateParams = { title: string; subjects: CreateSubject[]; due: string; notes: string };

const object = (params: unknown): Record<string, unknown> => {
	if (params !== undefined && (typeof params !== "object" || params === null || Array.isArray(params))) throw new Refusal("Params must be an object.");
	return (params ?? {}) as Record<string, unknown>;
};
const isId = (x: unknown): x is string => typeof x === "string" && x.length > 0 && x.length <= 64;
const ids = (v: unknown, field: string): string[] => {
	if (!Array.isArray(v) || v.length > 50 || !v.every(isId)) throw new Refusal(`${field} must be a list of at most 50 subject ids.`);
	return v as string[];
};
/**
 * `tasks.create`'s subjects: each an id, or from 1.3 `{ id, policy? }` with the link's policy
 * (the SDK's `LinkPolicy`, checked with `linkPolicyProblem`). Each subject once.
 */
const createSubjects = (v: unknown): CreateSubject[] => {
	const what = "subjects must be a list of at most 50 subject ids, or { id, policy? }.";
	if (!Array.isArray(v) || v.length > 50) throw new Refusal(what);
	const out = v.map((x, i): CreateSubject => {
		if (isId(x)) return { id: x };
		if (!x || typeof x !== "object" || Array.isArray(x) || !isId((x as CreateSubject).id)) throw new Refusal(what);
		const { id, policy } = x as CreateSubject;
		if (policy === undefined || policy === null) return { id };
		const problem = linkPolicyProblem(policy);
		if (problem) throw new Refusal(`subjects[${i}].policy: ${problem}.`);
		return { id, ...(Object.keys(policy).length && { policy }) };
	});
	if (new Set(out.map((s) => s.id)).size !== out.length) throw new Refusal("subjects names a subject twice.");
	return out;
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
		.map((t) => answerOf(t, (t.about ?? []).filter((a) => a.provider === caller).map((a) => a.id), policiesOf(t, caller)));
	return { tasks };
}

/** A task as `tasks.about` answers it, about these of the caller's subjects (`policies` by id, for those that have one). */
const answerOf = (t: Task, subjects: string[], policies: Record<string, LinkPolicy> = {}): TaskAnswer => ({
	id: String(t.id),
	number: t.id,
	title: t.name,
	state: t.archived ? "archived" : t.state,
	stateLabel: t.archived ? STATUS_LABELS.archived : STATUS_LABELS[t.state],
	done: t.state === "settled",
	due: t.due ?? "",
	subjects,
	screen: TASKS_SCREEN,
	...(t.state === "settled" && { outcome: t.outcome ?? "succeeded" }),
	...(Object.keys(policies).length && { policies }),
});
/** The link policies of a task's links to `caller`'s subjects, by subject id. */
const policiesOf = (t: Task, caller: string) => Object.fromEntries((t.about ?? []).filter((a) => a.provider === caller && a.policy).map((a) => [a.id, a.policy!]));

/** The most ids one change signal carries (`LIMITS.serviceChangeIds`); past it, "anything may have changed". */
export const CHANGE_IDS = 100;

/**
 * What `tasks.about` can answer of each task, whoever asks: its answer with every provider's
 * subjects. A task about nothing is never answered, so it isn't here.
 */
function answers(data: Data): Map<string, string> {
	const all = new Map<string, string>();
	for (const t of data.tasks) if (t.about?.length) all.set(String(t.id), JSON.stringify(answerOf(t, t.about.map((a) => `${a.provider}\u0000${a.id}`), Object.fromEntries(t.about.filter((a) => a.policy).map((a) => [`${a.provider}\u0000${a.id}`, a.policy!])))));
	return all;
}

/**
 * Tells the consumers of `tasks` which tasks changed (`services.changes`). After every save it
 * compares what `tasks.about` can answer with what it could before: a task connected to something
 * that was made, renamed, moved, given another due date, settled, archived, deleted or connected
 * differently is reported by its id (as `tasks.about` answers it), more than `CHANGE_IDS` at once
 * as "anything may have changed". A change no answer shows (labels, descriptions, read, a task
 * about nothing) sends nothing. Sent at once, so a save made answering a call is that caller's own
 * (`yours`). Without the capability `notify` sends nothing, and consumers ask as before.
 */
export function taskChanges() {
	let last = new Map<string, string>();
	return {
		/** What tasks answer as loaded: the next save is compared with it. */
		loaded(data: Data) {
			last = answers(data);
		},
		/** The data was saved: say which tasks' answers changed, if any. */
		saved(data: Data, c: Context | undefined) {
			const next = answers(data);
			const ids = [...new Set([...last.keys(), ...next.keys()])].filter((id) => last.get(id) !== next.get(id));
			last = next;
			if (!ids.length || !c?.capabilities.has("services.changes")) return;
			c.services.notify(TASKS, ids.length <= CHANGE_IDS ? { ids } : {});
		},
	};
}

/** `tasks.create`'s params, checked as untrusted input. */
export function createParams(params: unknown): CreateParams {
	const p = object(params);
	if (typeof p.title !== "string" || !p.title.trim()) throw new Refusal("A task needs a name (title).");
	if (p.title.length > 1000) throw new Refusal("A task's name can be at most 1000 characters.");
	if (p.due !== undefined && typeof p.due !== "string") throw new Refusal("due must be a date, YYYY-MM-DD or YYYY-MM-DDTHH:MM.");
	if (p.notes !== undefined && (typeof p.notes !== "string" || p.notes.length > 100_000)) throw new Refusal("notes must be text of at most 100,000 characters.");
	return { title: p.title.trim(), subjects: createSubjects(p.subjects ?? []), due: (p.due as string | undefined) ?? "", notes: (p.notes as string | undefined) ?? "" };
}
