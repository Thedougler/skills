// Run: node --test ci-events.test.ts
// Responses are recorded from api.github.com, cut to the fields the script reads, with names and SHAs replaced.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { cause } from "./cause.ts";
import { rollout } from "./flux.ts";
import { fit } from "./report.ts";
import { main } from "./watch.ts";

const START = Date.parse("2026-12-23T00:00:00Z");
const at = (t: number) => new Date(START + t * 1000).toISOString().replace(".000Z", "Z");
const sha = (letter: string) => letter.repeat(40);
const [OLD, HEAD, NEXT, MERGE, NEWER, DEPLOYED] = ["0", "a", "b", "c", "d", "e"].map(sha) as [
	string,
	string,
	string,
	string,
	string,
	string,
];

type Json = Record<string, unknown>;
interface Reply {
	status?: number;
	headers?: Record<string, string>;
	body?: unknown;
}
/** What GitHub answers to a path at a time, in seconds since START; nothing means 404. */
type Answer = (path: string, t: number) => Reply | undefined;
const missing: Reply = { status: 404, body: { message: "Not Found" } };

const run = (over: Json): Json => ({
	id: 1,
	name: "CI",
	path: ".github/workflows/ci.yml",
	workflow_id: 7,
	event: "pull_request",
	status: "in_progress",
	conclusion: null,
	head_sha: HEAD,
	head_branch: "topic",
	run_attempt: 1,
	run_started_at: at(0),
	created_at: at(0),
	updated_at: at(0),
	html_url: "https://github.com/o/r/actions/runs/1",
	...over,
});
const ended = (conclusion: string, t: number) => ({ status: "completed", conclusion, updated_at: at(t) });
const job = (over: Json): Json => ({
	id: 11,
	run_id: 1,
	name: "checks",
	status: "in_progress",
	conclusion: null,
	created_at: at(0),
	started_at: at(0),
	completed_at: null,
	runner_name: "runner-1",
	html_url: "https://github.com/o/r/actions/runs/1/job/11",
	steps: [],
	...over,
});
const pull = (over: Json = {}): Json => ({
	number: 5,
	state: "open",
	merged: false,
	merged_at: null,
	merge_commit_sha: null,
	draft: false,
	mergeable: true,
	mergeable_state: "clean",
	auto_merge: null,
	head: { sha: HEAD, ref: "topic", repo: { full_name: "o/r" } },
	base: { ref: "main", repo: { default_branch: "main" } },
	...over,
});
const failedJob = job({
	...ended("failure", 30),
	completed_at: at(30),
	steps: [{ name: "Run checks", number: 2, status: "completed", conclusion: "failure", started_at: at(1), completed_at: at(29) }],
});
const config = (live: Json): Reply => ({ body: { content: Buffer.from(JSON.stringify({ live })).toString("base64") } });
const NO_ROLLOUT = "no rollout to follow: .github/ci-events.json names none";

/** A GitHub that answers from `answer(path, seconds since START)`, with ETags, and a clock that moves only by sleeping. */
function fake(answer: Answer, over: Json = {}, startAt = 0) {
	let now = START + startAt * 1000;
	const events: Json[] = [];
	const notes: string[] = [];
	const requests: { path: string; status: number; t: number }[] = [];
	const world = {
		env: { GH_TOKEN: "x" } as Record<string, string | undefined>,
		tmp: "/dev/null",
		cache: "/dev/null",
		now: () => now,
		random: () => 0.5,
		sleep: async (ms: number) => {
			now += ms;
			if (now - START > 3 * 3600_000) throw new Error("the watch never ended");
		},
		exec: async (command: string): Promise<string> => {
			throw Object.assign(new Error(`spawn ${command} ENOENT`), { code: "ENOENT" });
		},
		print: (line: string) => void events.push(JSON.parse(line)),
		note: (line: string) => void notes.push(line),
		fetch: async (url: string | URL | Request, init?: RequestInit) => {
			const path = decodeURIComponent(String(url).replace("https://api.github.com/", "").replace("repos/o/r/", ""));
			const t = (world.now() - START) / 1000;
			const { status = 200, headers = {}, body } = answer(path, t) ?? missing;
			const text = typeof body === "string" ? body : JSON.stringify(body);
			const etag = `"${createHash("sha256").update(text).digest("hex")}"`;
			const same = status === 200 && new Headers(init?.headers).get("if-none-match") === etag;
			requests.push({ path, status: same ? 304 : status, t });
			return new Response(same ? null : text, { status: same ? 304 : status, headers: { etag, ...headers } });
		},
		...over,
	};
	return { world, events, notes, requests, seconds: () => (now - START) / 1000 };
}

const folders: string[] = [];
after(() => {
	for (const folder of folders) rmSync(folder, { recursive: true });
});
const folder = () => {
	folders.push(mkdtempSync(join(tmpdir(), "ci-events-test-")));
	return folders.at(-1) as string;
};
const brief = (events: Json[]) => events.map((e) => [e.event, e.stage ?? e.jobs ?? e.job, e.sha ?? e.conclusion].filter(Boolean).join(" "));

// From a job that ran 17 checks at once; the check that failed is neither last nor near the end.
const PARALLEL = `2026-12-23T00:15:48.4295641Z ##[group]Run scripts/ci-run $TASKS
2026-12-23T00:15:48.4296744Z scripts/ci-run $TASKS || echo "error: checks failed"
2026-12-23T00:15:48.4352597Z ##[endgroup]
2026-12-23T00:15:48.5576012Z [lint:k8s] $ scripts/lint-k8s
2026-12-23T00:15:49.2963412Z [lint:actions] 13 tests, 13 passed, 0 warnings, 0 failures, 0 exceptions
2026-12-23T00:15:51.0487552Z [lint:test]  Downloaded django
2026-12-23T00:15:59.2433943Z [lint:helm] lint-helm: factory: kustomize build failed: Error: loading KV pairs
2026-12-23T00:15:59.3175300Z [lint:helm] Finished in 10.76s
2026-12-23T00:16:14.3384613Z [lint:k8s] Summary: 2574 resources found - Valid: 2489, Invalid: 0, Errors: 0, Skipped: 85
2026-12-23T00:16:14.3428574Z [lint:k8s] \u001b[31mclusters/factory.yaml: ConfigMap factory: host-pins: error: cel: per-program cost limit exceeded\u001b[0m
2026-12-23T00:16:14.3431174Z [lint:k8s] kyverno: 25 ValidatingPolicies, 1 violations
${Array.from({ length: 40 }, (_, i) => `2026-12-23T00:16:14.37${String(i).padStart(2, "0")}296Z [lint:test] uu..uuu.......uuu..uuuu [ ${i}%]`).join("\n")}
2026-12-23T00:16:14.3795256Z [lint:k8s] ERROR task failed
2026-12-23T00:16:14.3859927Z ##[error]Process completed with exit code 1.
2026-12-23T00:16:14.3941658Z Post job cleanup, error: not this step`;

