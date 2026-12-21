#!/usr/bin/env node
// GitHub REST docs this follows: docs.github.com/rest/actions/workflow-runs, /rest/actions/workflow-jobs,
// /rest/checks/runs#list-check-run-annotations, /rest/using-the-rest-api/best-practices-for-using-the-rest-api
// (conditional requests, serial requests, rate-limit headers), /rest/using-the-rest-api/using-pagination-in-the-rest-api.
/**
 * `ci-events`: follow the GitHub Actions runs of a commit, pull request or run, one JSON line per
 * event the moment GitHub shows it. What it does and prints: `HELP` below (`ci-events --help`).
 */
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs, promisify } from "node:util";

const exec = promisify(execFile);

export interface Step {
	name: string;
	number: number;
	status: string;
	conclusion: string | null;
	started_at: string | null;
	completed_at: string | null;
}

export interface Job {
	id: number;
	name: string;
	status: string;
	conclusion: string | null;
	started_at: string | null;
	completed_at: string | null;
	html_url: string;
	steps?: Step[];
}

export interface Run {
	id: number;
	name: string;
	path: string;
	event: string;
	status: string;
	conclusion: string | null;
	html_url: string;
	head_sha: string;
	head_branch: string | null;
	run_attempt: number;
	run_started_at: string;
	updated_at: string;
}

export type Event = Record<string, unknown> & { event: string };

/** Exit statuses; `HELP` lists them for the caller. */
export const EXIT = {
	success: 0,
	failure: 1,
	usage: 2,
	noRun: 3,
	timeout: 4,
	superseded: 5,
	toolError: 70,
} as const;

/** A conclusion that is not a failure. */
export const passed = (conclusion: string | null) =>
	conclusion === "success" ||
	conclusion === "skipped" ||
	conclusion === "neutral";

const failedSteps = (job: Job) =>
	(job.steps ?? []).filter(
		(step) => step.status === "completed" && !passed(step.conclusion),
	);

/**
 * The events between two readings of a run's jobs: each step that has failed since, and each job
 * that has completed since. `before` is empty on the first reading.
 */
export function changes(before: readonly Job[], now: readonly Job[]): Event[] {
	const was = new Map(before.map((job) => [job.id, job]));
	const events: Event[] = [];
	for (const job of now) {
		const old = was.get(job.id);
		const seen = new Set((old ? failedSteps(old) : []).map((s) => s.number));
		for (const step of failedSteps(job)) {
			if (seen.has(step.number) || job.status === "completed") continue;
			events.push({
				event: "step_failed",
				job: job.name,
				step: step.name,
				conclusion: step.conclusion,
				url: job.html_url,
			});
		}
		if (job.status === "completed" && old?.status !== "completed") {
			events.push({
				event: passed(job.conclusion) || job.conclusion === "cancelled"
					? "job"
					: "job_failed",
				job: job.name,
				id: job.id,
				conclusion: job.conclusion,
				secs: seconds(job.started_at, job.completed_at),
				url: job.html_url,
			});
		}
	}
	return events;
}

/** Whole seconds from one stamp to another; none when either is missing or the end comes first
 * (a rerun's skipped job keeps the earlier attempt's end). */
export function seconds(from: string | null, to: string | null): number | null {
	if (!from || !to) return null;
	const millis = Date.parse(to) - Date.parse(from);
	return millis >= 0 ? Math.round(millis / 1000) : null;
}

/** Whether a run belongs to the watch: every run, or one whose name or workflow file matches `--workflow`. */
export function wanted(run: Run, workflows: readonly string[]): boolean {
	if (workflows.length === 0) return true;
	const file = run.path.split("@")[0]?.split("/").at(-1) ?? "";
	return workflows.some((w) => w === run.name || w === file || w === run.path);
}

