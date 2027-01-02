// Run: node --test forgejo.test.ts
// forgejo.recorded.json is what Forgejo 15.0.15 answered about a repository in which pull requests passed, failed to roll
// out and were reverted, cut to the fields that are read, with the names of the server and the repository replaced.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { main } from "./watch.ts";

type Json = Record<string, any>;
const recorded: Record<"runs" | "tasks" | "commits" | "pulls", Json[]> & { statuses: Record<string, Json[]> } = JSON.parse(
	readFileSync(join(import.meta.dirname, "forgejo.recorded.json"), "utf8"),
);
const API = "https://git.example.org/api/v1/repos/o/r/";
const ORIGIN = "remote.origin.url https://git.example.org/o/r.git";
const TEXT = ["docs/**", '"*.md"'].map((path) => `      - ${path}\n`).join("");
const WORKFLOW = `on:\n  pull_request:\n    paths-ignore: &text\n${TEXT}  push:\n    branches: [main]\n    paths-ignore: *text\n`;

const folders: string[] = [];
after(() => {
	for (const folder of folders) rmSync(folder, { recursive: true });
});
function folder(): string {
	folders.push(mkdtempSync(join(tmpdir(), "ci-events-forgejo-")));
	return folders.at(-1) as string;
}

/** Forgejo as it was at each moment after `from`, on a clock that moves only by sleeping. `over` answers first. */
function forgejo(from: string, { remotes = ORIGIN, env = {}, over = () => undefined, cluster }: {
	remotes?: string;
	env?: Record<string, string>;
	over?: (path: string) => unknown;
	cluster?: unknown[];
} = {}) {
	let now = Date.parse(from);
	const events: Json[] = [];
	const requests: { url: string; login: string | null }[] = [];
	const by = (time: string, late = 0) => Date.parse(time) + late * 1000 <= now;
	const line = () => recorded.commits.filter((commit) => by(commit.commit.committer.date));
	const run = (r: Json) => (by(r.stopped) ? r : { ...r, status: by(r.started) ? "running" : "waiting", duration: 0 });
	// The promotion comes with the next sweep after a green run.
	const promoted = () => line().find(({ sha }) => recorded.runs.some((r) => r.commit_sha === sha && r.status === "success" && by(r.stopped, 40)));
	const pull = (p: Json) => (p.merged_at && by(p.merged_at) ? p : { ...p, state: "open", merged: false, merged_at: null, head: { ...p.head, sha: p.refs_head } });
	const answer = (path: string, q: URLSearchParams): unknown => {
		const own = over(path);
		if (own !== undefined) return own;
		const [, sha = ""] = /^(?:git\/)?commits\/(\w+)/.exec(path) ?? [];
		const n = Number(/^(?:git\/refs\/pull|pulls)\/(\d+)/.exec(path)?.[1]);
		const [first] = recorded.pulls.filter((p) => p.number === n && by(p.created_at));
		if (path === "contents/.github/ci-events.json") return { content: Buffer.from('{"live": {"branch": "deploy", "flux": true}}').toString("base64") };
		if (path.startsWith("branches/")) {
			const tip = path === "branches/deploy" ? promoted() : path === "branches/main" ? line()[0] : undefined;
			const open = recorded.pulls.map(pull).find((p) => p.state === "open" && path === `branches/${p.head.label}`);
			const id = tip?.sha ?? open?.head.sha;
			return id && { commit: { id, timestamp: from } };
		}
		if (path.startsWith("git/refs/pull/")) return first && [{ ref: `refs/pull/${n}/head`, object: { sha: first.refs_head } }];
		if (path === `pulls/${n}`) return first && pull(first);
		if (path === `pulls/${n}/reviews`) return first && [];
		if (path === "pulls") return recorded.pulls.filter((p) => by(p.created_at)).map(pull).filter((p) => p.state === q.get("state"));
		if (path === `commits/${sha}/pull`) return recorded.pulls.find((p) => p.merge_commit_sha === sha);
		if (path === `commits/${sha}/statuses`) return (recorded.statuses[sha] ?? []).filter((s) => by(s.created_at));
		if (path === `git/commits/${sha}`) return recorded.commits.find((c) => c.sha.startsWith(sha));
		if (path === "commits") {
			const at = (ref: string | null) => recorded.commits.findIndex((c) => c.sha === ref);
			const not = at(q.get("not"));
			return recorded.commits.slice(at(q.get("sha")), not === -1 ? undefined : not).slice(0, Number(q.get("limit")));
		}
		if (path === "actions/runs")
			return {
				workflow_runs: recorded.runs
					.filter((r) => by(r.created) && (!q.has("head_sha") || r.commit_sha === q.get("head_sha")))
					.filter((r) => (!q.has("ref") || q.get("ref") === `refs/heads/${r.prettyref}`) && (!q.has("run_number") || r.index_in_repo === Number(q.get("run_number"))))
					.map(run),
			};
		if (path === "actions/tasks")
			return { workflow_runs: recorded.tasks.filter((t) => by(t.created_at)).map((t) => (by(t.updated_at) ? t : { ...t, status: "running" })) };
	};
	const world = {
		env: { FORGEJO_URL: "https://git.example.org", FORGEJO_TOKEN: "secret", HOME: "/dev/null", ...env } as Record<string, string | undefined>,
		tmp: folder(),
		cache: "/dev/null",
		now: () => now,
		random: () => 0.5,
		sleep: async (ms: number) => {
			now += ms;
			if (now - Date.parse(from) > 3600_000) throw new Error("the watch never ended");
		},
		exec: async (command: string): Promise<string> => {
			if (command === "git") return remotes;
			if (command === "kubectl" && cluster) return JSON.stringify({ items: cluster });
			throw Object.assign(new Error(`spawn ${command} ENOENT`), { code: "ENOENT" });
		},
		print: (text: string) => void events.push(JSON.parse(text)),
		note: () => {},
		fetch: async (url: string, init?: RequestInit) => {
			requests.push({ url, login: new Headers(init?.headers).get("authorization") });
			const { pathname, searchParams, origin } = new URL(url);
			const path = url.startsWith(API) ? decodeURIComponent(pathname).slice("/api/v1/repos/o/r/".length) : origin;
			const body = answer(path, searchParams);
			return new Response(JSON.stringify(body ?? { message: "The target couldn't be found." }), { status: body === undefined ? 404 : 200 });
		},
	};
	const ask = async (...args: string[]) => ({ exit: await main(args, world), last: events.at(-1) as Json });
	return { world, events, requests, ask, at: () => new Date(now).toISOString() };
}
const AFTER = "2026-12-28T18:00:00-07:00";

