#!/usr/bin/env node
// `next-issue`: the open Forgejo issue to do next in the current repository, from the scores of omp's model role `judge`.
import { execFile, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseArgs, promisify } from "node:util";
import { type Judge, startJudge } from "./judge.ts";

// The most ms for one command, each of which asks a server. The whole of next-issue takes about 6 s (2027-01-01).
const LIMIT = 60_000;

const HELP = `Usage: next-issue [--focus <text>]

Picks the open Forgejo issue to do next in the repository of the current directory, without asking anyone.
It takes the issues labelled ready-for-agent that no open issue blocks. omp's model role "judge" scores each of them:
  benefit     what the people who use the product gain
  direction   how directly it continues the work that the latest commits on the default branch show
  harm        whether something is broken or at risk now
More open issues that wait for it raise its rank, and effort (p0 to p3, too-big) lowers it a little.
One labelled blocks-merging comes first.

The judge reads each issue whole, beside the project's goals, as far as its context window allows. In a large backlog,
it reads only the line "Benefits: <one sentence>" of the longest issues, or their start without one.

An issue whose pull request is merged counts as done, also while it is still open.

Options:
  --focus <text>  What to work on now, in your own words. Only the issues that serve it are ranked,
                  or all of them when none does.
  -h, --help      Show this help.

Prints one line of JSON: the issue, or false when there is none. Beside number, title and url, it has what applies of:
  effort          the reasoning that the work needs: low, medium, high or xhigh
  tooBig          true when it is more than one agent session can finish
  partOf          the groups it belongs to, and how far each one is
  buildsOn        the finished issues that it waited for, the latest first
Exits 0 with an issue, 1 with false, and 2 on an error, such as a server that gives no answer in ${LIMIT / 1000} s.

Examples:
  next-issue
    {"number":7,"title":"...","url":"https://...","effort":"medium","buildsOn":["#5 ... (done 3 h ago)"]}
  next-issue --focus "graphics"
  next-issue | jq .number
  /loop --while next-issue /skill:choosing-next-issue     in omp: one issue after another, until none is left
`;

// The state of an issue that an agent can finish without asking: docs/agents/software-factory.md, "File an issue".
const READY = "ready-for-agent";
// A failing check on the default branch, which every pull request waits for.
const BLOCKS = "blocks-merging";
// Groups other issues, and closes with the last of them.
const GROUP = "umbrella";
// The effort that each level stands for, the least first: docs/agents/software-factory.md, "File an issue".
const LEVELS = ["p3", "p2", "p1", "p0"];
const EFFORTS = ["low", "medium", "high", "xhigh"];
const TOO_BIG = "too-big";
// Where a project states what it is for. AGENTS.md says how to work on it, which tells the judge nothing about an issue.
const GOALS =
  /^(docs\/)?(README|PRODUCT|FOUNDATION|GOALS?|VISION|ROADMAP)\.md$/i;
// Commits that say nothing about where development is heading.
const ROUTINE = /^(chore\((main|deps)\)|Merge )/;

// What one run may read, in context windows of the judge: about $0.02 and 1 s at most with TypeSafe's Jev (2027-01-02). Everything
// else about the amount of context follows from the window and from the real lengths.
const RUN_WINDOWS = 16;
// Jev reads 3 characters as a token in these backlogs. Fewer here leaves room for texts that are denser.
const TOKEN_CHARACTERS = 2.5;

const QUESTIONS = {
  benefit: {
    type: "score",
    instructions:
      "How much do the people who use the product that `goals` describes gain when `issue` is completed? Judge the result for them. Work on tests, tools or the development process reaches them only indirectly.",
    criteria: [
      "Nothing that they would notice",
      "A small convenience or a rare case",
      "A clear improvement to something they often do",
      "A major step toward what `goals` promises, or the end of a serious failure",
    ],
  },
  direction: {
    type: "score",
    instructions:
      "`recentWork` lists what was finished last, the newest first. How directly does `issue` continue the work that it shows is under way?",
    criteria: [
      "It is about something that recent work does not touch",
      "It is in the same area as some recent work",
      "It is the next step of work that was finished recently",
    ],
  },
  harm: {
    type: "noul",
    instructions:
      "Is something broken, failing or at risk now, until `issue` is completed?",
    criteria: {
      true: "People or the running system suffer from a fault now, or data or security is at risk",
      false: "Everything works as built; the issue adds or improves something",
    },
  },
};
const focusQuestion = (focus: string) => ({
  type: "noul",
  instructions: `The user wants to work on this now: ${JSON.stringify(focus)}. Is \`issue\` part of that work?`,
  criteria: {
    true: "Its main result is in that area",
    false: "It is about something else, or only touches that area",
  },
});

