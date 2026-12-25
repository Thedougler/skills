// Run: node --test sources.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { ANALYSIS, DEEPSWE, EPOCH, MODELS_DEV, VULCAN, zip } from "./samples.ts";
import { analysis, catalogue, deepswe, epoch, vulcanbench } from "./sources.ts";

const near = (actual: number | undefined, wanted: number) => assert.ok(Math.abs((actual ?? Number.NaN) - wanted) < 1e-3, `${actual} is not ${wanted}`);

test("Epoch's archive gives each result with its effort level, cost and who measured it", () => {
	const { observations, problems } = epoch(zip(EPOCH));
	const cursor = observations.filter((seen) => seen.benchmark === "cursorbench");
	assert.deepEqual(
		cursor.map((seen) => [seen.name, seen.effort, seen.raw, seen.cost, seen.outputTokens, seen.by]),
		[
			["claude-opus-5-5", "max", 58.1, 11.88, 213070, "interested"],
			["claude-opus-5-5", "low", 42.7, 1.43, 19497, "interested"],
			["grok-4.7", "high", 46, 6.88, 65850, "vendor"],
		],
	);
	const furniture = observations.filter((seen) => seen.benchmark === "furniture_assembly");
	assert.equal(furniture.length, 1, "a row without a score is no result");
	near(furniture[0].score, (0.8 - 0.3) / (1 - 0.3));
	assert.deepEqual([furniture[0].raw, furniture[0].by, furniture[0].date], [80, "independent", "2026-09-24"]);
	assert.ok(problems.some((problem) => problem.includes("frontierswe")), "a benchmark missing from the archive is named");
});

test("a renamed column is reported, and the archive's other benchmarks still count", () => {
	const renamed = EPOCH["cursorbench_external.csv"].replace("Score,", "Points,");
	const { observations, problems } = epoch(zip({ ...EPOCH, "cursorbench_external.csv": renamed }));
	assert.ok(problems.some((problem) => /cursorbench.*Score/.test(problem)));
	assert.ok(observations.some((seen) => seen.benchmark === "furniture_assembly"));
	assert.throws(() => epoch(new TextEncoder().encode("<html>")), /not a ZIP/);
	assert.throws(() => vulcanbench("model,effort\nOpus 5.5,high\n"), /passed/);
	assert.throws(() => deepswe({ rows: [{ name: "x" }] }), /pass_rate/);
});

test("DeepSWE, VulcanBench and Artificial Analysis give cost, time and tokens for one attempt", () => {
	const [luna, kimi] = deepswe(DEEPSWE).observations;
	assert.deepEqual([luna.name, luna.effort, luna.usage?.cached, kimi.effort], ["gpt-5-6-luna", "max", 14666893, "unknown"]);
	near(luna.minutes, 18.7158);
	const [grok, opus] = vulcanbench(VULCAN).observations;
	assert.deepEqual([grok.effort, grok.cost, grok.lab], ["xhigh", undefined, "xAI"]);
	assert.deepEqual([opus.effort, opus.cost, opus.minutes], ["low", 1.695309, 13.6903]);
	near(opus.score, 17 / 23);
	const [glm] = analysis([ANALYSIS]).observations;
	assert.deepEqual([glm.name, glm.effort, glm.raw, glm.cost, glm.speed], ["GLM-5.3", "max", 40, 1.5, 50]);
});

test("the catalogue keeps what a choice needs of each text model", () => {
	const models = catalogue(MODELS_DEV);
	assert.deepEqual(models.map((model) => model.key), ["claude-opus-5-5", "gpt-5-6-luna", "kimi-k3-1-pro", "deepseek-v4-1-flash-1214", "grok-4-7"]);
	const luna = models[1];
	assert.deepEqual([luna.lab, luna.context, luna.tools, luna.price?.long], ["openai", 1050000, true, { over: 272000, input: 0.4 }]);
	assert.throws(() => catalogue({ error: "down" }), /no models/);
});