test("a review on Forgejo that requests changes is named, until the next commit waits for its own", async () => {
	const head = "d4753dbddcb86d411397dc13fb3ceaab124bffa0";
	const pulled = recorded.pulls.find((p) => p.number === 6) as Json;
	const review = (over: Json): Json => ({
		id: 1,
		user: { login: "factory" },
		state: "REQUEST_CHANGES",
		commit_id: head,
		html_url: "https://git.example.org/o/r/pulls/6#issuecomment-1",
		submitted_at: "2026-12-28T17:46:00-07:00",
		dismissed: false,
		...over,
	});
	const comment: Json = {
		id: 2,
		user: { login: "author" },
		state: "COMMENT",
		commit_id: head,
		html_url: "https://git.example.org/o/r/pulls/6#issuecomment-2",
		submitted_at: "2026-12-28T17:50:00-07:00",
		dismissed: false,
	};
	const draft = (reviews: Json[]) =>
		forgejo("2026-12-28T17:44:40-07:00", {
			over: (path) => {
				if (path === "pulls/6")
					return { ...pulled, state: "open", merged: false, merged_at: null, draft: true, head: { ...pulled.head, sha: pulled.refs_head } };
				if (path === "pulls/6/reviews") return reviews;
				return undefined;
			},
		});

	const requested = review({});
	const blocked = draft([requested, comment]);
	await blocked.ask("--pr", "6", "--until", "merged", "--status");
	assert.equal(blocked.events.at(-1)?.state, "blocked");
	assert.match(String(blocked.events.at(-1)?.why), /factory.*requested changes|requested changes.*factory/);
	assert.equal(blocked.events.at(-1)?.url, requested.html_url);

	const next = draft([review({ commit_id: "a57b974929f8170214941170caa747d0ccfb59ab" }), comment]);
	await next.ask("--pr", "6", "--until", "merged", "--status");
	assert.equal(next.events.at(-1)?.state, "waiting");
	assert.match(String(next.events.at(-1)?.why), /review of the new commit/);

	const dismissed = draft([review({ dismissed: true }), comment]);
	await dismissed.ask("--pr", "6", "--until", "merged", "--status");
	assert.equal(dismissed.events.at(-1)?.state, "blocked");
	assert.match(String(dismissed.events.at(-1)?.why), /draft/);
});