// A log line: `2026-11-26T09:58:01.1234567Z text`; colours are stripped.
const LINE = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d+))?Z ?(.*)$/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escapes are what it strips.
const ANSI = /\x1b\[[0-9;]*m/g;

/**
 * The last `count` lines a step wrote: the log's lines stamped within the step's start and end
 * (GitHub gives those to the second), up to its last `##[error]`, since the next step can start
 * within the step's last second. The whole log's tail when the step wrote none.
 */
export function excerpt(
	log: string,
	step: Step | undefined,
	count: number,
): string[] {
	const lines = log.split("\n").map((raw) => {
		const clean = raw.replace(ANSI, "").trimEnd();
		const match = LINE.exec(clean);
		if (!match) return { at: Number.NaN, text: clean };
		const millis = (match[2] ?? "0").padEnd(3, "0").slice(0, 3);
		return { at: Date.parse(`${match[1]}.${millis}Z`), text: match[3] ?? "" };
	});
	const from = step?.started_at ? Date.parse(step.started_at) : Number.NaN;
	const to = step?.completed_at
		? Date.parse(step.completed_at) + 1000
		: Number.NaN;
	const inStep = lines.filter((line) => line.at >= from && line.at < to);
	const chosen = (inStep.length > 0 ? inStep : lines)
		.map((line) => line.text)
		.filter((text) => text !== "");
	const end = chosen.findLastIndex((text) => text.startsWith("##[error]"));
	return chosen.slice(0, end === -1 ? undefined : end + 1).slice(-count);
}

/** The `rel="next"` URL of a `Link` header, if any. */
export function nextLink(link: string | null): string | null {
	if (!link) return null;
	for (const part of link.split(",")) {
		const match = /<([^>]+)>;\s*rel="next"/.exec(part);
		if (match?.[1]) return match[1];
	}
	return null;
}

/** The Actions run ids a commit's check runs link to, in first-seen order, each once; other apps' checks have none. */
export function runIdsFromCheckRuns(checkRuns: readonly { details_url: string | null }[]): number[] {
	const ids = new Set<number>();
	for (const { details_url } of checkRuns) {
		const match = details_url && /\/actions\/runs\/(\d+)\//.exec(details_url);
		if (match?.[1]) ids.add(Number(match[1]));
	}
	return [...ids];
}

/**
 * How long to wait before retrying a rate-limited answer (403 or 429): `retry-after` when GitHub sends it,
 * else until `x-ratelimit-reset` when the primary limit is spent, else a minute (GitHub's advice for a
 * secondary limit); null when the answer is not a rate limit.
 */
export function rateLimitWait(
	status: number,
	headers: Headers,
	now: number,
): number | null {
	if (status !== 403 && status !== 429) return null;
	const after = headers.get("retry-after");
	if (after !== null && Number(after) >= 0) return Number(after) * 1000;
	if (headers.get("x-ratelimit-remaining") === "0") {
		const reset = Number(headers.get("x-ratelimit-reset")) * 1000;
		return Math.max(reset - now, 0) + 1000;
	}
	return status === 429 ? 60_000 : null;
}

/**
 * How long the watcher keeps trying through its own network failing or GitHub's 5xx answers before
 * it calls that an outage. Counted in time, not tries: a resolver dropped `api.github.com` for about
 * 20 s on a watch meant to last an hour.
 */
const OUTAGE_MS = 5 * 60_000;
const MOST_RETRY_PAUSE_MS = 30_000;
/** The longest a rate limit is waited out before the watch gives up on it. */
const MOST_RATE_LIMIT_WAIT_MS = 15 * 60_000;

const note = (message: string) => console.error(`ci-events: ${message}`);

/**
 * A request that dies on the watcher's own network or that GitHub answers with a 5xx is tried again,
 * each pause longer, until `OUTAGE_MS` has passed; a rate-limited one waits as GitHub asks.
 */
async function fetchSurviving(
	url: string,
	init: RequestInit,
): Promise<Response> {
	const since = Date.now();
	for (let attempt = 1; ; attempt++) {
		const over = Date.now() - since >= OUTAGE_MS;
		let failure: string;
		try {
			const response = await fetch(url, init);
			const limited = rateLimitWait(
				response.status,
				response.headers,
				Date.now(),
			);
			if (limited !== null && limited <= MOST_RATE_LIMIT_WAIT_MS) {
				note(
					`${url} rate-limited (${response.status}); waiting ${Math.ceil(limited / 1000)} s`,
				);
				await sleep(limited);
				continue;
			}
			if (response.status < 500 || over) return response;
			failure = `answered ${response.status}`;
		} catch (error) {
			if (over) throw error;
			failure = error instanceof Error ? error.message : String(error);
		}
		note(
			`${url} failed (${failure}); retry ${attempt}, giving up ${Math.round((OUTAGE_MS - (Date.now() - since)) / 1000)} s from now`,
		);
		await sleep(Math.min(2000 * attempt, MOST_RETRY_PAUSE_MS));
	}
}

/** GitHub's REST API with the `gh` login, remembering each URL's ETag: a 304 costs no rate limit. */
export class Api {
	readonly #cache = new Map<string, { etag: string; body: unknown; next: string | null }>();
	readonly repo: string;
	readonly #token: string;
	readonly #base: string;
	constructor(repo: string, token: string, base = "https://api.github.com") {
		this.repo = repo;
		this.#token = token;
		this.#base = base;
	}

	#url(path: string) {
		return path.startsWith("https:")
			? path
			: `${this.#base}/repos/${this.repo}/${path}`;
	}

	#headers(extra: Record<string, string> = {}) {
		return {
			accept: "application/vnd.github+json",
			authorization: `Bearer ${this.#token}`,
			"user-agent": "ci-events",
			"x-github-api-version": "2022-11-28",
			...extra,
		};
	}

	async #page<T>(url: string): Promise<{ body: T; next: string | null }> {
		const cached = this.#cache.get(url);
		const response = await fetchSurviving(url, {
			headers: this.#headers(cached ? { "if-none-match": cached.etag } : {}),
		});
		if (response.status === 304 && cached)
			return { body: cached.body as T, next: cached.next };
		if (!response.ok) {
			throw new Error(
				`GET ${url}: ${response.status} ${(await response.text()).slice(0, 500)}`,
			);
		}
		const body = (await response.json()) as T;
		const next = nextLink(response.headers.get("link"));
		const etag = response.headers.get("etag");
		if (etag) this.#cache.set(url, { etag, body, next });
		return { body, next };
	}

	async get<T>(path: string): Promise<T> {
		return (await this.#page<T>(this.#url(path))).body;
	}

	/** Every page of a list endpoint, the items under `key` (or the body itself when it is an array). */
	async all<T>(path: string, key?: string): Promise<T[]> {
		const items: T[] = [];
		for (let url: string | null = this.#url(path); url; ) {
			const { body, next } = await this.#page<unknown>(url);
			const list = key ? (body as Record<string, T[]>)[key] : (body as T[]);
			items.push(...(list ?? []));
			url = next;
		}
		return items;
	}

	async text(path: string): Promise<string | null> {
		const response = await fetchSurviving(this.#url(path), {
			headers: this.#headers(),
		});
		return response.ok ? response.text() : null;
	}
}

