#!/usr/bin/env node
// `label-issues`: labels the open Forgejo issues of the current repository. omp's model role `judge` picks the labels
// that need judgement, and dates alone decide `stale`.
import { execFile } from "node:child_process";
import { parseArgs, promisify } from "node:util";
import { type Judge, startJudge } from "./judge.ts";
import { DASHBOARD, labelsFor, type TimelineEvent } from "./labels.ts";

const HELP = `Usage: label-issues [<number>...] [options]

Labels the open Forgejo issues in the repository of the current directory: all of them, or only the numbers you pass.
Umbrella issues and Renovate's Dependency Dashboard are skipped. Run it as often as you like: it only judges what is missing.

An issue without a level gets, from omp's model role "judge":
  p0 to p3            the effort it needs: p0 xhigh, p1 high, p2 medium, p3 low
  too-big             when it is more than one agent session can finish, and needs splitting
  docs-only           when only documentation or agent instructions change
An issue without a type gets bug or enhancement. One in needs-triage, or without a state, gets ready-for-agent,
needs-info or ready-for-human, or stays in needs-triage when it still needs investigation.

Every run also sets stale, without the judge: on an issue that was not opened, reopened or commented on in the last
14 days. It comes off after new activity. An issue in progress is never stale.

Options:
  --relabel            Judge the level and too-big again on issues that have a level, and replace them.
  --dry-run            Print the changes without making them.
  --timeout <seconds>  Stop after this long (default: 600). Finished issues keep their labels.
  -h, --help           Show this help.

Prints one line of JSON for each issue that changes, and nothing when none does.
Exits 0 when every issue is done, and 2 on an error.

Examples:
  label-issues                 {"number":7,"title":"...","add":["p2","enhancement"],"remove":[]}
  label-issues --dry-run
  label-issues 12 15 --relabel
  label-issues | jq .number
`;

// Issues worked on at once.
const WORKERS = 8;
type Issue = {
  number: number;
  title: string;
  body: string;
  createdAt: string;
  labels: { name: string }[];
};

const runAsync = promisify(execFile);
const fgj = async (...args: string[]) =>
  (await runAsync("fgj", args, { maxBuffer: 64 * 1024 * 1024 })).stdout;
const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

function fail(text: string): never {
  console.error(`label-issues: ${text}`);
  process.exit(2);
}

async function timeline(
  repo: string,
  number: number,
): Promise<TimelineEvent[]> {
  const pages = JSON.parse(
    await fgj(
      "api",
      "--paginate",
      "--slurp",
      `repos/${repo}/issues/${number}/timeline`,
    ),
  );
  return (pages as (TimelineEvent[] | null)[]).flatMap((page) => page ?? []);
}

async function label(
  repo: string,
  issue: Issue,
  judge: Judge,
  relabel: boolean,
  dryRun: boolean,
) {
  const names = new Set(issue.labels.map(({ name }) => name));
  const events = await timeline(repo, issue.number);
  const wanted = await labelsFor(
    { ...issue, labels: [...names] },
    events,
    () => judge,
    { relabel },
  );
  const add = [...wanted].filter((name) => !names.has(name));
  const remove = [...names].filter((name) => !wanted.has(name));
  if (add.length + remove.length === 0) return;
  if (!dryRun) {
    const flags = [
      ...add.flatMap((name) => ["--add-label", name]),
      ...remove.flatMap((name) => ["--remove-label", name]),
    ];
    await fgj("issue", "edit", String(issue.number), "-R", repo, ...flags);
  }
  console.log(
    JSON.stringify({ number: issue.number, title: issue.title, add, remove }),
  );
}

function options() {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        relabel: { type: "boolean", default: false },
        "dry-run": { type: "boolean", default: false },
        timeout: { type: "string", default: "600" },
        help: { type: "boolean", short: "h", default: false },
      },
    });
    const wrong = positionals.find((text) => !/^#?\d+$/.test(text));
    if (wrong)
      throw new Error(
        `${wrong} is not an issue number, such as: label-issues 12`,
      );
    if (!(Number(values.timeout) > 0))
      throw new Error(
        "--timeout takes a number of seconds, such as: label-issues --timeout 120",
      );
    return {
      ...values,
      numbers: new Set(
        positionals.map((text) => Number(text.replace("#", ""))),
      ),
    };
  } catch (error) {
    return fail(`${message(error)}\nSee label-issues --help.`);
  }
}

async function main() {
  const { numbers, relabel, "dry-run": dryRun, timeout, help } = options();
  if (help) return void process.stdout.write(HELP);

  const repo = JSON.parse(await fgj("repo", "view", "--json", "nameWithOwner"))
    .nameWithOwner as string;
  const open = JSON.parse(
    await fgj(
      "issue",
      "list",
      "-L",
      "0",
      "--json",
      "number,title,body,createdAt,labels",
    ),
  ) as Issue[];
  const unknown = [...numbers].filter(
    (number) => !open.some((issue) => issue.number === number),
  );
  if (unknown.length > 0)
    fail(`no open issue in ${repo} has the number ${unknown.join(", ")}`);
  const issues = open.filter(
    ({ number, title, labels }) =>
      (numbers.size === 0 || numbers.has(number)) &&
      title !== DASHBOARD &&
      !labels.some(({ name }) => name === "umbrella"),
  );
  if (issues.length === 0) return;

  const judge = startJudge();
  const running = new Set<number>();
  const timer = setTimeout(() => {
    judge.stop();
    fail(
      `stopped after ${timeout} seconds, while it waited for Forgejo or the judge on ${[...running].map((n) => `#${n}`).join(", ")}. Run it again to go on.`,
    );
  }, Number(timeout) * 1000);
  const queue = issues.values();
  await Promise.all(
    Array.from({ length: WORKERS }, async () => {
      for (const issue of queue) {
        running.add(issue.number);
        try {
          await label(repo, issue, judge, relabel, dryRun);
        } catch (error) {
          console.error(`label-issues: #${issue.number}: ${message(error)}`);
          process.exitCode = 2;
        }
        running.delete(issue.number);
      }
    }),
  );
  clearTimeout(timer);
  judge.stop();
}

await main().catch((error) => fail(message(error)));