test("a draft pull request on Forgejo with green checks is blocked, and the command that makes it ready is named", async () => {
	const pulled = recorded.pulls.find((p) => p.number === 6) as Json;
	const forge = forgejo(AFTER, {
		over: (path) =>
			path === "pulls/6" ? { ...pulled, state: "open", merged: false, merged_at: null, draft: true, head: { ...pulled.head, sha: pulled.refs_head } } : undefined,
	});
	const { exit, last } = await forge.ask("--pr", "6", "--until", "merged");
	assert.equal(exit, 6);
	assert.equal(last.why, "the pull request is a draft");
	assert.equal(last.next, "fgj pr ready 6 -R git.example.org/o/r");
});

test("one command follows a pull request on Forgejo from its push to the rollout that fails", async () => {
	const forge = forgejo("2026-12-28T17:43:12-07:00");
	assert.equal((await forge.ask("--pr", "6", "--until", "live")).exit, 1);
	assert.deepEqual(
		forge.events.filter(({ event }) => event !== "waiting").map(({ event, stage, sha }) => [event, stage, sha].filter(Boolean).join(" ")),
		["head d4753dbddc", "passed ci d4753dbddc", "passed merged f14092dc91", "passed main f14092dc91", "passed promoted f14092dc91", "done live f14092dc91"],
	);
	assert.match(forge.events.at(-1)?.why, /could not roll out rehearsal at f14092dc91: health check failed/);
	assert.ok(Date.parse(forge.at()) < Date.parse("2026-12-28T17:48:30-07:00"), `ended at ${forge.at()}`);
});

test("asked later, a reverted change is not live, and the others are, also when their branch was used again", async () => {
	const forge = forgejo(AFTER);
	const reverted = await forge.ask("--pr", "6", "--until", "live");
	assert.equal(reverted.exit, 1);
	assert.equal(reverted.last.why, "Flux could not roll out rehearsal (health check failed), and #7 reverted the change");
	assert.equal((await forge.ask("--pr", "5", "--until", "live")).exit, 0);
	assert.deepEqual((await forge.ask("--pr", "7", "--status")).last, { event: "status", pr: 7, sha: "9f67a58f16", stage: "live", state: "passed" });
	// The head of a merged pull request, whose branch holds another commit by now.
	assert.deepEqual((await forge.ask("--sha", "d4753dbddcb86d411397dc13fb3ceaab124bffa0", "--status")).last.pr, 6);
});

test("a pull request that goes live names the issues its body closes that are still open", async () => {
	const pulled = recorded.pulls.find((p) => p.number === 5) as Json;
	const issue = (number: number, state: string, over: Json = {}) => ({ number, state, pull_request: null, ...over });
	const issues: Record<string, Json> = {
		"issues/12": issue(12, "open"),
		"issues/13": issue(13, "closed"),
		"issues/14": issue(14, "open", { pull_request: { merged: false } }),
		"issues/15": issue(15, "open"),
	};
	const forge = forgejo(AFTER, {
		over: (path) => (path === "pulls/5" ? { ...pulled, body: "Closes #12, fixes #13, closes #16 and resolves #14. A hot-fix #15, not `Closes #15`." } : issues[path]),
	});
	const { exit, last } = await forge.ask("--pr", "5", "--until", "live");
	assert.equal(exit, 0);
	assert.deepEqual([last.open_issues, last.next], [["#12"], "fgj issue close 12 -R git.example.org/o/r"]);
	assert.equal(last.why, "could not check the linked issues: #16");
});

