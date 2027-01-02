/** What the report reads, and how each server is asked: Forgejo, and Loki, Prometheus and VictoriaMetrics through Grafana. */
import { createHash, randomUUID } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DAY, HOUR, MINUTE } from "./stats.ts";

/** What the command needs from outside, so that a test can stand in for it. */
export interface World {
  env: Record<string, string | undefined>;
  home: string;
  /** The folder for what never changes once it is read. */
  cache: string;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** A command's stdout. */
  exec?: (command: string, args: string[]) => Promise<string>;
  now: () => number;
  print: (text: string) => void;
  note: (text: string) => void;
}

/** A source gives no answer: what it said, and the fix. */
export class Unavailable extends Error {}

/** For a server that hangs: Forgejo's and Loki's slowest answers took 7 and 17 seconds (measured 2026-12-31). */
const HANGS = 90_000;
/** Forgejo also serves CI, and takes as long for four pages side by side as one after the other. */
const AT_ONCE = 4;

const FOLDER = ".config/homelab";

/** The variables, and what the files of this user's logins add. */
export async function settings({
  env,
  home,
  exec,
}: World): Promise<Record<string, string | undefined>> {
  const kept: Record<string, string> = {};
  for (const name of ["forgejo.env", "grafana.env"]) {
    let text = "";
    try {
      text = readFileSync(join(home, FOLDER, name), "utf8");
    } catch {} // The variables can hold it all.
    for (const [, key, , value] of text.matchAll(
      /^(?:export )?(\w+)=(["']?)(.*)\2$/gm,
    ))
      kept[key as string] = value as string;
  }
  const all = {
    ...kept,
    ...Object.fromEntries(Object.entries(env).filter(([, value]) => value)),
  };
  if (!all.FORGEJO_URL && all.FORGEJO_TOKEN && exec) {
    const origin = await exec("git", [
      "config",
      "--get",
      "remote.origin.url",
    ]).catch(() => "");
    const host = /^(?:\w+:\/\/)?(?:[^@/]*@)?([^/:]+)/.exec(origin.trim())?.[1];
    if (host && !/(^|\.)github\.com$/.test(host))
      all.FORGEJO_URL = `https://${host}`;
  }
  return all;
}

/** One server, asked a few things at a time. */
class Server {
  readonly name: string;
  readonly #root: string;
  readonly #login: string;
  readonly #fix: string;
  readonly #world: World;
  readonly #answers = new Map<string, Promise<string | null>>();
  readonly #waiting: (() => void)[] = [];
  #free = AT_ONCE;

  constructor(
    name: string,
    root: string,
    login: string,
    fix: string,
    world: World,
  ) {
    [this.name, this.#root, this.#login, this.#fix, this.#world] = [
      name,
      root.replace(/\/$/, ""),
      login,
      fix,
      world,
    ];
  }

  /** Null when there is no such thing. The projects of one call ask some things together, and get one answer. */
  text(
    path: string,
    query: Record<string, string | number> = {},
  ): Promise<string | null> {
    const about = new URLSearchParams(
      Object.entries(query).map(([key, value]) => [key, String(value)]),
    );
    const url = `${this.#root}${path}${about.size > 0 ? `?${about}` : ""}`;
    const known = this.#answers.get(url) ?? this.#ask(path, url);
    this.#answers.set(url, known);
    return known;
  }

  async #ask(path: string, url: string): Promise<string | null> {
    if (this.#free > 0) this.#free--;
    else await new Promise<void>((go) => this.#waiting.push(go));
    try {
      const answer = await this.#world.fetch(url, {
        headers: { authorization: this.#login },
        signal: AbortSignal.timeout(HANGS),
      });
      const body = await answer.text();
      if (answer.ok) return body;
      if (answer.status === 404) return null;
      throw new Unavailable(
        `${path} answered ${answer.status} ${body.slice(0, 200).replace(/\s+/g, " ")}: ${this.#fix}`,
      );
    } catch (error) {
      if (error instanceof Unavailable) throw error;
      const why =
        error instanceof Error
          ? ((error.cause as Error | undefined)?.message ?? error.message)
          : String(error);
      throw new Unavailable(
        `${this.#root} did not answer (${why}): reach it from its network, or ${this.#fix}`,
      );
    } finally {
      const next = this.#waiting.shift();
      if (next) next();
      else this.#free++;
    }
  }
}

/** Files that hold what never changes. Without the folder, everything is read again. */
class Kept {
  readonly #folder: string;
  /** Loki keeps 30 days, so an older file is of no use. */
  static readonly days = 30;

  constructor(folder: string, now: number) {
    this.#folder = folder;
    try {
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      for (const name of readdirSync(folder))
        if (now - statSync(join(folder, name)).mtimeMs > Kept.days * DAY * 1000)
          rmSync(join(folder, name), { force: true });
    } catch {}
  }

  #path(key: string): string {
    return join(this.#folder, createHash("sha256").update(key).digest("hex"));
  }
  read<T>(key: string): T | null {
    try {
      return JSON.parse(readFileSync(this.#path(key), "utf8")) as T;
    } catch {
      return null;
    }
  }
  /** Whole or not at all, so that calls side by side need no lock. */
  write(key: string, value: unknown) {
    try {
      const draft = `${this.#path(key)}.${randomUUID()}`;
      writeFileSync(draft, JSON.stringify(value), { mode: 0o600 });
      renameSync(draft, this.#path(key));
    } catch {}
  }
  async get<T>(key: string, find: () => Promise<T>): Promise<T> {
    const known = this.read<{ value: T }>(key);
    if (known) return known.value;
    const value = await find();
    this.write(key, { value });
    return value;
  }
}

// --- Forgejo ---

export interface NativeRepo {
  full_name: string;
  html_url: string;
  default_branch: string;
  created_at: string;
  archived: boolean;
}
export interface NativeRun {
  index_in_repo: number;
  workflow_id: string;
  trigger_event: string;
  prettyref: string;
  commit_sha: string;
  status: string;
  created: string;
  started: string;
  stopped: string;
  html_url: string;
}
/** A job that a runner took. */
export interface NativeTask {
  id: number;
  name: string;
  run_number: number;
  workflow_id: string;
  status: string;
  created_at: string;
  updated_at: string;
}
export interface NativePull {
  number: number;
  title: string;
  html_url: string;
  created_at: string;
  pull_request: { merged_at: string | null };
}
export interface NativeCommit {
  sha: string;
  commit: { message: string; committer: { date: string } };
}

const RUN = [
  "index_in_repo",
  "workflow_id",
  "trigger_event",
  "prettyref",
  "commit_sha",
  "status",
  "created",
  "started",
  "stopped",
  "html_url",
] as const;
const TASK = [
  "id",
  "name",
  "run_number",
  "workflow_id",
  "status",
  "created_at",
  "updated_at",
] as const;
const PULL = [
  "number",
  "title",
  "html_url",
  "created_at",
  "pull_request",
] as const;
/** The fields that are read: a run brings its whole repository along. */
const pick = <T, K extends keyof T>(item: T, fields: readonly K[]) =>
  Object.fromEntries(
    fields.map((field) => [field, item[field]]),
  ) as unknown as T;
export const ENDED = /^(?:success|failure|cancelled|skipped)$/;

const PAGE = 50;
/** Pages asked for together: enough to be quick, and little is read for nothing after the last one. */
const PAGES = 4;

export class Forgejo {
  readonly #server: Server;
  readonly #kept: Kept;
  readonly #url: string;
  readonly #now: () => number;

  constructor(url: string, token: string, world: World, kept: Kept) {
    [this.#url, this.#now] = [url, world.now];
    const fix = `set FORGEJO_URL and FORGEJO_TOKEN (scopes read:repository, read:issue), or put them in ~/${FOLDER}/forgejo.env`;
    this.#server = new Server(
      "Forgejo",
      `${url.replace(/\/$/, "")}/api/v1`,
      `token ${token}`,
      fix,
      world,
    );
    this.#kept = kept;
  }

  /** The entries of a list, newest first as Forgejo gives them, up to a page that ends `past` what is wanted. */
  async #list<T>(
    path: string,
    query: Record<string, string>,
    // biome-ignore lint/suspicious/noExplicitAny: each caller names the field of the answer that has its list
    items: (body: any) => T[] | null,
    past: (item: T) => boolean = () => false,
  ): Promise<T[]> {
    const all: T[] = [];
    for (let first = 1; ; first += PAGES) {
      const numbers =
        first === 1
          ? [1]
          : Array.from({ length: PAGES }, (_, i) => first - PAGES + 1 + i);
      const pages = await Promise.all(
        // Without `page`, Forgejo ignores the limit of runs and jobs and sends them all.
        numbers.map(
          async (page) =>
            items(
              JSON.parse(
                (await this.#server.text(path, {
                  ...query,
                  limit: PAGE,
                  page,
                })) ?? "null",
              ),
            ) ?? [],
        ),
      );
      for (const page of pages) all.push(...page);
      if (pages.some((page) => page.length < PAGE || past(page.at(-1) as T)))
        return all;
    }
  }

  repos(): Promise<NativeRepo[]> {
    return this.#list<NativeRepo>("/repos/search", {}, (body) => body.data);
  }
  /**
   * The runs and jobs that were created since `from`. What has ended stays as it is, so only what is new is asked for:
   * a page takes Forgejo up to 2.5 seconds. A list is kept up to its oldest entry that has not ended.
   */
  async history(
    repo: string,
    from: number,
  ): Promise<{ runs: NativeRun[]; tasks: NativeTask[] }> {
    const [runs, tasks] = await Promise.all([
      this.#grown<NativeRun>(
        repo,
        "runs",
        from,
        RUN,
        (run) => run.index_in_repo,
        (run) => run.created,
      ),
      this.#grown<NativeTask>(
        repo,
        "tasks",
        from,
        TASK,
        (task) => task.id,
        (task) => task.created_at,
      ),
    ]);
    // Only a rerun changes a run that had ended, and it adds a job.
    const again = [
      ...new Set(tasks.fresh.map((task) => task.run_number)),
    ].filter((number) => runs.known.has(number));
    const changed = await Promise.all(
      again.map((number) =>
        this.#list<NativeRun>(
          `/repos/${repo}/actions/runs`,
          { run_number: String(number) },
          (body) => body?.workflow_runs,
        ),
      ),
    );
    const now = new Map(
      changed.flat().map((run) => [run.index_in_repo, pick(run, RUN)]),
    );
    return {
      runs: runs.all.map((run) => now.get(run.index_in_repo) ?? run),
      tasks: tasks.all,
    };
  }

  async #grown<T extends { status: string }>(
    repo: string,
    list: "runs" | "tasks",
    from: number,
    fields: readonly (keyof T)[],
    id: (item: T) => number,
    created: (item: T) => string,
  ) {
    const key = `${list} 1 ${this.#url} ${repo}`;
    const at = (item: T) => Date.parse(created(item)) / 1000;
    const kept = this.#kept.read<{ from: number; items: T[] }>(key);
    const old = kept && kept.from <= from ? kept : { from, items: [] };
    const top = old.items[0] ? id(old.items[0]) : 0;
    const read = await this.#list<T>(
      `/repos/${repo}/actions/${list}`,
      {},
      (body) => body?.workflow_runs,
      (item) => id(item) <= top || at(item) < old.from,
    );
    // An entry moves to the next page when a new one comes in between.
    const fresh = [
      ...new Map(
        read
          .filter((item) => id(item) > top && at(item) >= old.from)
          .map((item) => [id(item), pick(item, fields)]),
      ).values(),
    ];
    const all = [...fresh, ...old.items].sort((a, b) => id(b) - id(a));
    const now = this.#now() / 1000;
    // What has not ended after a day never will.
    const open = all.findLastIndex(
      (item) => !ENDED.test(item.status) && now - at(item) < DAY,
    );
    const since = Math.max(old.from, now - Kept.days * DAY);
    if (fresh.length > 0 || !kept)
      this.#kept.write(key, {
        from: since,
        items: all.slice(open + 1).filter((item) => at(item) >= since),
      });
    return { all, fresh, known: new Set(old.items.map(id)) };
  }

  /**
   * The pull requests that closed since `from`. The list of `pulls` takes six times as long, because Forgejo works out each
   * merge base. Closing one updates it, so what is kept only misses the later updates.
   */
  async pulls(repo: string, from: number): Promise<NativePull[]> {
    const key = `pulls 1 ${this.#url} ${repo}`;
    const now = this.#now() / 1000;
    const kept = this.#kept.read<{
      from: number;
      read: number;
      items: NativePull[];
    }>(key);
    const old =
      kept && kept.from <= from ? kept : { from, read: from, items: [] };
    const since = new Date((old.read - MINUTE) * 1000).toISOString();
    const read = await this.#list<NativePull>(
      `/repos/${repo}/issues`,
      { type: "pulls", state: "closed", since },
      (body) => body,
    );
    const all = new Map(
      [...old.items, ...read.map((pull) => pick(pull, PULL))].map((pull) => [
        pull.number,
        pull,
      ]),
    );
    this.#kept.write(key, {
      from: old.from,
      read: now,
      items: [...all.values()],
    });
    return [...all.values()].sort((a, b) => b.number - a.number);
  }
  /** Every job of a repository that this report is not about. */
  async tasks(repo: string, from: number): Promise<NativeTask[]> {
    return (
      await this.#grown<NativeTask>(
        repo,
        "tasks",
        from,
        TASK,
        (task) => task.id,
        (task) => task.created_at,
      )
    ).all;
  }
  commits(repo: string, branch: string, from: number): Promise<NativeCommit[]> {
    const about = {
      sha: branch,
      stat: "false",
      files: "false",
      verification: "false",
    };
    return this.#list<NativeCommit>(
      `/repos/${repo}/commits`,
      about,
      (body) => body,
      (commit) => Date.parse(commit.commit.committer.date) < from * 1000,
    );
  }
  async file(repo: string, path: string): Promise<string | null> {
    const body = await this.#server.text(`/repos/${repo}/contents/${path}`);
    return (
      body && Buffer.from(JSON.parse(body).content ?? "", "base64").toString()
    );
  }
  /** A name for a commit's files: two commits with the same one hold the same files. Forgejo gives the commit's own SHA as its tree's. */
  tree(repo: string, sha: string): Promise<string | null> {
    return this.#kept.get(`tree ${this.#url} ${repo} ${sha}`, async () => {
      const body = await this.#server.text(`/repos/${repo}/git/trees/${sha}`);
      if (!body) return null;
      const entries = (
        JSON.parse(body).tree as { path: string; sha: string }[]
      ).map((entry) => `${entry.path} ${entry.sha}`);
      return createHash("sha1").update(entries.join("\n")).digest("hex");
    });
  }
}

