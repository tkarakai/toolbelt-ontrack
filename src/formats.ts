// How OnTrack writes dates and times itself, by the person's language and region preferences
// (capability `preferences`): the region's date order, the 12- or 24-hour clock, the first day of
// the week and the time zone. Screens put typed values where a date stands alone (ToolBelt formats
// them); everything else OnTrack writes (row lines, toasts, agent text, records) goes through the
// SDK's formatters here, given these preferences. `usePreferencesOf` is called with the context at
// start and whenever the preferences change; on hosts without the capability they are the Mac's
// own formats and zone, weeks from Monday (`systemPreferences`).
//
// Time zone: OnTrack's days and times (today, overdue, snoozes, check-ins, periods) are local
// ones, worked out with `Date`'s local fields. `usePreferencesOf` points the process's zone
// (`process.env.TZ`, which Bun applies at once) at the person's, so that one clock serves all of
// them and agrees with `ctx.today()` and the SDK's formatters.
import {
	DEFAULT_PREFERENCES,
	formatDate,
	formatDateTime,
	formatMonthDay,
	formatTime,
	formatTimeOfDay,
	formatWeekdayDate,
	localDateParts,
	localToday,
	REGION_CODES,
	weekdayName,
	type Context,
	type Preferences,
} from "@toolbelt/sdk";

/** The process's own zone setting and the zone it resolves to, before OnTrack points it at the person's. */
const PROCESS_TZ = process.env.TZ;
const PROCESS_ZONE = (() => {
	try {
		return new Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
	} catch {
		return undefined;
	}
})();

/**
 * What OnTrack writes by on hosts without preferences: the Mac's own date order, clock and zone,
 * weeks from Monday.
 */
export function systemPreferences(): Preferences {
	try {
		const { locale } = new Intl.DateTimeFormat().resolvedOptions();
		const region = new Intl.Locale(locale).maximize().region ?? "";
		const cycle = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hourCycle;
		return {
			...DEFAULT_PREFERENCES,
			...((REGION_CODES as readonly string[]).includes(region) && { region }),
			hourCycle: cycle === "h23" || cycle === "h24" ? "h23" : "h12",
			firstDayOfWeek: 1,
			...(PROCESS_ZONE && { timeZone: PROCESS_ZONE }),
		};
	} catch {
		return { ...DEFAULT_PREFERENCES, firstDayOfWeek: 1, ...(PROCESS_ZONE && { timeZone: PROCESS_ZONE }) };
	}
}

const validZone = (zone: string) => {
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: zone });
		return true;
	} catch {
		return false;
	}
};

/**
 * Points the process's local time at `zone` (an IANA zone), or back at the process's own when it's
 * missing or isn't one. Everything OnTrack works out with `Date`'s local fields follows.
 */
export function useTimeZone(zone: string | undefined) {
	if (zone && validZone(zone)) {
		if (process.env.TZ !== zone) process.env.TZ = zone;
	} else if (PROCESS_TZ === undefined) delete process.env.TZ;
	else process.env.TZ = PROCESS_TZ;
}

let current: Preferences = systemPreferences();

/** The preferences OnTrack writes by, without touching the clock (tests set the formats alone). */
export function setPreferences(p: Preferences) {
	current = p;
}
/**
 * At start and when they change: the person's preferences when ToolBelt gives them (capability
 * `preferences`), else the Mac's, with the process's local time in their zone.
 */
export function usePreferencesOf(c: Pick<Context, "capabilities" | "preferences">) {
	setPreferences(c.capabilities.has("preferences") ? c.preferences : systemPreferences());
	useTimeZone(current.timeZone);
}
export const preferences = (): Preferences => current;

/** The person's first day of the week (0 Sunday … 6 Saturday). */
export const firstDayOfWeek = () => current.firstDayOfWeek;
/**
 * A moment's date as `YYYY-MM-DD` in the person's time zone. OnTrack uses `dayOf(now())` rather
 * than `ctx.today()`: it is the same day (`ctx.today()` is `localToday(ctx.preferences,
 * Date.now())`), but on OnTrack's injectable clock, which the tests set.
 */
export const dayOf = (ms: number) => localToday(current, ms);
/** A moment's year in the person's time zone. */
export const yearOf = (ms: number) => Number(dayOf(ms).slice(0, 4));

/** A time of day on the person's clock: "9:00 AM", or "09:00" on a 24-hour one. */
export const timeOfDay = (hour: number, minute: number) => formatTimeOfDay(hour, minute, current);
/** The time of a local date-time (`YYYY-MM-DDTHH:MM`): "5:00 PM", or undefined for a date alone. */
export function timeOf(local: string): string | undefined {
	const p = localDateParts(local);
	return p?.hour === undefined ? undefined : timeOfDay(p.hour, p.minute!);
}

/** A day and month: "Dec 20" (US) or "20 Dec". */
export const monthDay = (date: string) => formatMonthDay(date.slice(0, 10), current);
/** A month and year: "Dec 2026". */
export const monthYear = (date: string) => formatDate(date.slice(0, 10), current, "month");
/** A date with its year: "Dec 20, 2026" (US) or "20 Dec 2026", as ToolBelt writes it. */
export const fullDate = (date: string) => formatDate(date.slice(0, 10), current);
/** A date with its weekday: "Fri, Nov 20" (US) or "Fri 20 Nov", with the year when `withYear`. */
export const weekdayDate = (date: string, withYear: boolean) => formatWeekdayDate(date.slice(0, 10), current, withYear);
/** A date with its weekday, the year only when it isn't `now`'s. */
export const weekdayDateNear = (date: string, now: number) => weekdayDate(date, Number(date.slice(0, 4)) !== yearOf(now));

/** A moment as a day and time: "Mon, Nov 30, 9:00 AM" ("Mon 30 Nov, 09:00"), the year when it isn't `now`'s. */
export const momentText = (ms: number, now: number) => formatDateTime(ms, current, yearOf(ms) === yearOf(now) ? "weekday" : "long");
/** A moment without its weekday: "Nov 14, 9:30 AM", with the year when it isn't `now`'s. */
export const stampText = (ms: number, now: number) => formatDateTime(ms, current, yearOf(ms) === yearOf(now) ? "day" : "medium");
/** A moment as its weekday and time: "Mon 9:00 AM", "Mon 09:00". */
export const weekdayAt = (ms: number) => `${weekdayName(new Date(`${dayOf(ms)}T12:00:00Z`).getUTCDay(), true)} ${formatTime(ms, current)}`;
