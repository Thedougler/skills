/** Follow one change from its CI to its rollout: what each stage waits for, and when the watch ends. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { commits, type Kustomization, rollout } from "./flux.ts";
import { Api, HttpError, optional, TimeUp, Unavailable, type World } from "./github.ts";
import { rollout as imageRollout, releases, WORKLOADS, type Workload } from "./image.ts";
import { EXIT, HELP, type Options, type Pending, parse, STAGES, type Stage, UsageError, usage, type Verdict } from "./options.ts";
import { type Merge, named, type Place, Report, short } from "./report.ts";
import { failed, passed, type Run, Runs, SLOW } from "./runs.ts";

interface Pull {
	number: number;
	state: string;
	merged: boolean;
	merged_at: string;
	merge_commit_sha: string;
	draft: boolean;
	/** Null while GitHub works it out. */
	mergeable: boolean | null;
	mergeable_state: string;
	auto_merge: object | null;
	head: { sha: string; ref: string; repo: { full_name: string } | null };
	base: { ref: string; repo: { default_branch: string } };
}
interface Ref {
	object: { sha: string };
}
/** What a project's `.github/ci-events.json` says live means. */
interface Live {
	branch?: string;
	flux?: boolean;
	/** The image that carries the project to a cluster, and the workflow file that builds it on the default branch. */
	image?: string;
	workflow?: string;
}

/** The target does not exist, or this login can't see it. */
class NotFound extends Error {}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** How long GitHub may take to register the runs of a push. */
const RUNS_APPEAR = 2 * MINUTE;
/** How long a merge or a promotion may show no sign of starting. */
const NOBODY_MOVES = 5 * MINUTE;
/** How long a rollout may stand still: longer than a health check may take. */
const ROLLOUT_STANDS = 20 * MINUTE;
/** How long a cluster may take to pick up a release: another repository's pull request may have to carry it there. */
const RELEASE_ARRIVES = 60 * MINUTE;
/** GitHub's API shows a push up to about a second late: a watch started right after one looks at the head again. */
const PUSH_APPEARS = 4 * SECOND;
const NOT_VISIBLE_YET = [2 * SECOND, 4 * SECOND, 8 * SECOND, 16 * SECOND];
/** How long an answer to `--status` may take. */
const ANSWER_WITHIN = 30 * SECOND;
const KUBECTL_TRIES = 3;
const CONFIG = ".github/ci-events.json";
const EXAMPLE = '{"live": {"branch": "deploy", "flux": true}} or {"live": {"image": "ghcr.io/owner/app", "workflow": "image.yml"}}';

class Watch {
	readonly #world: World;
	readonly #options: Options;
	readonly #api: Api;
	readonly #report: Report;
	readonly #runs: Runs;
	readonly #place: Place;
	readonly #contained = new Map<string, boolean>();
	#stages: Stage[] = ["ci"];
	#live: Live = {};
	#pr: string | undefined;
	#pull: Pull | null = null;
	/** The commit the last passed stage was reached with. */
	#reached = "";
	#rolloutSaid = "";
	#kubectlFailures = 0;
	#slow = false;

	constructor(world: World, options: Options, api: Api, head: string) {
		this.#world = world;
		this.#options = options;
		this.#api = api;
		this.#pr = options.pr;
		this.#place = { stage: "ci", since: world.now(), head, merge: null };
		const folder = options.logDir ?? join(world.tmp, "ci-events", api.repo.replace("/", "-"));
		const target = options.pr ? `pr-${options.pr}` : options.run ? `run-${options.run}` : `sha-${head}`;
		const name = [target, options.until, ...options.workflow].join("-");
		this.#report = new Report(world, folder, name, this.#place, options.status);
		this.#runs = new Runs(world, options, api, this.#report);
	}