// --- Loki ---

/** A line that counts: a runner took a job, the job ended, a mise task ended, or a test runner names a slow test. */
export type LogLine = { at: number; pod: string } & (
  | { is: "job"; job: number; repo: string; host: string; namespace: string }
  | { is: "end" }
  | { is: "task"; task: string; seconds: number }
  | { is: "test"; test: string; seconds: number }
);

const WINDOW = 6 * HOUR;
/** Loki's own limit for one answer. */
const LINES = 5000;
/** The last lines are on their way for a while. */
const LATE = HOUR;
/** Only these, of the gigabytes a day that runners log. A colour can stand between a task's name and the words. */
export const RUNNERS =
  '{service_name="forgejo-runner", k8s_container_name="runner"}';
const WANTED =
  "|~ `task [0-9]+ repo is |🏁 +Job | Finished in [0-9]|[0-9.]+s (call|setup|teardown) ` | keep k8s_pod_name, k8s_namespace_name, host_name";
// biome-ignore lint/suspicious/noControlCharactersInRegex: the colours that a job prints
const COLOUR = /\u001b\[[\d;]*m/g;
const UNITS: Record<string, number> = {
  ms: 0.001,
  // biome-ignore lint/style/useNamingConvention: mise prints this unit
  µs: 0.000001,
  us: 0.000001,
  ns: 0.000000001,
  s: 1,
  m: MINUTE,
  h: HOUR,
};

export function parseLine(
  at: number,
  pod: string,
  host: string,
  namespace: string,
  raw: string,
): LogLine | null {
  const line = raw.replace(COLOUR, "");
  const job = /\btask (\d+) repo is ([^\s"]+)/.exec(line);
  if (job)
    return {
      is: "job",
      at,
      pod,
      host,
      namespace,
      job: Number(job[1]),
      repo: job[2] as string,
    };
  if (/🏁 +Job \w/u.test(line)) return { is: "end", at, pod };
  const task =
    /\[([^[\]\s]+)\] Finished in ((?:[\d.]+(?:ms|µs|us|ns|s|m|h) ?)+)/.exec(
      line,
    );
  if (task) {
    const parts = [
      ...(task[2] as string).matchAll(/([\d.]+)(ms|µs|us|ns|s|m|h)/g),
    ];
    return {
      is: "task",
      at,
      pod,
      task: task[1] as string,
      seconds: parts.reduce(
        (all, [, n, unit]) =>
          all + Number(n) * (UNITS[unit as string] as number),
        0,
      ),
    };
  }
  const test = /(?:^|\s)([\d.]+)s (call|setup|teardown)\s+(\S+::.+?)\s*$/.exec(
    line,
  );
  return (
    test && {
      is: "test",
      at,
      pod,
      test: `${test[3]}${test[2] === "call" ? "" : ` (${test[2]})`}`,
      seconds: Number(test[1]),
    }
  );
}

interface Streams {
  data: {
    result: { stream: Record<string, string>; values: [string, string][] }[];
  };
}

export class Loki {
  readonly #server: Server;
  readonly #kept: Kept;
  readonly #world: World;
  readonly #read = new Map<string, Promise<LogLine[]>>();

  constructor(server: Server, world: World, kept: Kept) {
    [this.#server, this.#world, this.#kept] = [server, world, kept];
  }

  /** The lines of every repository, because a pod's name doesn't tell whose job it ran. Repositories share the answers. */
  async lines(from: number, until: number): Promise<LogLine[]> {
    const windows: Promise<LogLine[]>[] = [];
    for (
      let at = Math.floor(from / WINDOW) * WINDOW;
      at < until;
      at += WINDOW
    ) {
      const end = Math.min(at + WINDOW, until);
      const key = `${at} ${end}`;
      let lines = this.#read.get(key);
      if (!lines) {
        const over = this.#world.now() / 1000 - end > LATE;
        lines = over
          ? this.#kept.get(`logs 1 ${WANTED} ${key}`, () =>
              this.#window(at, end),
            )
          : this.#window(at, end);
        this.#read.set(key, lines);
      }
      windows.push(lines);
    }
    return (await Promise.all(windows)).flat();
  }

  // Context7: /grafana/loki, "HTTP API query_range, keep labels, max_entries_limit"
  async #window(from: number, until: number): Promise<LogLine[]> {
    const query = {
      query: `${RUNNERS} ${WANTED}`,
      start: from,
      end: until,
      limit: LINES,
      direction: "forward",
    };
    const { data } = JSON.parse(
      (await this.#server.text("/loki/loki/api/v1/query_range", query)) ??
        '{"data":{"result":[]}}',
    ) as Streams;
    const found = data.result.flatMap(({ stream, values }) =>
      values.map(([at, line]) => ({ at: Number(at) / 1e9, stream, line })),
    );
    if (found.length >= LINES && until - from > MINUTE) {
      const middle = Math.floor((from + until) / 2);
      return (
        await Promise.all([
          this.#window(from, middle),
          this.#window(middle, until),
        ])
      ).flat();
    }
    return found
      .sort((a, b) => a.at - b.at || (a.line < b.line ? -1 : 1))
      .flatMap(
        ({ at, stream, line }) =>
          parseLine(
            at,
            stream.k8s_pod_name ?? "",
            stream.host_name ?? "",
            stream.k8s_namespace_name ?? "",
            line,
          ) ?? [],
      );
  }
}

// --- Prometheus and VictoriaMetrics ---

interface Series {
  metric: Record<string, string>;
  value: [number, string];
  values: [number, string][];
}

export class Metrics {
  readonly #server: Server;
  readonly #source: string;

  constructor(server: Server, source: string) {
    [this.#server, this.#source] = [server, source];
  }

  async #ask(
    path: string,
    query: Record<string, string | number>,
  ): Promise<Series[]> {
    const body = await this.#server.text(
      `/${this.#source}/api/v1/${path}`,
      query,
    );
    if (body === null)
      throw new Unavailable(
        `Grafana has no data source ${this.#source}: add it, or give the login that sees it`,
      );
    return JSON.parse(body).data.result;
  }
  query(query: string, time: number): Promise<Series[]> {
    return this.#ask("query", { query, time });
  }
  range(
    query: string,
    start: number,
    end: number,
    step: number,
  ): Promise<Series[]> {
    return this.#ask("query_range", { query, start, end, step });
  }
  /** Each value of the query's first result by one label. */
  async by(
    label: string,
    query: string,
    time: number,
  ): Promise<Map<string, number>> {
    return new Map(
      (await this.query(query, time)).map(({ metric, value }) => [
        metric[label] ?? "",
        Number(value[1]),
      ]),
    );
  }
  /** VictoriaMetrics' raw samples. Context7: /victoriametrics/victoriametrics, "api/v1/export" */
  async export(
    match: string,
    start: number,
    end: number,
  ): Promise<
    { metric: Record<string, string>; values: number[]; timestamps: number[] }[]
  > {
    const body =
      (await this.#server.text(`/${this.#source}/api/v1/export`, {
        "match[]": match,
        start,
        end,
      })) ?? "";
    return body
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }
}