test("a failure names its cause first, also when tasks print in parallel or no line says error", () => {
	const step = { started_at: "2026-12-23T00:15:48Z", completed_at: "2026-12-23T00:16:14Z" };
	const parallel = cause(PARALLEL, step, 20);
	assert.deepEqual(parallel, {
		tasks: ["lint:k8s"],
		lines: [
			"clusters/factory.yaml: ConfigMap factory: host-pins: error: cel: per-program cost limit exceeded",
			"kyverno: 25 ValidatingPolicies, 1 violations",
		],
		tail: false,
	});

	const buildkit = cause(
		"#35 93.33 checking for jerror.h... no\n#35 Error: a probe that is allowed to fail\n#66 1.09 CalledProcessError: magick exited 1\n#66 ERROR: process did not complete",
		undefined,
		20,
	);
	assert.match(buildkit.lines[0] ?? "", /CalledProcessError/);

	const pytest = cause(
		"##[group]Run # error: echoed\n# error: echoed\n./check\n##[endgroup]\nE   AssertionError: assert 1 == 2\nscripts/test_a.py:9: AssertionError\nFAILED scripts/test_a.py::test_x - assert 1 == 2\n1 failed, 3 passed",
		undefined,
		20,
	);
	assert.match(pytest.lines[0] ?? "", /^FAILED scripts\/test_a\.py::test_x/);
	assert.ok(!pytest.lines.join().includes("echoed"));

	const silent = cause("[a] one\n[b] fine\n[a] help: pin this action\n[a] exited with status 13\n[a] ERROR task failed", undefined, 20);
	assert.deepEqual(silent.lines, ["one", "help: pin this action"]);

	// skills-src job 158175630784: GitHub times steps to the second, and the checkout ended in the second this one ran.
	// The upload after it is from a job whose next step failed in that second too.
	const sameSecond = cause(
		[
			"2026-12-23T00:40:26.2839356Z Removing credentials config '/home/runner/_work/_temp/git-credentials.config'",
			"2026-12-23T00:40:26.2860945Z ##[endgroup]",
			"2026-12-23T00:40:26.3617085Z ##[group]Run if git grep -nE '^(<<<<<<<|>>>>>>>)( |$)'; then",
			'2026-12-23T00:40:26.3624144Z   echo "::error::Resolve the conflict markers listed above."',
			"2026-12-23T00:40:26.3696619Z ##[endgroup]",
			"2026-12-23T00:40:26.4021674Z AGENTS.md:5:<<<<<<< before updating",
			"2026-12-23T00:40:26.4087213Z ##[error]Resolve the conflict markers listed above.",
			"2026-12-23T00:40:26.4117401Z ##[error]Process completed with exit code 1.",
			"2026-12-23T00:40:26.4500000Z ##[group]Run actions/upload-artifact@v7",
			"2026-12-23T00:40:26.4500000Z ##[endgroup]",
			"2026-12-23T00:40:26.4600000Z ##[error]Failed to CreateArtifact: Artifact storage quota has been hit.",
			"2026-12-23T00:40:26.4894869Z Post job cleanup.",
		].join("\n"),
		{ started_at: "2026-12-23T00:40:26Z", completed_at: "2026-12-23T00:40:26Z" },
		20,
	);
	assert.deepEqual(sameSecond.lines, ["Resolve the conflict markers listed above.", "AGENTS.md:5:<<<<<<< before updating"]);
});

test("a cause is never the task summary line, and a task's unlabelled lines count when its labelled lines hold nothing else", () => {
	const agent = cause(
		"task.agentModelOverrides.seance: there is no such agent\nERROR 1 task(s) failed:\n[test:omp] exited with status 1\n[test:omp] ERROR task failed",
		undefined,
		20,
	);
	assert.ok(agent.lines.includes("task.agentModelOverrides.seance: there is no such agent"), JSON.stringify(agent));
	assert.ok(!agent.lines.some((line) => line.startsWith("ERROR 1 task(s) failed")), JSON.stringify(agent));
});

test("a cause is never a command echo, and the task's unlabelled lines name it", () => {
	const echoed = cause(
		"[lint:a] ok\n[e2e] $ scripts/e2e\nsetting up\nno node was ready\nERROR 1 task(s) failed:\n[e2e] exited with status 1\n[e2e] ERROR task failed",
		undefined,
		20,
	);
	assert.deepEqual(echoed.tasks, ["e2e"]);
	assert.ok(echoed.lines.includes("no node was ready"), JSON.stringify(echoed));
	assert.ok(!echoed.lines.some((line) => line.includes("$ scripts/e2e")), JSON.stringify(echoed));
});

test("a cross names a cause, a check that passed is none, and without an error the last lines are kept", () => {
	const crossed = cause('Errors: 0, Skipped: 101\nsubstitution: ✗ variable not set: "link"\nok the next check', undefined, 20);
	assert.deepEqual([crossed.lines, crossed.tail], [['substitution: ✗ variable not set: "link"'], false]);

	const quiet = cause([...Array.from({ length: 30 }, (_, i) => `step ${i} ${"x".repeat(60)}`), "there is no such agent"].join("\n"), undefined, 20);
	assert.equal(quiet.tail, true);
	const shown = fit("job_failed", { cause: quiet.lines }, quiet.tail);
	assert.equal(shown.cause.at(-1), "there is no such agent");
	assert.equal(shown.cause.length + (shown.more ?? 0), 20);
});

const kustomization = (name: string, revision: string, ready = "True", reason = "ReconciliationSucceeded"): Json => ({
	metadata: { name, namespace: "flux-system" },
	spec: {},
	status: {
		lastAppliedRevision: revision && `refs/heads/deploy@sha1:${revision}`,
		lastAttemptedRevision: revision && `refs/heads/deploy@sha1:${NEWER}`,
		conditions: [{ type: "Ready", status: ready, reason, message: `${name}: ${reason}` }],
	},
});

test("one command follows a change from push to live, through a cancelled run on main that a newer one replaces", async () => {
	const github = fake(
		(path, t) => {
			const merged = t >= 230;
			if (path === "contents/.github/ci-events.json") return config({ branch: "deploy", flux: true });
			if (path === "pulls/5") return { body: pull(merged ? { state: "closed", merged, merged_at: at(230), merge_commit_sha: MERGE } : {}) };
			if (path.startsWith("pulls/5/reviews")) return { body: [] };
			if (path === "git/ref/heads/topic") return merged ? missing : { body: { object: { sha: HEAD } } };
			if (path.startsWith(`actions/runs?head_sha=${HEAD}`))
				return { body: { workflow_runs: [run(t >= 200 ? ended("success", 200) : {})] } };
			if (path.startsWith("actions/runs/1/jobs"))
				return {
					body: {
						jobs: [
							job({ id: 10, name: "plan", ...ended("success", 9), completed_at: at(9) }),
							job({ id: 12, name: "ansible", ...ended("skipped", 9), completed_at: at(9) }),
							t < 150
								? job({ status: "queued", created_at: at(10), started_at: at(10) })
								: t < 200
									? job({ started_at: at(150) })
									: job({ ...ended("success", 200), completed_at: at(200) }),
						],
					},
				};
			if (path.includes("event=push"))
				return {
					body: {
						workflow_runs: [
							...(t >= 255
								? [run({ id: 3, event: "push", head_sha: NEWER, created_at: at(255), ...(t >= 330 ? ended("success", 330) : {}) })]
								: []),
							run({
								id: 2,
								event: "push",
								head_sha: MERGE,
								created_at: at(232),
								...(t >= 256 ? ended("cancelled", 256) : { status: "queued" }),
							}),
						],
					},
				};
			if (path.includes("event=workflow_run")) return { body: { workflow_runs: [] } };
			if (/^actions\/runs\/[23]\/jobs/.test(path)) return { body: { jobs: [] } };
			if (path === "branches/deploy") return { body: { commit: { sha: t >= 350 ? NEWER : DEPLOYED } } };
			if (path === `compare/${MERGE}...${NEWER}`) return { body: { status: "ahead" } };
			if (path === `compare/${MERGE}...${DEPLOYED}`) return { body: { status: "behind" } };
			if (path.includes("/check-runs")) return { body: { check_runs: [] } };
		},
		{
			exec: async () =>
				JSON.stringify({ items: [kustomization("apps", NEWER), kustomization("dns", github.seconds() >= 400 ? NEWER : DEPLOYED)] }),
		},
	);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "live"], github.world), 0);
	assert.deepEqual(brief(github.events.filter((event) => event.event !== "waiting")), [
		`head ${HEAD.slice(0, 10)}`,
		"queued checks",
		`passed ci ${HEAD.slice(0, 10)}`,
		`passed merged ${MERGE.slice(0, 10)}`,
		`passed main ${NEWER.slice(0, 10)}`,
		`passed promoted ${NEWER.slice(0, 10)}`,
		`done live ${NEWER.slice(0, 10)}`,
	]);
	assert.ok(github.seconds() < 430, `ended ${github.seconds()} s after the push`);
	const counted = github.requests.filter((r) => r.status !== 304).length;
	assert.ok(counted <= 40, `${counted} requests counted against the limit`);
});

