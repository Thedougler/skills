// Forgejo's API is described at /swagger.v1.json on each server. What it leaves out is from the source of 15.0.15, on
// codeberg.org/forgejo/forgejo: services/convert/pull.go (a pull request's head), services/actions/commit_status.go (a
// job's statuses), models/actions/run.go (a run's duration), modules/structs/pull_review.go (a review's states) and
// models/issues/review_list.go (the order of reviews).
/** Forgejo, asked in GitHub's words: GitHub's paths, answered from Forgejo's API in GitHub's shapes. */
import {
  Api,
  type Forge,
  HttpError,
  type LinkedIssue,
  optional,
  TimeUp,
  type World,
} from "./github.ts";

interface NativeRun {
  index_in_repo: number;
  workflow_id: string;
  event: string;
  trigger_event: string;
  status: string;
  need_approval: boolean;
  commit_sha: string;
  /** The branch, or `#<number>` for a pull request. */
  prettyref: string;
  created: string;
  started: string;
  stopped: string;
  updated: string;
  /** In nanoseconds, over every attempt; `started` and `stopped` are the last one's. */
  duration: number;
  html_url: string;
}
/** A job that a runner took. */
interface Task {
  id: number;
  name: string;
  run_number: number;
  status: string;
  created_at: string;
  run_started_at: string;
  updated_at: string;
}
interface NativeStatus {
  id: number;
  context: string;
  status: string;
  description: string;
  target_url: string;
  created_at: string;
}
interface NativePull {
  number: number;
  title: string;
  body: string;
  state: string;
  draft: boolean;
  merged: boolean;
  merged_at: string | null;
  merge_commit_sha: string | null;
  mergeable: boolean;
  updated_at: string;
  changed_files: number;
  head: { sha: string; label: string; repo: { full_name: string } | null };
  base: { ref: string; repo: { default_branch: string } };
}
interface NativeReview {
  state: string;
  dismissed: boolean;
  commit_id: string;
  html_url: string;
  submitted_at: string;
  user: { login: string } | null;
}
interface NativeCommit {
  sha: string;
  commit: { message: string; committer: { date: string } };
  files?: { filename: string; status: string }[];
}
interface NativeBranch {
  commit: { id: string; timestamp: string };
}

const SECOND = 1000;
/** The most entries of a page: MAX_RESPONSE_ITEMS, unless a server sets its own. */
const PAGE = 50;
const ENDED: Record<string, true> = {
  success: true,
  failure: true,
  cancelled: true,
  skipped: true,
};
/** The words for a run or a job that has not ended. `blocked`: by its needs, or by its concurrency group. */
const OPEN: Record<string, string> = {
  running: "in_progress",
  blocked: "pending",
};
/** Forgejo reads the workflows of the first that exists. */
const WORKFLOWS = [".forgejo/workflows", ".github/workflows"] as const;
/** Forgejo also says `mergeable: false` while it works that out, for some seconds after a push to either branch. */
const SETTLED = 120 * SECOND;
const FILE_STATUS: Record<string, string> = {
  changed: "modified",
  deleted: "removed",
};
const REVIEW_STATE: Record<string, string> = {
  REQUEST_CHANGES: "CHANGES_REQUESTED",
  COMMENT: "COMMENTED",
};
/** A list of commits without what takes Forgejo long to work out. */
const PLAIN = "stat=false&files=false&verification=false";
const FULL_SHA = /^[0-9a-f]{40}$/;
/** Forgejo's default CLOSE_KEYWORDS (custom/conf/app.example.ini) before `#1` or `owner/repo#1`. */
const CLOSES =
  /(?<![^\s([])(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+(?:([\w.-]+\/[\w.-]+))?#(\d+)\b/gi;
/** The parts of a description in which a keyword closes nothing: a comment, a code block and a code span. */
const INERT = /<!--[\s\S]*?-->|(`+)[\s\S]*?\1/g;
/** What a job prints, in its runner's log, and the marks around its steps. */
const PRINTED = /^\[[^\]]*\] {1,3}(?:\| ?)?/;
const STEP = /^⭐ Run (?:Main|Pre|Post) /u;
const STEP_FAILED = /^❌ +Failure - /u;
const JOB_ENDED = /^🏁 /u;
/** A job's last lines are on their way to Loki when Forgejo says that it ended. A killed runner never sends them. */
const LOG_LATE = 30 * SECOND;
/** The runner starts before its job, and its clock is not Loki's. A shorter time makes Loki read less. */
const LOG_MARGIN = 60 * SECOND;

/** The issues that a description closes, each once. One without a name before its number is of `repo`. */
export function closing(
  body: string,
  repo: string,
): { repo: string; number: number }[] {
  const issues = new Map<string, { repo: string; number: number }>();
  for (const [, named = repo, number] of body
    .replace(INERT, "")
    .matchAll(CLOSES))
    issues.set(`${named}#${number}`.toLowerCase(), {
      repo: named,
      number: Number(number),
    });
  return [...issues.values()];
}

const zulu = (time: string) =>
  new Date(time).toISOString().replace(/\.\d+Z$/, "Z");
/** Forgejo writes a time that has not come as the start of 1970. */
const since1970 = (time: string) => (Date.parse(time) > 0 ? zulu(time) : null);

/** A runner's log as GitHub writes a job's: only what the job printed, with GitHub's marks around the steps. */
export function jobLog(lines: readonly string[]): string {
  return lines
    .filter((line) => PRINTED.test(line))
    .map((line) => line.replace(PRINTED, "").trimEnd())
    .filter(
      (line) =>
        !/^(?:\[[^\]]*\] )?::(?:debug|add-mask|group|endgroup)::|^[❓⚙]/u.test(
          line,
        ),
    )
    .map((line) => {
      if (STEP.test(line))
        return `##[group]${line.replace(STEP, "Run ")}\n##[endgroup]`;
      if (STEP_FAILED.test(line))
        return "##[error]Process completed with exit code 1.";
      return line.replace(/^::error(?: [^:]*)?::/, "##[error]");
    })
    .join("\n");
}