type Issue = {
  number: number;
  title: string;
  body: string;
  url: string;
  labels: { name: string }[];
};
type Dependency = {
  number: number;
  title: string;
  state: string;
  closed_at: string | null;
  repository: { full_name: string };
};
type PullRequest = {
  body: string | null;
  pull_request: { merged_at: string | null };
};
type TimelineEvent = { type: string; created_at: string };
type Commit = { created: string; commit: { message: string } };
/** What the agent and the judge learn about an issue beside its text. */
type Facts = {
  effort?: string;
  tooBig?: true;
  partOf?: string[];
  buildsOn?: string[];
};
type Candidate = { issue: Issue; facts: Facts; waiting: number };

// The words that close an issue: https://forgejo.org/docs/latest/user/linked-references/
const CLOSES = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+#(\d+)/gi;

// The line that the issue forms of repo-template ask for: what the change brings to the people who use the product.
const BENEFITS = /^Benefits:[ \t]*(\S.*)$/m;

const has = (issue: Issue, label: string) =>
  issue.labels.some(({ name }) => name === label);

const run = (command: string, args: string[]) =>
  execFileSync(command, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    timeout: LIMIT,
  });
const execute = promisify(execFile);
const runAsync = (command: string, args: string[]) =>
  execute(command, args, { maxBuffer: 64 * 1024 * 1024, timeout: LIMIT });

/** The longest length that texts of these lengths can keep, so that together they fit the budget. */
function limitFor(lengths: number[], budget: number): number {
  let left = budget;
  const sorted = lengths.toSorted((a, b) => a - b);
  for (const [index, length] of sorted.entries()) {
    const share = Math.floor(left / (sorted.length - index));
    if (length > share) return Math.max(share, 0);
    left -= length;
  }
  return Infinity;
}

const cut = (text: string, limit: number) =>
  text.length > limit ? `${text.slice(0, limit)}…` : text;

function goalDocuments(): [name: string, text: string][] {
  const root = run("git", ["rev-parse", "--show-toplevel"]).trim();
  return run("git", ["ls-files", "--full-name", ":/"])
    .split("\n")
    .filter((path) => GOALS.test(path))
    .map((path) => [path, readFileSync(`${root}/${path}`, "utf8")]);
}

function ago(date: string): string {
  const hours = Math.max(
    1,
    Math.round((Date.now() - Date.parse(date)) / 3.6e6),
  );
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}

/** What landed on the default branch, the newest first. The server knows more than a checkout that is behind. */
async function recentWork(repo: string): Promise<string[]> {
  const { stdout } = await runAsync("fgj", [
    "api",
    `repos/${repo}/commits?limit=50&stat=false&files=false&verification=false`,
  ]);
  const work = new Map<string, string>();
  for (const { created, commit } of JSON.parse(stdout) as Commit[]) {
    const [subject] = commit.message.split("\n");
    if (!ROUTINE.test(subject) && !work.has(subject))
      work.set(subject, `${ago(created)}: ${subject}`);
  }
  return [...work.values()];
}

async function pages<T>(path: string): Promise<T[]> {
  const { stdout } = await runAsync("fgj", [
    "api",
    "--paginate",
    "--slurp",
    path,
  ]);
  return (JSON.parse(stdout) as (T[] | null)[]).flatMap((page) => page ?? []);
}

