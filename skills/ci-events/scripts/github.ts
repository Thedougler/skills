// GitHub REST docs this follows, on docs.github.com: /rest/using-the-rest-api/best-practices-for-using-the-rest-api
// (conditional requests, serial requests), /rest/using-the-rest-api/rate-limits-for-the-rest-api and
// /rest/using-the-rest-api/troubleshooting-the-rest-api (x-accepted-github-permissions).
/** GitHub's REST API, one request at a time, within the limits every other user of the login shares. */

/** What the watcher needs from outside, so that a test can stand in for it. */
export interface World {
	env: Record<string, string | undefined>;
	/** The folder for temporary files. */
	tmp: string;
	fetch: (url: string, init?: RequestInit) => Promise<Response>;
	/** A command's stdout; rejects when it fails, with `code: "ENOENT"` when it does not exist. */
	exec: (command: string, args: string[]) => Promise<string>;
	/** Wake the watcher when the pull request changes or its event stream attaches. */
	listen?: (repo: string, pr: string, wake: () => void) => () => void;
	now: () => number;
	sleep: (ms: number, signal?: AbortSignal) => Promise<unknown>;
	random: () => number;
	print: (line: string) => void;
	note: (line: string) => void;
}

/** GitHub refused a request for good. */
export class HttpError extends Error {
	readonly status: number;
	/** The token permission the endpoint accepts, such as `actions=read`, when GitHub names it. */
	readonly permission: string | null;
	constructor(what: string, status: number, message: string, permission: string | null) {
		super(`${what}: ${status} ${message}${status === 403 && permission ? ` (the token needs ${permission})` : ""}`);
		this.status = status;
		this.permission = permission;
	}
}
/** GitHub, or the login to it, can't be used. */
export class Unavailable extends Error {}
/** The time the caller gave is over. */
export class TimeUp extends Error {}

const MINUTE = 60_000;
/** GitHub asks for an end after a number of tries, and for waits that double from a minute (`limitWait`): best practices, above. */
const SECONDARY_TRIES = 5;
/** Below this share of the hourly limit, the watch leaves the rest to others until the reset. */
const RESERVE = 0.05;

interface Answer {
	etag: string | null;
	body: unknown;
	next: string | null;
	at: number;
}

/** How long GitHub asks a refused caller to wait; null when the refusal is not about a limit. */
function limitWait(response: Response, message: string, tries: number, now: number): number | null {
	if (response.status !== 403 && response.status !== 429) return null;
	const after = response.headers.get("retry-after");
	if (after !== null && Number(after) >= 0) return Number(after) * 1000;
	if (response.headers.get("x-ratelimit-remaining") === "0")
		return Math.max(Number(response.headers.get("x-ratelimit-reset")) * 1000 - now, 0) + 1000;
	return response.status === 429 || /rate limit/i.test(message) ? MINUTE * 2 ** tries : null;
}

export class Api {
	readonly #answers = new Map<string, Answer>();
	readonly #world: World;
	readonly #token: string;
	readonly #base: string;
	readonly repo: string;
	/** When the caller's time is over. */
	deadline = Number.POSITIVE_INFINITY;
	/** Stop at `RESERVE` until the limit resets. */
	reserves = true;
	/** Null for a single look; otherwise use the watch's poll interval until GitHub answers again. */
	retryInterval: number | null = null;
	/** Counts the answers that differed from the one before. */
	changes = 0;
	/** The share of the hourly limit that is left, 0 to 1. */
	left = 1;
	#reset = 0;

	constructor(repo: string, token: string, world: World) {
		this.repo = repo;
		this.#token = token;
		this.#world = world;
		this.#base = world.env.GITHUB_API_URL ?? "https://api.github.com";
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
		this.#world.print(JSON.stringify({ event: "waiting", for: reason, secs: Math.ceil(ms / 1000) }));
		await this.pause(ms);
	}

