/** Workflow runs and their jobs: which count, what they are doing, and why one failed. */
import { cause, plain, type StepTimes } from "./cause.ts";
import { type Api, HttpError, optional, type World } from "./github.ts";
import type { Options, Pending } from "./options.ts";
import { clip, fit, named, type Report, short } from "./report.ts";

export interface Run {
  id: number;
  name: string;
  path: string;
  workflow_id: number | string;
  event: string;
  status: string;
  conclusion: string | null;
  head_sha: string;
  head_branch: string | null;
  run_attempt: number;
  created_at: string;
  updated_at: string;
  html_url: string;
}
interface Step extends StepTimes {
  name: string;
  number: number;
  status: string;
  conclusion: string | null;
}
interface Job extends StepTimes {
  /** Text for a job that no runner took on Forgejo, which has numbers for the others alone. */
  id: number | string;
  name: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  html_url: string;
  steps?: Step[];
}
interface Annotation {
  path: string;
  start_line: number;
  annotation_level: string;
  message: string;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** How old an answer may be that a running job makes unlikely to change. */
export const SLOW = 30 * SECOND;
/** When a wait for a runner is told. */
const QUEUE_TOLD = [2 * MINUTE, 10 * MINUTE, 30 * MINUTE];
/** The most lines of a cause when no --lines is given. */
const LINES = 20;
/** The most of one line of a cause: an annotation can hold a page. */
const LONGEST = 500;

export const passed = (conclusion: string | null) =>
  conclusion === "success" ||
  conclusion === "skipped" ||
  conclusion === "neutral";
/** Ended with something to fix: a cancelled run was stopped, not broken. */
export const failed = (run: Run) =>
  run.status === "completed" &&
  !passed(run.conclusion) &&
  run.conclusion !== "cancelled";

const failedSteps = (job: Job) =>
  (job.steps ?? []).filter(
    (step) => step.status === "completed" && !passed(step.conclusion),
  );

/** Whole seconds between two times; null when one is missing or they are out of order, as in a rerun's skipped job. */
function seconds(from: string | null, to: string | null): number | null {
  if (!from || !to) return null;
  const ms = Date.parse(to) - Date.parse(from);
  return ms >= 0 ? Math.round(ms / SECOND) : null;
}

export class Runs {
  readonly #world: World;
  readonly #options: Options;
  readonly #api: Api;
  readonly #report: Report;
  /** Runs that ended and are fully told, as `id:attempt`. */
  readonly #followed = new Set<string>();
  readonly #failedJobs = new Map<number, string[]>();
  /** Runs the list left out, found through a commit's check runs. */
  readonly #unlisted = new Set<number>();
  /** A followed job has not ended: the run it belongs to can't have either. */
  jobsOpen = false;

  constructor(world: World, options: Options, api: Api, report: Report) {
    this.#world = world;
    this.#options = options;
    this.#api = api;
    this.#report = report;
  }

  /** A commit's runs. The list can miss one that has started; `findUnlisted` finds those. */
  async of(sha: string): Promise<Run[]> {
    const maxAge = this.jobsOpen ? SLOW : 0;
    const runs = await this.#api.list<Run>(
      `actions/runs?head_sha=${sha}&per_page=100`,
      "workflow_runs",
      maxAge,
    );
    const known = new Set(runs.map((run) => run.id));
    for (const id of this.#unlisted) {
      if (known.has(id)) continue;
      const run = await this.#api.get<Run>(`actions/runs/${id}`, maxAge);
      if (run.head_sha === sha) runs.push(run);
    }
    return runs;
  }

