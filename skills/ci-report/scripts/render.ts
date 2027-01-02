/** The report as text: short tables that an agent reads from the top. `--json` has every row. */
import type { Path, Report, Stat, Trend } from "./analyse.ts";
import { duration, sum } from "./stats.ts";

/** The rows of a table. The rest is in the JSON. */
const ROWS = 12;
const TOP = 5;

const percent = (share: number) => `${Math.round(share * 100)}%`;
const time = (seconds: number | null) =>
  seconds === null ? "-" : duration(seconds);
const perDay = (minutes: number) =>
  `${minutes < 9.95 ? minutes.toFixed(1) : Math.round(minutes)}m`;
const number = (value: number | null, digits = 1) =>
  value === null ? "-" : value.toFixed(digits);
const trended = (trend: Trend | null) =>
  trend
    ? `${trend.change >= 0 ? "+" : ""}${Math.round(trend.change * 100)}% (${duration(trend.before)} to ${duration(trend.after)})`
    : "-";

/** Columns as wide as they need to be: the last one is never padded. */
function table(head: string[], rows: string[][]): string[] {
  const wide = head.map((title, i) =>
    Math.max(title.length, ...rows.map((row) => row[i]?.length ?? 0)),
  );
  return [head, ...rows].map((row) =>
    `  ${row.map((cell, i) => (i === row.length - 1 ? cell : cell.padEnd(wide[i] as number))).join("  ")}`.trimEnd(),
  );
}
const cut = (text: string, length: number) =>
  text.length > length ? `${text.slice(0, length - 1)}…` : text;
const more = (all: unknown[], shown: number, what: string) =>
  all.length > shown ? [`  ${all.length - shown} more ${what}: --json`] : [];

function headline(name: string, stat: Stat | null): string[] {
  return stat
    ? [
        name,
        String(stat.n),
        duration(stat.median),
        duration(stat.p90),
        trended(stat.trend),
      ]
    : [name, "0", "-", "-", "-"];
}

function path(title: string, path: Path | null): string[] {
  if (!path) return [`${title}: no change has a path in this period.`];
  const share = (seconds: number, of: number) =>
    of > 0 ? percent(seconds / of) : "-";
  return [
    `${title}, ${path.n} changes:`,
    ...table(
      ["step", "typical", "share", "slowest tenth", "share"],
      [
        ...path.stages.map(({ stage, typical, slowest }) => [
          stage,
          duration(typical),
          share(typical, path.typical),
          duration(slowest),
          share(slowest, path.slowest),
        ]),
        [
          "total",
          duration(path.typical),
          "100%",
          duration(path.slowest),
          "100%",
        ],
      ],
    ),
  ];
}

const nothing = "  none in this period";