// --- Kubernetes ---

interface Requests {
  resources?: { requests?: { cpu?: string | number } };
}
interface ScaledJobs {
  items: {
    metadata: { name: string };
    spec: {
      jobTargetRef: {
        template: { spec: Requests & { containers: Requests[] } };
      };
    };
  }[];
}

const cores = (cpu: string | number) =>
  String(cpu).endsWith("m")
    ? Number.parseFloat(String(cpu)) / 1000
    : Number(cpu);

/**
 * The cores that a pod of each kind of runner asks for now, by the name of its ScaledJob. A request of the whole pod is what
 * the scheduler goes by, and kube-state-metrics only exports those of containers.
 * https://kubernetes.io/docs/tasks/configure-pod-container/assign-pod-level-resources/
 */
async function runnerRequests({ exec }: World): Promise<Map<string, number>> {
  let text: string;
  try {
    if (!exec) throw new Error("no kubectl");
    text = await exec("kubectl", [
      "get",
      "scaledjobs.keda.sh",
      "--all-namespaces",
      "--output=json",
      "--request-timeout=20s",
    ]);
  } catch (error) {
    const why = (error instanceof Error ? error.message : String(error))
      .trim()
      .split("\n")
      .at(-1);
    throw new Unavailable(
      `${why}: give kubectl a context that may list scaledjobs.keda.sh`,
    );
  }
  const { items } = JSON.parse(text) as ScaledJobs;
  return new Map(
    items.map(({ metadata, spec }) => {
      const pod = spec.jobTargetRef.template.spec;
      const asked = pod.resources?.requests?.cpu;
      return [
        metadata.name,
        asked === undefined
          ? pod.containers.reduce(
              (all, { resources }) =>
                all + cores(resources?.requests?.cpu ?? 0),
              0,
            )
          : cores(asked),
      ];
    }),
  );
}