test("only the pushed head is reported, whatever the pull request still says, and a new push is followed", async () => {
	const github = fake((path, t) => {
		if (path === "pulls/5")
			return {
				body: pull({ mergeable: t >= 20, head: { sha: t < 20 ? OLD : t < 65 ? HEAD : NEXT, ref: "topic", repo: { full_name: "o/r" } } }),
			};
		// The branch has the pushed head before the pull request's cached head catches up.
		if (path === "git/ref/heads/topic") return { body: { object: { sha: t < 61 ? HEAD : NEXT } } };
		if (path.startsWith(`actions/runs?head_sha=${OLD}`))
			return { body: { workflow_runs: [run({ id: 9, head_sha: OLD, ...ended("failure", 0) })] } };
		if (path.startsWith(`actions/runs?head_sha=${HEAD}`))
			return { body: { workflow_runs: t < 10 ? [] : [run(t >= 62 ? ended("cancelled", 62) : {})] } };
		if (path.startsWith(`actions/runs?head_sha=${NEXT}`))
			return { body: { workflow_runs: [run({ id: 4, head_sha: NEXT, ...(t >= 120 ? ended("success", 120) : {}) })] } };
		if (path.startsWith("actions/runs/9/jobs")) return { body: { jobs: [failedJob] } };
		if (/^actions\/runs\/\d\/jobs/.test(path))
			return { body: { jobs: [job(t >= 120 ? ended("success", 120) : t >= 62 && path.includes("/1/") ? ended("cancelled", 62) : {})] } };
		if (path.includes("/check-runs")) return { body: { check_runs: [] } };
		if (path.startsWith("actions/workflows")) return { body: { total_count: 1 } };
		if (path.startsWith("commits/")) return { body: { sha: path.slice(8) } };
	});
	assert.equal(await main(["-R", "o/r", "--pr", "5"], github.world), 0);
	assert.deepEqual(brief(github.events.filter((event) => event.event !== "waiting")), [
		`head ${HEAD.slice(0, 10)}`, `head ${NEXT.slice(0, 10)}`, `done ci ${NEXT.slice(0, 10)}`,
	]);
});

const closes = (nodes: Json[]): Reply => ({ body: { data: { repository: { pullRequest: { closingIssuesReferences: { nodes } } } } } });

/** A green pull request that nobody merges, changed by `over`. */
const green =
	(over: Json = {}, more: Answer = () => undefined): Answer =>
	(path, t) =>
		more(path, t) ??
		(path === "graphql"
			? closes([])
			: path === "pulls/5"
			? { body: pull(over) }
			: path.startsWith("pulls/5/reviews")
				? { body: [] }
				: path === "git/ref/heads/topic"
					? { body: { object: { sha: HEAD } } }
					: path.startsWith("actions/runs?head_sha=")
						? { body: { workflow_runs: [run(ended("success", -60))] } }
						: path.includes("actions/runs?")
							? { body: { workflow_runs: [] } }
							: path.includes("/check-runs")
								? { body: { check_runs: [] } }
								: undefined);

const changes = (over: Json): Json => ({
	id: 1,
	state: "CHANGES_REQUESTED",
	commit_id: HEAD,
	html_url: "https://github.com/o/r/pull/5#pullrequestreview-1",
	submitted_at: at(-60),
	user: { login: "reviewer[bot]" },
	...over,
});
const commented: Json = {
	id: 2,
	state: "COMMENTED",
	commit_id: HEAD,
	html_url: "https://github.com/o/r/pull/5#pullrequestreview-2",
	submitted_at: at(-30),
	user: { login: "author" },
};
const reviewsOf = (list: Json[]): Answer => (path) => (path.startsWith("pulls/5/reviews") ? { body: list } : undefined);

test("a review that requests changes on the head ends the watch, and names the review", async () => {
	const requested = changes({});
	for (const draft of [false, true]) {
		const github = fake(green({ draft }, reviewsOf([requested, commented])));
		assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "merged"], github.world), 6);
		const last = github.events.at(-1);
		assert.equal(last?.conclusion, "blocked");
		assert.equal(last?.stage, "merged");
		assert.match(String(last?.why), /requested changes/);
		assert.ok(String(last?.why).includes("reviewer[bot]"), String(last?.why));
		assert.equal(last?.url, requested.html_url);
		assert.ok(!JSON.stringify(github.events).includes("gh pr ready"));

		const status = fake(green({ draft }, reviewsOf([requested, commented])));
		await main(["-R", "o/r", "--pr", "5", "--status"], status.world);
		assert.equal(status.events.at(-1)?.state, "blocked");
		assert.equal(status.events.at(-1)?.why, last?.why);
		assert.equal(status.events.at(-1)?.url, requested.html_url);
	}

	// The fix is pushed while the watch reads the review of the commit before it.
	let pushed = false;
	const fixed = fake(
		green({}, (path) => {
			if (path === "git/ref/heads/topic") return { body: { object: { sha: pushed ? NEXT : HEAD } } };
			if (path === "pulls/5") return { body: pull({ head: { sha: pushed ? NEXT : HEAD, ref: "topic", repo: { full_name: "o/r" } } }) };
			if (!path.startsWith("pulls/5/reviews")) return undefined;
			pushed = true;
			return { body: [requested] };
		}),
	);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "merged", "--timeout", "60"], fixed.world), 4);
	assert.match(String(fixed.events.at(-1)?.why), /review of the new commit/);

	// A draft that no review explains still ends at once, with the one step that fixes it.
	const explained: [string, Json[]][] = [
		["no review", []],
		["only a comment", [commented]],
		[
			"changes on the old commit, approved on the head since",
			[
				changes({ commit_id: OLD, submitted_at: at(-7200) }),
				{ ...changes({ state: "APPROVED", submitted_at: at(-3600) }), id: 3 },
			],
		],
	];
	for (const [name, list] of explained) {
		const github = fake(green({ draft: true }, reviewsOf(list)));
		assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "merged"], github.world), 6, name);
		assert.match(String(github.events.at(-1)?.why), /draft/, name);
		assert.equal(github.events.at(-1)?.next, "gh pr ready 5 -R o/r", name);
		assert.equal(github.seconds(), 0, name);
	}
});

test("a watch waits for the review of the new commit, then for the draft to end, and follows the merge", async () => {
	const stale = changes({ commit_id: OLD, submitted_at: at(-300) });
	const approved: Json = {
		id: 3,
		state: "APPROVED",
		commit_id: HEAD,
		html_url: "https://github.com/o/r/pull/5#pullrequestreview-3",
		submitted_at: at(100),
		user: { login: "reviewer[bot]" },
	};
	const scenario = (withApproval: boolean, startAt = 0) =>
		fake(
			green({}, (path, t) => {
				if (path.startsWith("pulls/5/reviews"))
					return { body: [stale, commented, ...(withApproval && t >= 100 ? [approved] : [])] };
				// The server starts the run of the new commit some seconds after the push.
				if (path.startsWith("actions/runs?head_sha=") && t < 20) return { body: { workflow_runs: [] } };
				if (path.startsWith("actions/workflows")) return { body: { total_count: 1 } };
				if (path === "pulls/5")
					return {
						body: pull({
							draft: t < 170,
							...(t >= 200 ? { state: "closed", merged: true, merged_at: at(200), merge_commit_sha: MERGE } : {}),
						}),
					};
				if (path.includes("event=push"))
					return {
						body: { workflow_runs: t >= 200 ? [run({ id: 2, event: "push", head_sha: MERGE, created_at: at(200), ...ended("success", 200) })] : [] },
					};
				if (path.startsWith("actions/runs/2/jobs")) return { body: { jobs: [] } };
			}),
			{},
			startAt,
		);

	const github = scenario(true);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "live"], github.world), 0);
	assert.equal(github.events.at(-1)?.event, "done");
	assert.equal(github.events.at(-1)?.stage, "main");
	assert.equal(github.events.at(-1)?.why, NO_ROLLOUT);
	assert.ok(!JSON.stringify(github.events).includes("gh pr ready"));
	const waits = github.events.filter((event) => event.event === "waiting" && event.stage === "merged").map((event) => String(event.for));
	const first = waits.findIndex((why) => /review of the new commit/.test(why));
	const second = waits.findIndex((why, i) => i > first && /approved/.test(why));
	assert.ok(first >= 0 && second > first, `waits for the review, then for the approval: ${JSON.stringify(waits)}`);

	const early = scenario(true, 50);
	await main(["-R", "o/r", "--pr", "5", "--status"], early.world);
	assert.equal(early.events.at(-1)?.state, "waiting");
	assert.equal(early.events.at(-1)?.why, waits[first]);

	const later = scenario(true, 120);
	await main(["-R", "o/r", "--pr", "5", "--status"], later.world);
	assert.equal(later.events.at(-1)?.why, waits[second]);

	const quiet = scenario(false);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "live"], quiet.world), 0);
	assert.equal(quiet.events.at(-1)?.event, "done");
	assert.ok(!JSON.stringify(quiet.events).includes("gh pr ready"));
});

