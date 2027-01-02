/** The command line of `ci-events`: its help, its flags and its exit codes. */
import { type ParseArgsOptionsConfig, parseArgs } from "node:util";

export const EXIT = {
  success: 0,
  failure: 1,
  usage: 2,
  nothing: 3,
  timeout: 4,
  blocked: 6,
  unavailable: 69,
  toolError: 70,
} as const;

export const STAGES = ["ci", "merged", "main", "promoted", "live"] as const;
export type Stage = (typeof STAGES)[number];

/** Something still has to happen: `why` says what. */
export interface Pending {
  is: "pending";
  state: "queued" | "running" | "waiting";
  why: string;
  /** Only how far it got changes in `why`: a watch tells it once for a stage. */
  progress?: true;
}
/** What a stage says when asked. */
export type Verdict =
  | Pending
  | {
      is: "passed";
      sha?: string;
      runs?: number;
      kustomizations?: number;
      workloads?: number;
      why?: string;
      skipped?: true;
    }
  | { is: "failed"; why: string; next?: string; conclusion?: "cancelled" }
  | { is: "blocked"; why: string; next?: string; url?: string }
  | { is: "no_run"; why: string };

/**
 * The seconds that a watch takes at most when no --timeout is given. Of 641 changes in five projects, 94% were live within
 * this time of their last push (ci-report, 2027-01-01). It is below an hour, the longest limit that omp gives a command, so
 * that the watch ends with its `done` line.
 */
const TIMEOUT = 50 * 60;

const USAGE =
  "usage: ci-events [--pr <number|url> | --sha <sha> | --run <id>] [--until <stage>] [--status] [options]";

export const HELP = `${USAGE}

Follow a change through GitHub Actions or Forgejo Actions, and on to its merge and rollout. Prints one JSON line per
thing to act on, and a watch ends with a \`done\` line. It only reads.

Target (default: the local HEAD commit):
  --pr <number|url>        a pull request; new pushes to it are followed
  --sha <sha>              a commit
  --run <id>               one workflow run

  --until <stage>          the last stage to wait for (default ci):
                             ci        the target's workflow runs passed
                             merged    the pull request is merged (by a person, a bot or a queue)
                             main      the default branch's push runs passed with the change
                             promoted  the project's deploy branch contains the change
                             live      the project's rollout runs the change
  --status                 say once where the target stands on the way to live, without waiting
  --once                   report the selected stage without polling; exit 4 while it is pending

Options:
  -R, --repo <[host/]owner/repo>
                           repository (default: GH_REPO, GITHUB_REPOSITORY, else the git remote).
                           Without a host, it is on the server of the checkout's remote, else on GitHub.
                           github.com/owner/repo names GitHub from a checkout of another server
  -w, --workflow <w>       only this workflow, by name or file (ci.yml); repeatable
      --fail-fast          end at the first failed job
      --timeout <s>        end after this long with exit 4; the same command then continues
                           without repeating what it reported (default ${TIMEOUT})
      --interval <s>       seconds between looks (default 10); longer when GitHub's hourly limit would not last,
                           or when an event tells of the change
      --settle <s>         optional caller-supplied delay after the last run (default 0)
      --lines <n>          whole lines in a failure's cause, at most this many (default: those that fit on
                           an event of 768 bytes, which is what omp shows of a line; 20 when there is no log)
      --log-dir <dir>      where failed jobs' logs go (default: the temporary folder)
      --config <file>      use this file instead of the project's .github/ci-events.json
  -v, --verbose            also print every run and job, with URLs
  -h, --help               this help

Events:
  head         the commit being followed: sha, pr, was (the head before a new push)
  queued       jobs have waited secs for a runner (told at 2, 10 and 30 minutes)
  step_failed  a step failed and its job still runs
  job_failed   cause (the lines that name it), more (how many were left out), tasks (which failed), log (the whole
               log, for grep). A long name of a job ends in …
  passed       a stage before the last one passed: stage, sha
  waiting      once for each thing a stage waits for: a run or a rollout (--status says how far it is), a change in
               state, GitHub's limits, or the server to be reachable or to accept the login again
  resumed      this call continues one that was cut short after failures: reported (those it told)
  status       the answer of --status: stage, state, why, and next, url and open_issues as in done
  done         conclusion, stage (the last one reached), sha, why, next (a command that helps), url (the review that
               requested changes), open_issues (with --pr, once merged into the default branch: the issues that the pull request closes
               and that are still open; next closes them, and why says when they could not be checked)
  tool_error   ci-events itself broke

Exit: 0 passed (or --status answered), 1 failed or cancelled, 2 usage, 3 nothing to follow (not
found, or no run), 4 time limit reached or --once pending, 6 blocked until someone acts, 69 the server, the login or
Node is unavailable, 70 ci-events itself broke.

What live means is the project's .github/ci-events.json on its default branch. Without it, --until live ends with the
stage main, which is green CI on the default branch:
  {"live": {"branch": "deploy", "flux": true}}
  branch: the branch a promotion moves. flux: Flux Kustomizations, read with kubectl, follow it.
  {"live": {"image": "ghcr.io/owner/app", "workflow": "image.yml"}}
  image: the workloads that run it, read with kubectl, run a release with the change, tagged
  <default branch>-<commit>. workflow: the file that builds it; a change it skips is live at once.
  Without workflow, as when another repository builds the image, live waits for a release with the change.

Login to GitHub: GH_TOKEN, GITHUB_TOKEN, else gh's. Reading CI needs the permissions actions=read,
contents=read and pull_requests=read, and open_issues needs issues=read.

On Forgejo, which a remote on the server of FORGEJO_URL selects, everything works the same, except:
  login        FORGEJO_TOKEN, with the scopes read:repository and read:issue. Both variables can also be in
               ~/.config/homelab/forgejo.env. With FORGEJO_TOKEN alone, any server but GitHub is Forgejo.
  --run        the number in the run's URL, or the ID that fgj run list prints. The number in the URL goes first
  step_failed  never comes: Forgejo doesn't tell the steps of a job
  job_failed   has the log and its cause when LOKI_URL, set beside the token, names a Loki that keeps the runners' logs
  open_issues  has the issues that the description names after a closing keyword, such as Closes #12 or
               Fixes owner/repo#12. On GitHub, an issue linked to the pull request counts too
  live         with flux, it comes from the commit statuses flux/<kustomization> on the deploy branch. kubectl,
               where it reaches the cluster, only names the Kustomizations to wait for.
               A change that was reverted since is not live

GitHub's rate limits: every call with the same login shares them through ~/.cache/ci-events (or
XDG_CACHE_HOME), so run as many watches as there are changes. While a limit holds, a watch waits,
and --status and --once exit 69 with the time to wait in why.

Examples:
  ci-events --pr 123
  ci-events --pr 123 --until live
  ci-events --sha <sha> --once --verbose
  ci-events --pr 123 --status
  git push && ci-events --fail-fast
  ci-events -R owner/repo --run 45891222792 -v`;