test("the rollout waits for each Kustomization, by the cluster that follows the repository or by the commits before", async () => {
	const early = "2026-12-28T17:51:50-07:00"; // The last commit is promoted, and Flux has not reported on it.
	const waiting = await forgejo(early).ask("--pr", "7", "--status");
	assert.deepEqual([waiting.last.state, waiting.last.why], ["running", "0 of 1 Kustomizations rolled out; waiting for rehearsal"]);

	const source = (url: string) => ({ kind: "GitRepository", metadata: { name: "flux-system", namespace: "flux-system" }, spec: { url } });
	const follower = (name: string, spec = {}) => ({
		kind: "Kustomization",
		metadata: { name, namespace: "flux-system" },
		spec: { sourceRef: { kind: "GitRepository", name: "flux-system" }, ...spec },
	});
	const items = [follower("rehearsal"), follower("added"), follower("parked", { suspend: true })];
	const added = await forgejo(AFTER, { cluster: [source("https://git.example.org/o/r.git"), ...items] }).ask("--pr", "7", "--status");
	assert.equal(added.last.why, "1 of 2 Kustomizations rolled out; waiting for added");
	const mirror = await forgejo(AFTER, { cluster: [source("https://github.com/o/r"), ...items] }).ask("--pr", "7", "--status");
	assert.equal(mirror.last.state, "passed");

	// Flux writes every event without an error as a success.
	const sha = "9f67a58f162c01eff68c1487645223cd9f196556";
	const [status] = recorded.statuses[sha] as [Json];
	const dependency = { ...status, description: "dependency not ready" };
	const blocked = await forgejo(AFTER, { over: (path) => (path === `commits/${sha}/statuses` ? [dependency] : undefined) }).ask("--pr", "7", "--status");
	assert.equal(blocked.last.state, "running");
});

test("a failed job on Forgejo has its cause from Loki, which gets no login, and else says where its log is", async () => {
	const bare = forgejo(AFTER);
	assert.equal((await bare.ask("--run", "9")).exit, 1);
	const without = bare.events.find(({ event }) => event === "job_failed");
	assert.deepEqual([without?.job, without?.run, without?.log], ["checks", 9, null]);
	assert.match(without?.cause[0], /https:\/\/git\.example\.org\/o\/r\/actions\/runs\/9\/jobs\/1/);

	const lines = [
		'time="2026-12-28T17:01:58-07:00" level=info msg="task 326 repo is o/r"',
		"[ci/checks] ⭐ Run Main actions/checkout@v7",
		"[ci/checks]   | error: not of the step that failed",
		"[ci/checks]   ✅  Success - Main actions/checkout@v7",
		"[ci/checks] ⭐ Run Main scripts/ci-run $TASKS",
		"[ci/checks]   | [lint:yaml] ::group::./compose.yaml",
		"[ci/checks]   | [lint:yaml] ::error file=./compose.yaml,line=45,col=1::45:1 syntax error",
		"[ci/checks]   | [lint:test] 1237 passed",
		"[ci/checks]   | [lint:yaml] ERROR task failed",
		"[ci/checks]   ❌  Failure - Main scripts/ci-run $TASKS",
		"[ci/checks] ⭐ Run Post actions/checkout@v7",
		"[ci/checks] 🏁  Job failed",
	];
	// The end of the log comes after Forgejo says that the job ended.
	const loki = forgejo(AFTER, {
		env: { LOKI_URL: "http://loki.example.org" },
		over: (path) => {
			if (path !== "http://loki.example.org") return;
			const sent = Date.parse(loki.at()) > Date.parse(AFTER) ? lines : lines.slice(0, 4);
			return { data: { result: [{ stream: { k8s_pod_name: "runner-1" }, values: sent.map((text, i) => [String(1e18 + i * 1000), text]).reverse() }] } };
		},
	});
	assert.equal((await loki.ask("--run", "9")).exit, 1);
	const failure = loki.events.find(({ event }) => event === "job_failed");
	assert.deepEqual([failure?.tasks, failure?.cause.length], [["lint:yaml"], 1]);
	assert.match(failure?.cause[0], /compose\.yaml,line=45,col=1::45:1 syntax error/);
	assert.deepEqual(new Set(loki.requests.filter(({ url }) => url.startsWith("http://loki.")).map(({ login }) => login)), new Set([null]));
});

