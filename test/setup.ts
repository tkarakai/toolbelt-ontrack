// Runs before every test file (bunfig.toml). Every file runs in one process, and OnTrack keeps the
// person's preferences, and points the process's zone at theirs, in module state: a test that
// starts the plugin or sets preferences would otherwise leave them to the tests after it (a week
// starting on Sunday once failed another file's test in CI). So the zone is pinned to UTC, the
// fake host's, on every machine, and each test ends with the Mac's own preferences and zone again.
// Each file stops the plugin it started by awaiting the SDK fake host's `close()`, which runs the
// plugin's `stop` as ToolBelt does.
process.env.TZ = "UTC";

import { afterEach } from "bun:test";
const formats = await import("../src/formats");

afterEach(() => {
	formats.setPreferences(formats.systemPreferences());
	formats.useTimeZone(undefined);
});
