// GitHub REST docs this follows, on docs.github.com: /rest/using-the-rest-api/best-practices-for-using-the-rest-api
// (conditional requests, serial requests, x-poll-interval, repeated errors) and
// /rest/using-the-rest-api/troubleshooting-the-rest-api (x-accepted-github-permissions).
/** GitHub's REST API, and GraphQL for what REST leaves out, one request at a time, within the limits every other user of the login shares. */
import { createHash } from "node:crypto";
import { join } from "node:path";
import { Limits } from "./limits.ts";
import type { Listener } from "./listen.ts";
import { Shared } from "./shared.ts";

/** What the watcher needs from outside, so that a test can stand in for it. */
export interface World {
  env: Record<string, string | undefined>;
  /** The folder for temporary files. */
  tmp: string;
  /** The folder for what the watches of this user share, whatever process they run in. */
  cache: string;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** A command's stdout; rejects when it fails, with `code: "ENOENT"` when it does not exist. */
  exec: (command: string, args: string[]) => Promise<string>;
  /** Wake the watcher when the pull request changes or its event stream attaches. */
  listen?: (repo: string, pr: string, wake: () => void) => Listener;
  now: () => number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<unknown>;
  random: () => number;
  print: (line: string) => void;
  note: (line: string) => void;
}

/** A server that holds repositories, and the login to it. */
export interface Forge {
  name: "GitHub" | "Forgejo";
  /** The root of its API. */
  api: string;
  /** The server's name, for one that not everybody shares. */
  host?: string;
  /** What to do when it refuses the login. */
  login: string;
}

export const github = (env: World["env"]): Forge => ({
  name: "GitHub",
  api: env.GITHUB_API_URL ?? "https://api.github.com",
  login: "run `gh auth login`, or set GH_TOKEN to a valid token",
});

/** An issue that a pull request closes: by a closing keyword in its description, or by a link. */
export interface LinkedIssue {
  repo: string;
  number: number;
  /** Null when this login can't read it. */
  open: boolean | null;
}

/** REST has no answer to this. Context7: /github/docs, "linking a pull request to an issue", "GraphQL rate limits" */
const LINKED = `query($owner: String!, $name: String!, $number: Int!) {
	repository(owner: $owner, name: $name) {
		pullRequest(number: $number) { closingIssuesReferences(first: 100) { nodes { number state repository { nameWithOwner } } } }
	}
}`;
interface Linked {
  data?: {
    repository: {
      pullRequest: {
        closingIssuesReferences: {
          nodes: {
            number: number;
            state: string;
            repository: { nameWithOwner: string };
          }[];
        };
      };
    };
  };
  errors?: { message: string }[];
}

/** The server refused a request for good. */
export class HttpError extends Error {
  readonly status: number;
  /** The token permission the endpoint accepts, such as `actions=read`, when GitHub names it. */
  readonly permission: string | null;
  constructor(
    what: string,
    status: number,
    message: string,
    permission: string | null,
  ) {
    super(
      `${what}: ${status} ${message}${status === 403 && permission ? ` (the token needs ${permission})` : ""}`,
    );
    this.status = status;
    this.permission = permission;
  }
}
/** The server, or the login to it, can't be used. */
export class Unavailable extends Error {}
/** The time the caller gave is over. */
export class TimeUp extends Error {}

/** How long an answer of 404, or another refusal of one path, holds: each one costs a request of the hourly limit. */
const REFUSED = 60_000;

/**
 * How often a watch asks again with a login that was accepted before, after waits that double from its interval: 70 s in
 * all by default. The one such refusal seen was over within seconds (2026-12-26). GitHub locks a login out after several
 * invalid requests in a short time: docs.github.com, "Authenticating to the REST API", "Failed login limit".
 */
const LOGIN_RETRIES = 3;

interface Answer {
  etag: string | null;
  /** The hash of its text. */
  print: string;
  body: unknown;
  next: string | null;
  /** How long GitHub asks a poller to wait before it asks for this again, in ms. */
  poll: number;
  at: number;
}

const hash = (text: string) =>
  createHash("sha256").update(text).digest("hex").slice(0, 32);

export class Api {
  readonly #answers = new Map<string, Answer>();
  readonly #refused = new Map<string, { error: HttpError; at: number }>();
  readonly #world: World;
  readonly #token: string;
  readonly #base: string;
  readonly #limits: Limits;
  /** The answers of every watch of this login, by the hash of their URL. */
  readonly #shared: Shared;
  readonly #start: number;
  readonly repo: string;
  readonly forge: Forge;
  /** When the caller's time is over. */
  deadline = Number.POSITIVE_INFINITY;
  /** Leave a share of the hourly limit to others. */
  reserves = true;
  /** Null for a single look; otherwise use the watch's poll interval until GitHub answers again. */
  retryInterval: number | null = null;
  /** Whether the server has accepted the login since this process started. */
  #accepted = false;
  /** Counts the answers that differed from the one before. */
  changes = 0;
  /** Counts the requests that cost some of the hourly limit: all but an unchanged answer (304). */
  paid = 0;

