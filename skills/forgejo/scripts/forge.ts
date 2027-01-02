#!/usr/bin/env node
/** `forge`: gh's commands on Forgejo. It adds to fgj what that lacks, and hands it everything else unchanged. */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { ParseArgsOptionsConfig } from "node:util";
import {
  Args,
  become,
  capture,
  command,
  Forgejo,
  type Issue,
  isParent,
  type Label,
  printJson,
  Refused,
  Stop,
  Usage,
} from "./fgj.ts";
import { HELP, HELPS } from "./help.ts";
import { COMMENT, CREATE, comment, create, EDIT, edit } from "./issues.ts";

const text = { type: "string" } as const;
const yes = { type: "boolean" } as const;
const JSON_FLAGS = {
  json: text,
  jq: { ...text, short: "q" },
  template: { ...text, short: "t" },
  web: { ...yes, short: "w" },
} as const;

/** `value` in place of the positional argument that is the `nth`. */
function replaced(args: Args, nth: number, value: string): string[] {
  const typed = [...args.typed];
  const index = args.positionals[nth]?.index;
  if (index !== undefined) typed[index] = value;
  return typed;
}

function noTemplate(args: Args, next: string) {
  if (args.names.includes("template"))
    throw new Usage(
      "--template doesn't work with what forge adds: use --jq",
      next,
    );
}

// --- issue view ---

interface Links {
  parent: Issue | null;
  subIssues: Issue[];
  blockedBy: Issue[];
  blocking: Issue[];
}
const LINKS: readonly string[] = [
  "parent",
  "subIssues",
  "blockedBy",
  "blocking",
] satisfies (keyof Links)[];

async function linksOf(forgejo: Forgejo, issue: Issue): Promise<Links> {
  const [needs, blocks] = await Promise.all([
    forgejo.linked(issue, "dependencies"),
    forgejo.linked(issue, "blocks"),
  ]);
  return {
    parent: blocks.find(isParent) ?? null,
    subIssues: isParent(issue) ? needs : [],
    blockedBy: isParent(issue) ? [] : needs,
    blocking: blocks.filter((one) => !isParent(one)),
  };
}

async function view(args: Args): Promise<number> {
  const number = args.positionals[2]?.value;
  const fields = args.list("json");
  const json = args.names.includes("json");
  if (
    !number ||
    args.on("web") ||
    (json && !fields.some((field) => LINKS.includes(field)))
  )
    return become("fgj", args.typed);
  const forgejo = new Forgejo(args, number);
  const issue = await forgejo.issue(number);
  if (json) {
    noTemplate(
      args,
      "forge issue view 65 --json blockedBy --jq '.blockedBy[].number'",
    );
    const theirs = fields.filter((field) => !LINKS.includes(field));
    const at = ["issue", "view", String(issue.number), "-R", issue.repo];
    const [links, rest] = await Promise.all([
      linksOf(forgejo, issue),
      theirs.length ? forgejo.fgj([...at, "--json", theirs.join(",")]) : "{}",
    ]);
    const shown = ({ repo, number, title, state, url }: Issue) => ({
      number,
      title,
      state: state.toUpperCase(),
      url,
      ...(repo !== issue.repo && { repository: repo }),
    });
    const all: Record<string, unknown> = {
      ...JSON.parse(rest),
      parent: links.parent && shown(links.parent),
      subIssues: links.subIssues.map(shown),
      blockedBy: links.blockedBy.map(shown),
      blocking: links.blocking.map(shown),
    };
    await printJson(
      Object.fromEntries(fields.map((field) => [field, all[field]])),
      args.last("jq"),
    );
    return 0;
  }
  const [links, out] = await Promise.all([
    linksOf(forgejo, issue),
    forgejo.fgj(args.typed),
  ]);
  const line = (name: string, issues: Issue[]) => {
    const each = issues.map(
      ({ repo, number, title, state }) =>
        `${repo === issue.repo ? "" : repo}#${number} ${title} (${state})`,
    );
    return each.length
      ? [`${name}: ${each.join(`\n${" ".repeat(name.length + 2)}`)}`]
      : [];
  };
  const lines = [
    ...line("Parent", links.parent ? [links.parent] : []),
    ...line("Sub-issues", links.subIssues),
    ...line("Blocked by", links.blockedBy),
    ...line("Blocking", links.blocking),
  ]
    .map((one) => `${one}\n`)
    .join("");
  // fgj writes the facts about an issue, an empty line and its text.
  const facts = out.search(/^$/m);
  process.stdout.write(out.slice(0, facts) + lines + out.slice(facts));
  return 0;
}

// --- run view ---

interface Run {
  id: number;
  index_in_repo: number;
  html_url: string;
  status: string;
}