test("a pull request event wakes the watch before the next poll", async () => {
	let wake: (() => void) | undefined;
	let merged = false;
	let listening = false;
	const github = fake(green({}, (path) => path === "pulls/5" && merged
		? { body: pull({ state: "closed", merged, merged_at: at(0), merge_commit_sha: MERGE }) }
		: undefined), {
		listen: (_repo: string, _pr: string, changed: () => void) => {
			wake = changed;
			listening = true;
			return { attached: () => true, stop: () => { listening = false; } };
		},
		sleep: async (_ms: number, signal: AbortSignal) => {
			merged = true;
			wake?.();
			assert.ok(signal.aborted, "the event must interrupt the scheduled poll");
		},
	});
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "merged"], github.world), 0);
	assert.equal(github.events.at(-1)?.sha, MERGE.slice(0, 10));
	assert.equal(github.seconds(), 0);
	assert.equal(listening, false);
});

test("a watch without --timeout ends by itself before omp's longest command limit of an hour", async () => {
	const github = fake(green());
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "merged"], github.world), 4);
	assert.equal(github.events.at(-1)?.conclusion, "timeout");
	assert.equal(github.seconds(), 50 * 60);
});

test("a missing pull request ends at GitHub's not-found response", async () => {
	const github = fake(() => missing);
	assert.equal(await main(["-R", "o/r", "--pr", "5"], github.world), 3);
	assert.equal(github.events.at(-1)?.conclusion, "not_found");
	assert.equal(github.seconds(), 0);
});

test("--once reports why the exact SHA is pending without polling or resolving a pull request", async () => {
	const github = fake((path) => {
		if (path.startsWith(`actions/runs?head_sha=${HEAD}`)) return { body: { workflow_runs: [run({})] } };
		if (path.startsWith("actions/runs/1/jobs")) return { body: { jobs: [job({ name: "checks" })] } };
		throw new Error(`unexpected request: ${path}`);
	});
	assert.equal(await main(["-R", "o/r", "--sha", HEAD, "--once", "--verbose"], github.world), 4);
	assert.deepEqual(brief(github.events), [`head ${HEAD.slice(0, 10)}`, `run ${HEAD}`, `done ci ${HEAD.slice(0, 10)}`]);
	assert.equal(github.events.at(-1)?.conclusion, "pending");
	assert.match(String(github.events.at(-1)?.why), /checks running/);
	assert.equal(github.seconds(), 0);
});

test("a watch that can't get further ends at once and says why", async () => {
	const noRuns = (path: string) => (path.startsWith("actions/runs?") ? { body: { workflow_runs: [] } } : undefined);
	const merged = { state: "closed", merged: true, merged_at: at(-600), merge_commit_sha: MERGE };
	const mainGreen = (path: string) =>
		path.includes("event=push")
			? { body: { workflow_runs: [run({ id: 2, event: "push", head_sha: MERGE, created_at: at(-590), ...ended("success", -500) })] } }
			: undefined;
	const cases: [string, string, Answer, number, number, RegExp][] = [
		["ci", "conflict", green({ mergeable: false, mergeable_state: "dirty" }, noRuns), 6, 30, /conflict/],
		["merged", "draft", green({ draft: true }), 6, 30, /draft/],
		["merged", "conflict while a review is due", green({ draft: true, mergeable: false }, reviewsOf([changes({ commit_id: OLD })])), 6, 30, /conflict/],
		["merged", "closed", green({ state: "closed" }), 6, 30, /closed/],
		[
			"live",
			"red main",
			green(merged, (path) =>
				path.includes("event=push")
					? { body: { workflow_runs: [run({ id: 2, event: "push", head_sha: MERGE, ...ended("failure", -500) })] } }
					: /runs\/2\/jobs/.test(path)
						? { body: { jobs: [failedJob] } }
						: undefined,
			),
			1,
			90,
			/main.*failed/,
		],
		[
			"live",
			"failed promotion",
			green(
				merged,
				(path) =>
					mainGreen(path) ??
					(path.includes("ci-events.json")
						? config({ branch: "deploy" })
						: path.includes("event=workflow_run")
							? {
									body: {
										workflow_runs: [
											run({
												id: 8,
												name: "promote",
												event: "workflow_run",
												head_sha: MERGE,
												created_at: at(-490),
												...ended("failure", -480),
											}),
										],
									},
								}
							: path === "branches/deploy"
								? { body: { commit: { sha: DEPLOYED } } }
								: path.startsWith("compare/")
									? { body: { status: "behind" } }
									: /runs\/8\/jobs/.test(path)
										? { body: { jobs: [failedJob] } }
										: undefined),
			),
			1,
			90,
			/promote/,
		],
		[
			"live",
			"no cluster access",
			green(merged, (path) => mainGreen(path) ?? (path.includes("ci-events.json") ? config({ flux: true }) : undefined)),
			6,
			60,
			/kubectl/,
		],
	];
	for (const [until, name, answer, exit, within, why] of cases) {
		const github = fake(answer);
		assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", until], github.world), exit, name);
		assert.match(String(github.events.at(-1)?.why), why, name);
		assert.ok(github.seconds() <= within, `${name} took ${github.seconds()} s`);
	}
});

test("without a project file, live ends on green CI on the default branch, and says that no rollout is followed", async () => {
	const push = (over: Json) => run({ event: "push", ...over });
	const answer = green({ state: "closed", merged: true, merged_at: at(-600), merge_commit_sha: MERGE }, (path) => {
		if (path === `compare/${MERGE}...${NEWER}`) return { body: { status: "ahead" } };
		if (!path.includes("event=push")) return undefined;
		return {
			body: {
				workflow_runs: [
					push({ id: 3, head_sha: NEWER, ...ended("success", -400) }),
					push({ id: 2, head_sha: MERGE, ...ended("cancelled", -500) }),
				],
			},
		};
	});
	const github = fake(answer);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "live"], github.world), 0);
	assert.deepEqual(github.events.at(-1), { event: "done", conclusion: "success", stage: "main", sha: NEWER.slice(0, 10), why: NO_ROLLOUT });

	const status = fake(answer);
	await main(["-R", "o/r", "--pr", "5", "--status"], status.world);
	const last = status.events.at(-1) as Json;
	assert.equal(last.stage, "main");
	assert.equal(last.state, "passed");
	assert.equal(last.why, NO_ROLLOUT);
});

test("a stage whose run on main takes 120 s prints one waiting line while it runs", async () => {
	const github = landed(closes([]));
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "live"], github.world), 0);
	assert.deepEqual(
		github.events.filter((event) => event.event === "waiting").map((event) => event.stage),
		["main"],
	);
});

test("a project that names only its image is live once its workloads run a release with the change, though no image build ran", async () => {
	const push = (over: Json) => run({ event: "push", head_sha: MERGE, created_at: at(5), ...ended("success", 60), ...over });
	const other = { ...deployment("other", "1"), spec: { template: { spec: { containers: [{ image: "ghcr.io/o/app-two:main-1" }] } } } };
	const github = fake(
		green({ state: "closed", merged: true, merged_at: at(0), merge_commit_sha: MERGE }, (path) => {
			if (path.includes("ci-events.json")) return config({ image: "ghcr.io/o/app" });
			if (path.includes("event=push")) return { body: { workflow_runs: [push({ id: 2 })] } };
			if (/^actions\/runs\/\d+\/jobs/.test(path)) return { body: { jobs: [] } };
			if (path.startsWith(`compare/${MERGE}...`))
				return { body: { status: NEWER.startsWith(path.split("...")[1] ?? "") ? "ahead" : "behind" } };
		}),
		{
			exec: async () =>
				JSON.stringify({ items: [other, deployment("app", github.seconds() < 900 ? release(DEPLOYED) : release(NEWER))] }),
		},
	);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "live", "--timeout", "4000"], github.world), 0);
	assert.equal(github.events.at(-1)?.event, "done");
	assert.equal(github.events.at(-1)?.stage, "live");
	assert.ok(github.seconds() >= 900 && github.seconds() <= 1000, `ended after ${github.seconds()} s`);
});

const linkedIssue = (number: number, state: string, nameWithOwner = "o/r") => ({ number, state, repository: { nameWithOwner } });
const pushedRun = (over: Json) => run({ event: "push", ...over });
const mergedPull = { state: "closed", merged: true, merged_at: at(-600), merge_commit_sha: MERGE };

