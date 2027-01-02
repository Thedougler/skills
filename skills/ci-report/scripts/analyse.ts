/** What the data says about one repository, as plain values: the JSON of `--json`, and what the text shows. */
import {
  type Data,
  headOf,
  type Job,
  type Pull,
  type Run,
  type Series,
} from "./collect.ts";
import {
  Clock,
  DAY,
  groups,
  MINUTE,
  mean,
  median,
  quantile,
  type Sample,
  steps,
  sum,
} from "./stats.ts";

/** The delivery-time check's rule for `slow`: over 1.5 times the upper bound of the usual range, and a minute above it. */
const FACTOR = 1.5;
const FLOOR = MINUTE;
/** The check judges the median of the last 5 runs, so 5 samples on each side are also the fewest that make a trend. */
const FEW = 5;

/** The names of steps that are no job. */
const PUSHES = "before the last push";
const LATER = "wait for a later merge's run";
const START = "start of the run";
const GROUP = "wait for an earlier run";
const QUEUE = "queue for a runner";
const GATE = "merge gate";

export type Stage = [name: string, seconds: number];
export interface Trend {
  before: number;
  after: number;
  /** 0.2 is 20% slower. */
  change: number;
}
export interface Stat {
  n: number;
  median: number;
  p90: number;
  trend: Trend | null;
}
export interface Change {
  number: number;
  title: string;
  url: string;
  merged: number;
  openToMerge: number;
  /** The steps of its slowest path, which add up to `openToMerge`. Null when no CI ran on it. */
  merge: Stage[] | null;
  mergeToLive: number | null;
  live: Stage[] | null;
}
export interface PathStage {
  stage: string;
  /** Seconds in the middle half of the changes, by total time. */
  typical: number;
  /** In the slowest tenth. */
  slowest: number;
  /** Over all of them. */
  mean: number;
}
export interface Path {
  n: number;
  typical: number;
  slowest: number;
  stages: PathStage[];
}

const stat = (samples: Sample[], trend: Trend | null): Stat | null =>
  samples.length === 0
    ? null
    : {
        n: samples.length,
        median: median(samples.map(({ value }) => value)),
        p90: quantile(
          samples.map(({ value }) => value),
          0.9,
        ),
        trend,
      };

const within = (from: number, until: number) => (sample: { at: number }) =>
  sample.at >= from && sample.at < until;

function trendOf(before: Sample[], after: Sample[]): Trend | null {
  if (before.length < FEW || after.length < FEW) return null;
  const [was, is] = [before, after].map((side) =>
    median(side.map(({ value }) => value)),
  ) as [number, number];
  return { before: was, after: is, change: was > 0 ? is / was - 1 : 0 };
}

/** The same step once, at its first place, with all of its time. */
function merged(stages: Stage[]): Stage[] {
  const found = new Map<string, number>();
  for (const [name, seconds] of stages)
    if (seconds > 0) found.set(name, (found.get(name) ?? 0) + seconds);
  return [...found];
}

function pathOf(changes: Stage[][]): Path | null {
  if (changes.length === 0) return null;
  const total = (stages: Stage[]) => sum(stages.map(([, seconds]) => seconds));
  const ordered = changes.toSorted((a, b) => total(a) - total(b));
  const n = ordered.length;
  const middle = ordered.slice(
    Math.floor(n / 4),
    Math.max(Math.ceil((3 * n) / 4), 1),
  );
  const slow = ordered.slice(-Math.ceil(n / 10));
  const names = new Set<string>();
  // Jobs come in the order of the changes that have the most steps.
  for (const stages of ordered.toSorted((a, b) => b.length - a.length))
    for (const [name] of stages) names.add(name);
  const first = [PUSHES, LATER, START, GROUP, QUEUE];
  const last = [GATE, "promotion", "image build", "rollout"];
  const share = (of: Stage[][], name: string) =>
    sum(
      of.map((stages) => stages.find(([stage]) => stage === name)?.[1] ?? 0),
    ) / of.length;
  const stages = [...names]
    .map((stage) => ({
      stage,
      typical: share(middle, stage),
      slowest: share(slow, stage),
      mean: share(ordered, stage),
    }))
    .map((stage, i) => ({
      stage,
      place: first.includes(stage.stage)
        ? first.indexOf(stage.stage) - 1000
        : last.includes(stage.stage)
          ? 1000 + last.indexOf(stage.stage)
          : i,
    }))
    .sort((a, b) => a.place - b.place)
    .map(({ stage }) => stage);
  return {
    n,
    typical: mean(middle.map(total)),
    slowest: mean(slow.map(total)),
    stages,
  };
}

