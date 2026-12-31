// Run: node --test ci-report.test.ts
// recorded.json is what Forgejo 15.0.15, Loki, Prometheus and VictoriaMetrics answered about two hours of one repository,
// cut to the fields that are read, with the names of the servers, the repository, its changes and its tests replaced. The
// expected figures were worked out from Forgejo's database (jobs, pull requests) and by hand from the log lines.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { main } from "./main.ts";

type Json = Record<string, any>;
const recorded: Json = JSON.parse(readFileSync(join(import.meta.dirname, "recorded.json"), "utf8"));
const LOGIN = {
	FORGEJO_URL: "https://git.example.org",
	FORGEJO_TOKEN: "t",
	GRAFANA_URL: "http://grafana.example.org",
	GRAFANA_ADMIN_USER: "u",
	GRAFANA_ADMIN_PASSWORD: "p",
};
const HOUR = ["--since", "1h", "--until", "2026-12-30T23:20:00-07:00"];

const folders: string[] = [];
after(() => {
	for (const folder of folders) rmSync(folder, { recursive: true });
});
function folder(): string {
	folders.push(mkdtempSync(join(tmpdir(), "ci-report-")));
	return folders.at(-1) as string;
}

const METRICS: [string, string][] = [
	["container_cpu_usage_seconds_total", "cpu"],
	["quantile_over_time(0.95, rate(node_pressure", "pressure95"],
	["node_pressure_cpu_waiting_seconds_total", "pressure"],
	["max_over_time(keda_scaler_metrics_value", "waitingMax"],
	["keda_scaler_metrics_value", "waiting"],
	["kueue_admission_wait_time_seconds_sum", "admission"],
	["kueue_admission_wait_time_seconds_count", "admitted"],
	["kueue_pending_workloads", "pending"],
];

function forgejo(path: string, q: URLSearchParams): unknown {
	const paged = (items: Json[]) => {
		// Without both, Forgejo answers with everything.
		assert.ok(q.get("limit") && q.get("page"), `${path} without limit and page`);
		const limit = Number(q.get("limit"));
		return items.slice((Number(q.get("page")) - 1) * limit, Number(q.get("page")) * limit);
	};
	if (path === "/repos/search") return { data: paged(recorded.repos) };
	const rest = path.replace("/repos/octo/lab/", "");
	if (rest === "actions/runs") return { workflow_runs: paged(recorded.runs), total_count: recorded.runs.length };
	if (rest === "actions/tasks") return { workflow_runs: paged(recorded.tasks), total_count: recorded.tasks.length };
	if (rest === "issues") return paged(recorded.issues.filter((i: Json) => Date.parse(i.updated_at) >= Date.parse(q.get("since") as string)));
	if (rest === "commits") return paged(recorded.commits);
	const tree = recorded.trees[rest.replace("git/trees/", "")];
	if (tree) return { sha: "the commit's", tree };
	const file = (text: string) => ({ content: Buffer.from(text).toString("base64") });
	if (rest === "contents/.forgejo/workflows/ci.yml") return file(recorded.workflow);
	if (rest === "contents/.github/ci-events.json") return file(JSON.stringify(recorded.live));
	return undefined;
}

function grafana(path: string, q: URLSearchParams): unknown {
	const query = q.get("query") ?? "";
	const result = (found: unknown) => ({ status: "success", data: { result: found } });
	if (path.startsWith("/loki/")) {
		const [from, to] = [q.get("start"), q.get("end")].map((t) => BigInt(Math.round(Number(t) * 1000)) * 1_000_000n) as [bigint, bigint];
		const lines = recorded.loki.filter(([at]: [string]) => BigInt(at) >= from && BigInt(at) < to);
		return result(
			lines.map(([at, pod, namespace, host, line]: string[]) => ({
				stream: { k8s_pod_name: pod, k8s_namespace_name: namespace, host_name: host },
				values: [[at, line]],
			})),
		);
	}
	if (path.startsWith("/rollups/") && path.endsWith("/export")) return recorded.rollups.map((s: Json) => JSON.stringify(s)).join("\n");
	if (path.startsWith("/rollups/")) return result(recorded.usual);
	if (path.endsWith("/query_range")) return result(recorded.revisions.map((r: Json) => ({ metric: { revision: r.revision }, values: r.values.map((t: number) => [t, "1"]) })));
	const metric = METRICS.find(([part]) => query.includes(part));
	assert.ok(metric, `no recorded answer to ${query}`);
	return result(recorded.prom[metric[1]]);
}

