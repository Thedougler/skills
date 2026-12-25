// Run: node --test pick-model.test.ts
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { BENCHMARKS, type Benchmark } from "./kinds.ts";
import { main, type World } from "./main.ts";
import { ANALYSIS, DEEPSWE, EPOCH, MODELS_DEV, OMP, VULCAN, zip } from "./samples.ts";

/** Every file that the real archive has: those without a sample hold one old model. */
const archive = Object.fromEntries(
	Object.values<Benchmark>(BENCHMARKS).flatMap(({ file, columns }) => (file ? [[file, `Model version,${columns?.score ?? "Best score (across scorers)"}\nold-model,0.1\n`]] : [])),
);

const answers: Record<string, () => Response> = {
	"models.dev": () => Response.json(MODELS_DEV),
	"epoch.ai": () => new Response(zip({ ...archive, ...EPOCH })),
	"deepswe.datacurve.ai": () => Response.json(DEEPSWE),
	"vulcanbench.com": () => new Response(VULCAN, { headers: { "last-modified": "Thu, 24 Dec 2026 05:00:00 GMT" } }),
	"artificialanalysis.ai": () => Response.json(ANALYSIS),
};
const down = () => new Response("busy", { status: 503 });

let cache: string;
beforeEach(() => {
	cache = mkdtempSync(join(tmpdir(), "pick-model-"));
});
afterEach(() => rmSync(cache, { recursive: true }));

async function run(line: string, over: { answers?: Record<string, () => Response>; omp?: unknown; env?: World["env"]; stdin?: string; now?: number } = {}) {
	const [out, err, fetched]: string[][] = [[], [], []];
	const world: World = {
		env: over.env ?? {},
		cache,
		fetch: async (url) => {
			const host = new URL(url).hostname;
			fetched.push(host);
			return ({ ...answers, ...over.answers }[host] ?? down)();
		},
		exec: async () => {
			if (over.omp === null) throw Object.assign(new Error("spawn omp ENOENT"), { code: "ENOENT" });
			return JSON.stringify(over.omp ?? OMP);
		},
		stdin: async () => over.stdin ?? "",
		now: () => over.now ?? Date.parse("2026-12-25T12:00:00Z"),
		print: (text) => out.push(text),
		note: (text) => err.push(text),
	};
	const code = await main(line.split(" ").filter(Boolean), world);
	return { code, out: out.join("\n"), err: err.join("\n"), fetched };
}

test("in omp, one short command names a pair that omp takes, with its numbers and sources", async () => {
	const { code, out, err } = await run("--task coding --bar easy");
	assert.equal(code, 0, err);
	assert.match(out, /^PICK +(anthropic\/claude-opus-5-5|openai-codex\/gpt-5\.6-luna):(low|medium|high|xhigh|max) /m);
	assert.match(out, /^FALLBACK /m);
	assert.match(out, /Epoch AI.*CC BY 4\.0/);
	assert.ok(!out.includes("grok"), "omp doesn't offer it here");
	assert.ok(!out.includes("\u001b"), "no colour");
	assert.equal((await run("--task coding --bar easy")).out, out);
});

test("a source that fails is named and the others still rank", async () => {
	const { code, out } = await run("--task coding --bar easy", { answers: { "epoch.ai": down } });
	assert.equal(code, 3);
	assert.match(out, /Epoch AI.*503/);
	assert.match(out, /^PICK /m);
	const none = await run("--task coding", { answers: { "epoch.ai": down, "deepswe.datacurve.ai": down, "vulcanbench.com": down }, now: 9e12 });
	assert.equal(none.code, 3, "copies from the run above stand in");
	assert.match(none.out, /old copy/);
	rmSync(join(cache), { recursive: true });
	const empty = await run("--task coding", { answers: { "epoch.ai": down, "deepswe.datacurve.ai": down, "vulcanbench.com": down } });
	assert.equal(empty.code, 69);
	assert.equal(empty.out, "");
	cache = mkdtempSync(join(tmpdir(), "pick-model-"));
});

test("answers are kept until they are old, and --refresh fetches them again", async () => {
	assert.equal((await run("--task coding")).fetched.length, 4, "Artificial Analysis needs a key");
	assert.equal((await run("--task reasoning --bar easy")).fetched.length, 0);
	assert.equal((await run("--task coding --refresh")).fetched.length, 4);
	const keyed = await run("--task coding", { env: { ARTIFICIAL_ANALYSIS_API_KEY: "secret-1" } });
	assert.deepEqual(keyed.fetched, ["artificialanalysis.ai"]);
	assert.ok(!`${keyed.out}${keyed.err}`.includes("secret-1"));
	assert.deepEqual((await run("--task coding", { now: Date.parse("2026-12-26T01:00:00Z") })).fetched, ["models.dev"]);
});

test("nothing that clears the bar exits 4 with the nearest pair and what it misses", async () => {
	const { code, out } = await run("--task coding --bar 99");
	assert.equal(code, 4);
	assert.match(out, /^NEAREST .*:/m);
	assert.match(out, /quality [\d.]+% is under 99/);
});

test("wrong usage exits 2 with the valid values or the closest match, and a correct example", async () => {
	for (const [line, message] of [
		["--task codng", /coding, agent, reasoning.*\n.*pick-model --task coding/],
		["", /--task.*\n.*pick-model --task/],
		["--task coding --model claude-opus-5-7", /claude-opus-5-5/],
		["--task coding --provider openai", /openai-codex/],
		["--task coding --bar tough", /easy, standard, hard, critical/],
		["--task coding --colour", /--colour/],
		["--task coding --json --fields qualty", /quality/],
	] as const) {
		const { code, out, err } = await run(line);
		assert.equal(code, 2, line);
		assert.equal(out, "", line);
		assert.match(err, message, line);
	}
	assert.equal((await run("--help")).code, 0);
});

test("outside omp the models come from standard input, or from what the labs sell", async () => {
	const listed = await run("--task coding --bar easy --available -", { omp: null, stdin: "# mine\nclaude-opus-5-5 low,max\ndeepseek-flash\nmade-up-model\n" });
	assert.equal(listed.code, 0, listed.err);
	assert.match(listed.out, /^PICK +claude-opus-5-5 (low|max) /m);
	assert.match(listed.out, /Not in the catalogue, so not ranked: made-up-model$/m, "a lab's own alias joins, a name that nothing fits is reported");
	const open = await run("--task coding --bar easy", { omp: null });
	assert.equal(open.code, 0, open.err);
	assert.match(open.out, /--available/);
});

test("--json gives the same choice in named fields, and --fields limits them", async () => {
	const { out } = await run("--task coding --bar easy --json");
	const full = JSON.parse(out);
	assert.equal(typeof full.pick.quality, "number");
	assert.deepEqual(full.pick.evidence.map((seen: { source: string }) => seen.source), ["epoch", "vulcanbench"]);
	const short = JSON.parse((await run("--task coding --bar easy --json --fields model,cost")).out);
	assert.deepEqual(short.pick, { model: full.pick.model, cost: full.pick.cost });
	assert.ok(JSON.parse((await run("--list fields --json")).out).some((field: { name: string }) => field.name === "cost"));
	assert.match((await run("--list kinds")).out, /^coding /m);
});