export class UsageError extends Error {}

export interface Options {
  pr?: string;
  sha?: string;
  run?: string;
  repo?: string;
  until: Stage;
  status: boolean;
  once: boolean;
  workflow: string[];
  failFast: boolean;
  /** Times are in milliseconds. */
  timeout: number;
  interval: number;
  settle: number;
  /** As many as fit on one line when it is not given. */
  lines?: number;
  logDir?: string;
  config?: string;
  verbose: boolean;
  help: boolean;
}

function atLeast(least: number, flag: string, value: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < least)
    throw new UsageError(
      `--${flag} takes a number of ${least} or more, got "${value}"`,
    );
  return n;
}

const PR_URL = /^https?:\/\/([^/:]+(?::\d+)?\/[^/]+\/[^/]+)\/pulls?\/(\d+)/;

const FLAGS = {
  pr: { type: "string" },
  sha: { type: "string" },
  run: { type: "string" },
  repo: { type: "string", short: "R" },
  until: { type: "string", default: "ci" },
  status: { type: "boolean", default: false },
  once: { type: "boolean", default: false },
  workflow: { type: "string", short: "w", multiple: true },
  "fail-fast": { type: "boolean", default: false },
  timeout: { type: "string", default: String(TIMEOUT) },
  interval: { type: "string", default: "10" },
  settle: { type: "string", default: "0" },
  lines: { type: "string" },
  "log-dir": { type: "string" },
  config: { type: "string" },
  verbose: { type: "boolean", short: "v", default: false },
  help: { type: "boolean", short: "h", default: false },
} as const satisfies ParseArgsOptionsConfig;

function readFlags(args: string[]) {
  try {
    return parseArgs({ args, options: FLAGS }).values;
  } catch (error) {
    throw new UsageError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

export function parse(args: string[]): Options {
  const values = readFlags(args);
  const { sha, run, until } = values;
  let { pr, repo } = values;
  if ([sha, pr, run].filter((target) => target !== undefined).length > 1)
    throw new UsageError("give one of --pr, --sha and --run");
  const url = PR_URL.exec(pr ?? "");
  if (url) {
    repo ??= url[1];
    pr = url[2];
  }
  if (pr !== undefined && !/^\d+$/.test(pr))
    throw new UsageError(
      `--pr takes a number or a pull request URL, got "${pr}"`,
    );
  if (run !== undefined && !/^\d+$/.test(run))
    throw new UsageError(`--run takes a run id, got "${run}"`);
  if (sha !== undefined && !/^[0-9a-f]{7,40}$/i.test(sha))
    throw new UsageError(`--sha takes a commit SHA, got "${sha}"`);
  if (repo !== undefined && !/^(?:[^/\s]+\/)?[^/\s]+\/[^/\s]+$/.test(repo))
    throw new UsageError(
      `--repo takes owner/repo or host/owner/repo, got "${repo}"`,
    );
  const stage = STAGES.find((name) => name === until);
  if (!stage)
    throw new UsageError(
      `--until takes one of ${STAGES.join(", ")}, got "${until}"`,
    );
  if (run !== undefined && stage !== "ci")
    throw new UsageError(
      "--run follows one run, so it takes no --until: use --pr or --sha",
    );
  return {
    pr,
    sha: sha?.toLowerCase(),
    run,
    repo,
    until: stage,
    status: values.status,
    once: values.once,
    workflow: values.workflow ?? [],
    failFast: values["fail-fast"],
    timeout: atLeast(1, "timeout", values.timeout) * 1000,
    interval: atLeast(1, "interval", values.interval) * 1000,
    settle: atLeast(0, "settle", values.settle) * 1000,
    lines:
      values.lines === undefined
        ? undefined
        : atLeast(1, "lines", values.lines),
    logDir: values["log-dir"],
    config: values.config,
    verbose: values.verbose,
    help: values.help,
  };
}

/** What a usage error prints: what is wrong, and a call that is right. */
export const usage = (problem: string) =>
  `ci-events: ${problem}\n${USAGE}\nExample: ci-events --pr 123 --until live\nEvery flag: ci-events --help`;