test("--run on Forgejo takes the number in the run's URL, and else the ID that fgj prints", async () => {
	const nine = recorded.runs.find((run) => run.index_in_repo === 9) as Json;
	// The ID of run 9, and a run that has the number 10 while another has that ID.
	const over = (path: string) => (/^actions\/runs\/(?:4089|10)$/.test(path) ? nine : undefined);
	const events = [];
	for (const number of ["9", "4089"]) {
		const forge = forgejo(AFTER, { over });
		assert.equal((await forge.ask("--run", number)).exit, 1);
		events.push(forge.events);
	}
	assert.equal(events[1]?.find(({ event }) => event === "job_failed")?.run, 9);
	assert.deepEqual(events[1], events[0]);
	const ten = recorded.runs.find((run) => run.index_in_repo === 10) as Json;
	assert.equal((await forgejo(AFTER, { over }).ask("--run", "10")).last.sha, ten.commit_sha.slice(0, 10));
	assert.equal((await forgejo(AFTER).ask("--run", "4089")).exit, 3);
});

test("a failed job's line that is cut at 768 bytes still has its log, its tasks and the error that explains it", async () => {
	// From a job whose tests failed because a playbook they ran could not load a module.
	const explains = "E               [ERROR]: couldn't resolve module/action 'kubernetes.core.k8s_info'. This often indicates a misspelling, missing collection, or incorrect module path.";
	const summary =
		"FAILED scripts/test_k3s_nodes.py::ClusterInitOnlyOnExplicitFirstInstall::test_cluster_init_runs_only_on_an_explicit_first_install - AssertionError: 4 != 0 : exit code 4";
	const printed = [
		"[lint:yaml] 212 files checked",
		"[lint:test] >               self.assertRegex(outcome.out, r\"fatal: \\[s[12]\\]\", outcome.text)",
		"[lint:test] E               AssertionError: Regex didn't match: 'fatal: \\\\[s[12]\\\\]' not found in \"_ssh_agent.py:17: CryptographyDeprecationWarning: DSA is deprecated\"",
		"[lint:test] E               _ssh_agent.py:17: CryptographyDeprecationWarning: DSA is deprecated and support will be removed in a future release.",
		`[lint:test] ${explains}`,
		"[lint:test] E               Origin: /tmp/k3s-nodes-a/tasks/k3s-nhc-resume.yml:22:7",
		"[lint:test] scripts/test_k3s_nodes.py:362: AssertionError",
		`[lint:test] ${summary}`,
		"[lint:test] exited with status 1",
		"[lint:test] ERROR task failed",
	];
	const job = `checks (${["yaml", "test", "shell", "python", "markdown", "ansible", "docker", "helm", "go", "rust", "ts", "sql"].map((name) => `lint:${name}`).join(" ")})`;
	const failure = async (lines: string[], ...args: string[]) => {
		const loki = forgejo(AFTER, {
			env: { LOKI_URL: "http://loki.example.org" },
			over: (path) => {
				if (path === "actions/tasks") return { workflow_runs: recorded.tasks.map((task) => (task.id === 326 ? { ...task, name: job } : task)) };
				if (path !== "http://loki.example.org") return;
				const log = ["[ci/checks] ⭐ Run Main scripts/ci-run $TASKS", ...lines.map((line) => `[ci/checks]   | ${line}`), "[ci/checks]   ❌  Failure - Main scripts/ci-run $TASKS", "[ci/checks] 🏁  Job failed"];
				return { data: { result: [{ stream: { k8s_pod_name: "runner-1" }, values: log.map((text, i) => [String(1e18 + i * 1000), text]).reverse() }] } };
			},
		});
		await loki.ask("--run", "9", ...args);
		return loki.events.find(({ event }) => event === "job_failed") as Json;
	};

	const one = await failure(printed);
	const line = JSON.stringify(one);
	assert.ok(Buffer.byteLength(line) <= 768, line);
	assert.equal(one.cause[0], explains);
	assert.deepEqual(one.tasks, ["lint:test"]);
	assert.equal([...one.job].length, 60);
	assert.ok(one.job.endsWith("…"), one.job);
	const whole = await failure(printed, "--lines", "20");
	assert.equal(whole.more, undefined);
	assert.deepEqual(whole.cause.slice(0, 2), [explains, summary]);
	assert.equal(one.cause.length + one.more, whole.cause.length);

	const two = await failure([...printed, "[lint:yaml] ERROR task failed"]);
	assert.equal(two.cause[0], `[lint:test] ${explains}`);
});

