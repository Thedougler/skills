/** What the commands of `forge` share: errors, arguments, the programs they run, and the Forgejo repository they work on. */
import { execFile, spawnSync } from "node:child_process";
import { type ParseArgsOptionsConfig, parseArgs } from "node:util";

/** What an agent reads when a command can't go on: the problem, and a command that is right. */
export class Stop extends Error {
  readonly next: string;
  readonly exit: number;
  constructor(problem: string, next: string, exit = 1) {
    super(problem);
    this.next = next;
    this.exit = exit;
  }
}
/** The command itself is wrong, so nothing was changed. */
export class Usage extends Stop {
  constructor(problem: string, next: string) {
    super(problem, next, 2);
  }
}
/** A program that `forge` ran said no. `status` is that of the HTTP answer, where there was one. */
export class Refused extends Error {
  readonly status: number;
  constructor(said: string) {
    super(said);
    this.status = Number(/\bHTTP (\d{3})\b/.exec(said)?.[1] ?? 0);
  }
}

// --- Arguments ---

const text = { type: "string" } as const;
const yes = { type: "boolean" } as const;
/** The flags of every command of fgj, and `-R`, which most have. */
const EVERYWHERE = {
  hostname: text,
  config: text,
  "api-protocol": text,
  repo: { ...text, short: "R" },
  help: { ...yes, short: "h" },
} satisfies ParseArgsOptionsConfig;

/** A command's arguments. They stay as they were typed, also those that `forge` doesn't know. */
export class Args {
  readonly typed: readonly string[];
  readonly #values = new Map<string, string[]>();
  /** Which of the typed arguments make up each flag. */
  readonly #places = new Map<string, number[]>();
  readonly positionals: { value: string; index: number }[] = [];