/** The open issues that a merged pull request closes, and when it merged. They stay open until the change is live, unless someone reopens them. */
async function mergedIssues(
  repo: string,
  open: Issue[],
): Promise<Map<number, string>> {
  // The list of pull requests has the same facts, and took Forgejo five times as long (2027-01-02).
  const { stdout } = await runAsync("fgj", [
    "api",
    `repos/${repo}/issues?type=pulls&state=closed&sort=recentupdate&limit=50`,
  ]);
  const mergedAt = new Map<number, string>();
  for (const { body, pull_request } of JSON.parse(stdout) as PullRequest[]) {
    const { merged_at } = pull_request;
    if (!merged_at) continue;
    for (const [, number] of (body ?? "").matchAll(CLOSES)) {
      const known = mergedAt.get(Number(number));
      if (!known || Date.parse(known) < Date.parse(merged_at))
        mergedAt.set(Number(number), merged_at);
    }
  }
  const merged = await Promise.all(
    open.map(async ({ number }) => {
      const at = mergedAt.get(number);
      if (!at) return [];
      const events = await pages<TimelineEvent>(
        `repos/${repo}/issues/${number}/timeline`,
      );
      const reopened = events.some(
        ({ type, created_at }) =>
          type === "reopen" && Date.parse(created_at) > Date.parse(at),
      );
      return reopened ? [] : [[number, at] as const];
    }),
  );
  return new Map(merged.flat());
}

/** How many open issues wait for this one, directly or through others. A group counts only as a way to others. */
function waitingFor(issue: Issue, dependents: Map<number, Issue[]>): number {
  const found = new Set([issue]);
  for (const next of found) {
    for (const dependent of dependents.get(next.number) ?? [])
      found.add(dependent);
  }
  found.delete(issue);
  return [...found].filter((waiting) => !has(waiting, GROUP)).length;
}

/** What the judge reads of each issue, and of the project's documents: whole texts as far as the run's budget goes. */
function contexts(
  candidates: Candidate[],
  recent: string[],
  questions: object,
  window: number,
): object[] {
  const room = window * TOKEN_CHARACTERS;
  const documents = goalDocuments();
  const base = candidates.map(({ issue, facts }) => ({
    recentWork: recent,
    issue: {
      title: issue.title,
      partOf: facts.partOf,
      buildsOn: facts.buildsOn,
    },
  }));
  const fixed =
    Math.max(...base.map((one) => JSON.stringify(one).length)) +
    JSON.stringify(questions).length;
  // However many issues there are, each one gets as much as what all of them repeat.
  const perIssue = Math.max(
    (room * RUN_WINDOWS) / candidates.length,
    2 * fixed,
  );
  const share = Math.min(room, perIssue) - fixed;

  // The issues get up to half, and the documents all that the issues leave.
  const limit = Math.min(
    limitFor(
      candidates.map(({ issue }) => issue.body.length),
      (share / 2) * candidates.length,
    ),
    share / 2,
  );
  const texts = candidates.map(({ issue: { body } }) => {
    const benefits = BENEFITS.exec(body)?.[1]?.trim();
    return benefits && body.length > limit
      ? { benefits }
      : { text: cut(body, limit) };
  });
  const lengths = texts.map((text) => JSON.stringify(text).length);
  const used = lengths.reduce((sum, length) => sum + length, 0);
  const left = Math.min(
    share - used / candidates.length,
    room - fixed - Math.max(...lengths),
  );
  const most = limitFor(
    documents.map(([, text]) => text.length),
    left,
  );
  const goals = Object.fromEntries(
    documents.map(([name, text]) => [name, cut(text, most)]),
  );
  return base.map((one, index) => ({
    goals,
    ...one,
    issue: { ...one.issue, ...texts[index] },
  }));
}

/**
 * The candidate that matters most now. The judge answers about one issue at a time, because its choice from a whole list
 * depended on the order of the list. The weights come from seven real backlogs, where two strong models ranked the issues:
 * without the direction, nearly every choice was wrong, and small changes to the others changed little.
 */
async function best(
  candidates: Candidate[],
  recent: string[],
  focus: string,
  judge: Judge,
): Promise<Candidate> {
  const questions = {
    ...QUESTIONS,
    ...(focus && { focus: focusQuestion(focus) }),
  };
  const states = contexts(candidates, recent, questions, await judge.window());
  const judged = await Promise.all(
    candidates.map(async (candidate, index) => {
      const answers = await judge.ask(states[index], questions);
      const { issue, facts, waiting } = candidate;
      const effort =
        Math.max(EFFORTS.indexOf(facts.effort ?? "medium"), 0) +
        (facts.tooBig ? 1 : 0);
      return {
        candidate,
        serves: !focus || answers.focus.noul > 0.5,
        blocks: has(issue, BLOCKS),
        worth:
          answers.benefit.score / 3 +
          answers.direction.score +
          0.75 * answers.harm.noul +
          0.25 * Math.log2(1 + waiting) -
          effort / 12,
      };
    }),
  );
  judged.sort(
    (a, b) =>
      Number(b.serves) - Number(a.serves) ||
      Number(b.blocks) - Number(a.blocks) ||
      b.worth - a.worth,
  );
  return judged[0].candidate;
}