export function render(report: Report): string {
  const {
    headline: head,
    repeated,
    history,
    costs,
    runners,
    tasks,
    tests,
    period,
    trend,
  } = report;
  const noLogs = "  Loki gave no logs (see MISSING)";
  const lines = [
    `# CI and CD speed of ${report.repo}`,
    `Period: ${period.from} to ${period.until} (${period.days.toFixed(1)} days)`,
    trend.basis === "previous"
      ? `Trend: medians against the same time before it, from ${trend.from}`
      : `Trend: medians of the later half of the period against the earlier half. The repository moved to this server at ${report.moved}: what ran before that ran on other runners, and nothing is compared with it`,
    ...report.missing.map((source) => `MISSING ${source}`),
    "",
    "## 1. Headline",
    ...table(
      ["measure", "n", "median", "p90", "trend"],
      [
        headline("open to merge", head.openToMerge),
        headline("merge to live", head.mergeToLive),
      ],
    ),
    `  live: ${head.liveIs}. Runner time: ${perDay(head.runnerMinutesPerDay)} a day.${head.withoutCi > 0 ? ` ${head.withoutCi} merges had no CI and are not in section 2.` : ""}`,
    "",
    "## 2. Where the time goes: the slowest path of each change",
    ...path("Open to merge", report.path.merge),
    ...path("Merge to live", report.path.live),
    "  typical: the mean of the middle half of the changes. A step on the path is one that the next step waited for.",
    ...(report.path.live?.stages.some(({ stage }) =>
      stage.startsWith("wait for a later"),
    )
      ? [
          "  A change waits for a later merge's run when its own was cancelled, failed or left out.",
        ]
      : []),
    "Slowest changes:",
    ...table(
      ["change", "open to merge", "to live", "longest steps", "url"],
      report.changes
        .slice(0, 3)
        .map(({ number, openToMerge, mergeToLive, merge, live, url }) => [
          `#${number}`,
          duration(openToMerge),
          time(mergeToLive),
          [...(merge ?? []), ...(live ?? [])]
            .toSorted((a, b) => b[1] - a[1])
            .slice(0, 2)
            .map(([stage, seconds]) => `${stage} ${duration(seconds)}`)
            .join(", "),
          url,
        ]),
    ),
    "",
    "## 3. Jobs, by runner time",
    ...table(
      [
        "job",
        "event",
        "runs",
        "median",
        "p90",
        "waited",
        "waited p90",
        "a day",
        "failed",
        "trend",
      ],
      report.jobs
        .slice(0, ROWS)
        .map((job) => [
          `${job.workflow}/${job.job}`,
          job.event,
          String(job.runs),
          time(job.median),
          time(job.p90),
          duration(job.waitedMedian),
          duration(job.waitedP90),
          perDay(job.minutesPerDay),
          percent(job.failureRate),
          trended(job.trend),
        ]),
    ),
    ...more(report.jobs, ROWS, "jobs"),
    `  waited: for a runner only, after the jobs it needs.${report.concurrency.runs > 0 ? ` ${report.concurrency.runs} runs also waited ${duration(report.concurrency.seconds)} in all for an earlier run of their concurrency group.` : ""}`,
    "Runners and nodes (is it the cluster or the work?):",
    ...(runners
      ? [
          ...table(
            [
              "runner",
              "jobs",
              "waited",
              "waited p90",
              "cores used",
              "p90",
              "cores requested",
              "queue mean",
              "queue most",
            ],
            runners.classes
              .slice(0, ROWS)
              .map((c) => [
                c.runner,
                String(c.jobs),
                duration(c.waitedMedian),
                duration(c.waitedP90),
                number(c.cores),
                number(c.coresP90),
                number(c.request, 2),
                number(c.waitingMean, 2),
                number(c.waitingMost, 0),
              ]),
          ),
          "  cores used: CPU time over the job's time. cores requested: of the whole pod, as it is now. queue: jobs of all projects that waited for this runner (KEDA).",
          ...table(
            ["node", "jobs", "runner time a day", "CPU pressure", "p95"],
            runners.nodes.map((n) => [
              n.node,
              String(n.jobs),
              perDay(n.minutesPerDay),
              n.pressure === null ? "-" : percent(n.pressure),
              n.pressureP95 === null ? "-" : percent(n.pressureP95),
            ]),
          ),
          "  CPU pressure: the share of time in which something on the node waited for a CPU.",
          ...table(
            [
              "Kueue queue (all projects)",
              "admitted",
              "mean wait",
              "most waiting",
            ],
            runners.queues
              .slice(0, TOP)
              .map((q) => [
                q.queue,
                String(q.admitted),
                duration(q.waitedMean),
                String(q.pendingMost),
              ]),
          ),
        ]
      : [noLogs]),
    "",
    "## 4. Tasks inside the jobs, by total time (runs x time)",
    ...(tasks
      ? tasks.length > 0
        ? [
            ...table(
              ["task", "runs", "median", "p90", "a day", "trend", "in"],
              tasks
                .slice(0, ROWS)
                .map((t) => [
                  t.task,
                  String(t.runs),
                  duration(t.median),
                  duration(t.p90),
                  perDay(t.minutesPerDay),
                  trended(t.trend),
                  cut(t.jobs.join(" "), 60),
                ]),
            ),
            ...more(tasks, ROWS, "tasks"),
            "  Tasks of one job can run side by side, so their sum can exceed the job's time.",
          ]
        : [nothing]
      : [noLogs]),
    "Slowest tests that the logs name:",
    ...(tests
      ? tests.length > 0
        ? [
            ...table(
              ["test", "runs", "median", "most", "a day"],
              tests
                .slice(0, TOP)
                .map((t) => [
                  cut(t.test, 110),
                  String(t.runs),
                  duration(t.median),
                  duration(t.most),
                  perDay(t.minutesPerDay),
                ]),
            ),
            ...more(tests, TOP, "tests"),
          ]
        : [nothing]
      : [noLogs]),
    "",
    "## 5. Repeated work",
    ...table(
      ["what", "how much", "a day"],
      [
        [
          "on the pull request and again on the default branch, same files",
          `${repeated.sameTree.merges} of ${repeated.sameTree.compared} merges, ${duration(repeated.sameTree.seconds)}`,
          perDay(repeated.sameTree.minutesPerDay),
        ],
        [
          "by another run on a commit where it had passed",
          `${repeated.sameCommit.jobs} jobs, ${duration(repeated.sameCommit.seconds)}`,
          perDay(repeated.sameCommit.minutesPerDay),
        ],
        [
          "reruns",
          `${repeated.reruns.jobs} jobs, ${duration(repeated.reruns.seconds)}`,
          perDay(repeated.reruns.minutesPerDay),
        ],
        [
          "cancelled before the end",
          `${repeated.cancelled.jobs} jobs, ${duration(repeated.cancelled.seconds)}`,
          perDay(repeated.cancelled.minutesPerDay),
        ],
        [
          "took a runner only to be skipped",
          `${repeated.skipped.jobs} jobs, each after ${duration(repeated.skipped.waitedMedian)}`,
          "-",
        ],
      ],
    ),
    ...(repeated.sameTree.tasks.length > 0
      ? [
          `  same files, most time: ${repeated.sameTree.tasks
            .slice(0, TOP)
            .map(
              ({ task, runs, seconds }) =>
                `${task} ${duration(seconds)} in ${runs}`,
            )
            .join(", ")}`,
        ]
      : []),
    "",
    "## 6. History: the median of each week, by its Monday",
    ...history.series.flatMap(({ series, weeks, slow, usual }) => {
      const part = (before: boolean) =>
        weeks
          .filter(({ beforeMove }) => beforeMove === before)
          .map(
            ({ week, median, n }) =>
              `${week.slice(5)} ${duration(median)} (${n})`,
          )
          .join(", ");
      const old = part(true);
      return [
        `  ${series}: ${old ? `[before the move: ${old}] ` : ""}${part(false)}${slow ? ` SLOW: now ${time(usual.now ?? null)}, usual range up to ${time(usual.upper ?? null)}` : ""}`,
      ];
    }),
    ...(history.series.length === 0 ? [nothing] : []),
    "Steps (the level changed, p < 0.01), largest first:",
    ...table(
      ["when", "series", "from", "to", "merged just before"],
      history.steps
        .slice(0, ROWS)
        .map((s) => [
          s.at.slice(0, 16).replace("T", " "),
          s.series,
          duration(s.before),
          duration(s.after),
          s.mergedBefore
            ? `#${s.mergedBefore.number} ${cut(s.mergedBefore.title, 70)}`
            : "-",
        ]),
    ),
    ...(history.steps.length === 0
      ? [nothing]
      : more(history.steps, ROWS, "steps")),
    "",
    "## 7. The largest costs",
    "By what a change waits for: the mean seconds of a step on the slowest path, over all changes.",
    ...table(
      ["step", "when", "a change", "a day"],
      costs.waits
        .slice(0, TOP)
        .map((w) => [
          w.stage,
          w.when,
          duration(w.secondsPerChange),
          perDay(w.minutesPerDay),
        ]),
    ),
    "By runner time: minutes a day.",
    ...table(
      ["job", "event", "a day", "share"],
      costs.jobs
        .slice(0, TOP)
        .map((j) => [
          j.job,
          j.event,
          perDay(j.minutesPerDay),
          percent(j.minutesPerDay / Math.max(head.runnerMinutesPerDay, 1e-9)),
        ]),
    ),
    ...table(
      ["task", "runs", "median", "a day"],
      costs.tasks
        .slice(0, TOP)
        .map((t) => [
          t.task,
          String(t.runs),
          duration(t.median),
          perDay(t.minutesPerDay),
        ]),
    ),
    "",
    "## 8. Sources, and how to look deeper",
    ...report.sources.map(
      ({ name, what, from, until, command }) =>
        `  ${name}: ${what}; ${from} to ${until}\n    ${command}`,
    ),
    ...report.jobs
      .slice(0, 3)
      .map(({ workflow, job, event, longest }) =>
        longest
          ? `  longest ${workflow}/${job}, ${event}: ${duration(longest.seconds)} ${longest.url}`
          : "",
      ),
  ];
  return lines.join("\n");
}

