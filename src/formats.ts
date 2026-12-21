// How OnTrack writes dates and times itself, by the person's language and region preferences
// (capability `preferences`, SDK 0.38): the region's date order, the 12- or 24-hour clock and the
// first day of the week. Screens put typed values where a date stands alone (ToolBelt formats
// them); everything else OnTrack writes (row lines, toasts, reason lines, agent text, records)
// goes through here. `setPreferences` is called with `ctx.preferences` at start and whenever they
// change; until then, and on hosts without the capability, they are the Mac's own formats, weeks
// from Monday (`systemPreferences`). OnTrack's days and times are the Mac's local ones, as its due
// dates are.
import { DEFAULT_PREFERENCES, formatDate, REGION_CODES, regionOf, type Context, type Preferences } from "@toolbelt/sdk";

/**
 * What OnTrack wrote by before ToolBelt had preferences, kept for hosts without them: the Mac's own
 * date order and clock (as `toLocale…` gave them), weeks from Monday.
 */
export function systemPreferences(): Preferences {
	try {
		const { locale, timeZone } = new Intl.DateTimeFormat().resolvedOptions();
		const region = new Intl.Locale(locale).maximize().region ?? "";
		const cycle = new Intl.DateTimeFormat(locale, { hour: "numeric" }).resolvedOptions().hourCycle;
		return {
			...DEFAULT_PREFERENCES,
			...((REGION_CODES as readonly string[]).includes(region) && { region }),
			hourCycle: cycle === "h23" || cycle === "h24" ? "h23" : "h12",
			firstDayOfWeek: 1,
			...(timeZone && { timeZone }),
		};
	} catch {
		return { ...DEFAULT_PREFERENCES, firstDayOfWeek: 1 };
	}
}

let current: Preferences = systemPreferences();

/** The preferences OnTrack writes by: the person's (`ctx.preferences`), or the Mac's own on hosts without them. */
export function setPreferences(p: Preferences) {
	current = p;
}
/** At start: the person's preferences when ToolBelt gives them (capability `preferences`), else the Mac's. */
export const usePreferencesOf = (c: Pick<Context, "capabilities" | "preferences">) => setPreferences(c.capabilities.has("preferences") ? c.preferences : systemPreferences());
export const preferences = (): Preferences => current;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const pad2 = (n: number) => String(n).padStart(2, "0");
/** Month first ("Dec 20"), as the US writes it, or the day first ("20 Dec"). */
const monthFirst = () => regionOf(current.region).order === "mdy";

/** A local date's parts from `YYYY-MM-DD` (anything after the day is ignored). */
export function partsOf(date: string): { y: number; m: number; d: number } {
	const [y, m, d] = date.slice(0, 10).split("-").map(Number);
	return { y: y!, m: m!, d: d! };
}
/** A moment's local date as `YYYY-MM-DD`. */
const dayOf = (ms: number) => {
	const t = new Date(ms);
	return `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}`;
};
const weekdayOf = (date: string) => {
	const { y, m, d } = partsOf(date);
	return new Date(y, m - 1, d).getDay();
};

/** A short weekday name: "Mon". */
export const weekdayName = (day: number) => WEEKDAYS[((day % 7) + 7) % 7]!;
/** The person's first day of the week (0 Sunday … 6 Saturday). */
export const firstDayOfWeek = () => current.firstDayOfWeek;

/** A time of day on the person's clock: "9:00 AM", or "09:00" on a 24-hour one. */
export function timeOfDay(hour: number, minute: number): string {
	if (current.hourCycle === "h23") return `${pad2(hour)}:${pad2(minute)}`;
	return `${hour % 12 || 12}:${pad2(minute)} ${hour < 12 ? "AM" : "PM"}`;
}
/** A moment's local time of day: "9:00 AM", "09:00". */
export const timeAt = (ms: number) => {
	const t = new Date(ms);
	return timeOfDay(t.getHours(), t.getMinutes());
};
/** The time of a local date-time (`YYYY-MM-DDTHH:MM`): "5:00 PM", or undefined for a date alone. */
export function timeOf(local: string): string | undefined {
	const time = local.split("T")[1];
	if (!time) return undefined;
	const [h, mi] = time.split(":").map(Number);
	return timeOfDay(h!, mi!);
}

/** A day and month: "Dec 20" (US) or "20 Dec". */
export function monthDay(date: string): string {
	const { m, d } = partsOf(date);
	return monthFirst() ? `${MONTHS[m - 1]} ${d}` : `${d} ${MONTHS[m - 1]}`;
}
/** A month and year: "Dec 2026". */
export const monthYear = (date: string) => {
	const { y, m } = partsOf(date);
	return `${MONTHS[m - 1]} ${y}`;
};
/** A date with its year: "Dec 20, 2026" (US) or "20 Dec 2026", as ToolBelt writes it. */
export const fullDate = (date: string) => formatDate(date.slice(0, 10), current);
/** A date, its year only when it isn't `now`'s: "Dec 20", "Jan 1, 2027". */
export const dateNear = (date: string, now: number) => (partsOf(date).y === new Date(now).getFullYear() ? monthDay(date) : fullDate(date));
/** A date with its weekday: "Fri, Nov 20" (US) or "Fri 20 Nov", with the year when `withYear`. */
export function weekdayDate(date: string, withYear: boolean): string {
	const { y } = partsOf(date);
	const weekday = weekdayName(weekdayOf(date));
	if (monthFirst()) return `${weekday}, ${monthDay(date)}${withYear ? `, ${y}` : ""}`;
	return `${weekday} ${monthDay(date)}${withYear ? ` ${y}` : ""}`;
}
/** A date with its weekday, the year only when it isn't `now`'s. */
export const weekdayDateNear = (date: string, now: number) => weekdayDate(date, partsOf(date).y !== new Date(now).getFullYear());

/** A moment as a day and time: "Mon, Nov 30, 9:00 AM" ("Mon 30 Nov, 09:00"), the year when it isn't `now`'s. */
export const momentText = (ms: number, now: number) => `${weekdayDateNear(dayOf(ms), now)}, ${timeAt(ms)}`;
/** A moment without its weekday: "Nov 14, 9:30 AM", with the year when it isn't `now`'s. */
export const stampText = (ms: number, now: number) => `${dateNear(dayOf(ms), now)}, ${timeAt(ms)}`;

/**
 * Text with its ISO dates (`YYYY-MM-DD`) as the person reads them: the SDK's reason lines say
 * "Due date: 2027-01-01, …", written down as "Due date: Jan 1, 2027, …".
 */
export const humanDates = (text: string) => text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (iso) => formatDate(iso, current));
/** A moment as its weekday and time: "Mon 9:00 AM", "Mon 09:00". */
export const weekdayAt = (ms: number) => `${weekdayName(new Date(ms).getDay())} ${timeAt(ms)}`;
