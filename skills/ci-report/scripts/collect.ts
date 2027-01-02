/** Everything that the sources know about one repository in a period. A source that gives no answer is named. */
import type { LogLine, NativeRepo, NativeTask, Sources } from "./sources.ts";
import { ENDED, Unavailable } from "./sources.ts";
import { DAY, groups, HOUR, MINUTE, type Sample } from "./stats.ts";

export interface Period {
  /** The start of what is reported. */
  from: number;
  until: number;
  /** The start of the period before it, of the same length. Null when the repository was not here yet. */
  before: number | null;
  /** When the repository was created on this server. */
  moved: number;
  /** The start for figures of the cluster: one for all projects of a call, so that they share the answers. */
  measured: number;
}

export interface Run {
  number: number;
  workflow: string;
  /** What started it, in words. */
  event: string;
  ref: string;
  sha: string;
  created: number;
  /** 0 when it never was. */
  started: number;
  stopped: number;
  status: string;
  url: string;
  jobs: Job[];
}
export interface Job {
  id: number;
  /** With its matrix entry. */
  name: string;
  /** Without it. */
  base: string;
  run: Run;
  status: string;
  start: number;
  end: number;
}
export interface Pull {
  number: number;
  title: string;
  url: string;
  created: number;
  merged: number;
  /** The merge's commit on the default branch. */
  commit: string | null;
}
export interface Workflow {
  concurrency: boolean;
  jobs: { id: string; name: RegExp; needs: string[] }[];
}
/** A series of the factory's delivery-time check: one measure of one repository. */
export interface Series {
  measure: string;
  workflow: string;
  trigger: string;
  /** By their end; `start` is when each began. */
  samples: (Sample & { start: number })[];
  /** The bounds of its usual range, and the median of the last runs. */
  usual: Record<string, number>;
}
export interface Runners {
  cpu: Map<string, number>;
  pressure: Map<string, number>;
  pressure95: Map<string, number>;
  waiting: Map<string, number>;
  waitingMost: Map<string, number>;
  admission: Map<string, number>;
  admitted: Map<string, number>;
  pending: Map<string, number>;
}
export interface Read {
  name: string;
  what: string;
  from: number;
  until: number;
  count: number;
  command: string;
}
export interface Data {
  repo: NativeRepo;
  period: Period;
  /** The start of what was read, before the period: a change that ended in it can have begun earlier. */
  since: number;
  runs: Run[];
  jobs: Job[];
  pulls: Pull[];
  /** The default branch's commits, newest first. */
  commits: string[];
  workflows: Map<string, Workflow>;
  /** The branch that a promotion moves and Flux applies. */
  deployBranch: string | null;
  /** When each commit was what Flux read from that branch, oldest first. */
  applied: { sha: string; at: number }[];
  /** Builds of the repository's image. */
  builds: { start: number; end: number }[];
  series: Series[];
  /** Null when Loki gave no answer. */
  logs: LogLine[] | null;
  runners: Runners | null;
  /** The cores that each kind of runner asks for now. Null when the cluster gave no answer. */
  requests: Map<string, number> | null;
  trees: Map<string, string>;
  reads: Read[];
  missing: string[];
}

/** What began up to this long before the period and ended in it is still whole. The slowest merge to live took 1.5 hours. */
const EARLIER = 6 * HOUR;
/** Prometheus keeps a week; what came before it is not in its answers. */
const PROMETHEUS_KEEPS = 7 * DAY;
/** The samples of the delivery-time check that the report's history shows. */
const HISTORY = 90 * DAY;
/** Forgejo writes the end of a run and of its last job some seconds apart. */
const LATE = 5;
const SECONDS = "homelab:delivery:seconds";
const STARTED = "homelab:delivery_started:time";
/** The repository of an owner whose workflow `<project>.yml` builds that project's image. */
const BUILDS = "image-builds";

