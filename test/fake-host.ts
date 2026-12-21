// The SDK's fake host, closed as ToolBelt closes a plugin: `close()` also calls the plugin's
// `stop`. The SDK's own `close()` only ends the transport, which left every test's plugin running
// (its clock, World passes still reading) beside the tests after it, in this one process: a pass
// saved into the next test's data and order-dependent failures followed. test/setup.ts closes any
// host a test left open.
import { fakeHost as sdkFakeHost } from "@toolbelt/sdk/testing";
export type { FakeService } from "@toolbelt/sdk/testing";

const open = new Set<() => void>();

export function fakeHost(...args: Parameters<typeof sdkFakeHost>): ReturnType<typeof sdkFakeHost> {
	const host = sdkFakeHost(...args);
	const [definition] = args;
	let closed = false;
	const close = () => {
		if (closed) return;
		closed = true;
		open.delete(close);
		host.close();
		void definition.stop?.(host.context);
	};
	open.add(close);
	return Object.assign(host, { close });
}

/** Closes every host still open, stopping its plugin. */
export const closeAll = () => {
	for (const close of [...open]) close();
};