/** A merged pull request 5 whose change passes CI on main at 120 s, looked at from `startAt` on. */
function landed(graphql: Reply, over: Json = mergedPull, startAt = 0) {
	return fake(
		green(over, (path, t) => {
			if (path === "graphql") return graphql;
			if (path === `compare/${MERGE}...${NEWER}`) return { body: { status: "ahead" } };
			if (path.startsWith("actions/runs/3/jobs"))
				return { body: { jobs: [job({ id: 30, run_id: 3, ...(t >= 120 ? { ...ended("success", 120), completed_at: at(120) } : {}) })] } };
			if (!path.includes("event=push")) return undefined;
			return {
				body: {
					workflow_runs: [
						pushedRun({ id: 3, head_sha: NEWER, ...(t >= 120 ? ended("success", 120) : {}) }),
						pushedRun({ id: 2, head_sha: MERGE, ...ended("cancelled", -500) }),
					],
				},
			};
		}),
		{},
		startAt,
	);
}

test("a watch that ends live names the linked issues still open, asks GitHub once, and says why when it can't", async () => {
	const open = landed(closes([linkedIssue(317, "OPEN"), linkedIssue(4, "OPEN", "o/other"), linkedIssue(9, "CLOSED")]));
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "live"], open.world), 0);
	assert.deepEqual(open.events.at(-1), {
		event: "done",
		conclusion: "success",
		stage: "main",
		sha: NEWER.slice(0, 10),
		why: NO_ROLLOUT,
		open_issues: ["#317", "o/other#4"],
		next: "gh issue close 317 -R o/r && gh issue close 4 -R o/other",
	});
	assert.equal(open.requests.filter((r) => r.path === "graphql").length, 1);

	const closed = landed(closes([linkedIssue(9, "CLOSED"), linkedIssue(10, "CLOSED")]));
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "live"], closed.world), 0);
	assert.deepEqual(closed.events.at(-1), { event: "done", conclusion: "success", stage: "main", sha: NEWER.slice(0, 10), why: NO_ROLLOUT });

	const refused: Record<string, Reply> = {
		"a 403": { status: 403, body: { message: "Resource not accessible by integration" } },
		"an error in a 200": {
			body: {
				data: { repository: { pullRequest: null } },
				errors: [{ type: "FORBIDDEN", message: "Resource not accessible by personal access token" }],
			},
		},
	};
	for (const [name, reply] of Object.entries(refused)) {
		const github = landed(reply);
		assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "live"], github.world), 0, name);
		const last = github.events.at(-1) as Json;
		assert.equal(last.conclusion, "success", name);
		assert.equal(last.open_issues, undefined, name);
		assert.match(String(last.why), /could not check the linked issues/, name);
	}

	const release = landed(closes([linkedIssue(317, "OPEN")]), { ...mergedPull, base: { ref: "release", repo: { default_branch: "main" } } });
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "merged"], release.world), 0);
	assert.equal((release.events.at(-1) as Json).open_issues, undefined);
	assert.equal(release.requests.filter((r) => r.path === "graphql").length, 0);
});

test("asked on a merged pull request, the status names the linked issues still open, and the close command only once live", async () => {
	const open = closes([linkedIssue(317, "OPEN")]);
	const passed = landed(open, mergedPull, 600);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--status"], passed.world), 0);
	assert.deepEqual((passed.events.at(-1) as Json).open_issues, ["#317"]);
	assert.equal((passed.events.at(-1) as Json).next, "gh issue close 317 -R o/r");

	const running = landed(open);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--status"], running.world), 0);
	assert.deepEqual((running.events.at(-1) as Json).open_issues, ["#317"]);
	assert.equal("next" in (running.events.at(-1) as Json), false);
});

test("a stage that ran for more than five minutes is not given up in the moment its last run ends", async () => {
	const merged = pull({ state: "closed", merged: true, merged_at: at(0), merge_commit_sha: MERGE });
	const push = (over: Json) => run({ event: "push", head_sha: MERGE, ...over });
	const endsAt = (t: number, end: number, conclusion = "success") => (t >= end ? ended(conclusion, end) : {});
	const onceMerged = (more: Answer) =>
		green({}, (path, t) => {
			const answer = more(path, t);
			if (answer) return answer;
			if (path === "pulls/5") return { body: merged };
			if (path.startsWith(`compare/${MERGE}...`)) return { body: { status: path.endsWith(NEWER) ? "ahead" : "behind" } };
			if (/^actions\/runs\/\d+\/jobs/.test(path)) return { body: { jobs: [] } };
		});
	const onMain = (runs: (t: number) => Json[]) =>
		onceMerged((path, t) => (path.includes("event=push") ? { body: { workflow_runs: runs(t) } } : undefined));
	const cases: [string, string, Answer, string][] = [
		[
			// Thedougler/portfolio runs 51282731767, 51282731711 and 51282732172, in seconds after their start: the watch
			// called them cancelled a second after the last one passed.
			"three green runs",
			"live",
			onMain((t) => [
				push({ id: 4, name: "ci", workflow_id: 9, ...endsAt(t, 453) }),
				push({ id: 3, name: "image", workflow_id: 8, ...endsAt(t, 336) }),
				push({ id: 2, name: "mirror", ...endsAt(t, 62) }),
			]),
			`done main ${MERGE.slice(0, 10)}`,
		],
		[
			"a green run after a red one",
			"main",
			onMain((t) => [push({ id: 3, head_sha: NEWER, ...endsAt(t, 453) }), push({ id: 2, ...endsAt(t, 60, "failure") })]),
			`done main ${NEWER.slice(0, 10)}`,
		],
		[
			"a cancelled run whose replacement GitHub shows late",
			"main",
			onMain((t) => [
				...(t >= 425 ? [push({ id: 3, head_sha: NEWER, created_at: at(401), ...endsAt(t, 500) })] : []),
				push({ id: 2, ...endsAt(t, 401, "cancelled") }),
			]),
			`done main ${NEWER.slice(0, 10)}`,
		],
		[
			"a promotion that GitHub shows late",
			"promoted",
			onceMerged((path, t) => {
				if (path === "contents/.github/ci-events.json") return config({ branch: "deploy" });
				if (path === "branches/deploy") return { body: { commit: { sha: t >= 425 ? NEWER : DEPLOYED } } };
				if (path.includes("event=push")) return { body: { workflow_runs: [push({ id: 2, ...ended("success", -60) })] } };
				if (path.includes("event=workflow_run"))
					return { body: { workflow_runs: [run({ id: 3, event: "workflow_run", head_sha: MERGE, ...endsAt(t, 401) })] } };
			}),
			`done promoted ${NEWER.slice(0, 10)}`,
		],
		[
			"a merge that waits for a late check",
			"merged",
			green({}, (path, t) => {
				if (path === "pulls/5") return { body: t >= 425 ? merged : pull({ mergeable_state: "blocked" }) };
				if (!path.includes("/check-runs")) return undefined;
				const check = { name: "review", details_url: null, status: "in_progress", completed_at: null };
				return { body: { check_runs: [t >= 401 ? { ...check, status: "completed", completed_at: at(401) } : check] } };
			}),
			`done merged ${MERGE.slice(0, 10)}`,
		],
		[
			"a merge that waits for its queue",
			"merged",
			green({}, (path, t) => {
				if (path === "pulls/5") return { body: t >= 425 ? merged : pull({ mergeable_state: "blocked" }) };
				if (!path.includes("event=merge_group")) return undefined;
				const queued = { id: 6, event: "merge_group", head_branch: "gh-readonly-queue/main/pr-5-abc" };
				return { body: { workflow_runs: [run({ ...queued, ...endsAt(t, 401) })] } };
			}),
			`done merged ${MERGE.slice(0, 10)}`,
		],
	];
	const ends: Record<string, unknown> = {};
	for (const [name, until, answer] of cases) {
		const github = fake(answer);
		await main(["-R", "o/r", "--pr", "5", "--until", until], github.world);
		const { conclusion, why } = github.events.at(-1) ?? {};
		ends[name] = conclusion === "success" ? brief(github.events).at(-1) : why;
	}
	assert.deepEqual(ends, Object.fromEntries(cases.map(([name, , , end]) => [name, end])));
});

test("a cancelled run on main remains pending until a replacement appears", async () => {
	const answer = green({ state: "closed", merged: true, merged_at: at(0), merge_commit_sha: MERGE }, (path, t) => {
		if (path.includes("event=push"))
			return { body: { workflow_runs: [run({ id: 2, event: "push", head_sha: MERGE, ...(t >= 401 ? ended("cancelled", 401) : {}) })] } };
		if (path.startsWith("actions/runs/2/jobs")) return { body: { jobs: [] } };
	});
	const github = fake(answer);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "live", "--timeout", "800"], github.world), 4);
	assert.match(String(github.events.at(-1)?.why), /cancelled/);
});