/** One table of the projects, and the top costs over all of them. */
export function renderAll(reports: Report[], missing: string[]): string {
  const ranked = rank(reports);
  const of = (stat: Stat | null) =>
    stat ? [duration(stat.median), duration(stat.p90)] : ["-", "-"];
  const change = (stat: Stat | null) =>
    stat?.trend
      ? `${stat.trend.change >= 0 ? "+" : ""}${percent(stat.trend.change)}`
      : "-";
  const silent = reports
    .filter((report) => !ranked.includes(report))
    .map(({ repo }) => repo);
  const costs = allCosts(ranked);
  return [
    `# CI and CD speed of ${ranked.length} projects`,
    `Period: up to ${ranked[0]?.period.until ?? "-"}, from the time that each row says. It starts later where a project moved to this server later.`,
    ...missing.map((source) => `MISSING ${source}`),
    "",
    "## Projects, by the time that their changes wait",
    ...table(
      [
        "project",
        "from",
        "merges",
        "open to merge",
        "p90",
        "trend",
        "merge to live",
        "p90",
        "trend",
        "waited p90",
        "runner time a day",
        "failed",
        "waiting a day",
      ],
      ranked.map((r) => [
        r.repo,
        r.period.from.slice(0, 16).replace("T", " "),
        String(r.headline.openToMerge?.n ?? 0),
        ...of(r.headline.openToMerge),
        change(r.headline.openToMerge),
        ...of(r.headline.mergeToLive),
        change(r.headline.mergeToLive),
        duration(Math.max(0, ...r.jobs.map(({ waitedP90 }) => waitedP90))),
        perDay(r.headline.runnerMinutesPerDay),
        percent(
          sum(r.jobs.map(({ failureRate, runs }) => failureRate * runs)) /
            Math.max(1, sum(r.jobs.map(({ runs }) => runs))),
        ),
        perDay(waiting(r)),
      ]),
    ),
    "  waiting a day: the time of the steps on the slowest path of every change, before and after its merge, without the time before the last push.",
    ...(silent.length > 0 ? [`  nothing ran in: ${silent.join(", ")}`] : []),
    "",
    "## The largest costs of all projects",
    "By what changes wait for:",
    ...table(
      ["project", "step", "when", "a change", "a day"],
      costs.waits
        .slice(0, ROWS)
        .map((w) => [
          w.repo,
          w.stage,
          w.when,
          duration(w.secondsPerChange),
          perDay(w.minutesPerDay),
        ]),
    ),
    "By runner time, jobs:",
    ...table(
      ["project", "job", "event", "a day"],
      costs.jobs
        .slice(0, ROWS)
        .map((j) => [j.repo, j.job, j.event, perDay(j.minutesPerDay)]),
    ),
    "By runner time, tasks:",
    ...table(
      ["project", "task", "runs", "median", "a day"],
      costs.tasks
        .slice(0, ROWS)
        .map((t) => [
          t.repo,
          t.task,
          String(t.runs),
          duration(t.median),
          perDay(t.minutesPerDay),
        ]),
    ),
    "",
    `More about one project: ci-report ${ranked[0]?.repo ?? "<repo>"}`,
  ].join("\n");
}

const waiting = (report: Report) =>
  sum(report.costs.waits.map(({ minutesPerDay }) => minutesPerDay));

export const rank = (reports: Report[]) =>
  reports
    .filter(({ jobs, headline }) => jobs.length > 0 || headline.openToMerge)
    .sort(
      (a, b) =>
        waiting(b) - waiting(a) ||
        b.headline.runnerMinutesPerDay - a.headline.runnerMinutesPerDay ||
        (a.repo < b.repo ? -1 : 1),
    );

export function allCosts(reports: Report[]) {
  const most = <T extends { minutesPerDay: number }>(
    of: (report: Report) => T[],
  ) =>
    reports
      .flatMap((report) =>
        of(report).map((cost) => ({ repo: report.repo, ...cost })),
      )
      .sort(
        (a, b) =>
          b.minutesPerDay - a.minutesPerDay ||
          (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1),
      );
  return {
    waits: most(({ costs }) => costs.waits),
    jobs: most(({ costs }) => costs.jobs),
    tasks: most(({ costs }) => costs.tasks),
  };
}
