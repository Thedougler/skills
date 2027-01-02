#!/bin/sh
":" //; install='install Node 22.18 or later (https://nodejs.org)'; command -v node >/dev/null 2>&1 || { echo "ci-report: Node is not installed: $install" >&2; exit 69; }
":" //; v=$(node --version 2>/dev/null) || { echo "ci-report: the node on PATH does not run (a version manager with no version set?): $install" >&2; exit 69; }
":" //; case "$v" in v[0-9].*|v1[0-9].*|v2[01].*|v22.[0-9].*|v22.1[0-7].*|v23.[0-5].*) echo "ci-report: Node $v is too old: $install" >&2; exit 69 ;; esac
":" //; exec node "$0" "$@"; : <<'//END'
// The shell runs the lines above, to say what is missing in one line, and takes the rest, up to //END, as a document it
// never reads. To Node each of those lines is a string and a comment. A `;` after the string breaks them,
// so biome.json keeps the formatter away from this file. Node runs TypeScript by itself from 22.18 and 23.6: https://nodejs.org/api/typescript.html
/** `ci-report`: how fast CI and delivery are, from the data of the servers that ran them. Its command line is in main.ts. */
import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { EXIT, main } from "./main.ts";
import type { World } from "./sources.ts";

const world: World = {
  env: process.env,
  home: process.env.HOME || homedir(),
  cache: join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "ci-report"),
  fetch,
  exec: async (command, args) => (await promisify(execFile)(command, args, { maxBuffer: 64 * 1024 * 1024 })).stdout,
  now: Date.now,
  print: console.log,
  note: console.error,
};

process.exitCode = await main(process.argv.slice(2), world).catch((error: unknown) => {
  console.error(`ci-report itself broke. Fix it in the skill's source (tests: node --test ci-report.test.ts):`, error);
  return EXIT.toolError;
});
//END