test("a job that waits for a runner on Forgejo is told, and one that waits for another job is not", async () => {
	const forge = forgejo("2026-12-28T17:43:34-07:00");
	const { last } = await forge.ask("--pr", "6", "--status");
	assert.equal(last.state, "queued");
	assert.match(last.why, /checks waiting \d s for a runner/);
	assert.doesNotMatch((await forgejo("2026-12-28T17:43:15-07:00").ask("--pr", "6", "--status")).last.why, /checks/);
});

test("the server comes from the checkout's origin, and a login goes to its own server alone", async () => {
	const home = folder();
	mkdirSync(join(home, ".config/homelab"), { recursive: true });
	writeFileSync(join(home, ".config/homelab/forgejo.env"), "FORGEJO_URL=https://git.example.org\nFORGEJO_TOKEN='kept'\n");
	const env = { HOME: home, FORGEJO_URL: "", FORGEJO_TOKEN: "", GH_TOKEN: "hub" };
	const hub = "remote.origin.url git@github.com:o/r.git";
	for (const [remotes, args, server, login] of [
		[`${ORIGIN}\nremote.github.url https://github.com/o/r\nremote.github.gh-resolved base`, [], API, "kept"],
		["remote.origin.url ssh://git@git.example.org:2222/o/r.git", [], API, "kept"],
		[ORIGIN, ["-R", "o/r"], API, "kept"],
		[hub, [], "https://api.github.com/", "hub"],
		[ORIGIN, ["-R", "github.com/o/r"], "https://api.github.com/", "hub"],
		[hub, ["-R", "git.example.org/o/r"], API, "kept"],
		["", ["-R", "o/r"], "https://api.github.com/", "hub"],
	] as const) {
		const forge = forgejo(AFTER, { remotes, env });
		await forge.ask("--pr", "7", ...args);
		assert.ok(forge.requests.length > 0 && forge.requests.every((r) => r.url.startsWith(server) && r.login === `Bearer ${login}`), `${remotes} ${args}`);
	}
	const url = forgejo(AFTER, { remotes: hub, env });
	assert.equal((await url.ask("--pr", "https://git.example.org/o/r/pulls/7")).exit, 0);
	const none = await forgejo(AFTER, { env: { FORGEJO_TOKEN: "" } }).ask("--pr", "7");
	assert.equal(none.exit, 69);
	assert.match(none.last.why, /FORGEJO_TOKEN/);
});

test("a text-only change on Forgejo needs no run and no deployment, and other changes do", async () => {
	const sha = "9f67a58f162c01eff68c1487645223cd9f196556";
	const change = (filename: string) => (path: string) => {
		if (path === "actions/runs") return { workflow_runs: [] };
		if (path === "contents/.forgejo/workflows/ci.yml") return { content: Buffer.from(WORKFLOW).toString("base64") };
		if (path === `git/commits/${sha}`) return { ...recorded.commits[0], files: [{ filename, status: "modified" }] };
		if (path === "branches/deploy") return { commit: { id: recorded.commits[1]?.sha, timestamp: AFTER } };
	};
	const text = await forgejo(AFTER, { over: change("docs/a/b.md") }).ask("--pr", "7", "--until", "live");
	assert.equal(text.exit, 0);
	assert.match(text.last.why, /no deploy needed/);
	assert.equal((await forgejo(AFTER, { over: change("src/a.md") }).ask("--pr", "7", "--until", "live", "--once")).exit, 4);
});