  /** `flags` has each flag that takes a value, so that `--title --parent` is a title. */
  constructor(typed: readonly string[], flags: ParseArgsOptionsConfig) {
    this.typed = typed;
    const options: ParseArgsOptionsConfig = { ...EVERYWHERE, ...flags };
    for (const token of parseArgs({
      args: [...typed],
      options,
      strict: false,
      allowPositionals: true,
      tokens: true,
    }).tokens) {
      if (token.kind === "positional") this.positionals.push(token);
      if (token.kind !== "option") continue;
      const { name, index, inlineValue, rawName } = token;
      if (options[name]?.type === "string" && token.value === undefined)
        throw new Usage(`${rawName} needs a value`, "forge --help");
      const value =
        rawName.startsWith("--") || !inlineValue
          ? token.value
          : token.value?.replace(/^=/, "");
      this.#values.set(name, [...this.all(name), value ?? "true"]);
      this.#places.set(name, [
        ...(this.#places.get(name) ?? []),
        index,
        ...(inlineValue === false ? [index + 1] : []),
      ]);
    }
  }

  get names() {
    return [...this.#values.keys()];
  }
  all(name: string): string[] {
    return this.#values.get(name) ?? [];
  }
  last(name: string): string | undefined {
    return this.all(name).at(-1);
  }
  on(name: string): boolean {
    return !["false", undefined].includes(this.last(name));
  }
  /** The values of a flag that takes a list, as fgj reads them: `a,"b, c"`. */
  list(name: string): string[] {
    return this.all(name)
      .flatMap((value) => value.match(/"(?:[^"]|"")*"|[^,]+/g) ?? [])
      .map((one) =>
        one
          .trim()
          .replace(/^"(.*)"$/s, "$1")
          .replaceAll('""', '"'),
      )
      .filter(Boolean);
  }
  /** What was typed, without these flags. */
  without(names: readonly string[]): string[] {
    const gone = new Set(names.flatMap((name) => this.#places.get(name) ?? []));
    return this.typed.filter((_, index) => !gone.has(index));
  }
  /** The flags alone, without these. */
  flagsWithout(names: readonly string[]): string[] {
    const gone = new Set([
      ...names.flatMap((name) => this.#places.get(name) ?? []),
      ...this.positionals.map(({ index }) => index),
    ]);
    return this.typed.filter((_, index) => !gone.has(index));
  }
}

/** A list as one value of a flag: the reverse of `Args.list`. */
export const listed = (names: readonly string[]) =>
  names
    .map((name) =>
      /[",]/.test(name) ? `"${name.replaceAll('"', '""')}"` : name,
    )
    .join(",");

/** A command to paste in a shell. */
export const command = (...args: readonly string[]) =>
  args
    .map((one) =>
      /^[\w@%+=:,./-]+$/.test(one) ? one : `'${one.replaceAll("'", `'\\''`)}'`,
    )
    .join(" ");

// --- Programs ---

const GET: Record<string, string> = {
  fgj: "Install it with `go install codeberg.org/romaintb/fgj@latest`, then run `fgj auth login`",
  gh: "Install it from https://cli.github.com, then run `gh auth login`",
  jq: "Install it from https://jqlang.org, or leave out --jq",
};
const absent = (program: string) =>
  new Stop(`${program} is not installed`, GET[program] ?? `Install ${program}`);

/** Runs a program in place of `forge`: the same terminal, and the same exit code. */
export function become(program: string, args: readonly string[]): number {
  const { error, status, signal } = spawnSync(program, args, {
    stdio: "inherit",
  });
  if (error && "code" in error && error.code === "ENOENT")
    throw absent(program);
  if (error) throw error;
  if (signal) process.kill(process.pid, signal);
  return status ?? 1;
}

export function capture(
  program: string,
  args: readonly string[],
  input: string | Buffer = "",
): Promise<{ exit: number; out: string; err: string }> {
  const { promise, resolve, reject } = Promise.withResolvers<{
    exit: number;
    out: string;
    err: string;
  }>();
  const child = execFile(
    program,
    args,
    { maxBuffer: 256 * 1024 * 1024 },
    (error, out, err) => {
      if (error?.code === "ENOENT") reject(absent(program));
      else if (error && typeof error.code !== "number") reject(error);
      else resolve({ exit: Number(error?.code ?? 0), out, err });
    },
  );
  // A program that ends before it has read everything says why itself.
  child.stdin?.on("error", () => {});
  child.stdin?.end(input);
  return promise;
}

export async function run(
  program: string,
  args: readonly string[],
  input?: string | Buffer,
): Promise<string> {
  const { exit, out, err } = await capture(program, args, input);
  if (exit !== 0)
    throw new Refused(err.trim() || `${program} ended with exit code ${exit}`);
  return out;
}

/** Prints JSON as `gh` does for --json, with its --jq. */
export async function printJson(value: unknown, jq: string | undefined) {
  const tty = process.stdout.isTTY;
  process.stdout.write(
    jq === undefined
      ? `${JSON.stringify(value, null, tty ? 2 : 0)}\n`
      : await run("jq", [tty ? "-r" : "-rc", jq], JSON.stringify(value)),
  );
}

// --- Forgejo ---

/** An issue as Forgejo's API shows it. */
interface Native {
  number: number;
  title: string;
  state: string;
  body: string;
  html_url: string;
  labels: { name: string }[] | null;
  repository: { full_name: string };
}
/** `number` is 0 for an issue that is still to be created. */
export interface Issue {
  repo: string;
  number: number;
  title: string;
  state: string;
  body: string;
  url: string;
  labels: string[];
}
export interface Label {
  id: number;
  name: string;
  color: string;
  description: string;
  exclusive?: boolean;
}

/** Forgejo has no sub-issues. Here a parent has this label and depends on each child, whose text starts with `Part of #1`. */
export const PARENT = "umbrella";
export const isParent = ({ labels }: Issue) => labels.includes(PARENT);

const ISSUE_URL =
  /^https?:\/\/([^/]+)\/([^/]+\/[^/]+)\/(?:issues|pulls?)\/(\d+)/;
const REPO = /^(?:([^/\s]+)\/)?([^/\s]+\/[^/\s]+)$/;

const issueOf = ({
  number,
  title,
  state,
  body,
  html_url,
  labels,
  repository,
}: Native): Issue => ({
  repo: repository.full_name,
  number,
  title,
  state,
  body: body ?? "",
  url: html_url,
  labels: (labels ?? []).map(({ name }) => name),
});

/** The repository that a command names, by -R, by an issue's URL or by the checkout. Every request goes through fgj, which adds the login. */
export class Forgejo {
  readonly #host: string | undefined;
  readonly #settings: string[];
  #repo: Promise<string> | undefined;
  readonly #issues = new Map<string, Promise<Issue>>();

  constructor(args: Args, issue = "") {
    const url = ISSUE_URL.exec(issue);
    const given = args.last("repo");
    const named = given === undefined ? null : REPO.exec(given);
    if (given !== undefined && !named)
      throw new Usage(
        `-R takes [host/]owner/repo, got "${given}"`,
        "forge issue list -R owner/repo",
      );
    const repo = url?.[2] ?? named?.[2];
    if (repo) this.#repo = Promise.resolve(repo);
    this.#host = url?.[1] ?? named?.[1] ?? args.last("hostname");
    this.#settings = ["config", "api-protocol"].flatMap((name) =>
      args.all(name).map((value) => `--${name}=${value}`),
    );
  }

  /** The flags that name a repository in a command that is told, which has to work on the same server. */
  at(repo: string): string[] {
    return [
      "-R",
      this.#host ? `${this.#host}/${repo}` : repo,
      ...this.#settings,
    ];
  }

  fgj(args: readonly string[], input?: string | Buffer) {
    return run(
      "fgj",
      [
        ...args,
        ...(this.#host ? ["--hostname", this.#host] : []),
        ...this.#settings,
      ],
      input,
    );
  }

  /** `owner/name`. fgj says which one the checkout is, so that both work on the same. */
  repo(): Promise<string> {
    this.#repo ??= this.fgj([
      "repo",
      "view",
      "--json",
      "nameWithOwner",
      "--jq",
      ".nameWithOwner",
    ]).then((name) => name.trim());
    return this.#repo;
  }

  async api<T>(path: string, method = "GET", body?: object): Promise<T> {
    const out = await this.fgj(
      ["api", "-X", method, path, ...(body ? ["--input", "-"] : [])],
      body && JSON.stringify(body),
    );
    return JSON.parse(out.trim() || "null");
  }

  /** Null where there is none. */
  async find<T>(path: string): Promise<T | null> {
    return this.api<T>(path).catch((error) => {
      if (error instanceof Refused && error.status === 404) return null;
      throw error;
    });
  }

  /** Every entry of a list. Forgejo doesn't link to the next page of each, so `fgj api --paginate` would stop after the first. */
  async list<T>(path: string): Promise<T[]> {
    const all: T[] = [];
    for (let page = 1; ; page++) {
      const entries = await this.api<T[] | null>(
        `${path}?limit=50&page=${page}`,
      );
      if (!entries?.length) return all;
      all.push(...entries);
    }
  }

  /** An issue that a command names: `64`, `#64`, `owner/repo#64` or its URL. Each is read once, so all plans see one. */
  async issue(text: string, flag = ""): Promise<Issue> {
    const url = ISSUE_URL.exec(text);
    const [, other, short] =
      /^(?:([^/\s]+\/[^/\s#]+)?#)?(\d+)$/.exec(text) ?? [];
    const number = Number(url?.[3] ?? short ?? 0);
    const what = flag ? `${flag}: ` : "";
    if (!number)
      throw new Usage(
        `${what}"${text}" is not the number or URL of an issue`,
        "forge issue list",
      );
    const repo = url?.[2] ?? other ?? (await this.repo());
    const key = `${repo}#${number}`;
    const found =
      this.#issues.get(key) ??
      this.find<Native>(`repos/${repo}/issues/${number}`).then((native) => {
        if (native && (!url || new URL(native.html_url).host === url[1]))
          return issueOf(native);
        throw new Usage(
          `${what}there is no issue #${number} in ${repo}`,
          command("forge", "issue", "list", ...this.at(repo), "-s", "all"),
        );
      });
    this.#issues.set(key, found);
    return found;
  }

  /** The issues that these name, each once, with the name that came first. */
  async issues(
    texts: readonly string[],
    flag = "",
  ): Promise<[Issue, string][]> {
    const found = await Promise.all(
      texts.map(
        async (text): Promise<[Issue, string]> => [
          await this.issue(text, flag),
          text,
        ],
      ),
    );
    return found.filter(
      ([issue], index) =>
        found.findIndex(([other]) => other === issue) === index,
    );
  }

  async text({ repo, number }: Issue): Promise<string> {
    return (
      (await this.api<Native>(`repos/${repo}/issues/${number}`)).body ?? ""
    );
  }

  /** `dependencies`: the issues that this one waits for. `blocks`: those that wait for it. */
  async linked(
    { repo, number }: Issue,
    which: "dependencies" | "blocks",
  ): Promise<Issue[]> {
    return number
      ? (
          await this.list<Native>(`repos/${repo}/issues/${number}/${which}`)
        ).map(issueOf)
      : [];
  }

  /** The labels that an issue can have: the repository's, and its organization's. */
  async labels(repo: string): Promise<Label[]> {
    const organization = this.list<Label>(
      `orgs/${repo.split("/")[0]}/labels`,
    ).catch((error) => {
      if (error instanceof Refused && error.status === 404) return []; // The owner is a user.
      throw error;
    });
    const [own, shared] = await Promise.all([
      this.list<Label>(`repos/${repo}/labels`),
      organization,
    ]);
    return [
      ...own,
      ...shared.filter(({ name }) => !own.some((label) => label.name === name)),
    ];
  }
}
