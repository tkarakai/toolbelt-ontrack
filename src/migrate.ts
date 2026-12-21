// Managed-data migration. Schema 2 added the task lifecycle (sections, pin, unread, snooze,
// settle, archive, work sessions); schema 3 adds progress notes (updates) to tasks; schema 4 adds
// watching and turns pins into a label; schema 5 gives a text label one list of values, each with
// a color; schema 6 saves the Tasks filter row and when tasks were archived; schema 7 saves how
// subtasks show; schema 8 lets tasks you're working on stall, with its settings; schema 9 adds To
// do, the accepted flag and due-date reminders; schema 10 lets tasks repeat; schema 11 keeps a
// repeating task's rule on a series its occurrences share; schema 12 renames Blocks / Blocked by
// to Needed for / Needs; schema 13 reads relation types from the task holding them, with what each
// task calls the other, when to use them and their limits; schema 14 lets a series repeat as soon
// as its newest occurrence is settled, moving open subtasks on; schema 15 lets a task say what it's
// about (World's people and things); schema 16 says who wrote each update and worked each session; schema 17 lets a World connection
// hold a link policy (links.ts) and a settled task say how it ended.
// Retry-safe: data already at schema 17 is validated and kept.
import { defineMigration } from "@toolbelt/sdk";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SCHEMA, seed, upgrade1to2, upgrade2to3, upgrade3to4, upgrade4to5, upgrade5to6, upgrade6to7, upgrade7to8, upgrade8to9, upgrade9to10, upgrade10to11, upgrade11to12, upgrade12to13, upgrade13to14, upgrade14to15, upgrade15to16, upgrade16to17, oldParentNames } from "./model";
import { FILE, load, save } from "./store";

defineMigration(({ toSchema, fromSchema, targetDir, progress }) => {
	if (toSchema !== SCHEMA || !(fromSchema === null || fromSchema === 1 || fromSchema === 2 || fromSchema === 3 || fromSchema === 4 || fromSchema === 5 || fromSchema === 6 || fromSchema === 7 || fromSchema === 8 || fromSchema === 9 || fromSchema === 10 || fromSchema === 11 || fromSchema === 12 || fromSchema === 13 || fromSchema === 14 || fromSchema === 15 || fromSchema === 16 || fromSchema === SCHEMA)) throw Error(`Unsupported schema change ${fromSchema} → ${toSchema}`);
	const file = join(targetDir, FILE);
	if (!existsSync(file)) {
		save(targetDir, seed());
		progress("Default labels created");
		return;
	}
	let raw = JSON.parse(readFileSync(file, "utf8"));
	if (raw?.schema === 1) {
		raw = upgrade1to2(raw);
		progress("Tasks moved into Inbox and Settled");
	}
	if (raw?.schema === 2) {
		raw = upgrade2to3(raw);
		progress("Tasks can now have updates");
	}
	if (raw?.schema === 3) {
		const pinned = Array.isArray(raw.tasks) && raw.tasks.some((t: { pinned?: boolean }) => t.pinned);
		raw = upgrade3to4(raw);
		progress("Tasks can now be watched");
		if (pinned) progress("Pinned tasks now carry the Pinned label");
	}
	if (raw?.schema === 4) {
		raw = upgrade4to5(raw);
		progress("Label values now have colors of their own");
	}
	if (raw?.schema === 5) {
		raw = upgrade5to6(raw);
		progress("Filters and grouping are now saved");
	}
	if (raw?.schema === 6) {
		raw = upgrade6to7(raw);
		progress("Subtasks can now nest under their parent");
	}
	if (raw?.schema === 7) {
		raw = upgrade7to8(raw);
		progress("Tasks you're working on now stall when left untouched");
	}
	if (raw?.schema === 8) {
		raw = upgrade8to9(raw);
		progress("Tasks you've taken on now come back to To do, not the Inbox");
	}
	if (raw?.schema === 9) {
		raw = upgrade9to10(raw);
		progress("Tasks can now repeat");
	}
	if (raw?.schema === 10) {
		const repeating = Array.isArray(raw.tasks) && raw.tasks.some((t: { repeat?: unknown }) => t.repeat);
		raw = upgrade10to11(raw);
		if (repeating) progress("A repeating task's occurrences now share one series and its rule");
	}
	if (raw?.schema === 11) {
		const renamed = Array.isArray(raw.relationTypes) && raw.relationTypes.some((t: { id?: string; name?: string; inverse?: string }) => t.id === "blocks" && t.name === "Blocks" && t.inverse === "Blocked by");
		raw = upgrade11to12(raw);
		if (renamed) progress("Blocks and Blocked by now read Needed for and Needs");
	}
	if (raw?.schema === 12) {
		const renamed = oldParentNames(raw);
		raw = upgrade12to13(raw);
		if (renamed) progress("Parent and Child now read Child of and Parent of, and relation types can have limits");
	}
	if (raw?.schema === 13) {
		raw = upgrade13to14(raw);
		progress("Repeating tasks can now repeat as soon as they're settled");
	}
	if (raw?.schema === 14) {
		raw = upgrade14to15(raw);
		progress("Tasks can now say what they're about");
	}
	if (raw?.schema === 15) {
		raw = upgrade15to16(raw);
		progress("Updates and work sessions now say who made them");
	}
	if (raw?.schema === 16) {
		save(targetDir, upgrade16to17(raw));
		progress("A World connection can now settle, reopen and date its task");
		return;
	}
	load(targetDir);
	progress("Existing tasks kept");
});