interface Annotation {
	path: string;
	start_line: number;
	annotation_level: string;
	title: string | null;
	message: string;
}

const print = (event: Event) => console.log(JSON.stringify(event));

/** A failed job's diagnosis: what failed, what it reported and the end of its failing step's log. */
async function diagnose(
	api: Api,
	job: Job,
	lines: number,
	logDir: string,
): Promise<Record<string, unknown>> {
	const steps = failedSteps(job);
	const annotations = await api
		.get<Annotation[]>(`check-runs/${job.id}/annotations?per_page=50`)
		.catch(() => []);
	const log = await api.text(`actions/jobs/${job.id}/logs`);
	let path: string | null = null;
	if (log !== null) {
		await mkdir(logDir, { recursive: true });
		path = join(logDir, `${job.id}.log`);
		await writeFile(path, log.replace(ANSI, ""));
	}
	return {
		failed_steps: steps.map((step) => step.name),
		annotations: annotations
			.filter((a) => a.annotation_level === "failure")
			.slice(0, 10)
			.map((a) => ({
				at: `${a.path}:${a.start_line}`,
				title: a.title ?? "",
				message: a.message.slice(0, 2000),
			})),
		excerpt: log === null ? [] : excerpt(log, steps.at(-1), lines),
		log: path,
	};
}