test("a commit pushed without a pull request is followed from the default branch on", async () => {
	const github = fake((path) => {
		if (path === `commits/${MERGE}/pulls`) return { body: [] };
		if (path === `commits/${MERGE}`) return { body: { sha: MERGE, commit: { committer: { date: at(-600) } } } };
		if (path === "repos/o/r") return { body: { default_branch: "main" } };
		if (path === "git/ref/heads/main") return { body: { object: { sha: NEWER } } };
		if (path === `compare/${MERGE}...${NEWER}`) return { body: { status: "ahead" } };
		if (path.includes("event=push"))
			return { body: { workflow_runs: [run({ event: "push", head_sha: MERGE, ...ended("success", -500) })] } };
	});
	assert.equal(await main(["-R", "o/r", "--sha", MERGE, "--until", "live"], github.world), 0);
	assert.deepEqual(brief(github.events).at(-1), `done main ${MERGE.slice(0, 10)}`);
});

test("a pull request with auto-merge on is waited for as long as it takes", async () => {
	const github = fake(green({ auto_merge: {}, mergeable_state: "blocked" }));
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "merged", "--timeout", "900"], github.world), 4);
	assert.match(String(github.events.at(-1)?.why), /auto-merge is on/);
});

test("a rollout is live only when every Kustomization is Ready on a commit with the change", () => {
	const contains = (commit: string) => commit === NEWER;
	const state = (...items: Json[]) => rollout(items as never, "deploy", contains).is;
	const live = kustomization("apps", NEWER);
	assert.equal(state(live), "passed");
	assert.equal(state(live, kustomization("dns", DEPLOYED)), "pending");
	assert.equal(state(live, kustomization("new", "", "Unknown", "Progressing")), "pending");
	assert.equal(state(live, kustomization("dns", DEPLOYED, "False", "DependencyNotReady")), "pending");
	assert.equal(state(live, kustomization("dns", DEPLOYED, "False", "HealthCheckFailed")), "failed");
	assert.equal(state(live, { ...kustomization("off", DEPLOYED), spec: { suspend: true } }), "passed");
	assert.equal(state(), "blocked");
});

/** A Deployment as Kubernetes shows it once its rollout ended, cut to the fields the script reads. */
const deployment = (name: string, tag: string, status: Json = {}): Json => ({
	kind: "Deployment",
	metadata: { name, namespace: "apps", generation: 2 },
	spec: { replicas: 2, template: { spec: { containers: [{ image: `ghcr.io/o/app:${tag}@sha256:${"f".repeat(64)}` }] } } },
	status: { observedGeneration: 2, replicas: 2, updatedReplicas: 2, availableReplicas: 2, ...status },
});
const release = (commit: string) => `main-${commit.slice(0, 12)}-1798018091`;

test("a project that ships an image is live once its workloads run a release with the change", async () => {
	const push = (over: Json) => run({ event: "push", head_sha: MERGE, created_at: at(5), ...ended("success", 60), ...over });
	const image = (over: Json = {}) => push({ id: 3, name: "image", path: ".github/workflows/image.yml", workflow_id: 8, ...over });
	const other = { ...deployment("other", "1"), spec: { template: { spec: { containers: [{ image: "ghcr.io/o/app-two:main-1" }] } } } };
	// A pull request's preview runs the same image, built from a commit that never reaches the default branch.
	const always = [deployment("preview", `sha-${OLD.slice(0, 12)}`), other];
	const stuck = { type: "Progressing", status: "False", reason: "ProgressDeadlineExceeded", message: "it timed out progressing" };
	const cases: [string, Json[], (t: number) => Json[], number, RegExp, [number, number]][] = [
		[
			"the release arrives, then its pods do",
			[push({ id: 2 }), image()],
			(t) => [
				t < 900
					? deployment("app", release(DEPLOYED))
					: deployment("app", release(NEWER), t < 1000 ? { replicas: 3, updatedReplicas: 1 } : {}),
			],
			0,
			/^undefined$/,
			[1000, 1060],
		],
		["the change builds no image", [push({ id: 2 })], () => [deployment("app", release(DEPLOYED))], 0, /nothing to roll out/, [0, 0]],
		[
			"its image build failed, and a newer commit is green",
			[push({ id: 4, head_sha: NEWER }), image(ended("failure", 50)), push({ id: 2 })],
			() => [deployment("app", release(DEPLOYED))],
			1,
			/image\.yml/,
			[0, 0],
		],
		[
			"its pods don't start",
			[push({ id: 2 }), image()],
			() => [deployment("app", release(MERGE), { updatedReplicas: 1, conditions: [stuck] })],
			1,
			/app.*it timed out progressing/,
			[0, 0],
		],
		["nothing runs the image", [push({ id: 2 }), image()], () => [], 6, /no release of ghcr\.io\/o\/app/, [0, 0]],
		[
			"the release never arrives",
			[push({ id: 2 }), image()],
			() => [deployment("app", release(DEPLOYED))],
			4,
			new RegExp(`app runs ${release(DEPLOYED)}`),
			[4000, 4000],
		],
	];
	for (const [name, runs, workloads, exit, why, [from, to]] of cases) {
		const github = fake(
			green({ state: "closed", merged: true, merged_at: at(0), merge_commit_sha: MERGE }, (path) => {
				if (path.includes("ci-events.json")) return config({ image: "ghcr.io/o/app", workflow: "image.yml" });
				if (path.includes("event=push")) return { body: { workflow_runs: runs } };
				if (/^actions\/runs\/\d+\/jobs/.test(path)) return { body: { jobs: [] } };
				if (path.startsWith(`compare/${MERGE}...`))
					return { body: { status: NEWER.startsWith(path.split("...")[1] ?? "") ? "ahead" : "behind" } };
			}),
			{ exec: async () => JSON.stringify({ items: [...always, ...workloads(github.seconds())] }) },
		);
		assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "live", "--timeout", "4000"], github.world), exit, name);
		assert.equal(github.events.at(-1)?.stage, "live", name);
		assert.match(String(github.events.at(-1)?.why), why, name);
		assert.ok(github.seconds() >= from && github.seconds() <= to, `${name} ended after ${github.seconds()} s`);
	}
});

test("a project file that names a workflow alone is refused with an example", async () => {
	for (const live of [{ workflow: "image.yml" }, { image: "ghcr.io/o/app", workflow: "image.yml", flux: true }]) {
		const github = fake(green({}, (path) => (path.includes("ci-events.json") ? config(live) : undefined)));
		assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "live"], github.world), 2, JSON.stringify(live));
		assert.match(github.notes.join("\n"), /ci-events\.json.*"image".*"workflow"/s);
	}
});

test("a watch cut short continues with the same command and repeats nothing", async () => {
	const answer = green({}, (path, t) => {
		if (path.startsWith("actions/runs?head_sha=")) return { body: { workflow_runs: [run(t >= 200 ? ended("failure", 200) : {})] } };
		if (path.startsWith("actions/runs/1/jobs"))
			return {
				body: { jobs: [failedJob, job({ id: 12, name: "e2e", ...(t >= 200 ? { ...ended("success", 200), completed_at: at(200) } : {}) })] },
			};
		if (path === "actions/jobs/11/logs") return { body: PARALLEL };
		if (path.endsWith("/annotations?per_page=50")) return { body: [] };
	});
	const command = ["-R", "o/r", "--pr", "5", "--timeout", "100", "--log-dir", folder()];
	const first = fake(answer, {}, 40);
	assert.equal(await main(command, first.world), 4);
	assert.deepEqual(
		first.events.map((e) => e.event),
		["head", "job_failed", "done"],
	);
	assert.match(String(first.events.at(-1)?.why), /e2e/);
	const second = fake(answer, {}, 150);
	assert.equal(await main(command, second.world), 1);
	assert.deepEqual(
		second.events.map((e) => e.event),
		["resumed", "done"],
	);
	assert.match(JSON.stringify(second.events[0]), /checks.*11\.log/);
});