/** A run has two numbers. That of its page goes first, as in `ci-events --run`. */
async function findRun(forgejo: Forgejo, number: string): Promise<Run> {
  const repo = await forgejo.repo();
  const list =
    /^\d+$/.test(number) &&
    (await forgejo.api<{ workflow_runs: Run[] | null }>(
      `repos/${repo}/actions/runs?run_number=${number}&page=1&limit=1`,
    ));
  const run =
    list &&
    (list.workflow_runs?.[0] ??
      (await forgejo.find<Run>(`repos/${repo}/actions/runs/${number}`)));
  if (!run)
    throw new Usage(
      `there is no run ${number} in ${repo}`,
      command("forge", "run", "list", ...forgejo.at(repo)),
    );
  return run;
}

/** The logs of the failed jobs, which ci-events gets from Loki. */
async function failedLogs(
  forgejo: Forgejo,
  run: Run,
  job: string | undefined,
): Promise<number> {
  const beside = join(
    import.meta.dirname,
    "../../ci-events/scripts/ci-events.ts",
  );
  const installed = (process.env.PATH ?? "")
    .split(delimiter)
    .some((folder) => existsSync(join(folder, "ci-events")));
  if (!installed && !existsSync(beside))
    throw new Stop(
      `the log needs ci-events, which is not installed: read it at ${run.html_url}`,
      "npx skills add Thedougler/skills -g -s ci-events -y",
    );
  const folder = mkdtempSync(join(tmpdir(), "forge-"));
  try {
    const number = String(run.index_in_repo);
    const args = [
      "--run",
      number,
      "--once",
      "--log-dir",
      folder,
      "-R",
      `${new URL(run.html_url).hostname}/${await forgejo.repo()}`,
    ];
    const { exit, out, err } = await (installed
      ? capture("ci-events", args)
      : capture(process.execPath, [beside, ...args]));
    const events = out
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    // ci-events ends a long name in `…`.
    const asked = (name: string) =>
      job === name ||
      (name.endsWith("…") && job?.startsWith(name.slice(0, -1)));
    const failed = events.filter(
      ({ event, id, job: name }) =>
        event === "job_failed" && (!job || asked(name) || job === String(id)),
    );
    for (const { job: name, log } of failed) {
      if (log)
        process.stdout.write(
          `==> ${name} <==\n${readFileSync(log, "utf8").trimEnd()}\n`,
        );
      else
        console.error(
          `forge: the log of ${name} can't be had: read it at ${run.html_url}`,
        );
    }
    if (failed.length > 0) return failed.every(({ log }) => log) ? 0 : 1;
    const why = events.at(-1)?.why ?? events.at(-1)?.error ?? err.trim();
    // Passed, or still running.
    if (exit !== 0 && exit !== 4)
      throw new Stop(
        `no log of a failed job in run ${number}: ${why}. Its page is ${run.html_url}`,
        command("ci-events", "--run", number, "--once", "-v"),
      );
    console.error(
      `No job of run ${number} has failed (${run.status}): ${run.html_url}`,
    );
    return 0;
  } finally {
    rmSync(folder, { recursive: true });
  }
}

async function runView(args: Args): Promise<number> {
  const number = args.positionals[2]?.value;
  if (!number) return become("fgj", args.typed);
  const forgejo = new Forgejo(args);
  const run = await findRun(forgejo, number);
  if (args.on("log-failed")) {
    const exit = await failedLogs(forgejo, run, args.last("job"));
    return args.on("exit-status") && run.status === "failure" ? 1 : exit;
  }
  if (args.on("log"))
    throw new Stop(
      `Forgejo's API has no logs: read them at ${run.html_url}`,
      command(
        "forge",
        "run",
        "view",
        number,
        ...forgejo.at(await forgejo.repo()),
        "--log-failed",
      ),
    );
  return become("fgj", replaced(args, 2, String(run.id)));
}

// --- label list ---

const LABEL_FIELDS = {
  color: ({ color }: Label) => color,
  description: ({ description }: Label) => description,
  id: ({ id }: Label) => String(id),
  name: ({ name }: Label) => name,
};
const isLabelField = (name: string): name is keyof typeof LABEL_FIELDS =>
  name in LABEL_FIELDS;

