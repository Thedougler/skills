#!/bin/sh
":" //; install='install Node 22.18 or later (https://nodejs.org)'; command -v node >/dev/null 2>&1 || { echo "pick-model: Node is not installed: $install" >&2; exit 69; }
":" //; v=$(node --version 2>/dev/null) || { echo "pick-model: the node on PATH does not run (a version manager with no version set?): $install" >&2; exit 69; }
":" //; case "$v" in v[0-9].*|v1[0-9].*|v2[01].*|v22.[0-9].*|v22.1[0-7].*|v23.[0-5].*) echo "pick-model: Node $v is too old: $install" >&2; exit 69 ;; esac
":" //; exec node "$0" "$@"; : <<'//END'
// The shell runs the lines above, to say what is missing in one line, and takes the rest, up to //END, as a document it
// never reads. To Node each of those lines is a string and a comment. A formatter that puts a `;` after the string breaks
// them. Node runs TypeScript by itself from 22.18 and 23.6: https://nodejs.org/api/typescript.html
/** `pick-model`: the leanest model and effort level that completes a task. Its command line is in options.ts. */
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { promisify } from "node:util";
import { repoEnv } from "./env.ts";
import { main } from "./main.ts";
import { SOURCES } from "./sources.ts";

const run = promisify(execFile);
const exec = async (command: string, args: string[]) => (await run(command, args, { maxBuffer: 64 * 1024 * 1024 })).stdout;
const keys = Object.values(SOURCES).flatMap(({ key }) => key ?? []);

process.exitCode = await main(process.argv.slice(2), {
	env: { ...(await repoEnv(keys, process.cwd(), exec)), ...process.env },
	cache: join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "pick-model"),
	fetch,
	exec,
	stdin: () => text(process.stdin),
	now: Date.now,
	print: console.log,
	note: console.error,
});
//END