  /** The default branch's runs of one event since a time, oldest first. */
  async since(branch: string, event: string, at: string): Promise<Run[]> {
    // From the start of the hour, so that watches of changes merged in one hour ask for the same list.
    const query = `branch=${encodeURIComponent(branch)}&event=${event}&created=${encodeURIComponent(`>=${at.slice(0, 13)}:00:00Z`)}`;
    const all = await this.#api.list<Run>(
      `actions/runs?${query}&per_page=100`,
      "workflow_runs",
    );
    const listed = all.filter((run) => run.created_at >= at);
    const known = new Set(listed.map((run) => run.id));
    for (const id of this.#unlisted) {
      if (known.has(id)) continue;
      const run = await this.#api.get<Run>(`actions/runs/${id}`);
      if (
        run.head_branch === branch &&
        run.event === event &&
        run.created_at >= at
      )
        listed.push(run);
    }
    return listed.sort((a, b) => a.id - b.id);
  }

  /** Whether a commit's check runs name a run that its list of runs left out. */
  async findUnlisted(sha: string, runs: readonly Run[]): Promise<boolean> {
    const path = `commits/${sha}/check-runs?per_page=100`;
    // A fine-grained token has no permission for check runs: the list alone then counts.
    const checks = await optional(
      this.#api.list<{ details_url: string | null }>(path, "check_runs"),
    );
    const known = new Set([...runs.map((run) => run.id), ...this.#unlisted]);
    const before = this.#unlisted.size;
    for (const { details_url } of checks ?? []) {
      const id = Number(
        /\/actions\/runs\/(\d+)\//.exec(details_url ?? "")?.[1],
      );
      if (id && !known.has(id)) this.#unlisted.add(id);
    }
    return this.#unlisted.size > before;
  }

  /** The runs that count: each workflow's newest of each event, of the workflows asked for. */
  wanted(runs: readonly Run[]): Run[] {
    const { workflow } = this.#options;
    const newest = new Map<string, Run>();
    for (const run of runs) {
      if (
        workflow.length > 0 &&
        !workflow.some(
          (w) => w === run.name || w === run.path || run.path.endsWith(`/${w}`),
        )
      )
        continue;
      const key = `${run.workflow_id} ${run.event}`;
      if (run.id > (newest.get(key)?.id ?? 0)) newest.set(key, run);
    }
    return [...newest.values()];
  }

  /** Whether the last of these ended at least `ms` ago, so that what it starts has begun. */
  settled(runs: readonly Run[]) {
    const { settle } = this.#options;
    return (
      settle === 0 ||
      this.#world.now() -
        Math.max(...runs.map((run) => Date.parse(run.updated_at))) >=
        settle
    );
  }

  hasFailedJob(run: Run) {
    return (this.#failedJobs.get(run.id) ?? []).length > 0;
  }

  /** The failed jobs of these runs, by clipped name. */
  failures(runs: readonly Run[]) {
    return named(
      runs.flatMap((run) =>
        this.hasFailedJob(run)
          ? (this.#failedJobs.get(run.id) ?? [])
          : [run.name],
      ),
    );
  }

  /** Tell what is new in these runs, and say what the unfinished ones are doing. */
  async follow(runs: readonly Run[]): Promise<Pending> {
    const doing: string[] = [];
    const queued: { key: string; name: string; secs: number }[] = [];
    let running = false;
    this.jobsOpen = false;
    for (const run of runs) {
      const attempt = `${run.id}:${run.run_attempt}`;
      const over = run.status === "completed";
      const { verbose } = this.#options;
      if (this.#followed.has(attempt) || (over && !failed(run) && !verbose))
        continue;
      if (verbose) {
        const { id, name, event, head_sha, html_url } = run;
        await this.#report.tell(`run:${attempt}`, "run", {
          run: id,
          attempt: run.run_attempt,
          workflow: name,
          trigger: event,
          sha: head_sha,
          url: html_url,
        });
      }
      const jobs = await this.#api.list<Job>(
        `actions/runs/${run.id}/jobs?filter=latest&per_page=100`,
        "jobs",
      );
      for (const job of jobs) {
        if (job.status === "completed") {
          await this.#ended(run, job);
          continue;
        }
        this.jobsOpen = true;
        if (job.status === "in_progress") {
          running = true;
          doing.push(
            `${clip(job.name)} running ${this.#secondsSince(job.started_at)} s`,
          );
          for (const step of failedSteps(job))
            await this.#report.tell(
              `step:${job.id}:${step.number}`,
              "step_failed",
              { job: clip(job.name), step: step.name },
            );
        } else if (job.status === "waiting")
          doing.push(`${clip(job.name)} waiting for an approval or a timer`);
        else {
          const secs = this.#secondsSince(job.created_at);
          doing.push(`${clip(job.name)} waiting ${secs} s for a runner`);
          const level = QUEUE_TOLD.filter(
            (limit) => secs * SECOND >= limit,
          ).length;
          const key = `queued:${job.id}:${level}`;
          if (level > 0 && !this.#report.told(key))
            queued.push({ key, name: clip(job.name), secs });
        }
      }
      const names = jobs
        .filter(
          (job) =>
            job.status === "completed" &&
            !passed(job.conclusion) &&
            job.conclusion !== "cancelled",
        )
        .map((job) => clip(job.name));
      this.#failedJobs.set(run.id, names);
      if (!over) {
        if (jobs.length === 0)
          doing.push(
            `${run.name} ${run.status === "pending" ? "waiting for another run of its concurrency group" : "starting"}`,
          );
        continue;
      }
      this.#followed.add(attempt);
      if (
        failed(run) &&
        names.length === 0 &&
        run.conclusion !== "action_required"
      ) {
        const why = `the run ended as ${run.conclusion} without a failed job: its workflow file may be invalid`;
        await this.#report.tell(
          `failed:${attempt}`,
          "job_failed",
          { job: run.name, run: run.id, cause: [why], log: null },
          `${run.name} failed`,
        );
      }
      if (verbose) {
        const secs = seconds(run.created_at, run.updated_at);
        await this.#report.tell(`over:${attempt}`, "run_completed", {
          run: run.id,
          workflow: run.name,
          conclusion: run.conclusion,
          secs,
          url: run.html_url,
        });
      }
    }
    const jobs = {
      jobs: queued.map(({ name }) => name),
      secs: Math.max(...queued.map(({ secs }) => secs)),
    };
    await this.#report.tell(
      queued.map(({ key }) => key),
      "queued",
      jobs,
    );
    return {
      is: "pending",
      state: running ? "running" : this.jobsOpen ? "queued" : "waiting",
      why: named(doing, "; ") || "its runs are starting",
      progress: true,
    };
  }

  #secondsSince(time: string | null) {
    return seconds(time, new Date(this.#world.now()).toISOString()) ?? 0;
  }

  async #ended(run: Run, job: Job) {
    if (this.#options.verbose) {
      const { name, id, conclusion, started_at, completed_at, html_url } = job;
      await this.#report.tell(`end:${id}`, "job", {
        job: name,
        id,
        conclusion,
        secs: seconds(started_at, completed_at),
        url: html_url,
      });
    }
    if (
      passed(job.conclusion) ||
      job.conclusion === "cancelled" ||
      this.#report.told(`job:${job.id}`)
    )
      return;
    const { log, tail, ...why } = await this.#diagnose(job);
    const name = clip(job.name);
    // The long `cause` comes after the rest: a notification that cuts the line, as omp's does, still passes on `log`.
    const fields = {
      job: name,
      id: job.id,
      run: run.id,
      sha: short(run.head_sha),
      log,
      ...why,
    };
    const shown =
      log && this.#options.lines === undefined
        ? fit("job_failed", fields, tail)
        : fields;
    await this.#report.tell(
      `job:${job.id}`,
      "job_failed",
      shown,
      `${name} failed${log ? ` (${log})` : ""}`,
    );
  }

  async #diagnose(job: Job) {
    const most = this.#options.lines ?? LINES;
    const missing: string[] = [];
    const readable = async <T>(
      what: string,
      answer: Promise<T>,
    ): Promise<T | null> => {
      try {
        return await answer;
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        if (error.status === 403)
          missing.push(
            `${what} (needs ${error.permission ?? "a permission this login lacks"})`,
          );
        return null;
      }
    };
    const annotations = await readable(
      "annotations",
      this.#api.get<Annotation[]>(
        `check-runs/${job.id}/annotations?per_page=50`,
      ),
    );
    const text = await readable(
      "log",
      this.#api.text(`actions/jobs/${job.id}/logs`),
    );
    const step = failedSteps(job)[0];
    const { tasks, lines, tail } =
      text === null
        ? { tasks: [], lines: [], tail: false }
        : cause(text, step, most);
    const said = (annotations ?? []).filter(
      (a) =>
        a.annotation_level === "failure" &&
        !a.message.startsWith("Process completed with exit code"),
    );
    // GitHub files a message that belongs to no file under `.github`; the log holds those already.
    const located = said
      .filter((a) => a.path !== ".github")
      .map((a) => `${a.path}:${a.start_line}: ${a.message}`);
    const found =
      located.length === 0 && lines.length > 0
        ? lines
        : [
            ...located,
            ...(lines.length > 0 ? lines : said.map((a) => a.message)),
          ];
    return {
      ...(step ? { step: step.name.split("\n")[0]?.slice(0, 80) } : {}),
      ...(tasks.length > 0 ? { tasks } : {}),
      cause:
        found.length > 0
          ? found.slice(0, most).map((line) => line.slice(0, LONGEST))
          : [this.#api.noLog(job.html_url)],
      ...(missing.length > 0 ? { missing } : {}),
      tail: tail && found === lines,
      log:
        text === null
          ? null
          : await this.#report.save(`${job.id}.log`, plain(text)),
    };
  }
}