export class Forgejo extends Api {
  readonly #world: World;
  readonly #loki: string | undefined;
  /** When each job started and was last heard of, by its id. */
  readonly #ran = new Map<string, { from: number; to: number }>();
  readonly #routes: [
    RegExp,
    (
      parts: string[],
      query: URLSearchParams,
      maxAge: number,
      repo: string,
    ) => Promise<unknown>,
  ][];

  constructor(
    repo: string,
    token: string,
    world: World,
    forge: Forge,
    loki?: string,
  ) {
    super(repo, token, world, forge);
    this.#world = world;
    this.#loki = loki?.replace(/\/$/, "");
    this.#routes = [
      [/^$/, (_, __, age, at) => this.#native(at, "", age)],
      [/^pulls$/, (_, q, age, at) => this.#closed(q, age, at)],
      [
        /^pulls\/(\d+)$/,
        async ([n], _, age, at) =>
          this.#pull(await this.#native(at, `pulls/${n}`, age), age, at),
      ],
      [
        /^pulls\/(\d+)\/files$/,
        ([n], _, age, at) => this.#files(n as string, age, at),
      ],
      [
        /^pulls\/(\d+)\/reviews$/,
        ([n], _, age, at) => this.#reviews(n as string, age, at),
      ],
      [
        /^git\/ref\/heads\/(.+)$/,
        async ([name], _, age, at) => ({
          object: {
            sha: (await this.#branch(name as string, age, at)).commit.id,
          },
        }),
      ],
      [
        /^branches\/(.+)$/,
        async ([name], _, age, at) => ({
          commit: {
            sha: (await this.#branch(name as string, age, at)).commit.id,
          },
        }),
      ],
      [/^commits$/, (_, q, age, at) => this.#commits(q, age, at)],
      [
        /^commits\/([^/]+)$/,
        ([sha], _, age, at) => this.#commit(sha as string, age, at),
      ],
      [
        /^commits\/([^/]+)\/pulls$/,
        ([sha], _, age, at) => this.#pullsOf(sha as string, age, at),
      ],
      [
        /^commits\/([^/]+)\/statuses$/,
        ([sha], _, age, at) => this.#statuses(sha as string, age, at),
      ],
      // A job tells its commit through a status, and never writes a check run.
      [/^commits\/[^/]+\/check-runs$/, async () => ({ check_runs: [] })],
      [/^check-runs\/\d+\/annotations$/, async () => []],
      [
        /^compare\/(.+)\.\.\.(.+)$/,
        ([base, head], _, age, at) =>
          this.#compare(base as string, head as string, age, at),
      ],
      [
        /^contents\/(.+)$/,
        ([path], q, age, at) => this.#contents(path as string, q, age, at),
      ],
      [/^actions\/workflows$/, (_, __, age, at) => this.#workflows(age, at)],
      [/^actions\/runs$/, (_, q, age, at) => this.#runs(q, age, at)],
      [
        /^actions\/runs\/(\d+)$/,
        async ([n], _, age, at) =>
          this.#run(await this.#numbered(n as string, age, at)),
      ],
      [
        /^actions\/runs\/(\d+)\/jobs$/,
        ([n], _, age, at) => this.#jobs(n as string, age, at),
      ],
    ];
  }

  override noLog(url: string) {
    return `Forgejo's API has no logs: read this one at ${url}, or set LOKI_URL to a Loki that keeps the runners' logs`;
  }

  override async get<T>(path: string, maxAge = 0): Promise<T> {
    const [route = "", query] = path.split("?", 2);
    const [, repo = this.repo, rest = route] =
      /^\/repos\/([^/]+\/[^/]+)\/?(.*)$/.exec(route) ?? [];
    for (const [pattern, answer] of this.#routes) {
      const found = pattern.exec(rest);
      if (found)
        return (await answer(
          found.slice(1).map(decodeURIComponent),
          new URLSearchParams(query),
          maxAge,
          repo,
        )) as T;
    }
    throw new Error(`Forgejo has no answer to ${path}`);
  }

  override async list<T>(path: string, key?: string, maxAge = 0): Promise<T[]> {
    const body = await this.get<T[] | Record<string, T[]>>(path, maxAge);
    return key === undefined
      ? (body as T[])
      : ((body as Record<string, T[]>)[key] ?? []);
  }

  /** Forgejo's API doesn't name them, so they come from the description. */
  override async linkedIssues(pr: string): Promise<LinkedIssue[]> {
    const { body } = await this.#native<NativePull>(
      this.repo,
      `pulls/${pr}`,
      0,
    );
    return Promise.all(
      closing(body, this.repo).map(async ({ repo, number }) => {
        const issue = await optional(
          this.#native<{ state: string; pull_request: object | null }>(
            repo,
            `issues/${number}`,
            0,
          ),
        );
        return {
          repo,
          number,
          open: issue && issue.state === "open" && !issue.pull_request,
        };
      }),
    );
  }

  /** A job's log, from Loki. */
  override async text(path: string): Promise<string> {
    const task = /^actions\/jobs\/(\d+)\/logs$/.exec(path)?.[1];
    if (!task) throw new Error(`Forgejo has no answer to ${path}`);
    const lines = this.#loki ? await this.#logged(this.#loki, task) : [];
    if (lines.length === 0)
      throw new HttpError(`the log of job ${task}`, 404, "not in Loki", null);
    return jobLog(lines);
  }

  // --- Forgejo's API ---

  #native<T>(repo: string, path: string, maxAge: number): Promise<T> {
    return super.get<T>(`/repos/${repo}${path && `/${path}`}`, maxAge);
  }

  /** The entries of a list, newest first as Forgejo gives them, up to the first that is `past` what is wanted. */
  async #all<T>(
    repo: string,
    path: string,
    maxAge: number,
    past: (item: T) => boolean = () => false,
  ): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1; ; page++) {
      const body = await this.#native<
        T[] | { workflow_runs: T[] | null } | null
      >(
        repo,
        `${path}${path.includes("?") ? "&" : "?"}limit=${PAGE}&page=${page}`,
        maxAge,
      );
      const batch = (Array.isArray(body) ? body : body?.workflow_runs) ?? [];
      const end = batch.findIndex(past);
      items.push(...(end === -1 ? batch : batch.slice(0, end)));
      if (end !== -1 || batch.length < PAGE) return items;
    }
  }

  #branch(name: string, maxAge: number, repo: string) {
    return this.#native<NativeBranch>(
      repo,
      `branches/${encodeURIComponent(name)}`,
      maxAge,
    );
  }

  async #commits(query: URLSearchParams, maxAge: number, repo: string) {
    const about = `sha=${query.get("sha")}&limit=${query.get("per_page")}&${PLAIN}`;
    return (
      await this.#native<NativeCommit[]>(repo, `commits?${about}`, maxAge)
    ).map(commit);
  }

  async #commit(sha: string, maxAge: number, repo: string) {
    return commit(
      await this.#native<NativeCommit>(
        repo,
        `git/commits/${sha}?stat=false&verification=false`,
        maxAge,
      ),
    );
  }

  async #statuses(sha: string, maxAge: number, repo: string) {
    const all = await this.#all<NativeStatus>(
      repo,
      `commits/${sha}/statuses`,
      maxAge,
    );
    return all.map(({ status, created_at, ...about }) => ({
      ...about,
      state: status,
      created_at: zulu(created_at),
    }));
  }

  async #compare(base: string, head: string, maxAge: number, repo: string) {
    // What lies between two commits never changes.
    const age =
      FULL_SHA.test(base) && FULL_SHA.test(head)
        ? Number.POSITIVE_INFINITY
        : maxAge;
    // `compare` counts the lines of every commit first, which takes seconds. `head` goes first: a commit that the
    // repository doesn't have is a 404 there, and an error of the server in `not`.
    const lacked = (by: string, of: string) =>
      `commits?sha=${of}&not=${by}&${PLAIN}`;
    const ahead = await this.#all<NativeCommit>(repo, lacked(base, head), age);
    const behind = (
      await this.#native<NativeCommit[]>(
        repo,
        `${lacked(head, base)}&limit=1`,
        age,
      )
    ).length;
    const status =
      ahead.length > 0
        ? behind
          ? "diverged"
          : "ahead"
        : behind
          ? "behind"
          : "identical";
    return { status, commits: ahead.map(commit).reverse() };
  }

  async #contents(
    path: string,
    query: URLSearchParams,
    maxAge: number,
    repo: string,
  ) {
    const ref = query.size > 0 ? `?${query}` : "";
    const [own, other] = WORKFLOWS;
    if (path.startsWith(`${other}/`)) {
      const found = await optional(
        this.#native(
          repo,
          `contents/${path.replace(other, own)}${ref}`,
          maxAge,
        ),
        [404],
      );
      if (found) return found;
    }
    return this.#native(repo, `contents/${path}${ref}`, maxAge);
  }

  async #workflows(maxAge: number, repo: string) {
    for (const folder of WORKFLOWS) {
      const files = await optional(
        this.#native<{ name: string }[]>(repo, `contents/${folder}`, maxAge),
        [404],
      );
      if (files)
        return {
          total_count: files.filter(({ name }) => /\.ya?ml$/.test(name)).length,
        };
    }
    return { total_count: 0 };
  }

  // --- Pull requests ---

  async #pull(pull: NativePull, maxAge: number, repo: string) {
    const {
      number,
      title,
      body,
      state,
      draft,
      merged,
      merge_commit_sha,
      changed_files,
      base,
    } = pull;
    let { sha } = pull.head;
    if (state !== "open") {
      // Forgejo gives the tip of the branch, which can have moved on since: this ref is the pull request's own.
      const ref = `refs/pull/${number}/head`;
      const refs = await this.#native<
        { ref: string; object: { sha: string } }[]
      >(repo, `git/${ref}`, maxAge);
      sha = refs.find((found) => found.ref === ref)?.object.sha ?? sha;
    }
    const mergeable = await this.#mergeable(pull, maxAge, repo);
    return {
      number,
      title,
      body,
      state,
      draft,
      merged,
      merged_at: pull.merged_at && zulu(pull.merged_at),
      merge_commit_sha,
      mergeable,
      mergeable_state:
        mergeable === null ? "unknown" : mergeable ? "clean" : "dirty",
      auto_merge: null,
      changed_files,
      head: { sha, ref: pull.head.label, repo: pull.head.repo },
      base,
    };
  }

  /** Null while Forgejo works it out, and for a draft, of which it says nothing. */
  async #mergeable(
    { state, draft, mergeable, updated_at, base }: NativePull,
    maxAge: number,
    repo: string,
  ) {
    if (state !== "open" || draft) return null;
    if (mergeable) return true;
    const tip = await this.#branch(base.ref, maxAge, repo);
    const moved = Math.max(
      Date.parse(updated_at),
      Date.parse(tip.commit.timestamp),
    );
    return this.#world.now() - moved > SETTLED ? false : null;
  }

  /** The newest closed pull requests, one page. */
  async #closed(query: URLSearchParams, maxAge: number, repo: string) {
    const closed = await this.#native<NativePull[]>(
      repo,
      `pulls?state=${query.get("state")}&sort=recentupdate&limit=${PAGE}`,
      maxAge,
    );
    return closed.map(({ number, title, body, merged, merge_commit_sha }) => ({
      number,
      title,
      body,
      merged,
      merge_commit_sha,
    }));
  }

  /** The pull request that a commit merged, and those whose head it is or was, which their runs name. */
  async #pullsOf(sha: string, maxAge: number, repo: string) {
    const merged = await optional(
      this.#native<NativePull>(repo, `commits/${sha}/pull`, maxAge),
      [404],
    );
    const runs = await this.#all<NativeRun>(
      repo,
      `actions/runs?head_sha=${sha}`,
      maxAge,
    );
    const open = await this.#all<NativePull>(repo, "pulls?state=open", maxAge);
    const numbers = [
      ...(merged ? [merged.number] : []),
      ...runs.flatMap((run) =>
        /^#\d+$/.test(run.prettyref) ? [Number(run.prettyref.slice(1))] : [],
      ),
      ...open
        .filter((pull) => pull.head.sha === sha)
        .map((pull) => pull.number),
    ];
    return Promise.all(
      [...new Set(numbers)].map((number) =>
        this.get(`/repos/${repo}/pulls/${number}`, maxAge),
      ),
    );
  }

  async #files(number: string, maxAge: number, repo: string) {
    const files = await this.#all<{ status: string }>(
      repo,
      `pulls/${number}/files`,
      maxAge,
    );
    return files.map((file) => ({
      ...file,
      status: FILE_STATUS[file.status] ?? file.status,
    }));
  }

  /** Oldest first, as on GitHub. */
  async #reviews(number: string, maxAge: number, repo: string) {
    const reviews = await this.#all<NativeReview>(
      repo,
      `pulls/${number}/reviews`,
      maxAge,
    );
    return reviews.map(({ state, dismissed, ...about }) => ({
      ...about,
      state: dismissed ? "DISMISSED" : (REVIEW_STATE[state] ?? state),
    }));
  }

  // --- Runs and their jobs ---

  /** A run's id is its number in the repository, which is the one in its URL. */
  #run(run: NativeRun) {
    const over = run.status in ENDED;
    const until = over ? Date.parse(run.stopped) : this.#world.now();
    // Forgejo keeps no number of attempts, but only one that ran before makes the duration longer than the last.
    const again =
      Date.parse(run.started) > 0 &&
      run.duration / 1e6 > until - Date.parse(run.started) + 5 * SECOND;
    return {
      id: run.index_in_repo,
      name: run.workflow_id.replace(/\.ya?ml$/, ""),
      path: `${WORKFLOWS[0]}/${run.workflow_id}`,
      workflow_id: run.workflow_id,
      event: run.trigger_event || run.event,
      status: over
        ? "completed"
        : run.need_approval
          ? "waiting"
          : (OPEN[run.status] ?? "queued"),
      conclusion: over ? run.status : null,
      head_sha: run.commit_sha,
      head_branch: run.prettyref,
      run_attempt: again ? 2 : 1,
      created_at: zulu(run.created),
      updated_at: zulu(run.updated),
      html_url: run.html_url,
    };
  }

  /** A run by its number in the repository or, when none has it, by the ID that `fgj run list` prints. */
  async #numbered(
    number: string,
    maxAge: number,
    repo: string,
  ): Promise<NativeRun> {
    const [run] = await this.#all<NativeRun>(
      repo,
      `actions/runs?run_number=${number}`,
      maxAge,
    );
    return (
      run ?? this.#native<NativeRun>(repo, `actions/runs/${number}`, maxAge)
    );
  }

  async #runs(query: URLSearchParams, maxAge: number, repo: string) {
    const event = query.get("event");
    // The event of a workflow that follows another, which Forgejo doesn't have.
    if (event === "workflow_run") return { workflow_runs: [] };
    const [sha, branch] = [query.get("head_sha"), query.get("branch")];
    const from = Date.parse(query.get("created")?.replace(">=", "") ?? "");
    const about = sha
      ? `head_sha=${sha}`
      : `ref=${encodeURIComponent(`refs/heads/${branch}`)}&event=${event}`;
    const found = await this.#all<NativeRun>(
      repo,
      `actions/runs?${about}`,
      maxAge,
      (run) => Date.parse(run.created) < from,
    );
    return {
      workflow_runs: found
        .map((run) => this.#run(run))
        .filter((run) => !event || run.event === event),
    };
  }

  /** Forgejo lists the jobs that a runner took. The others are known by the status that they set on the commit. */
  async #jobs(number: string, maxAge: number, repo: string) {
    const run = await this.#numbered(number, Number.POSITIVE_INFINITY, repo);
    const created = Date.parse(run.created);
    const tasks = await this.#all<Task>(
      repo,
      "actions/tasks",
      maxAge,
      (task) => Date.parse(task.created_at) < created,
    );
    const taken = new Map<string, Task>();
    for (const task of tasks)
      if (task.run_number === Number(number) && !taken.has(task.name))
        taken.set(task.name, task);
    const waiting: object[] = [];
    const pages = new Map<string, string>();
    const told = new Set<string>();
    const statuses = await this.#all<NativeStatus>(
      repo,
      `commits/${run.commit_sha}/statuses`,
      maxAge,
    );
    for (const {
      context,
      description,
      target_url,
      created_at,
    } of statuses.sort((a, b) => b.id - a.id)) {
      // `<workflow> / <job> (<event>)`, with the page of the run.
      const name = /^.*? \/ (.+) \(\w+\)$/.exec(context)?.[1];
      if (!name || !target_url.includes(`/actions/runs/${number}/`)) continue;
      // Of a job that waits, Forgejo gives the page of another one.
      if (description !== "Waiting to run" && !pages.has(name))
        pages.set(name, new URL(target_url, run.html_url).href);
      if (told.has(name)) continue;
      told.add(name);
      const at = zulu(created_at);
      const task = taken.get(name);
      const about = {
        id: `${number}/${name}`,
        name,
        created_at: at,
        started_at: null,
        completed_at: null,
        html_url: run.html_url,
      };
      if (
        description === "Waiting to run" &&
        (!task || Date.parse(task.updated_at) < Date.parse(created_at))
      ) {
        taken.delete(name);
        waiting.push({ ...about, status: "queued", conclusion: null });
      } else if (!task && /^Has been (?:skipped|cancelled)$/.test(description))
        waiting.push({
          ...about,
          status: "completed",
          conclusion: description.replace("Has been ", ""),
          completed_at: at,
        });
    }
    const jobs = [...taken.values()].map((task) => {
      const over = task.status in ENDED;
      this.#ran.set(String(task.id), {
        from: Date.parse(task.created_at),
        to: Date.parse(task.updated_at),
      });
      return {
        id: task.id,
        name: task.name,
        status: over ? "completed" : "in_progress",
        conclusion: over ? task.status : null,
        created_at: zulu(task.created_at),
        started_at: since1970(task.run_started_at),
        completed_at: over ? zulu(task.updated_at) : null,
        html_url: pages.get(task.name) ?? run.html_url,
      };
    });
    return { jobs: [...jobs.reverse(), ...waiting] };
  }

  /** What the runner of a job printed. Loki gets no credential. */
  async #logged(loki: string, task: string): Promise<string[]> {
    const { from, to } = this.#ran.get(task) ?? {
      from: this.#world.now(),
      to: this.#world.now(),
    };
    // Context7: /grafana/loki, "HTTP API query_range, LogQL line filter"
    const ask = async (query: string) => {
      const start = String(Math.floor((from - LOG_MARGIN) / SECOND));
      const end = String(Math.ceil((to + LOG_LATE + LOG_MARGIN) / SECOND));
      const about = new URLSearchParams({
        query,
        limit: "5000",
        start,
        end,
        direction: "backward",
      });
      const answer = await this.#world.fetch(
        `${loki}/loki/api/v1/query_range?${about}`,
      );
      if (!answer.ok)
        throw new Error(
          `${answer.status} ${(await answer.text()).slice(0, 200)}`,
        );
      const { data } = (await answer.json()) as {
        data: {
          result: {
            stream: Record<string, string>;
            values: [string, string][];
          }[];
        };
      };
      return data.result;
    };
    const runner = '{k8s_container_name="runner"}';
    const late = this.#world.now() + LOG_LATE;
    try {
      for (;;) {
        const [first] = await ask(
          `${runner} |= "task ${task} repo is ${this.repo} "`,
        );
        const found = first
          ? await ask(`${runner} | k8s_pod_name="${first.stream.k8s_pod_name}"`)
          : [];
        const values = found
          .flatMap(({ values }) => values)
          .sort(([a], [b]) => (BigInt(a) < BigInt(b) ? -1 : 1));
        const lines = values.map(([, line]) => line);
        if (
          lines.some((line) => JOB_ENDED.test(line.replace(PRINTED, ""))) ||
          this.#world.now() >= late
        )
          return lines;
        await this.pause(2 * SECOND);
      }
    } catch (error) {
      if (error instanceof TimeUp) throw error;
      this.#world.note(
        `ci-events: Loki gives no log: ${error instanceof Error ? error.message : error}`,
      );
      return [];
    }
  }
}

/** A commit as GitHub shows it, with its time in UTC. */
function commit({ sha, commit: { message, committer }, files }: NativeCommit) {
  return {
    sha,
    commit: { message, committer: { date: zulu(committer.date) } },
    files: files ?? [],
  };
}