const USAGE =
	"usage: ci-events [--sha <sha> | --pr <number|url> | --run <id>] [--repo <owner/repo>] [--workflow <name|file>]... [--fail-fast] [--timeout <s>] [--interval <s>] [--settle <s>] [--lines <n>] [--log-dir <dir>]";

export const HELP = `${USAGE}

Follow the GitHub Actions runs of a commit and print each event as one JSON line (NDJSON) on stdout
the moment GitHub shows it, so a failing step is seen before its run ends. Notes go to stderr.

Target (default: the local HEAD commit):
  --sha <sha>              every run of this commit
  --pr <number|url>        every run of the pull request's head; exits 5 if the head moves
  --run <id>               one run, following its reruns

Options:
  -R, --repo <owner/repo>  repository (default: GH_REPO, else the current directory's)
  -w, --workflow <w>       only runs of this workflow, by name or file (ci.yml); repeatable
      --fail-fast          exit at the first failed job, after printing its diagnosis
      --timeout <s>        give up after this many seconds (exit 4; default: none)
      --interval <s>       seconds between polls (default 5); unchanged polls are free (ETag, 304)
      --settle <s>         after every run ends, wait this long for runs they trigger (workflow_run;
                           default 10; 0 to skip)
      --lines <n>          log lines in a failure's excerpt (default 40)
      --log-dir <dir>      where failed jobs' full logs go (default: $TMPDIR/ci-events/<owner>-<repo>)
  -h, --help               this help

Events (\`event\` first):
  run            a run was found (or a rerun started): run, attempt, workflow, event, sha, url
  step_failed    a step failed; its job is still running
  job            a job ended without failing (success, skipped, neutral or cancelled)
  job_failed     a job failed: failed_steps, annotations, excerpt (the failing step's last lines)
                 and log (the whole log, saved for grep)
  run_completed  a run ended: conclusion, secs
  superseded     the pull request's head moved: sha (old), head (new)
  done           the watch ended: conclusion, sha, runs
  tool_error     ci-events itself broke; its \`fix\` says what to do

Exit: 0 every run succeeded, 1 a run failed or was cancelled, 2 usage error, 3 no run within two
minutes (nothing triggered, or the commit is not pushed), 4 --timeout reached, 5 the pull request's
head moved, 70 ci-events itself broke.

Examples:
  git push && ci-events --fail-fast
  ci-events --pr 123 --workflow ci.yml && gh pr merge 123 --squash
  ci-events --run 45891222792 --lines 80
  ci-events --sha "$(git rev-parse HEAD)" --timeout 1800 | jq -c 'select(.event == "job_failed")'
  In omp, a background bash job that wakes the agent only on what it must act on:
    bash {command: "ci-events", notify: "\\"event\\":\\"(step_failed|job_failed|superseded|done|tool_error)\\""}`;

interface Options {
	sha?: string;
	pr?: string;
	run?: string;
	repo?: string;
	workflow: string[];
	"fail-fast": boolean;
	timeout?: string;
	interval: string;
	settle: string;
	lines: string;
	"log-dir"?: string;
	help: boolean;
}

export function parse(argv: string[]): Options {
	const { values } = parseArgs({
		args: argv,
		options: {
			sha: { type: "string" },
			pr: { type: "string" },
			run: { type: "string" },
			repo: { type: "string", short: "R" },
			workflow: { type: "string", short: "w", multiple: true, default: [] },
			"fail-fast": { type: "boolean", default: false },
			timeout: { type: "string" },
			interval: { type: "string", default: "5" },
			settle: { type: "string", default: "10" },
			lines: { type: "string", default: "40" },
			"log-dir": { type: "string" },
			help: { type: "boolean", short: "h", default: false },
		},
		strict: true,
		allowPositionals: false,
	});
	const targets = [values.sha, values.pr, values.run].filter((v) => v !== undefined);
	if (targets.length > 1)
		throw new Error("give one of --sha, --pr and --run, not several");
	return values as Options;
}