	/** How long this stage has waited since `from`, or since the watch reached it. */
	#waited(from = 0) {
		return this.#world.now() - Math.max(this.#place.since, from);
	}

	async #enter(stage: Stage) {
		this.#place.stage = stage;
		this.#place.since = this.#world.now();
		this.#runs.jobsOpen = false;
		await this.#report.remember();
	}

	// --- Where the change is ---

	/** Retry what GitHub does not show yet: it lags for seconds behind a push or a new pull request. */
	async #visible<T>(what: string, ask: () => Promise<T>): Promise<T> {
		for (const wait of this.#options.status ? NOT_VISIBLE_YET.slice(0, 2) : NOT_VISIBLE_YET) {
			const found = await optional(ask(), [404, 422]);
			if (found !== null) return found;
			await this.#api.pause(wait);
		}
		const found = await optional(ask(), [404, 422]);
		if (found === null) throw new NotFound(`${what} is not in ${this.#api.repo}, or this login can't see it`);
		return found;
	}

	/** Find the pull request's head: the tip of its branch, since the pull request itself lags behind a push. */
	async #locate(maxAge: number) {
		if (!this.#pr) return;
		const pull = await this.#visible(`pull request ${this.#pr}`, () => this.#api.get<Pull>(`pulls/${this.#pr}`, maxAge));
		this.#pull = pull;
		const { sha, ref, repo } = pull.head;
		if (pull.merged) {
			this.#place.head ||= sha;
			if (this.#place.stage === "ci" && this.#stages.includes("merged")) await this.#enter("merged");
			return;
		}
		const branch = ref.split("/").map(encodeURIComponent).join("/");
		const read = async (age: number) =>
			repo && (await optional(this.#api.get<Ref>(`/repos/${repo.full_name}/git/ref/heads/${branch}`, age)));
		const was = this.#place.head;
		let tip = await read(maxAge);
		if (!was && !this.#options.status) {
			await this.#api.pause(PUSH_APPEARS);
			tip = await read(0);
		}
		const head = tip ? tip.object.sha : sha;
		if (head === was) return;
		this.#place.head = head;
		await this.#enter("ci");
		await this.#report.tell(`head:${head}`, "head", { sha: short(head), pr: pull.number, ...(was ? { was: short(was) } : {}) });
	}

	/** GitHub has worked out, for this head, that it conflicts with its base. */
	#conflicts() {
		return this.#pull?.mergeable === false && this.#pull.head.sha === this.#place.head;
	}

	/** Find a commit's place on the way: its pull request, or the default branch when it is on it already. */
	async #placeCommit() {
		const { until, status, run } = this.#options;
		if (this.#pr || run) return;
		const given = this.#place.head;
		if (given.length < 40)
			this.#place.head = (await this.#visible(`commit ${given}`, () => this.#api.get<{ sha: string }>(`commits/${given}`))).sha;
		if (until === "ci" && !status) return;
		const { head } = this.#place;
		const pulls = await this.#visible(`commit ${short(head)}`, () => this.#api.get<Pull[]>(`commits/${head}/pulls`));
		const own = pulls.find((pull) => pull.head.sha === head || (pull.state === "open" && pull.merge_commit_sha !== head));
		if (own) {
			this.#pr = String(own.number);
			this.#place.head = "";
			return;
		}
		const { default_branch: branch } = await this.#api.get<{ default_branch: string }>(`/repos/${this.#api.repo}`);
		const { commit } = await this.#api.get<{ commit: { committer: { date: string } } }>(`commits/${head}`);
		const tip = await this.#api.get<Ref>(`git/ref/heads/${branch}`);
		this.#place.merge = { sha: head, at: commit.committer.date, branch };
		if (await this.#contains(tip.object.sha)) this.#place.stage = "main";
		else this.#place.merge = null;
	}

	/** Read what the project calls live, and settle which stages this change goes through. */
	async #plan() {
		const { until, status, config, run } = this.#options;
		const last = STAGES.indexOf(status ? "live" : until);
		if (last > STAGES.indexOf("main") && !run) this.#live = await this.#readConfig(config);
		if (until === "promoted" && !this.#live.branch)
			throw new UsageError(`--until promoted needs the project to name its deploy branch in ${CONFIG}: ${EXAMPLE}`);
		// A commit without a pull request that is not on the default branch goes no further than its own CI.
		const goesOn = this.#pr !== undefined || this.#place.merge !== null;
		const applies: Record<Stage, boolean> = {
			ci: true,
			merged: this.#pr !== undefined,
			main: goesOn,
			promoted: goesOn && this.#live.branch !== undefined,
			live: goesOn && (this.#live.flux === true || this.#live.image !== undefined),
		};
		this.#stages = STAGES.filter((stage, i) => i <= last && applies[stage]);
	}

	async #readConfig(file: string | undefined): Promise<Live> {
		const text =
			file === undefined
				? await optional(this.#api.get<{ content: string }>(`contents/${CONFIG}`)).then(
						(found) => found && Buffer.from(found.content, "base64").toString(),
					)
				: await readFile(file, "utf8").catch(() => {
						throw new UsageError(`--config: can't read ${file}`);
					});
		if (text === null) return {};
		let live: Live;
		try {
			({ live = {} } = JSON.parse(text));
		} catch {
			throw new UsageError(`${file ?? CONFIG} is not JSON like ${EXAMPLE}`);
		}
		const { branch, flux, image, workflow } = live;
		const strings = [branch, image, workflow].every((value) => ["undefined", "string"].includes(typeof value));
		const oneWay = image === undefined ? workflow === undefined : workflow !== undefined && branch === undefined && flux === undefined;
		if (!strings || !["undefined", "boolean"].includes(typeof flux) || !oneWay)
			throw new UsageError(`${file ?? CONFIG} is not like ${EXAMPLE}`);
		return live;
	}

	/** The merged change; every stage after `merged` has one. */
	get #merge(): Merge {
		if (!this.#place.merge) throw new Error(`the stage ${this.#place.stage} was reached without a merge`);
		return this.#place.merge;
	}

	/** Whether `commit`, which may be abbreviated, contains the merged change. */
	async #contains(commit: string): Promise<boolean> {
		const change = this.#merge.sha;
		if (change.startsWith(commit)) return true;
		const known = this.#contained.get(commit);
		if (known !== undefined) return known;
		// 404: a commit of another repository.
		const compared = await optional(this.#api.get<{ status: string }>(`compare/${change}...${commit}`), [404]);
		const contained = compared?.status === "ahead" || compared?.status === "identical";
		this.#contained.set(commit, contained);
		return contained;
	}

	// --- The stages ---

	async #ci(): Promise<Verdict> {
		const { run: only, failFast } = this.#options;
		let listed: Run[];
		if (only) {
			const run = await this.#visible(`run ${only}`, () => this.#api.get<Run>(`actions/runs/${only}`));
			this.#place.head = run.head_sha;
			listed = [run];
		} else listed = await this.#runs.of(this.#place.head);
		const runs = this.#runs.wanted(listed);
		const doing = await this.#runs.follow(runs);
		if (runs.length === 0) return this.#noRun(listed);
		const broken = runs.filter((run) => this.#runs.hasFailedJob(run));
		if (failFast && broken.length > 0) return { is: "failed", why: `${this.#runs.failures(broken)} failed` };
		const open = runs.filter((run) => run.status !== "completed");
		if (runs.some((run) => run.conclusion === "action_required") || (open.length > 0 && open.every((run) => run.status === "waiting")))
			return { is: "blocked", why: "a run waits for someone's approval on GitHub" };
		if (open.length > 0) return doing;
		if (!only) {
			if (!this.#runs.settled(listed)) return { is: "pending", state: "waiting", why: "every run ended; waiting for runs they start" };
			if (await this.#runs.findUnlisted(this.#place.head, listed)) return this.#ci();
		}
		const bad = runs.filter((run) => !passed(run.conclusion));
		if (bad.some(failed)) return { is: "failed", why: `${this.#runs.failures(bad.filter(failed))} failed` };
		if (bad.length > 0) return { is: "failed", conclusion: "cancelled", why: `${named(bad.map((run) => run.name))} was cancelled` };
		return { is: "passed", sha: this.#place.head };
	}

	async #noRun(others: readonly Run[]): Promise<Verdict> {
		const { head } = this.#place;
		// https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request
		if (this.#conflicts())
			return { is: "blocked", why: "the pull request has a merge conflict, so GitHub starts no run: merge its base branch into it" };
		if (!this.#pr) await this.#visible(`commit ${short(head)}`, () => this.#api.get(`commits/${head}`, Number.POSITIVE_INFINITY));
		const workflows = await optional(this.#api.get<{ total_count: number }>("actions/workflows?per_page=1", Number.POSITIVE_INFINITY));
		if (workflows?.total_count !== 0) {
			// Under --workflow, the wanted run may start only when another one ends.
			if (others.some((run) => run.status !== "completed")) this.#place.since = this.#world.now();
			if (this.#waited() < RUNS_APPEAR) return { is: "pending", state: "waiting", why: "no workflow run for this commit yet" };
			if (await this.#runs.findUnlisted(head, others)) return this.#ci();
		}
		if (this.#stages.length > 1) return { is: "passed", sha: head, runs: 0 };
		if (workflows?.total_count === 0) return { is: "no_run", why: "the repository has no workflow" };
		return {
			is: "no_run",
			why: `no run for ${short(head)} in 2 minutes: nothing is triggered by it (a path filter, [skip ci]), or --workflow matches none`,
		};
	}

	async #merged(): Promise<Verdict> {
		const pull = this.#pull;
		if (!pull) throw new Error("the pull request was not read");
		const { default_branch } = pull.base.repo;
		const elsewhere = pull.base.ref !== default_branch;
		if (pull.merged) {
			this.#place.merge = { sha: pull.merge_commit_sha, at: pull.merged_at, branch: pull.base.ref };
			if (!elsewhere || this.#stages.at(-1) === "merged") return { is: "passed", sha: pull.merge_commit_sha };
			return { is: "blocked", why: `merged into ${pull.base.ref}, not ${default_branch}: it goes on when that branch is merged` };
		}
		if (pull.state === "closed") return { is: "blocked", why: "the pull request was closed without a merge" };
		if (pull.draft) return { is: "blocked", why: "the pull request is a draft", next: `gh pr ready ${pull.number} -R ${this.#api.repo}` };
		if (this.#conflicts()) return { is: "blocked", why: "the pull request has a merge conflict: merge its base branch into it" };
		const facts = `merge state: ${pull.mergeable_state}${elsewhere ? `, base: ${pull.base.ref}` : ""}`;
		const waiting = (why: string): Verdict => ({ is: "pending", state: "waiting", why: `CI passed, not merged yet; ${why}` });
		if (pull.auto_merge) return waiting(`auto-merge is on (${facts})`);
		if (this.#waited() < NOBODY_MOVES || this.#options.status) return waiting(facts);
		const groups = await optional(this.#api.list<Run>("actions/runs?event=merge_group&per_page=30", "workflow_runs"));
		const queue = (groups ?? []).filter((run) => run.head_branch?.includes(`/pr-${pull.number}-`));
		if (queue.some((run) => run.status !== "completed")) return waiting("it is in the merge queue");
		const checks =
			(await optional(
				this.#api.list<{ name: string; status: string; completed_at: string | null }>(
					`commits/${this.#place.head}/check-runs?per_page=100`,
					"check_runs",
				),
			)) ?? [];
		const open = checks.filter((check) => check.status !== "completed").map((check) => check.name);
		if (open.length > 0) return waiting(`still running: ${named(open)}`);
		const moved = Math.max(lastEnd(queue), latest(checks.map((check) => check.completed_at)));
		if (this.#waited(moved) < NOBODY_MOVES) return waiting(facts);
		return {
			is: "blocked",
			why: `CI passed, but not merged in ${Math.round(this.#waited() / MINUTE)} minutes (${facts}): nothing merges it by itself`,
		};
	}

	/** The default branch's CI, on the merge or on a newer commit: a newer push can replace the merge's own run. */
	async #main(): Promise<Verdict> {
		const { sha, at, branch } = this.#merge;
		const promotes = this.#stages.includes("promoted");
		// An unrelated red run on the default branch doesn't hold back a change that is promoted already.
		const tip = promotes && (await this.#promotedTo());
		if (tip) return { is: "passed", sha: tip };
		const byCommit = new Map<string, Run[]>();
		for (const run of await this.#runs.since(branch, "push", at)) byCommit.set(run.head_sha, [...(byCommit.get(run.head_sha) ?? []), run]);
		const groups: { commit: string; runs: Run[] }[] = [];
		for (const [commit, all] of byCommit) {
			const runs = this.#runs.wanted(all);
			if (runs.length > 0 && (await this.#contains(commit))) groups.push({ commit, runs });
		}
		if (groups.length === 0) {
			if (this.#world.now() - Date.parse(at) < RUNS_APPEAR)
				return { is: "pending", state: "waiting", why: `no run on ${branch} for the merge yet` };
			return { is: "passed", sha, runs: 0 };
		}
		const green = groups.filter(({ runs }) => runs.every((run) => run.status === "completed" && passed(run.conclusion)));
		const settled = green.find(({ runs }) => this.#runs.settled(runs));
		if (settled) return { is: "passed", sha: settled.commit };
		const open = groups.find(({ runs }) => runs.some((run) => run.status !== "completed"));
		const red = groups.filter(({ runs }) => runs.some(failed));
		const doing = await this.#runs.follow([...red, ...(open ? [open] : [])].flatMap(({ runs }) => runs));
		if (open) return { ...doing, why: `on ${branch} at ${short(open.commit)}: ${doing.why}` };
		const ending = green.at(-1);
		if (ending)
			return {
				is: "pending",
				state: "waiting",
				why: `CI on ${branch} passed at ${short(ending.commit)}; waiting for runs it starts`,
			};
		const last = red.at(-1);
		if (last) {
			// One workflow failed and another passed: a promotion that needs only the other may still follow.
			const mixed = promotes && last.runs.some((run) => passed(run.conclusion));
			const why = `CI on ${branch} failed at ${short(last.commit)}: ${this.#runs.failures(last.runs.filter(failed))}`;
			return this.#runs.settled(last.runs, mixed ? MINUTE : undefined) ? { is: "failed", why } : { is: "pending", state: "waiting", why };
		}
		const why = `no run on ${branch} has passed with the change: the last was cancelled, and none has replaced it`;
		const waits = this.#waited(lastEnd(groups.flatMap(({ runs }) => runs))) < NOBODY_MOVES || this.#options.status;
		return waits ? { is: "pending", state: "waiting", why } : { is: "blocked", why };
	}

	/** The deploy branch's commit, once it contains the change. */
	async #promotedTo(): Promise<string | null> {
		const { object } = await this.#api.get<Ref>(`git/ref/heads/${this.#live.branch}`);
		return (await this.#contains(object.sha)) ? object.sha : null;
	}

	async #promoted(): Promise<Verdict> {
		const tip = await this.#promotedTo();
		if (tip) return { is: "passed", sha: tip };
		const { at, branch } = this.#merge;
		const runs: Run[] = [];
		for (const run of this.#runs.wanted(await this.#runs.since(branch, "workflow_run", at)))
			if (await this.#contains(run.head_sha)) runs.push(run);
		const doing = await this.#runs.follow(runs);
		if (runs.some((run) => run.status !== "completed")) return doing;
		const red = runs.filter(failed);
		if (red.length > 0 && this.#runs.settled(red))
			return { is: "failed", why: `not promoted to ${this.#live.branch}: ${named(red.map((run) => run.name))} failed` };
		const why = `CI passed on ${branch}, and ${this.#live.branch} does not contain the change yet`;
		const waits = this.#waited(lastEnd(runs)) < NOBODY_MOVES || this.#options.status;
		return waits ? { is: "pending", state: "waiting", why } : { is: "blocked", why };
	}

	/** The cluster's objects of these kinds; a verdict when they can't be read. */
	async #cluster<T>(kinds: string): Promise<T[] | Verdict> {
		try {
			const args = ["get", kinds, "-A", "-o", "json", "--request-timeout=10s"];
			const { items } = JSON.parse(await this.#world.exec("kubectl", args));
			this.#kubectlFailures = 0;
			return items;
		} catch (error) {
			const absent = isAbsent(error);
			const reason = absent ? "kubectl is not installed" : `kubectl can't read the cluster: ${lastLine(error)}`;
			// A cluster can be away for a moment; a missing command is missing.
			if (!absent && !this.#options.status && ++this.#kubectlFailures < KUBECTL_TRIES)
				return { is: "pending", state: "waiting", why: reason };
			return { is: "blocked", why: `${this.#stages.at(-2)} passed, but the rollout is not observable from here: ${reason}` };
		}
	}

	/** Which of these commits contain the change, for a verdict that asks more than once. */
	async #containing(all: Iterable<string>) {
		const contained = new Set<string>();
		for (const commit of all) if (await this.#contains(commit)) contained.add(commit);
		return (commit: string) => contained.has(commit);
	}

	/** Wait for a rollout as long as it moves: `limit` is how long it may stand still. */
	async #moving(verdict: Pending, limit: number): Promise<Verdict> {
		if (this.#rolloutSaid && this.#rolloutSaid !== verdict.why) {
			this.#place.since = this.#world.now();
			await this.#report.remember();
		}
		this.#rolloutSaid = verdict.why;
		return this.#waited() < limit || this.#options.status
			? verdict
			: { is: "blocked", why: `the rollout stands still: ${verdict.why}` };
	}

	async #fluxRollout(): Promise<Verdict> {
		const items = await this.#cluster<Kustomization>("kustomizations.kustomize.toolkit.fluxcd.io");
		if (!Array.isArray(items)) return items;
		const verdict = rollout(items, this.#live.branch ?? this.#merge.branch, await this.#containing(commits(items)));
		return verdict.is === "pending" ? this.#moving(verdict, ROLLOUT_STANDS) : verdict;
	}

	async #imageRollout(image: string): Promise<Verdict> {
		const { workflow } = this.#live;
		const { at, branch } = this.#merge;
		const builds: Run[] = [];
		for (const run of await this.#runs.since(branch, "push", at))
			if (run.path.endsWith(`/${workflow}`) && run.conclusion !== "skipped" && (await this.#contains(run.head_sha))) builds.push(run);
		// The workflow's path filter left the change out.
		if (builds.length === 0) return { is: "passed", why: `${workflow} built no image for the change, so there is nothing to roll out` };
		if (!builds.some((run) => run.conclusion === "success")) {
			const doing = await this.#runs.follow(builds);
			if (builds.some((run) => run.status !== "completed")) return doing;
			return { is: "failed", why: `no release has the change: ${workflow} did not pass on ${branch}` };
		}
		const items = await this.#cluster<Workload>(WORKLOADS);
		if (!Array.isArray(items)) return items;
		const running = releases(items, image, branch);
		const verdict = imageRollout(running, image, await this.#containing(running.map(({ commit }) => commit)));
		return verdict.is === "pending" ? this.#moving(verdict, RELEASE_ARRIVES) : verdict;
	}

	async #ask(): Promise<Verdict> {
		const stages: Record<Stage, () => Promise<Verdict>> = {
			ci: () => this.#ci(),
			merged: () => this.#merged(),
			main: () => this.#main(),
			promoted: () => this.#promoted(),
			live: () => (this.#live.image ? this.#imageRollout(this.#live.image) : this.#fluxRollout()),
		};
		try {
			return await stages[this.#place.stage]();
		} catch (error) {
			// After the merge, a missing permission ends what can be seen, not the change.
			if (error instanceof HttpError && this.#place.merge)
				return { is: "blocked", why: `${this.#place.stage} is not observable with this login: ${error.message}` };
			throw error;
		}
	}

	// --- The watch ---

	/** The verdict on the first stage that has not passed; the last stage's when all have. */
	async #judge(): Promise<Verdict> {
		for (;;) {
			const { stage, head } = this.#place;
			await this.#locate(stage === "merged" ? 0 : SLOW);
			const verdict = await this.#ask();
			// The end of an old head is not the end: look for a push that the last look missed.
			if (stage === "ci" && verdict.is !== "pending") await this.#locate(0);
			if (this.#place.head !== head || this.#place.stage !== stage) continue;
			if (verdict.is !== "passed") return verdict;
			this.#reached = verdict.sha ?? this.#reached;
			const next = this.#stages[this.#stages.indexOf(stage) + 1];
			if (!next) return verdict;
			const { is: _, sha, ...facts } = verdict;
			await this.#report.tell(`passed:${stage}:${sha}`, "passed", { stage, sha: short(this.#reached), ...facts });
			await this.#enter(next);
		}
	}

	/** How long to wait before the next look: longer when others need GitHub's limit, or when nothing happens for long. */
	#interval(quiet: number) {
		const { left } = this.#api;
		const slow = left < 0.2;
		if (slow && !this.#slow)
			this.#report.print("waiting", { for: `GitHub's hourly limit: ${Math.round(left * 100)}% is left, so each look waits`, secs: 60 });
		this.#slow = slow;
		const interval = slow ? Math.max(this.#options.interval, MINUTE) : this.#options.interval * (left < 0.5 ? 2 : 1);
		return Math.max(interval, quiet > 10 * MINUTE ? SLOW : 0) * (0.9 + 0.2 * this.#world.random());
	}

	async start() {
		const { status, timeout } = this.#options;
		this.#api.deadline = this.#world.now() + (status ? ANSWER_WITHIN : timeout);
		this.#api.reserves = !status;
		await this.#placeCommit();
		await this.#plan();
	}

	/** Ask once where the change stands. */
	async answer(): Promise<number> {
		const verdict = await this.#judge();
		const { stage, head, merge } = this.#place;
		this.#report.print("status", {
			pr: this.#pr && Number(this.#pr),
			sha: short(merge?.sha ?? head),
			// All stages of a merged change passed: it is live. A change without a merge ends at its CI.
			stage: verdict.is === "passed" && merge ? "live" : stage,
			state: verdict.is === "pending" ? verdict.state : verdict.is,
			...("why" in verdict ? { why: verdict.why } : {}),
			...("next" in verdict ? { next: verdict.next } : {}),
		});
		return EXIT.success;
	}

	async watch(): Promise<number> {
		const { until } = this.#options;
		await this.#report.recall(this.#stages);
		if (!this.#pr && this.#place.stage === "ci" && this.#place.head)
			await this.#report.tell(`head:${this.#place.head}`, "head", { sha: short(this.#place.head) });
		let changes = -1;
		let changed = this.#world.now();
		let why: string | undefined;
		try {
			for (;;) {
				const verdict = await this.#judge();
				if (verdict.is !== "pending") return await this.#end(verdict);
				why = verdict.why;
				if (this.#api.changes !== changes) changed = this.#world.now();
				changes = this.#api.changes;
				await this.#api.pause(this.#interval(this.#world.now() - changed));
			}
		} catch (error) {
			if (!(error instanceof TimeUp)) throw error;
			await this.#report.remember();
			const { stage, head } = this.#place;
			this.#report.print("done", {
				conclusion: "timeout",
				stage,
				sha: short(this.#reached || head),
				why,
				next: `run the same command again to go on to ${until}`,
			});
			return EXIT.timeout;
		}
	}

	async #end(verdict: Exclude<Verdict, { is: "pending" }>): Promise<number> {
		const { until } = this.#options;
		const { is, sha: _, conclusion: __, ...facts } = { sha: "", conclusion: undefined, ...verdict };
		const { stage, head, merge } = this.#place;
		const at = { stage, sha: short(this.#reached || merge?.sha || head) };
		const done = async (conclusion: string, exit: number, fields: object) => {
			await this.#report.forget();
			this.#report.print("done", { conclusion, ...at, ...fields });
			return exit;
		};
		if (is === "no_run") return done(is, EXIT.nothing, facts);
		if (is === "blocked") return done(is, EXIT.blocked, facts);
		if (is === "failed") return done(verdict.is === "failed" ? (verdict.conclusion ?? "failure") : "failure", EXIT.failure, facts);
		if (until !== "ci" && this.#stages.length === 1)
			return done("blocked", EXIT.blocked, {
				why: `CI passed, but ${at.sha} is in no pull request and not on the default branch, so it goes no further`,
			});
		return done("success", EXIT.success, { stage: until, ...facts });
	}
}

/** The latest of these times; 0 when there is none. */
const latest = (times: readonly (string | null)[]) => Math.max(0, ...times.map((time) => (time ? Date.parse(time) : 0)));

/** When the last of these ended runs ended: what follows it, such as a merge or a promotion, gets its time from then on. */
const lastEnd = (runs: readonly Run[]) => latest(runs.map((run) => run.updated_at));

/** The command does not exist on this machine. */
const isAbsent = (error: unknown) => error instanceof Error && "code" in error && error.code === "ENOENT";

/** The last line a failed command said. */
function lastLine(error: unknown): string {
	const said = error instanceof Error && "stderr" in error && typeof error.stderr === "string" && error.stderr.trim();
	return (said || String(error)).split("\n").at(-1)?.slice(0, 300) ?? "";
}

async function findRepo(world: World): Promise<string> {
	const given = world.env.GH_REPO || world.env.GITHUB_REPOSITORY;
	if (given) return given.split("/").slice(-2).join("/");
	const remotes = await world.exec("git", ["config", "--get-regexp", String.raw`^remote\..*\.(url|gh-resolved)$`]).catch(() => "");
	const urls = new Map<string, string>();
	let chosen = "";
	for (const line of remotes.split("\n")) {
		const [, name = "", key, value = ""] = /^remote\.(.+)\.(url|gh-resolved) (.+)$/.exec(line) ?? [];
		if (key === "url") urls.set(name, value);
		// What `gh repo set-default` chose: this remote, or another repository by its name.
		if (key === "gh-resolved") chosen = value === "base" ? name : value;
	}
	if (chosen && !urls.has(chosen)) return chosen;
	const url = urls.get(chosen) ?? urls.get("upstream") ?? urls.get("origin") ?? "";
	const repo = /[/:]([^/:]+\/[^/]+?)(?:\.git)?\/?$/.exec(url)?.[1];
	if (!repo) throw new UsageError("no GitHub repository here: name it with -R owner/repo");
	return repo;
}

async function findToken(world: World): Promise<string> {
	const given = world.env.GH_TOKEN || world.env.GITHUB_TOKEN;
	if (given) return given;
	const token = await world.exec("gh", ["auth", "token"]).catch((error: unknown) => {
		const problem = isAbsent(error) ? "gh is not installed" : "gh is not logged in";
		throw new Unavailable(`${problem}, and GH_TOKEN is not set: run \`gh auth login\`, or set GH_TOKEN`);
	});
	return token.trim();
}

export async function main(argv: string[], world: World): Promise<number> {
	const done = (conclusion: string, error: Error, exit: number) => {
		world.print(JSON.stringify({ event: "done", conclusion, why: error.message }));
		return exit;
	};
	try {
		const options = parse(argv);
		if (options.help) {
			world.print(HELP);
			return EXIT.success;
		}
		const repo = options.repo ?? (await findRepo(world));
		let head = options.sha ?? "";
		if (!options.pr && !options.run && !options.sha) {
			head = await world.exec("git", ["rev-parse", "HEAD"]).catch(() => {
				throw new UsageError("no commit here to follow: name a target with --pr, --sha or --run");
			});
		}
		const watch = new Watch(world, options, new Api(repo, await findToken(world), world), head.trim());
		await watch.start();
		return options.status ? await watch.answer() : await watch.watch();
	} catch (error) {
		if (error instanceof UsageError) {
			world.note(usage(error.message));
			return EXIT.usage;
		}
		if (error instanceof NotFound) return done("not_found", error, EXIT.nothing);
		if (error instanceof TimeUp)
			return done("timeout", new Error("GitHub did not answer in time, or its limit holds the answer back: ask again later"), EXIT.timeout);
		if (error instanceof Unavailable || error instanceof HttpError) return done("unavailable", error, EXIT.unavailable);
		throw error;
	}
}