/** Two kinds of runner, cut from the cluster's own: one asks for the pod as a whole, one for its containers. */
const SCALED_JOBS = {
	items: [
		["lab", { resources: { requests: { cpu: "2500m" } }, containers: [{ resources: {} }] }],
		["octo-docker", { containers: [{ resources: { requests: { cpu: "1" } } }, { resources: { requests: { cpu: "250m" } } }] }],
	].map(([name, spec]) => ({ metadata: { name }, spec: { jobTargetRef: { template: { spec } } } })),
};

async function run(args: string[], { env = LOGIN, cache = folder(), down = () => false, kubectl = async () => JSON.stringify(SCALED_JOBS) }: {
	env?: Record<string, string>;
	cache?: string;
	down?: (url: string) => boolean;
	kubectl?: () => Promise<string>;
} = {}) {
	const out: string[] = [];
	const err: string[] = [];
	const urls: string[] = [];
	const code = await main(args, {
		env,
		home: folder(),
		cache,
		exec: (command) => (command === "kubectl" ? kubectl() : Promise.reject(new Error("no checkout"))),
		now: () => Date.parse("2026-12-31T03:00:00-07:00"),
		print: (text) => void out.push(text),
		note: (text) => void err.push(text),
		fetch: async (url) => {
			urls.push(url);
			if (down(url)) return new Response("bad gateway", { status: 502 });
			const { host, pathname, searchParams } = new URL(url);
			const body = host === "git.example.org" ? forgejo(pathname.replace("/api/v1", ""), searchParams) : grafana(pathname.replace("/api/datasources/proxy/uid", ""), searchParams);
			if (body === undefined) return new Response("{}", { status: 404 });
			return new Response(typeof body === "string" ? body : JSON.stringify(body));
		},
	});
	return { code, out: out.join("\n"), err: err.join("\n"), urls };
}
const json = async (args: string[], how = {}) => JSON.parse((await run([...args, "--json"], how)).out);
const near = (actual: number, expected: number, by = 2) => assert.ok(Math.abs(actual - expected) <= by, `${actual} is not about ${expected}`);
const total = (stages: [string, number][]) => stages.reduce((sum, [, seconds]) => sum + seconds, 0);

test("the figures are those of the database and the logs", async () => {
	const report = await json(["octo/lab", ...HOUR]);
	const { openToMerge } = report.headline;
	assert.equal(openToMerge.n, 12);
	near(openToMerge.median, 748);
	near(openToMerge.p90, 1161.7);
	near(openToMerge.trend.before, 443);

	const checks = report.jobs.find((j: Json) => j.event === "pull request" && j.job === "checks");
	assert.equal(checks.runs, 15);
	near(checks.median, 304);
	near(checks.failureRate, 2 / 15, 0.001);

	const [slowest] = report.tasks;
	assert.equal(slowest.task, "lint:test");
	assert.equal(slowest.runs, 10);
	near(slowest.median, 325.15, 0.01);
	near(slowest.totalSeconds, 3292.2, 0.1);
});

test("the slowest path of a change adds up to its time, from opening to merge and from merge to live", async () => {
	const { changes } = await json(["octo/lab", ...HOUR]);
	const merged = changes.find((c: Json) => c.number === 415);
	assert.equal(total(merged.merge), merged.openToMerge);
	const of = (stages: [string, number][], name: string) => stages.find(([stage]) => stage === name)?.[1] ?? 0;
	near(merged.openToMerge, 978);
	near(of(merged.merge, "queue for a runner"), 743);
	near(of(merged.merge, "job ci.yml/ansible"), 187);
	near(of(merged.merge, "merge gate"), 37);

	const live = changes.find((c: Json) => c.number === 404);
	assert.equal(total(live.live), live.mergeToLive);
	near(live.mergeToLive, 1162);
	near(of(live.live, "job ci.yml/checks"), 580);
	near(of(live.live, "promotion"), 125, 3);
	near(of(live.live, "rollout"), 120);
});