async function labelList(args: Args): Promise<number> {
  if (args.on("web")) return become("fgj", args.typed);
  const example =
    "forge label list --search ready --limit 10 --json name --jq '.[].name'";
  noTemplate(args, example);
  const json = args.names.includes("json");
  const fields = args.list("json");
  const unknown = fields.find((field) => !isLabelField(field));
  if (unknown !== undefined)
    throw new Usage(
      `--json has no field ${unknown}: it has ${Object.keys(LABEL_FIELDS).join(", ")}`,
      example,
    );
  if (!json && args.names.includes("jq"))
    throw new Usage("--jq needs --json", example);
  const [limit, sort, order] = [
    Number(args.last("limit") ?? 30),
    args.last("sort") ?? "created",
    args.last("order") ?? "asc",
  ];
  if (!Number.isInteger(limit) || limit < 0)
    throw new Usage(
      `--limit takes a number, got "${args.last("limit")}"`,
      example,
    );
  if (!["created", "name"].includes(sort) || !["asc", "desc"].includes(order))
    throw new Usage(
      "--sort takes created or name, and --order asc or desc",
      "forge label list --sort name --order desc",
    );

  const forgejo = new Forgejo(args);
  const repo = await forgejo.repo();
  const search = (args.last("search") ?? "").toLowerCase();
  const found = (await forgejo.labels(repo)).filter(({ name, description }) =>
    `${name}\n${description}`.toLowerCase().includes(search),
  );
  found.sort((a, b) =>
    sort === "name" ? a.name.localeCompare(b.name) : a.id - b.id,
  );
  if (order === "desc") found.reverse();
  const labels = limit ? found.slice(0, limit) : found;
  if (json)
    await printJson(
      labels.map((label) =>
        Object.fromEntries(
          fields
            .filter(isLabelField)
            .map((field) => [field, LABEL_FIELDS[field](label)]),
        ),
      ),
      args.last("jq"),
    );
  else {
    const width = Math.max(0, ...labels.map(({ name }) => name.length));
    for (const { name, color, description } of labels)
      console.log(`${name.padEnd(width)}  #${color}  ${description}`.trimEnd());
  }
  if (found.length === 0) console.error(`No label in ${repo} matches`);
  else if (labels.length < found.length)
    console.error(`${labels.length} of ${found.length} labels: -L 0 lists all`);
  return 0;
}

// --- api and auth ---

async function api(args: Args): Promise<number> {
  const path = args.positionals[1]?.value ?? "";
  if (!/\{(?:owner|repo)\}/.test(path)) return become("fgj", args.typed);
  const [owner = "", repo = ""] = (await new Forgejo(args).repo()).split("/");
  return become(
    "fgj",
    replaced(
      args,
      1,
      path.replaceAll("{owner}", owner).replaceAll("{repo}", repo),
    ),
  );
}

async function authStatus(args: Args): Promise<number> {
  if (
    ["json", "jq", "template", "show-token"].some((name) =>
      args.names.includes(name),
    )
  )
    return become("fgj", args.typed);
  const { hosts } = JSON.parse(
    await new Forgejo(args).fgj(["auth", "status", "--json", "hosts"]),
  ) as { hosts: Record<string, { tokenSource: string }[]> };
  const names = Object.keys(hosts).sort();
  if (names.length === 0)
    throw new Stop(
      "fgj is not logged in to any server",
      "fgj auth login --hostname <host>",
    );
  let exit = 0;
  for (const host of names) {
    const forgejo = new Forgejo(
      new Args([...args.without(["hostname"]), "--hostname", host], {}),
    );
    console.log(host);
    try {
      const { login } = await forgejo.api<{ login: string }>("user");
      console.log(
        `  ✓ Logged in as ${login} (${hosts[host]?.[0]?.tokenSource})`,
      );
      // The token stays in this process: a list of the account's tokens shows the end of each.
      const end = (await forgejo.fgj(["auth", "token"])).trim().slice(-8);
      const scopes = await forgejo
        .list<{ scopes: string[] | null; token_last_eight: string }>(
          `users/${login}/tokens`,
        )
        .then((tokens) =>
          tokens
            .find(({ token_last_eight }) => token_last_eight === end)
            ?.scopes?.map((scope) => `'${scope}'`)
            .join(", "),
        )
        .catch(
          (error) => `unknown, because the server says: ${message(error)}`,
        );
      console.log(
        `  - Token scopes: ${scopes ?? "unknown, because the account has no such token"}`,
      );
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      console.log(`  X Not logged in: ${error.message}`);
      exit = 1;
    }
  }
  return exit;
}

// --- Which command, and which forge ---

const COMMANDS: Record<
  string,
  { flags: ParseArgsOptionsConfig; run: (args: Args) => Promise<number> }