/** Why each job waited: its needs, an earlier run of its concurrency group, and then a runner. */
class Waits {
  readonly #data: Data;
  readonly #released = new Map<Run, number>();
  readonly #groups: Map<string, Run[]>;

  constructor(data: Data) {
    this.#data = data;
    this.#groups = groups(data.runs, (run) =>
      [run.workflow, run.event, run.ref].join("\n"),
    );
  }

  /** When no earlier run held this one back any more. Forgejo's API names no group, so it is the workflow's own runs for the same ref. */
  released(run: Run): number {
    const known = this.#released.get(run);
    if (known !== undefined) return known;
    const first = run.jobs[0]?.start ?? run.created;
    let at = run.created;
    if (this.#data.workflows.get(run.workflow)?.concurrency)
      for (const other of this.#groups.get(
        [run.workflow, run.event, run.ref].join("\n"),
      ) ?? [])
        if (other.number < run.number)
          at = Math.max(at, Math.min(other.stopped, first));
    this.#released.set(run, at);
    return at;
  }

  /** The job that this one waited for, and from when only a runner was missing. */
  ready(job: Job): { at: number; from: Job | null; again: boolean } {
    const { run } = job;
    const earlier = run.jobs.filter(
      (other) => other !== job && other.start <= job.start && other.id < job.id,
    );
    const latest = (jobs: Job[]) =>
      jobs.reduce<Job | null>(
        (last, other) => (last && last.end >= other.end ? last : other),
        null,
      );
    const previous = latest(earlier.filter((other) => other.name === job.name));
    if (previous)
      return {
        at: Math.min(previous.end, job.start),
        from: previous,
        again: true,
      };
    const jobs = this.#data.workflows.get(run.workflow)?.jobs ?? [];
    const own = jobs.find(
      ({ id, name }) =>
        id === job.base || name.test(job.name) || name.test(job.base),
    );
    const needed = jobs.filter(({ id }) => own?.needs.includes(id));
    // The workflow of today can lack a job of that day: then it waited for the job that ended last before it.
    const from = latest(
      own
        ? earlier.filter((other) =>
            needed.some(
              ({ id, name }) =>
                id === other.base ||
                name.test(other.name) ||
                name.test(other.base),
            ),
          )
        : earlier.filter((other) => other.end <= job.start),
    );
    return from
      ? { at: Math.min(from.end, job.start), from, again: false }
      : { at: this.released(run), from: null, again: false };
  }

  /** The jobs and waits that lead to the end of a run's last job, back to the run's creation. */
  path(run: Run, last: Job): Stage[] {
    const stages: Stage[] = [];
    let end = last.end;
    for (let job: Job | null = last; job; ) {
      stages.unshift([`job ${run.workflow}/${job.base}`, end - job.start]);
      const { at, from } = this.ready(job);
      stages.unshift([QUEUE, job.start - at]);
      if (!from) stages.unshift([GROUP, at - run.created]);
      end = at;
      job = from;
    }
    return stages;
  }
}

/** The run and the job that ended last by a time. */
function lastJob(runs: Run[], by: number): Job | null {
  let last: Job | null = null;
  for (const run of runs)
    for (const job of run.jobs)
      if (job.end <= by && (!last || job.end > last.end)) last = job;
  return last;
}

/** Cut what lies outside of a span, so that the steps add up to it whatever the clocks say. */
function fit(stages: Stage[], length: number, rest: string): Stage[] {
  let left = length;
  const kept: Stage[] = stages.map(([name, seconds]) => {
    const part = Math.max(0, Math.min(seconds, left));
    left -= part;
    return [name, part];
  });
  return merged([...kept, [rest, left]]);
}