test("a run that waits for an earlier run of its concurrency group does not count as waiting for a runner", async () => {
	const report = await json(["octo/lab", ...HOUR]);
	const plan = report.jobs.find((j: Json) => j.event === "default branch" && j.job === "plan");
	// Each waited up to 20 minutes for the run before it, and then seconds for a runner.
	assert.ok(plan.waitedP90 < 60, `${plan.waitedP90}`);
	assert.ok(report.concurrency.seconds > 3600);
});

test("a task that ran on the pull request and again on the default branch for the same files is repeated work", async () => {
	const { repeated } = await json(["octo/lab", ...HOUR]);
	// 404 and 419. The run on the default branch after 419 was still going.
	assert.equal(repeated.sameTree.merges, 2);
	assert.ok(repeated.sameTree.tasks.some((t: Json) => t.task === "lint:test"));
	assert.equal(repeated.skipped.jobs, 33 + 27);
});

test("nothing is compared across the repository's move to this server", async () => {
	const report = await json(["lab", "--since", "4d", "--until", "2026-12-30T23:20:00-07:00"]);
	assert.equal(report.period.from, "2026-12-28T17:58:15-07:00");
	assert.equal(report.trend.basis, "halves");
	const weeks = report.history.series.flatMap((s: Json) => s.weeks);
	assert.ok(weeks.some((w: Json) => w.beforeMove) && weeks.some((w: Json) => !w.beforeMove));
	assert.ok(report.history.steps.every((s: Json) => Date.parse(s.at) >= Date.parse(report.period.from)));
});

test("a runner's request is that of its whole pod, else of its containers, and never a guess", async () => {
	const request = (report: Json, runner: string) => report.runners.classes.find((c: Json) => c.runner === runner).request;
	const report = await json(["octo/lab", ...HOUR]);
	// Prometheus only knows the 10m that each container gets by default.
	assert.equal(request(report, "lab"), 2.5);
	assert.equal(request(report, "octo-docker"), 1.25);
	const without = await json(["octo/lab", ...HOUR], { kubectl: () => Promise.reject(new Error("no such host")) });
	assert.equal(request(without, "lab"), null);
	assert.match(without.missing.join(), /kubectl.*no such host/);
});

test("a source that does not answer is named, and the rest still prints", async () => {
	const { code, out } = await run(["octo/lab", ...HOUR], { down: (url) => url.includes("/uid/loki/") });
	assert.equal(code, 0);
	assert.match(out, /MISSING.*Loki.*502/);
	assert.match(out, /open to merge +12 +12m28s/);
	assert.doesNotMatch(out, /NaN|undefined|null/);
});

test("the same data gives the same bytes, and what has ended is read once", async () => {
	const cache = folder();
	const first = await run(["all", ...HOUR], { cache });
	const second = await run(["all", ...HOUR], { cache });
	assert.equal(second.out, first.out);
	assert.ok(first.urls.some((url) => url.includes("/uid/loki/")));
	assert.ok(!second.urls.some((url) => url.includes("/uid/loki/")));
	assert.equal(second.urls.filter((url) => url.includes("/actions/tasks")).length, 1);
});

test("an error names the fix", async () => {
	const unknown = await run(["octo/lob"]);
	assert.equal(unknown.code, 2);
	assert.match(unknown.err, /octo\/lab/);
	const bad = await run(["lab", "--since", "week"]);
	assert.equal(bad.code, 2);
	assert.match(bad.err, /--since 7d/);
	const login = await run(["lab"], { env: {} });
	assert.equal(login.code, 69);
	assert.match(login.err, /FORGEJO_TOKEN.*forgejo\.env/);
});