/** A positive number of seconds as milliseconds, or an error naming the flag. */
function millis(flag: string, value: string, zero = false): number {
	const n = Number(value);
	if (!Number.isFinite(n) || n < 0 || (!zero && n === 0))
		throw new Error(`--${flag} takes a ${zero ? "non-negative" : "positive"} number, got "${value}"`);
	return n * 1000;
}

const PR_URL = /^https:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\/(\d+)/;

export async function main(argv: string[]): Promise<number> {
	let options: Options;
	let interval: number;
	let settle: number;
	let timeout: number | null;
	let lines: number;
	try {
		options = parse(argv);
		interval = millis("interval", options.interval);
		settle = millis("settle", options.settle, true);
		timeout = options.timeout === undefined ? null : millis("timeout", options.timeout);
		lines = millis("lines", options.lines) / 1000;
		if (options.run !== undefined && !/^\d+$/.test(options.run))
			throw new Error(`--run takes a numeric run id, got "${options.run}"`);
		if (options.sha !== undefined && !/^[0-9a-f]{7,40}$/i.test(options.sha))
			throw new Error(`--sha takes a commit SHA, got "${options.sha}"`);
	} catch (error) {
		console.error(`ci-events: ${(error as Error).message}\n${USAGE}\nExample: ci-events --pr 123`);
		return EXIT.usage;
	}
	if (options.help) {
		console.log(HELP);
		return EXIT.success;
	}

	const gh = async (...args: string[]) => (await exec("gh", args)).stdout.trim();
	let pr: number | null = null;
	let repo = options.repo ?? process.env.GH_REPO;
	if (options.pr !== undefined) {
		const url = PR_URL.exec(options.pr);
		if (url) {
			repo ??= url[1];
			pr = Number(url[2]);
		} else if (/^\d+$/.test(options.pr)) {
			pr = Number(options.pr);
		} else {
			console.error(`ci-events: --pr takes a number or a pull request URL, got "${options.pr}"\n${USAGE}`);
			return EXIT.usage;
		}
	}
	repo ??= await gh("repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner");
	const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? (await gh("auth", "token"));
	const api = new Api(repo, token);
	const logDir =
		options["log-dir"] ?? join(tmpdir(), "ci-events", repo.replace("/", "-"));

	const prHead = async () =>
		(await api.get<{ head: { sha: string } }>(`pulls/${pr}`)).head.sha;
	let sha: string | null = null;
	if (pr !== null) sha = await prHead();
	else if (options.run === undefined)
		sha = options.sha ?? (await exec("git", ["rev-parse", "HEAD"])).stdout.trim();

	const runs = new Map<number, { run: Run; jobs: Job[]; told: boolean }>();
	const started = Date.now();
	let quietSince: number | null = null;
	let busySince = 0;
	const finish = (conclusion: string, code: number, extra: Event | object = {}) => {
		print({ event: "done", conclusion, sha, runs: [...runs.keys()], ...extra });
		return code;
	};
	for (;;) {
		if (pr !== null) {
			const head = await prHead();
			if (head !== sha) {
				print({ event: "superseded", pr, sha, head });
				return finish("superseded", EXIT.superseded);
			}
		}
		const listed = options.run
			? [await api.get<Run>(`actions/runs/${options.run}`)]
			: await api.all<Run>(`actions/runs?head_sha=${sha}&per_page=100`, "workflow_runs");
		if (!options.run) {
			// The head_sha filter can miss a run GitHub has already started for the commit; the commit's check runs
			// name every Actions run that has a job, so fetch the ones the filter left out.
			const checkRuns = await api.all<{ details_url: string | null }>(
				`commits/${sha}/check-runs?per_page=100`,
				"check_runs",
			);
			const known = new Set(listed.map((run) => run.id));
			for (const id of runIdsFromCheckRuns(checkRuns))
				if (!known.has(id)) listed.push(await api.get<Run>(`actions/runs/${id}`));
		}
		const found = listed.filter((run) => wanted(run, options.workflow));
		for (const run of found) {
			let entry = runs.get(run.id);
			if (!entry || entry.run.run_attempt !== run.run_attempt) {
				// A new run, or a rerun of one already told: follow its new attempt from the start.
				entry = { run, jobs: [], told: false };
				runs.set(run.id, entry);
				quietSince = null;
				print({
					event: "run",
					run: run.id,
					attempt: run.run_attempt,
					workflow: run.name,
					trigger: run.event,
					sha: run.head_sha,
					url: run.html_url,
				});
			}
			if (entry.told) continue;
			const jobs = await api.all<Job>(
				`actions/runs/${run.id}/jobs?filter=latest&per_page=100`,
				"jobs",
			);
			for (const event of changes(entry.jobs, jobs)) {
				if (event.event !== "job_failed") {
					print(event);
					continue;
				}
				const job = jobs.find((j) => j.id === event.id) as Job;
				print({ ...event, ...(await diagnose(api, job, lines, logDir)) });
				if (options["fail-fast"]) return finish("failure", EXIT.failure, { run: run.id });
			}
			entry.jobs = jobs;
			entry.run = run;
			if (run.status === "completed") {
				entry.told = true;
				print({
					event: "run_completed",
					run: run.id,
					attempt: run.run_attempt,
					workflow: run.name,
					conclusion: run.conclusion,
					secs: seconds(run.run_started_at, run.updated_at),
					url: run.html_url,
				});
			}
		}
		const all = [...runs.values()];
		if (all.length > 0 && all.every((entry) => entry.told)) {
			// A --run watch is done when its run is; a commit's runs may still start more (workflow_run).
			quietSince ??= Date.now();
			// Each entry holds its run's latest attempt, so a rerun that passed clears an earlier attempt's failure.
			if (options.run || Date.now() - quietSince >= settle)
				return all.some((entry) => !passed(entry.run.conclusion))
					? finish("failure", EXIT.failure)
					: finish("success", EXIT.success);
		}
		// GitHub registers a push's runs within seconds; two minutes without one means none started. Under
		// --workflow, a wanted run may be a workflow_run follow-on that starts only when another run of the
		// commit ends, so the clock waits while any of its runs is unfinished, plus --settle.
		if (listed.some((run) => run.status !== "completed")) busySince = Date.now();
		if (
			all.length === 0 &&
			Date.now() - started > 120_000 &&
			Date.now() - busySince >= settle
		) {
			note(
				`no run for ${sha ?? options.run} in ${repo} after ${Math.round((Date.now() - started) / 1000)} s: nothing triggered on it (a path filter or [skip ci]), or the commit is not pushed (git push), or --workflow matches none`,
			);
			return EXIT.noRun;
		}
		if (timeout !== null && Date.now() - started >= timeout) {
			note(`--timeout reached after ${Math.round(timeout / 1000)} s; the runs go on`);
			return finish("timeout", EXIT.timeout);
		}
		await sleep(interval);
	}
}

if (import.meta.main) {
	process.exitCode = await main(process.argv.slice(2)).catch((error: unknown) => {
		// The tool's own failure: say so where the agent is listening, with what to do.
		const fix =
			"ci-events itself broke, not your CI: fix its cause in ~/.agents/skills/ci-events/scripts/ci-events.ts (tests: ci-events.test.ts beside it, `node --test`), then rerun this command.";
		const message = error instanceof Error ? error.message : String(error);
		print({ event: "tool_error", error: message, fix });
		console.error(`ci-events: ${message}\n${fix}`);
		return EXIT.toolError;
	});
}