> = {
  "issue create": { flags: CREATE, run: create },
  "issue edit": { flags: EDIT, run: edit },
  "issue comment": { flags: COMMENT, run: comment },
  "issue view": {
    flags: { ...JSON_FLAGS, comments: { ...yes, short: "c" } },
    run: view,
  },
  "run view": {
    flags: {
      ...JSON_FLAGS,
      job: { ...text, short: "j" },
      log: yes,
      "log-failed": yes,
      "exit-status": yes,
      verbose: { ...yes, short: "v" },
    },
    run: runView,
  },
  "label list": {
    flags: {
      ...JSON_FLAGS,
      limit: { ...text, short: "L" },
      search: { ...text, short: "S" },
      sort: text,
      order: text,
    },
    run: labelList,
  },
  api: {
    flags: {
      method: { ...text, short: "X" },
      "raw-field": { ...text, short: "f" },
      field: { ...text, short: "F" },
      header: { ...text, short: "H" },
      input: text,
      jq: { ...text, short: "q" },
      template: { ...text, short: "t" },
      paginate: { ...yes, short: "p" },
      include: { ...yes, short: "i" },
    },
    run: api,
  },
  "auth status": {
    flags: {
      json: text,
      jq: text,
      template: text,
      active: { ...yes, short: "a" },
      "show-token": { ...yes, short: "t" },
    },
    run: authStatus,
  },
};

/** The flags without a value that can stand before an issue's URL. The short ones differ by command. */
const SWITCH =
  /^--(?:comments|web|dry-run|remove-parent|remove-milestone|edit-last|create-if-none|delete-last|yes|undo|squash|merge|rebase|delete-branch|admin|auto|[\w-]+=.*)$/;
const SHORT: Record<string, RegExp> = {
  view: /^-[cw]+$/,
  merge: /^-[dmrs]+$/,
  delete: /^-y$/,
  diff: /^-w$/,
  comment: /^-w$/,
  checks: /^-w$/,
};

/** The server that the command names, by -R or an issue's URL, and else the one of `origin`, is GitHub. */
function onGitHub(typed: readonly string[]): boolean {
  const isPlain = (before: string) =>
    !before.startsWith("-") ||
    SWITCH.test(before) ||
    SHORT[typed[1] as string]?.test(before);
  const url = typed.find(
    (one, index) =>
      index > 1 &&
      /^https?:\/\/[^/]+\/[^/]+\/[^/]+\/(?:issues|pull|pulls)\/\d+/.test(one) &&
      isPlain(typed[index - 1] as string),
  );
  const repo = typed.flatMap((one, index) =>
    ["-R", "--repo"].includes(one)
      ? (typed[index + 1] ?? [])
      : (/^(?:-R=?|--repo=)(.+)$/.exec(one)?.[1] ?? []),
  )[0];
  const host = /^(?:https?:\/\/)?([^/]+)\/[^/]+\/[^/]+/.exec(
    url ?? repo ?? "",
  )?.[1];
  if (host) return /^(?:www\.)?github\.com$/i.test(host);
  try {
    const origin = execFileSync("git", ["remote", "get-url", "origin"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return /^(?:\w+:\/\/)?(?:[^@/]*@)?(?:www\.|ssh\.)?github\.com[:/]/i.test(
      origin,
    );
  } catch {
    return false; // No checkout, or no `origin`.
  }
}

async function main(typed: string[]): Promise<number> {
  if (
    typed.length === 0 ||
    (["help", "-h", "--help"].includes(typed[0] as string) &&
      typed.length === 1)
  ) {
    process.stdout.write(HELP);
    return 0;
  }
  if (onGitHub(typed)) return become("gh", typed);
  const name = typed[0] === "api" ? "api" : typed.slice(0, 2).join(" ");
  const known = COMMANDS[name];
  if (!known) return become("fgj", typed);
  if (typed.at(-1) === "--json" && "json" in known.flags) {
    // fgj names its fields when none is given.
    const { err } = await capture("fgj", [...name.split(" "), "--json"]);
    const fields = [...err.matchAll(/^ {2}(\w+)$/gm)].map(
      ([, field]) => field as string,
    );
    if (fields.length > 0)
      throw new Usage(
        `--json takes fields, separated by commas: ${[...fields, ...(name === "issue view" ? LINKS : [])].sort().join(", ")}`,
        command("forge", ...typed, fields.at(-1) as string),
      );
  }
  const args = new Args(typed, known.flags);
  if (!args.on("help")) return known.run(args);
  process.stdout.write(`${HELPS[name]}\nFrom fgj, whose flags work too:\n\n`);
  return become("fgj", [...name.split(" "), "--help"]);
}

const message = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

process.exitCode = await main(process.argv.slice(2)).catch((error: unknown) => {
  const typed = process.argv.slice(2);
  const next =
    error instanceof Stop
      ? error.next
      : command(
          "forge",
          ...typed.slice(0, typed[0] === "api" ? 1 : 2),
          "--help",
        );
  console.error(`forge: ${message(error)}\n  ${next}`);
  return error instanceof Stop ? error.exit : 1;
});