	async #fetch(url: string, headers: Record<string, string>): Promise<{ response: Response; text: string }> {
		const what = `GET ${url.replace(`${this.#base}/`, "")}`;
		let limits = 0;
		let reported = false;
		for (;;) {
			if (this.reserves && this.left < RESERVE && this.#reset > this.#world.now()) {
				await this.#wait("GitHub's hourly limit is nearly spent", this.#reset - this.#world.now() + 1000);
				this.left = 1;
			}
			let failure: string;
			try {
				const response = await this.#world.fetch(url, {
					headers: {
						accept: "application/vnd.github+json",
						authorization: `Bearer ${this.#token}`,
						"user-agent": "ci-events",
						"x-github-api-version": "2022-11-28",
						...headers,
					},
				});
				const text = await response.text();
				const limit = Number(response.headers.get("x-ratelimit-limit"));
				if (limit > 0) {
					this.left = Number(response.headers.get("x-ratelimit-remaining")) / limit;
					this.#reset = Number(response.headers.get("x-ratelimit-reset")) * 1000;
				}
				if (response.ok || response.status === 304) return { response, text };
				const message = /"message":\s*"([^"]*)/.exec(text)?.[1] ?? "";
				const wait = limitWait(response, message, limits, this.#world.now());
				if (wait !== null) {
					if (this.retryInterval === null) throw new Unavailable(`GitHub's rate limit: ${what} ${message}`);
					if (limits++ >= SECONDARY_TRIES) throw new Unavailable(`GitHub keeps refusing: ${message || "rate limited"}`);
					await this.#wait("GitHub's rate limit", wait);
					this.left = 1;
					continue;
				}
				if (response.status === 401)
					throw new Unavailable("GitHub refuses this login (401): run `gh auth login`, or set GH_TOKEN to a valid token");
				if (response.status < 500)
					throw new HttpError(what, response.status, message, response.headers.get("x-accepted-github-permissions"));
				failure = `answered ${response.status}`;
			} catch (error) {
				if (error instanceof HttpError || error instanceof Unavailable || error instanceof TimeUp) throw error;
				const reason = error instanceof Error ? (error.cause ?? error) : error;
				failure = reason instanceof Error ? reason.message : String(reason);
			}
			const reason = `GitHub can't be reached: ${what} ${failure}`;
			if (this.retryInterval === null) throw new Unavailable(reason);
			if (reported) await this.pause(this.retryInterval);
			else await this.#wait(reason, this.retryInterval);
			reported = true;
		}
	}

	#url(path: string) {
		if (path.startsWith("https:")) return path;
		return path.startsWith("/") ? this.#base + path : `${this.#base}/repos/${this.repo}/${path}`;
	}

	/** An answer no older than `maxAge` ms. An unchanged one (304) costs nothing of the hourly limit. */
	async #answer(path: string, maxAge: number): Promise<Answer> {
		const url = this.#url(path);
		const known = this.#answers.get(url);
		if (known && this.#world.now() - known.at < maxAge) return known;
		const { response, text } = await this.#fetch(url, known?.etag ? { "if-none-match": known.etag } : {});
		if (response.status === 304 && known) {
			known.at = this.#world.now();
			return known;
		}
		this.changes++;
		const answer = {
			etag: response.headers.get("etag"),
			body: JSON.parse(text) as unknown,
			next: /<([^>]+)>;\s*rel="next"/.exec(response.headers.get("link") ?? "")?.[1] ?? null,
			at: this.#world.now(),
		};
		this.#answers.set(url, answer);
		return answer;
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
			items.push(...(key === undefined ? (body as T[]) : ((body as Record<string, T[]>)[key] ?? [])));
			url = next;
		}
		return items;
	}

	/** A text body, such as a log; GitHub redirects to where it is stored. */
	async text(path: string): Promise<string> {
		return (await this.#fetch(this.#url(path), {})).text;
	}
}

/** The answer, or null when GitHub refuses it with one of `statuses`: it has no such thing (404, 422), or the token can't read it (403). */
export async function optional<T>(answer: Promise<T>, statuses: readonly number[] = [403, 404, 422]): Promise<T | null> {
	try {
		return await answer;
	} catch (error) {
		if (error instanceof HttpError && statuses.includes(error.status)) return null;
		throw error;
	}
}