class Changes {
  readonly #data: Data;
  readonly #waits: Waits;
  readonly #place: Map<string, number>;
  readonly #deploys: (Sample & { start: number })[];
  readonly #pushes: Map<string, Run[]>;
  readonly #heads: Map<string, Run[]>;

  constructor(data: Data, waits: Waits) {
    [this.#data, this.#waits] = [data, waits];
    this.#place = new Map(data.commits.map((sha, i) => [sha, i]));
    this.#deploys =
      data.series.find(({ measure }) => measure === "deploy")?.samples ?? [];
    this.#pushes = groups(
      data.runs.filter((run) => run.event === "default branch"),
      (run) => run.sha,
    );
    this.#heads = groups(
      data.runs.filter((run) => run.event === "pull request"),
      (run) => run.ref,
    );
  }

  of(pull: Pull): Change {
    const { number, title, url } = pull;
    const live = this.#data.deployBranch
      ? this.#flux(pull)
      : this.#data.builds.length > 0
        ? this.#image(pull)
        : this.#green(pull);
    return {
      number,
      title,
      url,
      merged: pull.merged,
      openToMerge: pull.merged - pull.created,
      merge: this.#merge(pull),
      mergeToLive: live && sum(live.map(([, seconds]) => seconds)),
      live,
    };
  }

  #merge(pull: Pull): Stage[] | null {
    const runs = this.#heads.get(`#${pull.number}`) ?? [];
    const head = headOf(pull, runs);
    const last = lastJob(
      runs.filter((run) => run.sha === head),
      pull.merged,
    );
    if (!last) return null;
    const before = Math.max(0, last.run.created - pull.created);
    return fit(
      [[PUSHES, before], ...this.#waits.path(last.run, last)],
      pull.merged - pull.created,
      GATE,
    );
  }

  /** The time that the delivery-time check stored for this merge. */
  #deployed(pull: Pull): number | null {
    return (
      this.#deploys.find(({ start }) => Math.abs(start - pull.merged) <= 1)
        ?.value ?? null
    );
  }

  /** The CI of the default branch on the merge, or on the later commit that brought it along. */
  #main(pull: Pull, sha: string, by: number): Stage[] {
    const last = lastJob(this.#pushes.get(sha) ?? [], by);
    return last
      ? [
          [sha === pull.commit ? START : LATER, last.run.created - pull.merged],
          ...this.#waits.path(last.run, last),
        ]
      : [];
  }

  #flux(pull: Pull): Stage[] | null {
    const seconds = this.#deployed(pull);
    const place = this.#place.get(pull.commit ?? "");
    if (seconds === null || place === undefined) return null;
    const arrived = this.#data.applied.find(
      ({ sha, at }) =>
        at >= pull.merged &&
        (this.#place.get(sha) ?? Number.POSITIVE_INFINITY) <= place,
    );
    if (!arrived || arrived.at > pull.merged + seconds)
      return fit([], seconds, "promotion and rollout");
    const promoted = fit(
      this.#main(pull, arrived.sha, arrived.at),
      arrived.at - pull.merged,
      "promotion",
    );
    return fit(promoted, seconds, "rollout");
  }

  #image(pull: Pull): Stage[] | null {
    const seconds = this.#deployed(pull);
    if (seconds === null) return null;
    const build = this.#data.builds.find(({ start }) => start >= pull.merged);
    if (!build || build.end > pull.merged + seconds)
      return fit([], seconds, "image build and rollout");
    return fit(
      [
        ["wait for the image build", build.start - pull.merged],
        ["image build", build.end - build.start],
      ],
      seconds,
      "rollout",
    );
  }

  /** Without a deployment, a change is live when a run of the default branch with it is green. */
  #green(pull: Pull): Stage[] | null {
    const place = this.#place.get(pull.commit ?? "");
    if (place === undefined) return null;
    for (let i = place; i >= 0; i--) {
      const sha = this.#data.commits[i] as string;
      const runs = this.#pushes.get(sha) ?? [];
      if (runs.length === 0 || runs.some((run) => run.status !== "success"))
        continue;
      const last = lastJob(runs, Number.POSITIVE_INFINITY);
      if (last)
        return fit(
          this.#main(pull, sha, last.end),
          last.end - pull.merged,
          "rest",
        );
    }
    return null;
  }
}