const epoch = (time: string) => Math.max(0, Date.parse(time) / 1000);
const quoted = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `a (b)` is the job `a` with a matrix entry. Forgejo cuts a name at 255 characters, so the `)` can be missing. */
export const baseName = (name: string) => name.replace(/ \(.*$/s, "") || name;

/** The jobs of a workflow, what each needs, and whether its runs wait for each other. Only block style and `[a, b]`. */
export function parseWorkflow(text: string): Workflow {
  const jobs: { id: string; name: string; needs: string[] }[] = [];
  let [section, listing] = ["", false];
  for (const line of text.split("\n")) {
    const top = /^([\w-]+):/.exec(line);
    if (top) section = top[1] as string;
    if (section !== "jobs") continue;
    const id = /^ {2}([\w-]+):/.exec(line)?.[1];
    if (id) jobs.push({ id, name: id, needs: [] });
    const job = jobs.at(-1);
    const [, key, raw = ""] = /^ {4}([\w-]+):\s*(.*)$/.exec(line) ?? [];
    const value = raw.replace(/\s+#.*$/, "");
    const entry = /^ {4,}- +["']?([\w-]+)/.exec(line)?.[1];
    if (job && key === "name" && value)
      job.name = value.replace(/^(["'])(.*)\1$/, "$2");
    if (job && key === "needs")
      job.needs.push(...(value.match(/[\w-]+/g) ?? []));
    if (job && listing && entry) job.needs.push(entry);
    if (key) listing = key === "needs" && !value;
  }
  return {
    concurrency: /^concurrency:/m.test(text),
    jobs: jobs.map(({ name, ...job }) => ({
      ...job,
      name: new RegExp(
        `^${name
          .split(/\$\{\{.*?\}\}/)
          .map(quoted)
          .join(".+")}$`,
      ),
    })),
  };
}

const event = (trigger: string, ref: string, branch: string) =>
  trigger === "pull_request"
    ? "pull request"
    : trigger !== "push"
      ? trigger.replaceAll("_", " ")
      : ref === branch
        ? "default branch"
        : "other push";

export async function collect(
  repo: NativeRepo,
  period: Period,
  sources: Sources,
): Promise<Data> {
  const { forgejo, loki, prometheus, rollups, grafanaUrl } = sources;
  const { until, moved } = period;
  const name = repo.full_name;
  const branch = repo.default_branch;
  const since = Math.max(moved, (period.before ?? period.from) - EARLIER);
  const reads: Read[] = [];
  const missing: string[] = [];
  /** The answer, or `without` with the source's name in the report. */
  const ask = async <T>(
    source: string,
    lacks: string,
    work: Promise<T>,
    without: T,
  ): Promise<T> =>
    work.catch((error: unknown) => {
      if (!(error instanceof Unavailable)) throw error;
      missing.push(`${source} (no ${lacks}): ${error.message}`);
      return without;
    });
  const curl = `curl -sG -u "$GRAFANA_ADMIN_USER:$GRAFANA_ADMIN_PASSWORD" "${grafanaUrl}/api/datasources/proxy/uid`;

  const history = ask(
    "VictoriaMetrics",
    "merge to live and no weekly history",
    stored(),
    [],
  );
  // What needs only one answer starts as soon as that one is there.
  const lacks =
    "tasks, tests and runners, and no time for a job that ended more than a day ago";
  const lines = ask("Loki", lacks, loki.lines(since, until), null);
  const logs = lines.then((lines) => lines && ownLines(lines));
  const measured = lines.then((lines) =>
    lines?.length
      ? ask(
          "Prometheus",
          "CPU of runners and nodes, and no queues",
          metrics(lines),
          null,
        )
      : null,
  );
  const promotions = forgejo
    .file(name, ".github/ci-events.json")
    .then(async (live) => {
      const to: string | null = live && (JSON.parse(live).live?.branch ?? null);
      return {
        deployBranch: to,
        applied: to
          ? await ask("Prometheus", "promotion", revisions(to), [])
          : [],
      };
    });
  const asked = logs.then((own) =>
    own?.length ? ask("kubectl", "cores requested", requested(), null) : null,
  );
  const [
    own,
    { deployBranch, applied },
    runners,
    requests,
    { runs: nativeRuns, tasks },
    closed,
    commits,
  ] = await Promise.all([
    logs,
    promotions,
    measured,
    asked,
    forgejo.history(name, since),
    forgejo.pulls(name, since),
    forgejo.commits(name, branch, since),
  ]);

  const runs = new Map<number, Run>();
  for (const run of nativeRuns) {
    const created = epoch(run.created);
    if (created < since || created >= until) continue;
    runs.set(run.index_in_repo, {
      number: run.index_in_repo,
      workflow: run.workflow_id,
      event: event(run.trigger_event, run.prettyref, branch),
      ref: run.prettyref,
      sha: run.commit_sha,
      created,
      started: epoch(run.started),
      stopped: epoch(run.stopped),
      status: run.status,
      url: run.html_url,
      jobs: [],
    });
  }
  const ended = logEnds(own ?? []);
  const jobs = new Map<number, Job>();
  for (const task of tasks) {
    const run = runs.get(task.run_number);
    const end = run && endOf(task, run);
    if (
      !run ||
      !end ||
      jobs.has(task.id) ||
      end > until ||
      !ENDED.test(task.status)
    )
      continue;
    jobs.set(task.id, {
      id: task.id,
      name: task.name,
      base: baseName(task.name),
      run,
      status: task.status,
      start: epoch(task.created_at),
      end,
    });
  }
  const ordered = [...jobs.values()].sort(
    (a, b) => a.start - b.start || a.id - b.id,
  );
  for (const job of ordered) job.run.jobs.push(job);

  const pulls = new Map<number, Pull>();
  for (const {
    number,
    title,
    html_url: url,
    created_at,
    pull_request,
  } of closed) {
    if (!pull_request.merged_at) continue;
    const merged = epoch(pull_request.merged_at);
    if (merged < since || merged >= until) continue;
    // The commit of that moment, by its number where two came together. The number alone can also be that of an older
    // pull request: a repository that moved here started to count again.
    const near = commits.filter(
      ({ commit }) => Math.abs(epoch(commit.committer.date) - merged) <= MINUTE,
    );
    const own =
      near.find(({ commit }) =>
        commit.message.split("\n")[0]?.endsWith(`(#${number})`),
      ) ?? near[0];
    pulls.set(number, {
      number,
      title,
      url,
      created: epoch(created_at),
      merged,
      commit: own?.sha ?? null,
    });
  }
  reads.push({
    name: "Forgejo",
    what: `runs, jobs and pull requests: ${runs.size} runs, ${jobs.size} jobs, ${pulls.size} merges`,
    from: since,
    until,
    count: runs.size + jobs.size + pulls.size,
    command: `curl -s -H "Authorization: token $FORGEJO_TOKEN" "${new URL(repo.html_url).origin}/api/v1/repos/${name}/actions/tasks?limit=50&page=1"`,
  });

  const series = await history;
  const deployed = series.some(
    ({ measure, samples }) =>
      measure === "deploy" && samples.some(({ at }) => at >= since),
  );
  const files = [
    ...new Set([...runs.values()].map((run) => run.workflow)),
  ].sort();
  const [workflows, builds] = await Promise.all([
    Promise.all(
      files.map(
        async (file) =>
          [
            file,
            parseWorkflow(
              (await forgejo.file(name, `.forgejo/workflows/${file}`)) ?? "",
            ),
          ] as const,
      ),
    ),
    deployed && !deployBranch ? imageBuilds() : [],
  ]);

  return {
    repo,
    period,
    since,
    runs: [...runs.values()].sort((a, b) => a.number - b.number),
    jobs: ordered,
    pulls: [...pulls.values()].sort(
      (a, b) => a.merged - b.merged || a.number - b.number,
    ),
    commits: commits.map(({ sha }) => sha),
    workflows: new Map(workflows),
    deployBranch,
    applied,
    builds,
    series,
    logs: own,
    runners,
    requests,
    trees: await trees(),
    reads,
    missing: missing.sort(),
  };

  /** What the delivery-time check stored: every run, merge and deploy, with the bounds of each series. */
  async function stored(): Promise<Series[]> {
    const match = `{__name__=~"${SECONDS}|${STARTED}", repo="${name}"}`;
    const query = `last_over_time(homelab:delivery_usual:seconds{repo="${name}"}[2d])`;
    const [found, usual] = await Promise.all([
      rollups.export(match, until - HISTORY, until),
      rollups.query(query, until),
    ]);
    const key = ({
      measure = "",
      workflow = "",
      trigger = "",
    }: Record<string, string>) => [measure, workflow, trigger].join("\n");
    const bounds = groups(usual, ({ metric }) => key(metric));
    const all = [...groups(found, ({ metric }) => key(metric))].map(
      ([id, pair]) => {
        const [measure = "", workflow = "", trigger = ""] = id.split("\n");
        const values = (metric: string) => {
          const own = pair.filter(({ metric: m }) => m.__name__ === metric);
          return new Map(
            own.flatMap(({ values, timestamps }) =>
              timestamps.map(
                (at, i) => [at / 1000, values[i] as number] as const,
              ),
            ),
          );
        };
        const started = values(STARTED);
        const samples = [...values(SECONDS)]
          // Pull requests that were imported at the move have a merge before their opening.
          .filter(([at, value]) => started.has(at) && at < until && value > 0)
          .map(([at, value]) => ({
            at,
            value,
            start: started.get(at) as number,
          }))
          .sort((a, b) => a.at - b.at);
        const usual = Object.fromEntries(
          (bounds.get(id) ?? []).map(({ metric, value }) => [
            metric.bound ?? "",
            Number(value[1]),
          ]),
        );
        return { measure, workflow, trigger, samples, usual };
      },
    );
    reads.push({
      name: "VictoriaMetrics",
      what: "the delivery-time check's samples: merge to live, weekly history, usual ranges",
      from: until - HISTORY,
      until,
      count: all.reduce((count, { samples }) => count + samples.length, 0),
      command: `${curl}/rollups/api/v1/export" --data-urlencode 'match[]=${match}' --data-urlencode start=${until - HISTORY}`,
    });
    return all.sort((a, b) =>
      key({ ...a } as never) < key({ ...b } as never) ? -1 : 1,
    );
  }

  /** Which commit Flux read from the deploy branch, minute by minute: when each promotion arrived. */
  async function revisions(from: string) {
    const query = `count by (revision) (gotk_resource_info{customresource_kind="GitRepository", url=~".*/${quoted(name).replaceAll("\\", "\\\\")}(\\\\.git)?"})`;
    const start =
      Math.ceil(Math.max(since, until - PROMETHEUS_KEEPS) / MINUTE) * MINUTE;
    const found = await prometheus.range(query, start, until, MINUTE);
    reads.push({
      name: "Prometheus",
      what: "the commit that Flux applies, each minute: when a promotion arrived",
      from: start,
      until,
      count: found.length,
      command: `${curl}/prometheus/api/v1/query_range" --data-urlencode '${`query=${query}`}' --data start=${start} --data end=${until} --data step=60`,
    });
    return found
      .flatMap(({ metric, values }) => {
        const [, at, sha] =
          /^(?:refs\/heads\/)?(.+)@(?:sha1:)?([0-9a-f]{40})$/.exec(
            metric.revision ?? "",
          ) ?? [];
        return at === from && sha
          ? values.map(([time]) => ({ sha, at: time }))
          : [];
      })
      .sort((a, b) => a.at - b.at || (a.sha < b.sha ? -1 : 1));
  }

  /** The jobs that build this repository's image, in the owner's repository for that. */
  async function imageBuilds() {
    const [owner, project] = name.split("/");
    const tasks = await forgejo.tasks(`${owner}/${BUILDS}`, since);
    return tasks
      .filter(
        ({ workflow_id, status }) =>
          workflow_id === `${project}.yml` && status === "success",
      )
      .map(({ created_at, updated_at }) => ({
        start: epoch(created_at),
        end: epoch(updated_at),
      }))
      .filter(({ end }) => end < until)
      .sort((a, b) => a.start - b.start);
  }

  /** When each job said that it was over. */
  function logEnds(lines: LogLine[]): Map<number, number> {
    const of = new Map<string, number>();
    for (const line of lines) if (line.is === "job") of.set(line.pod, line.job);
    return new Map(
      lines.flatMap((line) =>
        line.is === "end"
          ? [[of.get(line.pod) ?? 0, Math.round(line.at)] as const]
          : [],
      ),
    );
  }

  /**
   * Forgejo tells no end of a job, only its last change. That is the end until Forgejo deletes the job's log a day or two
   * later (LOG_RETENTION_DAYS), which is a change too. So the log says it, or else the end of the run bounds it.
   */
  function endOf(task: NativeTask, run: Run): number | null {
    const [start, changed] = [epoch(task.created_at), epoch(task.updated_at)];
    const logged = ended.get(task.id);
    if (logged) return Math.max(start, logged);
    if (task.status === "skipped") return start;
    if (changed <= run.stopped + LATE) return changed;
    return task.status === "cancelled" ? Math.max(start, run.stopped) : null;
  }

  /** The lines of the pods that ran this repository's jobs. */
  function ownLines(lines: LogLine[]): LogLine[] {
    const pods = new Set(
      lines.flatMap((line) =>
        line.is === "job" && line.repo === name ? [line.pod] : [],
      ),
    );
    const own = lines.filter(({ pod }) => pods.has(pod));
    reads.push({
      name: "Loki",
      what: `the logs of ${pods.size} runner pods: the time of each mise task and slow test`,
      from: since,
      until,
      count: own.length,
      command: `${curl}/loki/loki/api/v1/query_range" --data-urlencode 'query={service_name="forgejo-runner"} | k8s_pod_name="<pod>"' --data-urlencode since=24h`,
    });
    return own;
  }

  async function requested() {
    const found = await sources.requests();
    reads.push({
      name: "kubectl",
      what: "the cores that each kind of runner asks for, as they are now",
      from: until,
      until,
      count: found.size,
      command:
        "kubectl get scaledjobs.keda.sh -A -o custom-columns=RUNNER:.metadata.name,CPU:.spec.jobTargetRef.template.spec.resources.requests.cpu",
    });
    return found;
  }

  // Context7: /prometheus/prometheus, "max_over_time, subquery"
  async function metrics(lines: LogLine[]): Promise<Runners> {
    const seconds = Math.round(
      Math.min(until - period.measured, PROMETHEUS_KEEPS),
    );
    const at = lines.flatMap((line) => (line.is === "job" ? [line] : []));
    const any = (values: string[]) => [...new Set(values)].sort().join("|");
    const [spaces, hosts] = [
      any(at.map(({ namespace }) => namespace)),
      any(at.map(({ host }) => host)),
    ];
    const depth = 'keda_scaler_metrics_value{scaler="forgejoRunnerScaler"}';
    const by = (label: string, query: string) =>
      prometheus.by(label, query, until);
    const pressure = `node_pressure_cpu_waiting_seconds_total{host=~"${hosts}"}`;
    const [
      cpu,
      mean,
      high,
      waiting,
      waitingMost,
      admission,
      admitted,
      pending,
    ] = await Promise.all([
      by(
        "pod",
        `sum by (pod) (max by (pod, container) (max_over_time(container_cpu_usage_seconds_total{namespace=~"${spaces}", container!=""}[${seconds}s])))`,
      ),
      by(
        "host",
        `sum by (host) (increase(${pressure}[${seconds}s])) / ${seconds}`,
      ),
      by(
        "host",
        `max by (host) (quantile_over_time(0.95, rate(${pressure}[5m])[${seconds}s:5m]))`,
      ),
      by(
        "scaledObject",
        `max by (scaledObject) (avg_over_time(${depth}[${seconds}s]))`,
      ),
      by(
        "scaledObject",
        `max by (scaledObject) (max_over_time(${depth}[${seconds}s]))`,
      ),
      by(
        "cluster_queue",
        `sum by (cluster_queue) (increase(kueue_admission_wait_time_seconds_sum[${seconds}s]))`,
      ),
      by(
        "cluster_queue",
        `sum by (cluster_queue) (increase(kueue_admission_wait_time_seconds_count[${seconds}s]))`,
      ),
      by(
        "cluster_queue",
        `max by (cluster_queue) (max_over_time(kueue_pending_workloads[${seconds}s]))`,
      ),
    ]);
    reads.push({
      name: "Prometheus",
      what: "CPU of runner pods and nodes, and the queues of KEDA and Kueue",
      from: until - seconds,
      until,
      count: cpu.size,
      command: `${curl}/prometheus/api/v1/query" --data-urlencode 'query=max by (scaledObject) (max_over_time(${depth}[1d]))'`,
    });
    return {
      cpu,
      pressure: mean,
      pressure95: high,
      waiting,
      waitingMost,
      admission,
      admitted,
      pending,
    };
  }

  /** The files of each merge and of the pull request's last commit that CI saw. */
  async function trees(): Promise<Map<string, string>> {
    const wanted = new Set<string>();
    for (const pull of pulls.values()) {
      const head = headOf(pull, runs.values());
      if (pull.merged >= period.from && pull.commit && head)
        wanted.add(pull.commit).add(head);
    }
    const found = await Promise.all(
      [...wanted].map(
        async (sha) => [sha, await forgejo.tree(name, sha)] as const,
      ),
    );
    return new Map(
      found.flatMap(([sha, tree]) => (tree ? [[sha, tree] as const] : [])),
    );
  }
}

/** The last commit of a pull request that CI ran on before its merge. */
export function headOf(pull: Pull, runs: Iterable<Run>): string | null {
  let last: Run | null = null;
  for (const run of runs)
    if (
      run.event === "pull request" &&
      run.ref === `#${pull.number}` &&
      run.created < pull.merged &&
      (!last || run.number > last.number)
    )
      last = run;
  return last?.sha ?? null;
}
