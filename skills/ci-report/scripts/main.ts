/** The command line of `ci-report`, and its work. */
import { parseArgs } from "node:util";
import { analyse, type Report } from "./analyse.ts";
import { collect, type Period } from "./collect.ts";
import { allCosts, rank, render, renderAll } from "./render.ts";
import {
  connect,
  type NativeRepo,
  type Sources,
  Unavailable,
  type World,
} from "./sources.ts";
import { DAY, HOUR, MINUTE } from "./stats.ts";

export const EXIT = {
  success: 0,
  usage: 2,
  unavailable: 69,
  toolError: 70,
} as const;

const USAGE =
  "usage: ci-report <repo>|all [--since <time>] [--until <time>] [--json]";

const HELP = `${USAGE}

Report how fast CI and delivery are in one repository on Forgejo, or in all of them: where the time goes, what
it costs, what repeats and when it changed. It only reads, and calls no model: the same data gives the same text.

  <repo>            owner/name, or the name alone where one owner has it
  all               one ranked table of every project, and the largest costs over all of them

  --since <time>    how far back the period goes: 90m, 12h, 7d or 2w (default: 7d)
  --until <time>    the end of the period, such as 2026-12-30T12:00:00-07:00 (default: now). With it, a later call
                    gives the same report
  --json            everything as one JSON object: every change, job, task and test, where the text shows the top
  -h, --help        this help

Sections: 1 headline, 2 slowest path, 3 jobs, runners and nodes, 4 tasks and tests, 5 repeated work, 6 history,
7 largest costs, 8 sources with a command for each. A sample counts in the period in which it ended.

Trend: against the period before. A repository that moved to this server too late for that is compared half
against half, and never with what ran before the move.

Login, from the variables or from ~/.config/homelab/forgejo.env and grafana.env:
  FORGEJO_URL, FORGEJO_TOKEN     required; the scopes read:repository and read:issue
  GRAFANA_URL                    with GRAFANA_SERVICE_ACCOUNT_TOKEN, or GRAFANA_ADMIN_USER and
                                 GRAFANA_ADMIN_PASSWORD. Its data sources loki, prometheus and rollups are read
kubectl's context is read for the cores that runners request.
A source that gives no answer is named after MISSING, and the rest still prints.

The first call reads the runners' logs of the whole period, which takes Loki some seconds a day. Finished
hours stay in ~/.cache/ci-report (or XDG_CACHE_HOME), so the next call is quick.

Exit: 0 reported, 2 usage or an unknown repository, 69 Forgejo or its login is unavailable, 70 ci-report itself broke.

Examples:
  ci-report octo/shop
  ci-report shop --since 2d
  ci-report all
  ci-report shop --json | jq '.tasks[:5]'
  ci-report shop --json | jq '.changes[] | select(.number == 415)'`;

class UsageError extends Error {}

const LENGTHS: Record<string, number> = {
  m: MINUTE,
  h: HOUR,
  d: DAY,
  w: 7 * DAY,
};