async function nextIssue(focus: string) {
  const repo = JSON.parse(
    run("fgj", ["repo", "view", "--json", "nameWithOwner"]),
  ).nameWithOwner as string;
  const fields = "number,title,body,url,labels";
  const listed = JSON.parse(
    run("fgj", ["issue", "list", "-L", "0", "--json", fields]),
  ) as Issue[];
  if (!listed.some((issue) => has(issue, READY))) return false;

  const merged = await mergedIssues(repo, listed);
  const open = listed.filter(({ number }) => !merged.has(number));
  const dependencies = new Map(
    await Promise.all(
      open.map(
        async ({ number }) =>
          [
            number,
            (
              await pages<Dependency>(
                `repos/${repo}/issues/${number}/dependencies`,
              )
            ).map((found) => {
              const here = found.repository.full_name === repo;
              const mergedAt = here ? merged.get(found.number) : undefined;
              return {
                ...found,
                here,
                done: found.state !== "open" || mergedAt !== undefined,
                doneAt: found.closed_at ?? mergedAt ?? "",
              };
            }),
          ] as const,
      ),
    ),
  );
  const of = (issue: Issue) => dependencies.get(issue.number) ?? [];
  const ready = open.filter(
    (issue) => has(issue, READY) && of(issue).every(({ done }) => done),
  );
  if (ready.length === 0) return false;

  const dependents = new Map<number, Issue[]>();
  for (const issue of open) {
    for (const { number, here, done } of of(issue)) {
      if (here && !done)
        dependents.set(number, [...(dependents.get(number) ?? []), issue]);
    }
  }
  const candidates = ready.map((issue): Candidate => {
    const level = LEVELS.findIndex((name) => has(issue, name));
    const groups = (dependents.get(issue.number) ?? []).filter((waiting) =>
      has(waiting, GROUP),
    );
    const partOf = groups.map((group) => {
      const parts = of(group);
      const done = parts.filter((part) => part.done);
      const latest = done
        .map(({ doneAt }) => doneAt)
        .sort()
        .at(-1);
      const progress = `${done.length} of ${parts.length} done`;
      return `#${group.number} ${group.title} (${latest ? `${progress}, the latest ${ago(latest)}` : progress})`;
    });
    const buildsOn = of(issue)
      .toSorted((a, b) => b.doneAt.localeCompare(a.doneAt))
      .map(
        ({ number, title, here, repository, doneAt }) =>
          `${here ? "" : repository.full_name}#${number} ${title} (done ${ago(doneAt)})`,
      );
    return {
      issue,
      waiting: waitingFor(issue, dependents),
      facts: {
        ...(level >= 0 && { effort: EFFORTS[level] }),
        ...(has(issue, TOO_BIG) && { tooBig: true }),
        ...(partOf.length > 0 && { partOf }),
        ...(buildsOn.length > 0 && { buildsOn }),
      },
    };
  });

  const blocking = candidates.filter(({ issue }) => has(issue, BLOCKS));
  const pool = !focus && blocking.length > 0 ? blocking : candidates;
  let chosen = pool[0];
  if (pool.length > 1) {
    const judge = startJudge(LIMIT);
    try {
      chosen = await best(pool, await recentWork(repo), focus, judge);
    } finally {
      judge.stop();
    }
  }
  const { number, title, url } = chosen.issue;
  return { number, title, url, ...chosen.facts };
}

function options() {
  try {
    return parseArgs({
      options: {
        focus: { type: "string", default: "" },
        help: { type: "boolean", short: "h", default: false },
      },
    }).values;
  } catch (error) {
    console.error(
      `next-issue: ${error instanceof Error ? error.message : error}\n\n${HELP}`,
    );
    process.exit(2);
  }
}

const { focus, help } = options();
if (help) {
  process.stdout.write(HELP);
} else {
  try {
    const issue = await nextIssue(focus.trim());
    console.log(JSON.stringify(issue));
    process.exitCode = issue ? 0 : 1;
  } catch (error) {
    console.error(
      `next-issue: ${error instanceof Error ? error.message : error}`,
    );
    process.exitCode = 2;
  }
}