  constructor(
    repo: string,
    token: string,
    world: World,
    forge: Forge = github(world.env),
  ) {
    this.repo = repo;
    this.forge = forge;
    this.#token = token;
    this.#world = world;
    this.#base = forge.api;
    this.#start = world.now();
    // An answer and a limit belong to the login they were given to.
    const login = hash(`${this.#base} ${token}`);
    this.#shared = new Shared(
      join(world.cache, `answers-${login}`),
      this.#start,
    );
    this.#limits = new Limits(
      new Shared(join(world.cache, `limits-${login}`), this.#start),
      world.now,
    );
  }

  /** What to say of a failed job whose log can't be had; `url` is the job's page. */
  noLog(_url: string): string {
    return "GitHub kept no log and gave no reason";
  }

  /** Sleep, but not past the deadline. */
  async pause(ms: number, signal?: AbortSignal): Promise<void> {
    const left = this.deadline - this.#world.now();
    if (left <= 0) throw new TimeUp();
    if (!signal?.aborted && ms > 0) {
      try {
        await this.#world.sleep(Math.min(ms, left), signal);
      } catch (error) {
        if (!signal?.aborted) throw error;
      }
    }
    if (!signal?.aborted && ms >= left) throw new TimeUp();
  }

  async #wait(reason: string, ms: number) {
    this.#world.print(
      JSON.stringify({
        event: "waiting",
        for: reason,
        secs: Math.ceil(ms / 1000),
      }),
    );
    await this.pause(ms);
  }

  /** Wait for the end of a limit, and for a place among the requests of every watch of this login. */
  async #turn() {
    for (let placed = false; ; ) {
      const limit = this.#limits.held(this.reserves);
      if (limit === null) {
        // Only GitHub limits what a login may ask in a minute.
        if (placed || this.forge.name !== "GitHub") return;
        const ms = this.#limits.place();
        if (ms === 0) return;
        await this.pause(ms);
        placed = true;
        continue;
      }
      const { ms, why } = limit;
      if (this.retryInterval === null)
        throw new Unavailable(
          `${why}, so nothing was asked: ask again in ${Math.ceil(ms / 1000)} s`,
        );
      await this.#wait(why, ms);
      placed = false;
    }
  }

  /** The time between two looks that cost something, for the hourly limit to last. */
  paced(interval: number) {
    return this.#limits.paced(interval);
  }

  /** Ask with GET, or with POST when there is a `body`. */
  async #fetch(
    url: string,
    headers: Record<string, string>,
    body?: string,
  ): Promise<{ response: Response; text: string }> {
    const method = body === undefined ? "GET" : "POST";
    const what = `${method} ${url.replace(`${this.#base}/`, "")}`;
    let reported = false;
    let loginRetries = 0;
    for (;;) {
      await this.#turn();
      const asked = this.#world.now();
      let failure: string;
      try {
        const response = await this.#world.fetch(url, {
          method,
          body,
          headers: {
            accept: "application/vnd.github+json",
            authorization: `Bearer ${this.#token}`,
            "user-agent": "ci-events",
            "x-github-api-version": "2022-11-28",
            ...headers,
          },
        });
        const text = await response.text();
        this.#limits.saw(response.headers);
        if (response.status !== 304) this.paid++;
        if (response.ok || response.status === 304) {
          this.#limits.accepted(asked);
          this.#accepted = true;
          return { response, text };
        }
        const message = /"message":\s*"([^"]*)/.exec(text)?.[1] ?? "";
        const limited = this.#limits.refused(response, message, asked);
        if (limited === "stop")
          throw new Unavailable(
            `${this.forge.name} keeps refusing: ${message || "rate limited"}`,
          );
        if (limited === "wait") continue;
        if (response.status === 401) {
          const refusal = `${this.forge.name} refuses this login (401)`;
          if (
            !this.#accepted ||
            this.retryInterval === null ||
            loginRetries === LOGIN_RETRIES
          )
            throw new Unavailable(`${refusal}: ${this.forge.login}`);
          await this.#wait(
            `${refusal}, which it accepted before`,
            this.retryInterval * 2 ** loginRetries++,
          );
          continue;
        }
        if (response.status < 500)
          throw new HttpError(
            what,
            response.status,
            message,
            response.headers.get("x-accepted-github-permissions"),
          );
        failure = `answered ${response.status}`;
      } catch (error) {
        if (
          error instanceof HttpError ||
          error instanceof Unavailable ||
          error instanceof TimeUp
        )
          throw error;
        const reason = error instanceof Error ? (error.cause ?? error) : error;
        failure = reason instanceof Error ? reason.message : String(reason);
      }
      const reason = `${this.forge.name} can't be reached: ${what} ${failure}`;
      if (this.retryInterval === null) throw new Unavailable(reason);
      if (reported) await this.pause(this.retryInterval);
      else await this.#wait(reason, this.retryInterval);
      reported = true;
    }
  }

  #url(path: string) {
    if (/^https?:/.test(path)) return path;
    return path.startsWith("/")
      ? this.#base + path
      : `${this.#base}/repos/${this.repo}/${path}`;
  }

  /** The newest answer that a watch of this login has. */
  #known(url: string): Answer | undefined {
    const own = this.#answers.get(url);
    const at = this.#shared.at(hash(url));
    if (at === null || (own && own.at >= at)) return own;
    const text = this.#shared.read(hash(url));
    if (text === null) return own;
    const answer: Answer = { ...JSON.parse(text), at };
    if (answer.print !== own?.print) this.changes++;
    this.#answers.set(url, answer);
    return answer;
  }

  /**
   * An answer no older than `maxAge` ms, or than GitHub asks a poller to wait; 0 asks GitHub in any case. An unchanged one
   * (304) costs nothing of the hourly limit, so an answer from before this process still saves a request.
   */
  async #answer(path: string, maxAge: number): Promise<Answer> {
    const url = this.#url(path);
    const refused = this.#refused.get(url);
    if (refused && this.#world.now() - refused.at < REFUSED)
      throw refused.error;
    const known = this.#known(url);
    const fresh = maxAge > 0 && known && known.at >= this.#start;
    if (fresh && this.#world.now() - known.at < Math.max(maxAge, known.poll))
      return known;
    const asked = await this.#fetch(
      url,
      known?.etag ? { "if-none-match": known.etag } : {},
    ).catch((error: unknown) => {
      if (error instanceof HttpError)
        this.#refused.set(url, { error, at: this.#world.now() });
      throw error;
    });
    const { headers, status } = asked.response;
    const at = this.#world.now();
    // Forgejo has no ETags, and answers in full what has not changed.
    const print = hash(asked.text);
    if (known && (status === 304 || known.print === print)) {
      known.at = at;
      this.#shared.confirm(hash(url), at);
      return known;
    }
    this.changes++;
    const answer = {
      etag: headers.get("etag"),
      print,
      body: JSON.parse(asked.text) as unknown,
      next:
        /<([^>]+)>;\s*rel="next"/.exec(headers.get("link") ?? "")?.[1] ?? null,
      poll: Number(headers.get("x-poll-interval")) * 1000,
    };
    this.#shared.write(hash(url), JSON.stringify(answer), at);
    this.#answers.set(url, { ...answer, at });
    return { ...answer, at };
  }

  /** `path` is below the repository, or starts with `/` for the API's root. */
  async get<T>(path: string, maxAge = 0): Promise<T> {
    return (await this.#answer(path, maxAge)).body as T;
  }

  /** Every page of a list, whose items are under `key`. */
  async list<T>(path: string, key?: string, maxAge = 0): Promise<T[]> {
    const items: T[] = [];
    for (let url: string | null = path; url; ) {
      const { body, next } = await this.#answer(url, maxAge);
      items.push(
        ...(key === undefined
          ? (body as T[])
          : ((body as Record<string, T[]>)[key] ?? [])),
      );
      url = next;
    }
    return items;
  }

  /** The issues that a pull request closes. */
  async linkedIssues(pr: string): Promise<LinkedIssue[]> {
    const [owner, name] = this.repo.split("/");
    // A GitHub Enterprise Server has REST at /api/v3 and GraphQL at /api/graphql.
    const url = `${this.#base.replace(/\/v3$/, "")}/graphql`;
    const { response, text } = await this.#fetch(
      url,
      {},
      JSON.stringify({
        query: LINKED,
        variables: { owner, name, number: Number(pr) },
      }),
    );
    const { data, errors }: Linked = JSON.parse(text);
    // GraphQL refuses with a status of 200.
    if (errors || !data)
      throw new HttpError(
        "POST graphql",
        response.status,
        errors?.[0]?.message ?? "no data",
        null,
      );
    const { nodes } = data.repository.pullRequest.closingIssuesReferences;
    return nodes.map(({ number, state, repository }) => ({
      repo: repository.nameWithOwner,
      number,
      open: state === "OPEN",
    }));
  }

  /** A text body, such as a log; GitHub redirects to where it is stored. */
  async text(path: string): Promise<string> {
    return (await this.#fetch(this.#url(path), {})).text;
  }
}

/** The answer, or null when GitHub refuses it with one of `statuses`: it has no such thing (404, 422), or the token can't read it (403). */
export async function optional<T>(
  answer: Promise<T>,
  statuses: readonly number[] = [403, 404, 422],
): Promise<T | null> {
  try {
    return await answer;
  } catch (error) {
    if (error instanceof HttpError && statuses.includes(error.status))
      return null;
    throw error;
  }
}