/** The pod's name without what Kubernetes added for the Job and the pod: its kind of runner. */
const kind = (pod: string) => pod.replace(/(-[a-z0-9]{5}){1,2}$/, "");

/** What `--json` prints for one repository. Times are in seconds, moments in the server's time zone. */
export interface Report {
  repo: string;
  url: string;
  period: { from: string; until: string; days: number };
  /** When the repository was created on this server. Nothing is compared with what ran before. */
  moved: string;
  /** What each trend compares: with the period before, or the later half with the earlier one. */
  trend: { basis: "previous" | "halves"; from: string };
  headline: {
    openToMerge: Stat | null;
    mergeToLive: Stat | null;
    liveIs: string;
    /** Merges on which no job ran: they are not in the path. */
    withoutCi: number;
    runnerMinutesPerDay: number;
  };
  path: { merge: Path | null; live: Path | null };
  /** The merges of the period, the slowest first. */
  changes: (Omit<Change, "merged"> & { merged: string })[];
  jobs: {
    event: string;
    workflow: string;
    job: string;
    runs: number;
    /** Of those that passed. */
    median: number | null;
    p90: number | null;
    waitedMedian: number;
    waitedP90: number;
    minutesPerDay: number;
    failureRate: number;
    trend: Trend | null;
    longest: { seconds: number; url: string } | null;
  }[];
  concurrency: { runs: number; seconds: number };
  /** These three are null when Loki gave no logs. */
  tasks:
    | {
        task: string;
        jobs: string[];
        runs: number;
        median: number;
        p90: number;
        totalSeconds: number;
        minutesPerDay: number;
        trend: Trend | null;
      }[]
    | null;
  tests:
    | {
        test: string;
        runs: number;
        median: number;
        most: number;
        totalSeconds: number;
        minutesPerDay: number;
      }[]
    | null;
  runners: {
    classes: {
      runner: string;
      jobs: number;
      waitedMedian: number;
      waitedP90: number;
      cores: number | null;
      coresP90: number | null;
      request: number | null;
      waitingMean: number | null;
      waitingMost: number | null;
    }[];
    nodes: {
      node: string;
      jobs: number;
      minutesPerDay: number;
      pressure: number | null;
      pressureP95: number | null;
    }[];
    queues: {
      queue: string;
      admitted: number;
      waitedMean: number;
      pendingMost: number;
    }[];
  } | null;
  repeated: Repeated;
  history: {
    series: {
      series: string;
      weeks: { week: string; beforeMove: boolean; n: number; median: number }[];
      usual: Record<string, number>;
      slow: boolean;
    }[];
    steps: {
      series: string;
      at: string;
      before: number;
      after: number;
      n: number;
      mergedBefore: { number: number; title: string; url: string } | null;
    }[];
  };
  costs: {
    waits: {
      when: string;
      stage: string;
      secondsPerChange: number;
      minutesPerDay: number;
    }[];
    jobs: { job: string; event: string; minutesPerDay: number }[];
    tasks: {
      task: string;
      runs: number;
      median: number;
      minutesPerDay: number;
    }[];
  };
  sources: {
    name: string;
    what: string;
    from: string;
    until: string;
    count: number;
    command: string;
  }[];
  missing: string[];
}
interface Work {
  jobs: number;
  seconds: number;
  minutesPerDay: number;
}
/** Work whose answer was already there, or that gave none. */
interface Repeated {
  /** Tasks that ran on the pull request and again on the default branch, for the same files. */
  sameTree: {
    compared: number;
    merges: number;
    seconds: number;
    minutesPerDay: number;
    tasks: { task: string; runs: number; seconds: number }[];
  };
  /** Jobs that ran again, by another run, on a commit on which they had passed. */
  sameCommit: Work;
  reruns: Work;
  cancelled: Work;
  /** Jobs that took a runner only to be skipped. */
  skipped: { jobs: number; waitedMedian: number };
}

