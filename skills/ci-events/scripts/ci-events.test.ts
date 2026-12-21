// Run: node --test ~/.agents/skills/ci-events/scripts/ci-events.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
	changes,
	excerpt,
	type Job,
	nextLink,
	parse,
	rateLimitWait,
	type Run,
	type Step,
	runIdsFromCheckRuns,
	wanted,
} from "./ci-events.ts";

const step = (number: number, over: Partial<Step> = {}): Step => ({
	name: `step ${number}`,
	number,
	status: "in_progress",
	conclusion: null,
	started_at: null,
	completed_at: null,
	...over,
});

const job = (over: Partial<Job> = {}): Job => ({
	id: 1,
	name: "Checks",
	status: "in_progress",
	conclusion: null,
	started_at: "2026-11-26T10:00:00Z",
	completed_at: null,
	html_url: "https://example/job/1",
	steps: [step(1)],
	...over,
});

test("a step's failure is told once while its job runs, then the job's failure once", () => {
	const failing = job({ steps: [step(1, { status: "completed", conclusion: "failure" })] });
	assert.deepEqual(
		changes([job()], [failing]).map((e) => [e.event, e.step]),
		[["step_failed", "step 1"]],
	);
	assert.deepEqual(changes([failing], [failing]), []);
	const done = { ...failing, status: "completed", conclusion: "failure", completed_at: "2026-11-26T10:01:30Z" };
	const [ended] = changes([failing], [done]);
	assert.equal(ended?.event, "job_failed");
	assert.equal(ended?.secs, 90);
	assert.deepEqual(changes([done], [done]), []);
});

test("cancelled and skipped jobs end as `job`; a rerun's skipped job has no duration", () => {
	const cancelled = job({ status: "completed", conclusion: "cancelled" });
	assert.equal(changes([], [cancelled])[0]?.event, "job");
	const skipped = job({
		status: "completed",
		conclusion: "skipped",
		started_at: "2026-11-26T10:05:40Z",
		completed_at: "2026-11-26T10:00:00Z",
	});
	assert.equal(changes([], [skipped])[0]?.secs, null);
});

test("an excerpt is the failing step's own lines, colourless, without stamps, up to its error", () => {
	const log = [
		"2026-11-26T10:00:01.1234567Z setting up",
		"2026-11-26T10:00:05.0000000Z \u001b[31mUnused devDependencies (1)\u001b[0m",
		"2026-11-26T10:00:06.2000000Z ##[error]Process completed with exit code 1.",
		"2026-11-26T10:00:06.5000000Z Post job cleanup.",
	].join("\n");
	const failed = step(2, { started_at: "2026-11-26T10:00:05Z", completed_at: "2026-11-26T10:00:06Z" });
	assert.deepEqual(excerpt(log, failed, 40), [
		"Unused devDependencies (1)",
		"##[error]Process completed with exit code 1.",
	]);
	assert.deepEqual(excerpt(log, undefined, 1), ["##[error]Process completed with exit code 1."]);
});

test("--workflow matches a run by name, file or path", () => {
	const run = { name: "CI", path: ".github/workflows/ci.yml" } as Run;
	assert.ok(wanted(run, []));
	assert.ok(wanted(run, ["CI"]));
	assert.ok(wanted(run, ["ci.yml"]));
	assert.ok(!wanted(run, ["release.yml"]));
});

test("pagination follows rel=next only", () => {
	const link = '<https://api.github.com/x?page=2>; rel="next", <https://api.github.com/x?page=5>; rel="last"';
	assert.equal(nextLink(link), "https://api.github.com/x?page=2");
	assert.equal(nextLink('<https://api.github.com/x?page=1>; rel="prev"'), null);
});

test("a commit's Actions runs are found from its check runs too, once each, other apps' checks ignored", () => {
	const check = (details_url: string | null) => ({ details_url });
	assert.deepEqual(
		runIdsFromCheckRuns([
			check("https://github.com/o/r/actions/runs/48641889244/job/149494408481"),
			check("https://github.com/o/r/actions/runs/48641889244/job/149493387764"),
			check("https://github.com/o/r/actions/runs/48641889300/job/1"),
			check("https://ci.example/build/7"),
			check(null),
		]),
		[48641889244, 48641889300],
	);
});

test("rate limits wait as GitHub asks; other 403s are errors", () => {
	assert.equal(rateLimitWait(429, new Headers({ "retry-after": "7" }), 0), 7000);
	assert.equal(
		rateLimitWait(403, new Headers({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": "100" }), 90_000),
		11_000,
	);
	assert.equal(rateLimitWait(403, new Headers(), 0), null);
	assert.equal(rateLimitWait(200, new Headers({ "retry-after": "7" }), 0), null);
});

test("one target at most", () => {
	assert.throws(() => parse(["--sha", "abc1234", "--run", "1"]), /one of/);
	assert.deepEqual(parse(["-w", "ci.yml", "-w", "CI"]).workflow, ["ci.yml", "CI"]);
});