function parse(args: string[], now: number) {
  const read = () => {
    try {
      return parseArgs({
        args,
        allowPositionals: true,
        options: {
          since: { type: "string", default: "7d" },
          until: { type: "string" },
          json: { type: "boolean", default: false },
          help: { type: "boolean", short: "h", default: false },
        },
      });
    } catch (error) {
      throw new UsageError(
        error instanceof Error ? error.message : String(error),
      );
    }
  };
  const { values, positionals } = read();
  const [repo, ...rest] = positionals;
  if (values.help) return { ...values, repo: "", length: 0, until: 0 };
  if (!repo) throw new UsageError("name a repository, or all");
  if (rest.length > 0)
    throw new UsageError(
      `one repository at a time, or all: got ${positionals.join(" ")}`,
    );
  const [, amount, unit = ""] = /^(\d+)([mhdw])$/.exec(values.since) ?? [];
  const length = Number(amount) * (LENGTHS[unit] ?? 0);
  if (!(length > 0))
    throw new UsageError(
      `--since takes a number with m, h, d or w, such as --since 7d, got "${values.since}"`,
    );
  // Whole minutes, as Prometheus is asked for them.
  const until =
    values.until === undefined
      ? Math.floor(now / MINUTE / 1000) * MINUTE
      : Date.parse(values.until) / 1000;
  if (values.until !== undefined && !/(?:Z|[+-]\d\d:\d\d)$/.test(values.until))
    throw new UsageError(
      `--until takes a time with its zone, such as --until 2026-12-30T12:00:00-07:00, got "${values.until}"`,
    );
  if (!Number.isFinite(until) || until * 1000 > now)
    throw new UsageError(
      `--until takes a time that has passed, such as --until 2026-12-30T12:00:00-07:00, got "${values.until}"`,
    );
  return { ...values, repo, length, until };
}

function choose(name: string, repos: NativeRepo[]): NativeRepo[] {
  const open = repos
    .filter(({ archived }) => !archived)
    .sort((a, b) => (a.full_name < b.full_name ? -1 : 1));
  if (name === "all") return open;
  const wanted = name.toLowerCase();
  const found = repos.filter(
    ({ full_name }) =>
      full_name.toLowerCase() === wanted ||
      full_name.toLowerCase().endsWith(`/${wanted}`),
  );
  if (found.length === 1) return found;
  const names = (found.length > 1 ? found : open)
    .map(({ full_name }) => full_name)
    .join(", ");
  throw new UsageError(
    found.length > 1
      ? `more than one repository is called ${name}: ${names}`
      : `no repository ${name} here. There is: ${names}`,
  );
}

/** The reports of the repositories that were here before the period's end. */
function reportOn(
  repos: NativeRepo[],
  sources: Sources,
  until: number,
  length: number,
): Promise<Report[]> {
  const here = repos
    .map((repo) => ({ repo, moved: Date.parse(repo.created_at) / 1000 }))
    .filter(({ moved }) => moved < until);
  const measured = Math.max(
    until - length,
    Math.min(...here.map(({ moved }) => moved)),
  );
  return Promise.all(
    here.map(async ({ repo, moved }) => {
      const from = Math.max(until - length, moved);
      const period: Period = {
        from,
        until,
        moved,
        measured,
        before: from - length >= moved ? from - length : null,
      };
      return analyse(await collect(repo, period, sources));
    }),
  );
}

export async function main(args: string[], world: World): Promise<number> {
  try {
    const { repo, length, until, json, help } = parse(args, world.now());
    if (help) {
      world.print(HELP);
      return EXIT.success;
    }
    const sources = await connect(world);
    const repos = choose(repo, await sources.forgejo.repos());
    const reports = await reportOn(repos, sources, until, length);
    if (repo !== "all") {
      const [report] = reports;
      if (!report)
        throw new UsageError(
          `${repos[0]?.full_name} was created on this server after that period: give a later --until`,
        );
      world.print(json ? JSON.stringify(report) : render(report));
      return EXIT.success;
    }
    // A source that is down is so for every project.
    const missing = [
      ...new Set(reports.flatMap(({ missing }) => missing)),
    ].sort();
    const ranked = rank(reports);
    world.print(
      json
        ? JSON.stringify({ projects: ranked, costs: allCosts(ranked), missing })
        : renderAll(reports, missing),
    );
    return EXIT.success;
  } catch (error) {
    if (error instanceof UsageError) {
      world.note(
        `ci-report: ${error.message}\n${USAGE}\nExample: ci-report octo/shop --since 7d\nEvery flag: ci-report --help`,
      );
      return EXIT.usage;
    }
    if (error instanceof Unavailable) {
      world.note(`ci-report: ${error.message}`);
      return EXIT.unavailable;
    }
    throw error;
  }
}
