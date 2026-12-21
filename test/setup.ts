// Runs before every test file (bunfig.toml). Every file runs in one process, and OnTrack keeps the
// person's preferences, and points the process's zone at theirs, in module state: a test that
// starts the plugin or sets preferences would otherwise leave them to the tests after it (a week
// starting on Sunday once failed another file's test in CI). So the zone is pinned to UTC, the
// fake host's, on every machine, and each test ends with every plugin it started stopped
// (test/fake-host.ts) and the Mac's own preferences and zone again.
process.env.TZ = "UTC";

import { afterEach } from "bun:test";
const formats = await import("../src/formats");
const { closeAll } = await import("./fake-host");

afterEach(() => {
	closeAll();
	formats.setPreferences(formats.systemPreferences());
	formats.useTimeZone(undefined);
});