export interface Sources {
  /** One answer for all projects of a call. */
  requests: () => Promise<Map<string, number>>;
  forgejo: Forgejo;
  loki: Loki;
  prometheus: Metrics;
  rollups: Metrics;
  grafanaUrl: string;
}

export async function connect(world: World): Promise<Sources> {
  const {
    FORGEJO_URL,
    FORGEJO_TOKEN,
    GRAFANA_URL,
    GRAFANA_ADMIN_USER,
    GRAFANA_ADMIN_PASSWORD,
    GRAFANA_SERVICE_ACCOUNT_TOKEN,
  } = await settings(world);
  if (!FORGEJO_URL || !FORGEJO_TOKEN)
    throw new Unavailable(
      `no login to Forgejo: set FORGEJO_URL and FORGEJO_TOKEN (scopes read:repository, read:issue), or put them in ~/${FOLDER}/forgejo.env`,
    );
  const kept = new Kept(world.cache, world.now());
  const fix = `set GRAFANA_URL with GRAFANA_SERVICE_ACCOUNT_TOKEN or GRAFANA_ADMIN_USER and GRAFANA_ADMIN_PASSWORD, or put them in ~/${FOLDER}/grafana.env`;
  const login = GRAFANA_SERVICE_ACCOUNT_TOKEN
    ? `Bearer ${GRAFANA_SERVICE_ACCOUNT_TOKEN}`
    : `Basic ${Buffer.from(`${GRAFANA_ADMIN_USER}:${GRAFANA_ADMIN_PASSWORD}`).toString("base64")}`;
  const none: World = {
    ...world,
    fetch: () => Promise.reject(new Unavailable(`no login to Grafana: ${fix}`)),
  };
  const grafana = () =>
    new Server(
      "Grafana",
      `${GRAFANA_URL ?? ""}/api/datasources/proxy/uid`,
      login,
      fix,
      GRAFANA_URL ? world : none,
    );
  let requests: Promise<Map<string, number>> | undefined;
  return {
    requests: () => (requests ??= runnerRequests(world)),
    forgejo: new Forgejo(FORGEJO_URL, FORGEJO_TOKEN, world, kept),
    loki: new Loki(grafana(), world, kept),
    prometheus: new Metrics(grafana(), "prometheus"),
    rollups: new Metrics(grafana(), "rollups"),
    grafanaUrl: GRAFANA_URL ?? "",
  };
}
