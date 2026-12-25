#!/bin/sh
":" //; install='install Node 22.18 or later (https://nodejs.org)'; command -v node >/dev/null 2>&1 || { echo "ci-events: Node is not installed: $install" >&2; exit 69; }
":" //; v=$(node --version 2>/dev/null) || { echo "ci-events: the node on PATH does not run (a version manager with no version set?): $install" >&2; exit 69; }
":" //; case "$v" in v[0-9].*|v1[0-9].*|v2[01].*|v22.[0-9].*|v22.1[0-7].*|v23.[0-5].*) echo "ci-events: Node $v is too old: $install" >&2; exit 69 ;; esac
":" //; exec node "$0" "$@"; : <<'//END'
// The shell runs the lines above, to say what is missing in one line, and takes the rest, up to //END, as a document it
// never reads. To Node each of those lines is a string and a comment. A formatter that puts a `;` after the string breaks
// them. Node runs TypeScript by itself from 22.18 and 23.6: https://nodejs.org/api/typescript.html
/** `ci-events`: follow a change from push to live. Its command line is in options.ts, its work in watch.ts. */
import { execFile } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import type { World } from "./github.ts";
import { listen } from "./listen.ts";
import { EXIT } from "./options.ts";
import { main } from "./watch.ts";

const run = promisify(execFile);

const world: World = {
	env: process.env,
	tmp: tmpdir(),
	cache: join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "ci-events"),
	fetch,
	exec: async (command, args) => {
		const running = run(command, args, { env: { ...process.env, GH_PROMPT_DISABLED: "1" }, maxBuffer: 64 * 1024 * 1024 });
		running.child.stdin?.end();
		return (await running).stdout;
	},
	now: Date.now,
	listen,
	sleep: (ms, signal) => sleep(ms, undefined, { signal }),
	random: Math.random,
	print: console.log,
	note: console.error,
};

process.exitCode = await main(process.argv.slice(2), world).catch((error: unknown) => {
	const message = error instanceof Error ? error.message : String(error);
	const where = error instanceof Error ? /[\w-]+\.ts:\d+/.exec(error.stack ?? "")?.[0] : undefined;
	const fix = "ci-events itself broke, not your CI: fix it in the skill's source (tests: node --test), then run the command again";
	console.log(JSON.stringify({ event: "tool_error", error: message, where, fix }));
	return EXIT.toolError;
});
//END