test("GitHub's limits are obeyed, and the wait is said", async () => {
	const reset = String((START + 900_000) / 1000);
	const cases: [string, Reply, number][] = [
		["retry-after", { status: 429, headers: { "retry-after": "30" }, body: {} }, 30],
		["secondary", { status: 403, body: { message: "You have exceeded a secondary rate limit." } }, 60],
		[
			"spent",
			{
				status: 403,
				headers: { "x-ratelimit-remaining": "0", "x-ratelimit-limit": "5000", "x-ratelimit-reset": reset },
				body: { message: "API rate limit exceeded" },
			},
			900,
		],
		[
			"nearly spent",
			{ headers: { "x-ratelimit-remaining": "200", "x-ratelimit-limit": "5000", "x-ratelimit-reset": reset }, body: pull() },
			900,
		],
	];
	for (const [name, reply, seconds] of cases) {
		const once = [reply];
		const github = fake(green({}, () => once.pop()));
		assert.equal(await main(["-R", "o/r", "--pr", "5"], github.world), 0, name);
		const again = github.requests[1]?.t ?? 0;
		assert.ok(again >= seconds && again <= seconds + 5, `${name}: asked again after ${again} s`);
		assert.ok(
			github.events.some((e) => e.event === "waiting"),
			name,
		);
	}
});

test("a refusal holds for every watch of the login, and one request finds out when it is over", async () => {
	const cache = folder();
	const refusal: Reply = { status: 403, body: { message: "You have exceeded a secondary rate limit." } };
	const first = fake(() => refusal, { cache });
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--once"], first.world), 69);
	assert.equal(first.requests.length, 1);
	const look = fake(green(), { cache }, 10);
	assert.equal(await main(["-R", "o/r", "--pr", "6", "--status"], look.world), 69);
	assert.equal(look.requests.length, 0);
	assert.match(String(look.events.at(-1)?.why), /rate limit.* 50 s/);
	// Still refused at 60 s: the wait doubles, also for a watch that starts later.
	const still = fake((path, t) => (t < 100 ? refusal : green()(path, t)), { cache }, 10);
	assert.equal(await main(["-R", "o/r", "--pr", "5"], still.world), 0);
	assert.deepEqual(still.requests.slice(0, 3).map(({ t, status }) => [t, status]), [[60, 403], [180, 200], [180, 200]]);
	// It was over for the others too.
	const later = fake(green(), { cache }, 200);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--status"], later.world), 0);
});

test("a login refused for a moment does not end a running watch, and one refused for good does", async () => {
	const refused: Reply = { status: 401, body: { message: "Bad credentials" } };
	const command = ["-R", "o/r", "--pr", "5"];
	// Refused for one request, then the login works again: the watch runs on to its end.
	let calls = 0;
	const moment = fake(green({}, () => (++calls === 2 ? refused : undefined)));
	assert.equal(await main(command, moment.world), 0);
	assert.equal(moment.requests.filter(({ status }) => status === 401).length, 1);
	assert.ok(
		moment.events.some((e) => e.event === "waiting"),
		"waiting",
	);
	assert.equal(moment.events.at(-1)?.event, "done");
	assert.equal(moment.events.at(-1)?.conclusion, "success");
	// Refused from the second request on: the watch ends with the fix named.
	let seen = 0;
	const dead = fake(green({}, () => (++seen >= 2 ? refused : undefined)));
	assert.equal(await main(command, dead.world), 69);
	assert.equal(dead.events.at(-1)?.conclusion, "unavailable");
	assert.equal(
		dead.events.at(-1)?.why,
		"GitHub refuses this login (401): run `gh auth login`, or set GH_TOKEN to a valid token",
	);
	// Refused from the first request: one request is sent, and nothing waits.
	const never = fake(green({}, () => refused));
	assert.equal(await main(command, never.world), 69);
	assert.equal(never.requests.length, 1);
	assert.equal(never.seconds(), 0);
});

test("an answer another process got costs nothing again, and is never taken for a new one", async () => {
	const cache = folder();
	const first = fake(green(), { cache });
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--status"], first.world), 0);
	const again = fake(green(), { cache }, 5);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--status"], again.world), 0);
	assert.ok(again.requests.length > 0);
	assert.deepEqual(again.requests.filter(({ status }) => status === 200), []);
	assert.deepEqual(again.events, first.events);
	const pushed = fake(green({}, (path) => (path === "git/ref/heads/topic" ? { body: { object: { sha: NEXT } } } : undefined)), { cache }, 10);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--status"], pushed.world), 0);
	assert.equal(pushed.events.at(-1)?.sha, NEXT.slice(0, 10));
	// Another login may not see what this one does.
	const other = fake(green(), { cache, env: { GH_TOKEN: "y" } }, 15);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--status"], other.world), 0);
	assert.equal(other.requests.find(({ path }) => path === "pulls/5")?.status, 200);
});

test("a watch that waits asks no more often than GitHub wants, and still sees a push", async () => {
	const quiet = (over: Json = {}, more: Answer = () => undefined): Answer =>
		green(over, (path, t) =>
			more(path, t) ??
			(path === "git/ref/heads/topic" ? { headers: { "x-poll-interval": "300" }, body: { object: { sha: t < 400 ? HEAD : NEXT } } } : undefined));
	const count = (github: ReturnType<typeof fake>, path: string) => github.requests.filter((r) => r.path === path).length;

	const polling = fake(quiet({}, (path, t) =>
		path === "pulls/5" ? { body: pull({ head: { sha: t < 405 ? HEAD : NEXT, ref: "topic", repo: { full_name: "o/r" } } }) } : undefined));
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "merged", "--timeout", "900"], polling.world), 4);
	assert.ok(count(polling, "git/ref/heads/topic") <= 8, `${count(polling, "git/ref/heads/topic")} looks at the branch`);
	const seen = polling.requests.find(({ path }) => path.startsWith(`actions/runs?head_sha=${NEXT}`))?.t ?? Infinity;
	assert.ok(seen <= 420, `the push was seen after ${seen - 400} s`);

	// The event stream tells of the merge, so the watch looks only for an event that was missed.
	const listening = fake(green(), { listen: () => ({ attached: () => true, stop: () => {} }) });
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "merged", "--timeout", "900"], listening.world), 4);
	assert.ok(count(listening, "pulls/5") <= 18, `${count(listening, "pulls/5")} looks at the pull request`);

	// The deploy branch does not exist yet: each 404 costs a request.
	const absent = fake(green({ state: "closed", merged: true, merged_at: at(0), merge_commit_sha: MERGE }, (path) =>
		path === "contents/.github/ci-events.json" ? config({ branch: "deploy" }) : undefined));
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "promoted", "--timeout", "600"], absent.world), 4);
	assert.ok(count(absent, "branches/deploy") <= 11, `${count(absent, "branches/deploy")} looks for a branch that is not there`);
});

/** One clock for several watches: it moves to the next time when all of them sleep. */
function sharedClock(watches: number) {
	let now = START;
	let awake = watches;
	const sleeping: { until: number; wake: () => void }[] = [];
	const move = () => {
		if (awake > 0) return;
		const next = sleeping.sort((a, b) => a.until - b.until).shift();
		if (!next) return;
		now = Math.max(now, next.until);
		awake++;
		next.wake();
	};
	const leave = () => {
		awake--;
		move();
	};
	return {
		now: () => now,
		sleep: (ms: number) =>
			new Promise<void>((wake) => {
				sleeping.push({ until: now + ms, wake });
				leave();
			}),
		leave,
	};
}