export function analyse(data: Data): Report {
  const { period, repo } = data;
  const { from, until, before } = period;
  const clock = new Clock(repo.created_at);
  const days = (until - from) / DAY;
  const middle = from + (until - from) / 2;
  const perDay = (seconds: number) => seconds / MINUTE / days;
  const now = within(from, until);
  /** Against the period before. Where that lies before the move, the later half against the earlier one. */
  const trend = (samples: Sample[]) =>
    before === null
      ? halves(samples)
      : trendOf(samples.filter(within(before, from)), samples.filter(now));
  const halves = (samples: Sample[]) =>
    trendOf(
      samples.filter(within(from, middle)),
      samples.filter(within(middle, until)),
    );
  const waits = new Waits(data);

  // --- Changes ---
  const all = new Changes(data, waits);
  const changes = data.pulls.map((pull) => all.of(pull));
  const mergedNow = changes.filter(({ merged: at }) => now({ at }));
  const opened = changes.map(({ merged: at, openToMerge: value }) => ({
    at,
    value,
  }));
  const deploy = data.series.find(({ measure }) => measure === "deploy");
  const liveIs = data.deployBranch
    ? "every Flux Kustomization applied it"
    : data.builds.length > 0
      ? "a pod runs its image"
      : "the default branch's CI passed with it";
  const wentLive = changes.flatMap(({ merged: at, mergeToLive: value }) =>
    value === null ? [] : [{ at: at + value, value }],
  );
  const lived =
    data.deployBranch || data.builds.length > 0
      ? (deploy?.samples ?? []).filter(({ start }) => start >= period.moved)
      : wentLive;
  const nowLive = changes.filter(
    ({ merged: at, mergeToLive }) =>
      mergeToLive !== null && now({ at: at + mergeToLive }),
  );
  const mergePath = pathOf(
    mergedNow.flatMap(({ merge }) => (merge ? [merge] : [])),
  );
  const livePath = pathOf(nowLive.flatMap(({ live }) => (live ? [live] : [])));

  // --- Jobs ---
  const jobsNow = data.jobs.filter(({ end }) => now({ at: end }));
  const ran = (jobs: Job[]) =>
    jobs.filter(({ status }) => status !== "skipped");
  const time = (jobs: Job[]) => sum(jobs.map(({ start, end }) => end - start));
  const jobs = [
    ...groups(ran(data.jobs), ({ run, base }) =>
      [run.event, run.workflow, base].join("\n"),
    ),
  ]
    .map(([key, group]) => {
      const [event = "", workflow = "", job = ""] = key.split("\n");
      const inside = group.filter(({ end }) => now({ at: end }));
      const passed = (jobs: Job[]) =>
        jobs
          .filter(({ status }) => status === "success")
          .map(({ start, end }) => ({ at: end, value: end - start }));
      const waited = inside.map((job) => job.start - waits.ready(job).at);
      const failed = inside.filter(({ status }) => status === "failure").length;
      const times = passed(inside).map(({ value }) => value);
      const longest = inside.toSorted(
        (a, b) => b.end - b.start - (a.end - a.start) || a.id - b.id,
      )[0];
      return {
        event,
        workflow,
        job,
        runs: inside.length,
        median: times.length > 0 ? median(times) : null,
        p90: times.length > 0 ? quantile(times, 0.9) : null,
        waitedMedian: inside.length > 0 ? median(waited) : 0,
        waitedP90: inside.length > 0 ? quantile(waited, 0.9) : 0,
        minutesPerDay: perDay(time(inside)),
        failureRate: failed / Math.max(1, failed + times.length),
        trend: trend(passed(group)),
        longest: longest
          ? { seconds: longest.end - longest.start, url: longest.run.url }
          : null,
      };
    })
    .filter(({ runs }) => runs > 0)
    .sort(
      (a, b) =>
        b.minutesPerDay - a.minutesPerDay ||
        (`${a.event}${a.workflow}${a.job}` < `${b.event}${b.workflow}${b.job}`
          ? -1
          : 1),
    );

  const held = data.runs
    .filter((run) => run.jobs[0] && now({ at: run.jobs[0].start }))
    .map((run) => waits.released(run) - run.created);
  const concurrency = {
    runs: held.filter((seconds) => seconds > 0).length,
    seconds: sum(held),
  };

  // --- Tasks and tests, from the logs ---
  const byId = new Map(data.jobs.map((job) => [job.id, job]));
  const ofPod = new Map<string, { job: Job; host: string }>();
  for (const line of data.logs ?? []) {
    const job = line.is === "job" && byId.get(line.job);
    if (line.is === "job" && job) ofPod.set(line.pod, { job, host: line.host });
  }
  const taskRuns = (data.logs ?? []).flatMap((line) => {
    const job = ofPod.get(line.pod)?.job;
    return line.is === "task" && job
      ? [{ at: line.at, value: line.seconds, task: line.task, job }]
      : [];
  });
  const allRuns = groups(taskRuns, ({ task }) => task);
  const tasks = [...groups(taskRuns.filter(now), ({ task }) => task)]
    .map(([task, runs]) => ({
      task,
      jobs: [
        ...new Set(runs.map(({ job }) => `${job.run.workflow}/${job.base}`)),
      ].sort(),
      runs: runs.length,
      median: median(runs.map(({ value }) => value)),
      p90: quantile(
        runs.map(({ value }) => value),
        0.9,
      ),
      totalSeconds: sum(runs.map(({ value }) => value)),
      minutesPerDay: perDay(sum(runs.map(({ value }) => value))),
      trend: trend(allRuns.get(task) ?? []),
    }))
    .sort(
      (a, b) => b.totalSeconds - a.totalSeconds || (a.task < b.task ? -1 : 1),
    );
  const testRuns = (data.logs ?? []).flatMap((line) =>
    line.is === "test" && ofPod.has(line.pod) && now(line) ? [line] : [],
  );
  const tests = [...groups(testRuns, ({ test }) => test)]
    .map(([test, runs]) => {
      const times = runs.map(({ seconds }) => seconds);
      return {
        test,
        runs: runs.length,
        median: median(times),
        most: Math.max(...times),
        totalSeconds: sum(times),
        minutesPerDay: perDay(sum(times)),
      };
    })
    .sort(
      (a, b) => b.totalSeconds - a.totalSeconds || (a.test < b.test ? -1 : 1),
    );

  // --- Runners and nodes ---
  const { runners } = data;
  const pods = [...ofPod].filter(
    ([, { job }]) => now({ at: job.end }) && job.status !== "skipped",
  );
  const classes = [...groups(pods, ([pod]) => kind(pod))]
    .map(([runner, group]) => {
      // A pod is scraped every 30 seconds, so a job under a minute has no CPU figure worth reading.
      const cores = group.flatMap(([pod, { job }]) =>
        job.end - job.start >= MINUTE && runners?.cpu.has(pod)
          ? [(runners.cpu.get(pod) as number) / (job.end - job.start)]
          : [],
      );
      return {
        runner,
        jobs: group.length,
        waitedMedian: median(
          group.map(([, { job }]) => job.start - waits.ready(job).at),
        ),
        waitedP90: quantile(
          group.map(([, { job }]) => job.start - waits.ready(job).at),
          0.9,
        ),
        cores: cores.length > 0 ? median(cores) : null,
        coresP90: cores.length > 0 ? quantile(cores, 0.9) : null,
        request: data.requests?.get(runner) ?? null,
        waitingMean: runners?.waiting.get(runner) ?? null,
        waitingMost: runners?.waitingMost.get(runner) ?? null,
      };
    })
    .sort((a, b) => b.jobs - a.jobs || (a.runner < b.runner ? -1 : 1));
  const nodes = [...groups(pods, ([, { host }]) => host)]
    .map(([node, group]) => ({
      node,
      jobs: group.length,
      minutesPerDay: perDay(time(group.map(([, { job }]) => job))),
      pressure: runners?.pressure.get(node) ?? null,
      pressureP95: runners?.pressure95.get(node) ?? null,
    }))
    .sort((a, b) => b.jobs - a.jobs || (a.node < b.node ? -1 : 1));
  const queues = [...(runners?.admitted ?? [])]
    .filter(([, admitted]) => admitted >= 1)
    .map(([queue, admitted]) => ({
      queue,
      admitted: Math.round(admitted),
      waitedMean: (runners?.admission.get(queue) ?? 0) / admitted,
      pendingMost: runners?.pending.get(queue) ?? 0,
    }))
    .sort(
      (a, b) =>
        b.waitedMean * b.admitted - a.waitedMean * a.admitted ||
        (a.queue < b.queue ? -1 : 1),
    );

  const repeated = findRepeated();

  // --- History ---
  const label = ({ measure, workflow, trigger }: Series) =>
    measure === "ci"
      ? `CI ${workflow} ${trigger.replaceAll("_", " ")}`
      : measure === "merge"
        ? "last push to merge"
        : "merge to live";
  const history = data.series
    .filter(({ samples }) => samples.some(({ start }) => start >= period.moved))
    .map((series) => ({
      series: label(series),
      weeks: [
        ...groups(
          series.samples,
          ({ at, start }) =>
            `${clock.week(at)}${start < period.moved ? "<" : ">"}`,
        ),
      ].map(([key, samples]) => ({
        week: key.slice(0, 10),
        beforeMove: key.endsWith("<"),
        n: samples.length,
        median: median(samples.map(({ value }) => value)),
      })),
      usual: series.usual,
      slow: isSlow(series.usual),
    }));
  const levels = [
    ...data.series.map((series) => ({
      name: label(series),
      samples: series.samples.filter(
        ({ start, at }) => start >= period.moved && now({ at }),
      ),
    })),
    ...[
      ...groups(
        jobsNow.filter(({ status }) => status === "success"),
        ({ run, base }) => `job ${run.workflow}/${base}, ${run.event}`,
      ),
    ].map(([name, group]) => ({
      name,
      samples: group
        .map(({ start, end }) => ({ at: end, value: end - start, start }))
        .sort((a, b) => a.at - b.at),
    })),
  ];
  const stepsFound = levels
    .flatMap(({ name, samples }) => {
      const values = samples.map(({ value }) => value);
      const cuts = steps(values);
      return cuts.map((cut, i) => {
        const [was, is] = [
          median(values.slice(cuts[i - 1] ?? 0, cut)),
          median(values.slice(cut, cuts[i + 1])),
        ];
        const at = (samples[cut] as { start: number }).start;
        const pull = data.pulls.findLast((pull) => pull.merged <= at);
        return {
          series: name,
          at: clock.iso(at),
          before: was,
          after: is,
          n: values.length,
          mergedBefore: pull
            ? { number: pull.number, title: pull.title, url: pull.url }
            : null,
        };
      });
    })
    // Under a quarter or 10 seconds, a step is real and not worth a line.
    .filter(
      ({ before, after }) =>
        Math.abs(after - before) >= Math.max(10, before / 4),
    )
    .sort(
      (a, b) =>
        Math.abs(b.after - b.before) - Math.abs(a.after - a.before) ||
        (a.at + a.series < b.at + b.series ? -1 : 1),
    );

  const change = (path: Path | null, when: string, count: number) =>
    (path?.stages ?? [])
      .filter(({ stage }) => stage !== PUSHES)
      .map(({ stage, mean }) => ({
        when,
        stage,
        secondsPerChange: mean,
        minutesPerDay: perDay(mean * count),
      }));
  return {
    repo: repo.full_name,
    url: repo.html_url,
    period: { from: clock.iso(from), until: clock.iso(until), days },
    moved: clock.iso(period.moved),
    trend: {
      basis: before === null ? "halves" : "previous",
      from: clock.iso(before ?? from),
    },
    headline: {
      openToMerge: stat(opened.filter(now), trend(opened)),
      mergeToLive: stat(lived.filter(now), trend(lived)),
      liveIs,
      withoutCi: mergedNow.filter(({ merge }) => merge === null).length,
      runnerMinutesPerDay: perDay(time(ran(jobsNow))),
    },
    path: { merge: mergePath, live: livePath },
    changes: mergedNow
      .map(({ merged: at, ...rest }) => ({ ...rest, merged: clock.iso(at) }))
      .sort(
        (a, b) =>
          b.openToMerge +
            (b.mergeToLive ?? 0) -
            a.openToMerge -
            (a.mergeToLive ?? 0) || a.number - b.number,
      ),
    jobs,
    concurrency,
    tasks: data.logs && tasks,
    tests: data.logs && tests,
    runners: data.logs && { classes, nodes, queues },
    repeated,
    history: { series: history, steps: stepsFound },
    costs: {
      waits: [
        ...change(mergePath, "open to merge", mergePath?.n ?? 0),
        ...change(livePath, "merge to live", livePath?.n ?? 0),
      ].sort(
        (a, b) =>
          b.secondsPerChange - a.secondsPerChange ||
          (a.stage < b.stage ? -1 : 1),
      ),
      jobs: jobs.map(({ event, workflow, job, minutesPerDay }) => ({
        job: `${workflow}/${job}`,
        event,
        minutesPerDay,
      })),
      tasks: tasks.map(({ task, runs, median, minutesPerDay }) => ({
        task,
        runs,
        median,
        minutesPerDay,
      })),
    },
    sources: data.reads
      .map(({ from, until, ...read }) => ({
        ...read,
        from: clock.iso(from),
        until: clock.iso(until),
      }))
      .sort((a, b) => (a.name + a.what < b.name + b.what ? -1 : 1)),
    missing: data.missing,
  };

  function findRepeated(): Repeated {
    const tasksOf = groups(taskRuns, ({ job }) => job.run);
    const pushes = groups(
      data.runs.filter((run) => run.event === "default branch"),
      (run) => run.sha,
    );
    const again: { task: string; seconds: number }[] = [];
    let [compared, same] = [0, 0];
    for (const pull of data.pulls) {
      const head = now({ at: pull.merged }) && headOf(pull, data.runs);
      const [was, is] = [
        data.trees.get(head || ""),
        data.trees.get(pull.commit ?? ""),
      ];
      const after = pushes.get(pull.commit ?? "") ?? [];
      if (!was || !is || after.length === 0) continue;
      compared++;
      if (was !== is) continue;
      same++;
      const first = data.runs.filter(
        (run) => run.event === "pull request" && run.sha === head,
      );
      if (data.logs) {
        const done = new Set(
          first.flatMap((run) =>
            (tasksOf.get(run) ?? []).map(({ task }) => task),
          ),
        );
        for (const run of after)
          for (const { task, value } of tasksOf.get(run) ?? [])
            if (done.has(task)) again.push({ task, seconds: value });
      } else {
        const passed = (runs: Run[]) =>
          runs.flatMap((run) =>
            run.jobs.filter(({ status }) => status === "success"),
          );
        const done = new Set(
          passed(first).map(({ run, name }) => `${run.workflow}/${name}`),
        );
        for (const job of passed(after))
          if (done.has(`${job.run.workflow}/${job.name}`))
            again.push({
              task: `job ${job.base}`,
              seconds: job.end - job.start,
            });
      }
    }
    const seen = new Set<string>();
    const [reruns, sameCommit]: [Job[], Job[]] = [[], []];
    for (const job of ran(data.jobs)) {
      const key = [job.run.sha, job.run.workflow, job.name].join("\n");
      if (now({ at: job.end })) {
        if (waits.ready(job).again) reruns.push(job);
        else if (seen.has(key)) sameCommit.push(job);
      }
      if (job.status === "success") seen.add(key);
    }
    const count = (jobs: Job[]) => ({
      jobs: jobs.length,
      seconds: time(jobs),
      minutesPerDay: perDay(time(jobs)),
    });
    const skipped = jobsNow.filter(({ status }) => status === "skipped");
    const seconds = sum(again.map(({ seconds }) => seconds));
    return {
      sameTree: {
        compared,
        merges: same,
        seconds,
        minutesPerDay: perDay(seconds),
        tasks: [...groups(again, ({ task }) => task)]
          .map(([task, runs]) => ({
            task,
            runs: runs.length,
            seconds: sum(runs.map(({ seconds }) => seconds)),
          }))
          .sort((a, b) => b.seconds - a.seconds || (a.task < b.task ? -1 : 1)),
      },
      sameCommit: count(sameCommit),
      reruns: count(reruns),
      cancelled: count(jobsNow.filter(({ status }) => status === "cancelled")),
      skipped: {
        jobs: skipped.length,
        waitedMedian:
          skipped.length > 0
            ? median(skipped.map((job) => job.start - waits.ready(job).at))
            : 0,
      },
    };
  }
}

function isSlow({ now, upper }: Record<string, number>): boolean {
  return (
    now !== undefined &&
    upper !== undefined &&
    now > FACTOR * upper &&
    now - upper >= FLOOR
  );
}
