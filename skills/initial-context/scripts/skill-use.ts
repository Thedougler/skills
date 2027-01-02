#!/usr/bin/env node
// Counts in how many omp sessions of this repository each listed skill was loaded, from omp's session files alone.
// Needs Node 22.18 or later, which runs TypeScript directly.
import { execFileSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

const HELP = `Usage: skill-use.ts [--days <n>] [--unused] [--json] [--timeout <seconds>]

Shows how often agents used each skill that omp lists in this repository, the least used first. Each listed skill costs
every session its description, so the first rows are the first to hide.

A use is a session or subagent that read the skill (skill://<name> or its SKILL.md), or that got it by /skill:<name> or
by its agent definition. Counts the sessions on this machine, in this checkout and in the repository's worktrees.

Options:
  --days <n>           Count only sessions that were active in the last <n> days (default: all).
  --unused             Print only the skills without a use.
  --json               Print {"sessions","since","skills":[{"name","uses","last","chars","source"}]}.
  --timeout <seconds>  Stop after this long (default: 60).
  -h, --help           Show this help.

Exits 0, or 2 on an error.

Examples:
  skill-use.ts --unused
  skill-use.ts --days 30 --json | jq -r '.skills[] | select(.uses == 0) | .name'
`;

interface Skill {
  name: string;
  description?: string;
  source: string;
  hide?: boolean;
}

interface Entry {
  type: string;
  customType?: string;
  timestamp: string;
  details?: { name?: string };
  message?: { role: string; content: unknown };
}

const fail = (message: string): never => {
  console.error(`skill-use: ${message}`);
  process.exit(2);
};

function options() {
  try {
    const { values } = parseArgs({
      options: {
        days: { type: "string" },
        unused: { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        timeout: { type: "string", default: "60" },
        help: { type: "boolean", short: "h", default: false },
      },
    });
    for (const name of ["days", "timeout"] as const)
      if (values[name] !== undefined && !(Number(values[name]) > 0))
        fail(`--${name} takes a number above 0, such as --${name} 30`);
    return values;
  } catch (error) {
    return fail(`${(error as Error).message}\nSee skill-use.ts --help.`);
  }
}

const given = options();
if (given.help) {
  process.stdout.write(HELP);
  process.exit();
}
const deadline = Date.now() + Number(given.timeout) * 1000;

/** What a command prints. */
function run(command: string, ...args: string[]): string {
  try {
    return execFileSync(command, args, {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: Math.max(deadline - Date.now(), 1),
    });
  } catch (error) {
    const { code, stderr, message } = error as NodeJS.ErrnoException & {
      stderr?: string;
    };
    const why =
      code === "ETIMEDOUT" ? "no answer before --timeout" : stderr?.trim();
    return fail(`${command} ${args.join(" ")}: ${why || message}`);
  }
}

/** Where a session file says it ran: its header is in the first lines. */
function folderOf(file: string): string | undefined {
  const start = Buffer.alloc(4096);
  const open = openSync(file, "r");
  const length = readSync(open, start);
  closeSync(open);
  const found = /^\{"type":"session",.*?"cwd":("(?:[^"\\]|\\.)*")/m.exec(
    start.toString("utf8", 0, length),
  );
  return found ? JSON.parse(found[1]) : undefined;
}

/** The skill that a path names, when it is one. */
function skillAt(path: unknown, names: Set<string>): string | undefined {
  if (typeof path !== "string") return;
  const url = /^skill:\/\/([\w.-]+)(?:\/([\w.-]+))?/.exec(path);
  if (!url) return /\/skills\/([\w.-]+)\/SKILL\.md\b/.exec(path)?.[1];
  const spaced = `${url[1]}/${url[2]}`;
  return names.has(spaced) ? spaced : url[1];
}

/** The skills that a session loaded, each with the time of its last use. */
function usesIn(file: string, names: Set<string>): Map<string, string> {
  const uses = new Map<string, string>();
  const content = readFileSync(file);
  for (const mark of ["skill://", "/SKILL.md", '"skill-prompt"']) {
    for (let at = content.indexOf(mark); at >= 0; ) {
      const start = content.lastIndexOf("\n", at) + 1;
      const next = content.indexOf("\n", at);
      const end = next < 0 ? content.length : next;
      at = content.indexOf(mark, end);
      // Most lines that name a skill are the output of a tool, and can be large.
      const head = content.toString("utf8", start, start + 30);
      if (!/^\{"type":"(message|custom_message)"/.test(head)) continue;
      let entry: Entry;
      try {
        entry = JSON.parse(content.toString("utf8", start, end));
      } catch {
        continue; // the last line of a session that is being written
      }
      const { message, details, customType, timestamp } = entry;
      const found: (string | undefined)[] = [];
      if (customType === "skill-prompt") found.push(details?.name);
      if (message?.role === "assistant" && Array.isArray(message.content))
        for (const { type, name, arguments: args } of message.content)
          if (type === "toolCall" && name === "read")
            found.push(skillAt(args?.path, names));
      for (const name of found)
        if (name && timestamp > (uses.get(name) ?? ""))
          uses.set(name, timestamp);
    }
  }
  return uses;
}

// The main checkout, also when this runs in a worktree.
const root = dirname(
  resolve(run("git", "rev-parse", "--git-common-dir").trim()),
);
const checkouts = [
  root,
  ...run("git", "worktree", "list", "--porcelain")
    .split("\n")
    .filter((line) => line.startsWith("worktree "))
    .map((line) => line.slice("worktree ".length)),
];
// Most worktrees of the past are gone. Their folder still has the repository's name.
const isHere = (folder: string) =>
  checkouts.some((path) => `${folder}/`.startsWith(`${path}/`)) ||
  `${folder}/`.includes(`/worktrees/${basename(root)}/`);

const listed = (
  JSON.parse(run("omp", "skill", "list", "--json")).skills as Skill[]
).filter(({ hide }) => !hide);
const names = new Set(listed.map(({ name }) => name));

const folder = join(
  process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".omp/agent"),
  "sessions",
);
if (!existsSync(folder)) fail(`no omp sessions in ${folder}`);
const oldest = given.days ? Date.now() - Number(given.days) * 86_400_000 : 0;

const total = new Map<string, { uses: number; last: string }>();
let sessions = 0;
let since = Number.POSITIVE_INFINITY;
for (const name of readdirSync(folder, { recursive: true }) as string[]) {
  if (!name.endsWith(".jsonl")) continue;
  if (Date.now() > deadline)
    fail(
      `still reading ${folder} after ${given.timeout} seconds. Read less, such as --days 30, or raise --timeout`,
    );
  const file = join(folder, name);
  const { mtimeMs } = statSync(file);
  if (mtimeMs < oldest || !isHere(folderOf(file) ?? "")) continue;
  sessions++;
  since = Math.min(since, mtimeMs);
  for (const [skill, last] of usesIn(file, names)) {
    const before = total.get(skill) ?? { uses: 0, last: "" };
    total.set(skill, {
      uses: before.uses + 1,
      last: last > before.last ? last : before.last,
    });
  }
}

const day = (time: string) => time.slice(0, 10) || null;
const skills = listed
  .map(({ name, description = "", source }) => {
    const { uses, last } = total.get(name) ?? { uses: 0, last: "" };
    const chars = name.length + description.length;
    return { name, uses, last: day(last), chars, source };
  })
  .filter(({ uses }) => !given.unused || uses === 0)
  .sort(
    (a, b) =>
      a.uses - b.uses || b.chars - a.chars || a.name.localeCompare(b.name),
  );
const from = sessions ? day(new Date(since).toISOString()) : null;

if (given.json) {
  console.log(JSON.stringify({ sessions, since: from, skills }));
} else {
  console.log(`${sessions} sessions${from ? ` since ${from}` : ""}`);
  console.log("uses\tlast\tchars\tsource\tskill");
  for (const { uses, last, chars, source, name } of skills)
    console.log([uses, last ?? "never", chars, source, name].join("\t"));
}