test("many watches on two machines are never refused, leave a share of the hour to others, and go on until the reset", async () => {
	const [WATCHES, HOUR, LIMIT] = [12, 3600, 1500];
	const clock = sharedClock(WATCHES);
	const seconds = () => (clock.now() - START) / 1000;
	// Each region of GitHub counts for itself, and this one's hours end at different times.
	const regions = [{ reset: HOUR, used: 0 }, { reset: HOUR - 600, used: 0 }];
	const sent: { machine: number; t: number; status: number }[] = [];
	let least = LIMIT;
	const watch = async (i: number) => {
		const machine = i % 2;
		const head = String(i).padStart(40, "0");
		const github = fake((path, t) => {
			if (path === `pulls/${i}`) return { body: pull({ number: i, head: { sha: head, ref: `topic-${i}`, repo: { full_name: "o/r" } } }) };
			if (path === `git/ref/heads/topic-${i}`) return { headers: { "x-poll-interval": "300" }, body: { object: { sha: head } } };
			if (path.startsWith(`actions/runs?head_sha=${head}`))
				return { body: { workflow_runs: [1, 2].map((n) => run({ id: 10 * i + n, workflow_id: n, head_sha: head })) } };
			// A step ends between two looks, so every look at a run's jobs costs a request.
			if (path.includes("/jobs")) return { body: { jobs: [job({ steps: [{ name: `step ${t}`, number: 1, status: "in_progress", conclusion: null }] })] } };
		}, { cache: machines[machine], now: clock.now, sleep: clock.sleep });
		const world = {
			...github.world,
			fetch: async (url: string, init?: RequestInit) => {
				const region = regions[url.includes("/pulls/") ? 0 : 1] as (typeof regions)[number];
				if (seconds() >= region.reset) Object.assign(region, { reset: region.reset + HOUR, used: 0 });
				const answer = await github.world.fetch(url, init);
				// The login's other tools take a third of the hour, evenly.
				const left = () => LIMIT - region.used - Math.floor((LIMIT / 3) * (1 - (region.reset - seconds()) / HOUR));
				const refused = left() <= 0;
				if (!refused && answer.status !== 304) region.used++;
				least = Math.min(least, left());
				sent.push({ machine, t: seconds(), status: refused ? 403 : answer.status });
				const headers = {
					...Object.fromEntries(answer.headers),
					"x-ratelimit-limit": String(LIMIT),
					"x-ratelimit-remaining": String(Math.max(left(), 0)),
					"x-ratelimit-reset": String(START / 1000 + region.reset),
				};
				return refused ? new Response('{"message": "API rate limit exceeded"}', { status: 403, headers }) : new Response(answer.body, { status: answer.status, headers });
			},
		};
		assert.equal(await main(["-R", "o/r", "--pr", String(i), "--timeout", String(HOUR - 601)], world), 4);
		clock.leave();
	};
	const machines = [folder(), folder()];
	await Promise.all(Array.from({ length: WATCHES }, (_, i) => watch(i)));
	assert.deepEqual(sent.filter(({ status }) => status === 403), []);
	assert.ok(least >= LIMIT * 0.08, `only ${least} of ${LIMIT} requests were left`);
	for (const machine of [0, 1]) {
		const times = sent.filter((r) => r.machine === machine).map(({ t }) => t);
		for (let minute = 0; minute < 50; minute++) {
			const together = times.filter((t) => t >= minute * 60 && t < (minute + 1) * 60).length;
			assert.ok(together <= (minute === 0 ? 80 : 60), `${together} requests in minute ${minute}`);
		}
		assert.ok((times.at(-1) ?? 0) > HOUR - 900, `the last look was after ${times.at(-1)} s`);
	}
});

// The template's own text, comment included.
const TEXT_FILTER = `on:
  push:
    branches: [main]
    # Context7: /websites/github_en_actions, "paths-ignore". The pre-push hook checks the text.
    paths-ignore: &text
      - "*.md"
      - "**/README.md"
      - "**/AGENTS.md"
      - "**/CLAUDE.md"
      - docs/**
      - .agents/**
      - .claude/**
      - .omp/**
      - .impeccable/**
      - .vscode/**
      - LICENSE
  pull_request:
    paths-ignore: *text
  workflow_dispatch:
`;

test("a verified text-only change skips CI and follows the merge without waiting for a deployment", async () => {
	const page2 = "https://api.github.com/repos/o/r/pulls/5/files?per_page=100&page=2";
	const docs = { filename: "docs/help.md", status: "modified" };
	const readme = { filename: "README.md", status: "modified" };
	const answer = (last: Json, workflow = TEXT_FILTER, merges = 10): Answer => (path, t) => {
		if (path.startsWith("contents/.github/workflows/ci.yml?ref="))
			return { body: { content: Buffer.from(workflow).toString("base64") } };
		if (path === "contents/.github/ci-events.json") return config({ branch: "deploy", flux: true });
		if (path === "branches/deploy") return { body: { commit: { sha: DEPLOYED } } };
		if (path === `compare/${MERGE}...${DEPLOYED}`) return { body: { status: "behind" } };
		if (path === "pulls/5") return { body: pull({
			changed_files: 2,
			...(t >= merges ? { state: "closed", merged: true, merge_commit_sha: MERGE, merged_at: at(merges) } : {}),
		}) };
		if (path.startsWith("pulls/5/reviews")) return { body: [] };
		if (path === "pulls/5/files?per_page=100") return { headers: { link: `<${page2}>; rel="next"` }, body: [docs] };
		if (path.endsWith("&page=2")) return { body: [last] };
		if (path === "git/ref/heads/topic") return { body: { object: { sha: HEAD } } };
		if (path === `commits/${MERGE}?per_page=100`) return { body: { files: [docs, last] } };
		if (path.startsWith("actions/runs?")) return { body: { workflow_runs: [] } };
	};
	const watched = fake(answer(readme));
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--until", "live"], watched.world), 0);
	assert.match(String(watched.events.find((event) => event.event === "passed" && event.stage === "ci")?.why), /paths-ignore/);
	assert.match(String(watched.events.at(-1)?.why), /no deploy needed/);
	// A text-only change merges within a minute, so the watch can start after it. The project's list has a path of its own.
	const own = TEXT_FILTER.replace("- LICENSE", "- LICENSE\n      - .mcp.json");
	const late = fake(answer({ filename: ".mcp.json", status: "modified" }, own, 0));
	assert.equal(await main(["-R", "o/r", "--pr", "5"], late.world), 0);
	assert.match(String(late.events.at(-1)?.why), /paths-ignore/);
	for (const [file, workflow] of [
		[{ filename: "nested/notes.md", status: "added" }, TEXT_FILTER],
		[{ ...readme, status: "renamed", previous_filename: "src/code.ts" }, TEXT_FILTER],
		[readme, TEXT_FILTER.replace("paths-ignore: *text", "")],
		[readme, TEXT_FILTER.replace("- LICENSE", '- "!README.md"')],
	] as const) {
		const pending = fake(answer(file, workflow));
		assert.equal(await main(["-R", "o/r", "--pr", "5", "--once"], pending.world), 4);
		assert.equal(pending.events.at(-1)?.conclusion, "pending");
	}
});

test("asking once answers where it stands, without waiting", async () => {
	const github = fake(
		green({}, (path) =>
			path.startsWith("actions/runs?head_sha=")
				? { body: { workflow_runs: [run({})] } }
				: path.startsWith("actions/runs/1/jobs")
					? { body: { jobs: [job({ status: "queued" }), job({ id: 12, name: "e2e" })] } }
					: undefined,
		),
		{},
		90,
	);
	assert.equal(await main(["-R", "o/r", "--pr", "5", "--status"], github.world), 0);
	assert.deepEqual(github.events, [
		{
			event: "status",
			pr: 5,
			sha: HEAD.slice(0, 10),
			stage: "ci",
			state: "running",
			why: "checks waiting 90 s for a runner; e2e running 90 s",
		},
	]);
	assert.equal(github.seconds(), 90);
});

test("a missing login, permission or target ends in one line that names the fix", async () => {
	const permission = fake(
		green({}, (path) =>
			path.startsWith("actions/runs")
				? {
						status: 403,
						headers: { "x-accepted-github-permissions": "actions=read" },
						body: { message: "Resource not accessible by personal access token" },
					}
				: undefined,
		),
	);
	assert.equal(await main(["-R", "o/r", "--pr", "5"], permission.world), 69);
	assert.match(String(permission.events.at(-1)?.why), /actions=read/);

	const login = fake(() => missing, { env: {} });
	assert.equal(await main(["-R", "o/r", "--pr", "5"], login.world), 69);
	assert.match(String(login.events.at(-1)?.why), /GH_TOKEN/);

	for (const [args, fix] of [
		[["-R", "o/r"], /--pr/],
		[["-R", "o/r", "--sha", "abc1234", "--run", "1"], /one of/],
		[["-R", "o/r", "--pr", "5", "--until", "promoted"], /ci-events\.json/],
		[["-R", "o/r", "--pr", "5", "--untill", "live"], /--untill/],
	] as const) {
		const usage = fake(green());
		assert.equal(await main([...args], usage.world), 2, args.join(" "));
		assert.match(usage.notes.join("\n"), fix);
	}
});

test("the installed command starts, and says in one line when Node is too old", () => {
	const command = join(import.meta.dirname, "ci-events.ts");
	const help = spawnSync(command, ["--help"], { encoding: "utf8" });
	assert.deepEqual([help.status, help.stderr], [0, ""]);
	assert.match(help.stdout, /--until/);
	const bin = folder();
	writeFileSync(join(bin, "node"), "#!/bin/sh\necho v20.11.1\n", { mode: 0o755 });
	const old = spawnSync(command, [], { encoding: "utf8", env: { PATH: `${bin}:/usr/bin:/bin` } });
	assert.equal(old.status, 69);
	assert.match(old.stderr, /^ci-events: Node v20\.11\.1 is too old: install Node 22\.18 .*\n$/);
});
