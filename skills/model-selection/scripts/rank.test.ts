// Run: node --test rank.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Ask, rank } from "./rank.ts";
import type { Model, Observation } from "./types.ts";

const model = (id: string, over: Partial<Model> = {}): Model => ({
	key: id,
	provider: id.split("-")[0],
	id,
	lab: id.split("-")[0],
	efforts: ["low", "medium", "high"],
	price: { input: 1, output: 10, cacheRead: 0.1 },
	context: 1_000_000,
	inputs: ["text", "image"],
	tools: true,
	...over,
});
const seen = (name: string, effort: string, benchmark: string, score: number, over: Partial<Observation> = {}): Observation => ({
	benchmark,
	source: "test",
	name,
	effort,
	score,
	raw: score * 100,
	by: "independent",
	url: "https://example.com",
	...over,
});
/** The same pair on two benchmarks of coding, so that it has the evidence that a hard task asks for. */
const twice = (name: string, effort: string, score: number, cost: number, minutes: number) =>
	["deepswe", "cursorbench"].map((benchmark) => seen(name, effort, benchmark, score, { cost, minutes }));
const ask = (observations: Observation[], models: Model[], over: Partial<Ask> = {}): Ask => ({
	kind: "coding",
	bar: "standard",
	observations,
	catalogue: models,
	offers: models,
	waitCost: 0,
	...over,
});
const named = (row?: { id: string; effort: string }) => row && `${row.id}:${row.effort}`;
const near = (actual: number | undefined, wanted: number, by = 0.03) =>
	assert.ok(Math.abs((actual ?? Number.NaN) - wanted) <= by * wanted, `${actual} is not about ${wanted}`);

const FIELD = [...twice("strong-1", "high", 0.8, 10, 30), ...twice("middle-1", "medium", 0.72, 1, 8), ...twice("cheap-1", "low", 0.3, 0.1, 2)];
const MODELS = ["strong-1", "middle-1", "cheap-1"].map((id) => model(id));

test("the leanest pair that clears the bar wins, not the highest score and not the lowest price", () => {
	const standard = rank(ask(FIELD, MODELS));
	assert.equal(named(standard.pick), "middle-1:medium");
	assert.equal(standard.rows.find((row) => row.key === "cheap-1")?.clears, false, "the cheap pair misses the bar");
	assert.equal(named(standard.fallback), "strong-1:high", "the fallback is another lab's");
	assert.equal(named(standard.nextUp), "strong-1:high");
	assert.equal(named(rank(ask(FIELD, MODELS, { bar: "critical" })).pick), "strong-1:high", "a higher bar needs the stronger pair");

	const none = rank(ask(FIELD, MODELS, { bar: 95 }));
	assert.equal(none.pick, undefined);
	assert.equal(named(none.nearest), "strong-1:high");
});

test("a failed attempt costs a retry, in money and in time", () => {
	const field = [...twice("good-1", "low", 0.8, 1, 10), ...twice("poor-1", "low", 0.5, 0.7, 7)];
	const { pick } = rank(ask(field, [model("good-1"), model("poor-1")], { bar: 40 }));
	assert.equal(named(pick), "good-1:low", "0.7 per attempt is 1.4 per completed task");
	near(pick?.cost, 1 / 0.8);
	near(pick?.minutes, 10 / 0.8);
});

test("the lower effort wins a close call, and more effort that adds little is called that", () => {
	const field = [...twice("one-1", "low", 0.4, 0.5, 4), ...twice("one-1", "medium", 0.7, 1.02, 8), ...twice("one-1", "high", 0.705, 1, 8)];
	const { pick, moreEffort } = rank(ask(field, [model("one-1")]));
	assert.equal(named(pick), "one-1:medium");
	assert.equal(named(moreEffort?.row), "one-1:high");
	assert.equal(moreEffort?.little, true);
});

test("the better-measured pair wins a close call at the same effort, and a clearly leaner one still beats it", () => {
	const pickAt = (cost: number) => {
		const field = [...FIELD, ...twice("known-1", "low", 0.75, 0.5, 5), seen("solo-1", "low", "deepswe", 0.75, { cost, minutes: 5 })];
		return named(rank(ask(field, [...MODELS, model("known-1"), model("solo-1")])).pick);
	};
	assert.equal(pickAt(0.45), "known-1:low");
	assert.equal(pickAt(0.3), "solo-1:low");
});

test("the next pair up is a real step where there is one, and a higher effort that did worse casts doubt on the pick", () => {
	const field = [...twice("base-1", "low", 0.7, 1, 5), ...twice("base-1", "high", 0.5, 3, 15), ...twice("inch-1", "low", 0.73, 2, 10), ...twice("step-1", "low", 0.8, 4, 20)];
	const { pick, nextUp, doubts } = rank(ask(field, ["base-1", "inch-1", "step-1"].map((id) => model(id))));
	assert.equal(named(pick), "base-1:low");
	assert.equal(named(nextUp), "step-1:low");
	assert.match(doubts.join(), /high.*lower/);
});

test("a pair ranks from the benchmarks it has, and an effort level without a measurement stays without one", () => {
	const field = [...FIELD, seen("new-1", "medium", "cursorbench", 0.76, { cost: 2, minutes: 9 }), seen("new-1", "unknown", "deepswe", 0.9)];
	const { rows, unmeasured } = rank(ask(field, [...MODELS, model("new-1")]));
	const fresh = rows.filter((row) => row.key === "new-1");
	assert.deepEqual(fresh.map((row) => row.effort), ["medium"]);
	assert.ok((fresh[0].quality ?? 0) > 0.72 && (fresh[0].quality ?? 1) < 0.8, "between the pairs that scored below and above it");
	assert.deepEqual(unmeasured.find((offer) => offer.id === "new-1")?.efforts, ["low", "high"]);
});

test("what a vendor says of its own model counts for nothing, and a hard task needs more than one benchmark", () => {
	const field = [
		...FIELD,
		seen("strong-1", "low", "deepswe", 0.99, { cost: 0.1, minutes: 1, by: "vendor" }),
		seen("solo-1", "low", "vulcanbench", 1, { cost: 0.2, minutes: 2 }),
		seen("strong-1", "high", "vulcanbench", 1),
		seen("middle-1", "medium", "vulcanbench", 0.95, { cost: 1, minutes: 8 }),
		seen("cheap-1", "low", "vulcanbench", 0.4),
	];
	const models = [...MODELS, model("solo-1")];
	const standard = rank(ask(field, models));
	assert.equal(named(standard.pick), "solo-1:low");
	assert.equal(standard.pick?.atLeast, true, "it solved every task, so its real quality can be higher");
	assert.ok(!standard.rows.some((row) => named(row) === "strong-1:low"));
	const hard = rank(ask(field, models, { bar: "hard" }));
	assert.notEqual(named(hard.pick), "solo-1:low");
	assert.match(hard.rows.find((row) => row.key === "solo-1")?.misses.join() ?? "", /1 benchmark/);
	const noise = [0.9, 0.1, 0.8, 0.2].flatMap((score, i) => [seen(`noise-${i}`, "low", "deepswe", score, { cost: 1 }), seen(`noise-${i}`, "low", "cursorbench", 1 - score, { cost: 1 })]);
	const vague = rank(ask([...noise, seen("vague-1", "low", "mirrorcode", 0.5, { cost: 1 }), seen("noise-0", "low", "mirrorcode", 0.4)], [model("vague-1")], { bar: 1 }));
	assert.match(vague.nearest?.misses.join() ?? "", /too uncertain/);
});

test("cost uses today's price, long context costs more, and an unmeasured time is estimated and marked", () => {
	const usage = { input: 1_000_000, cached: 900_000, output: 10_000 };
	const priced = model("priced-1", { family: "f", price: { input: 2, output: 10, cacheRead: 0.2, long: { over: 200_000, input: 4 } } });
	const sibling = model("sibling-1", { family: "f" });
	const field = [
		seen("priced-1", "low", "deepswe", 0.7, { cost: 99, usage, outputTokens: 10_000 }),
		seen("sibling-1", "low", "deepswe", 0.6, { cost: 1, minutes: 5, outputTokens: 5_000 }),
	];
	const [plain, long] = [undefined, 300_000].map((context) =>
		rank(ask(field, [priced, sibling], { bar: 10, context })).rows.find((row) => row.key === "priced-1"),
	);
	near(plain?.attempt.cost, 0.2 + 0.18 + 0.1);
	near(long?.attempt.cost, 2 * 0.48);
	near(plain?.attempt.minutes, 10);
	assert.deepEqual(plain?.estimated, { cost: false, minutes: true });
	const paid = seen("paid-1", "low", "deepswe", 0.7, { cost: 2 });
	const { rows } = rank(ask([...field, paid], [priced, sibling, model("paid-1")], { bar: 10 }));
	const puzzles = [seen("sibling-1", "low", "proofbench", 0.5, { cost: 1, minutes: 2 }), ...["sibling-1", "priced-1"].map((id) => seen(id, "low", "arc_agi_1", 0.9))];
	const simple = rank(ask([...field, ...puzzles], [priced, sibling], { kind: "simple", bar: 10 }));
	near(simple.rows.find((row) => row.key === "priced-1")?.attempt.minutes, 4);
	assert.ok(rows.find((row) => row.key === "paid-1")?.minutes, "what it cost says how much it wrote, and so how long it took");
});

test("a cost measured on this kind of task stands, whatever the pair cost elsewhere", () => {
	const elsewhere = ["strong-1", "middle-1", "cheap-1"].map((id, i) => seen(id, ["high", "medium", "low"][i], "critpt", 0.5, { cost: [10, 1, 5][i] }));
	const { rows } = rank(ask([...FIELD, ...elsewhere], MODELS, { bar: 10 }));
	near(rows.find((row) => row.key === "cheap-1")?.attempt.cost, 0.1, 0.1);
});

test("a dearer provider costs more, against the lab's price or else the usual one", () => {
	const sold = (provider: string, times: number) => model("middle-1", { provider, price: { input: times, output: 10 * times, cacheRead: 0.1 * times } });
	const resold = ["bargain", "usual", "dear"].map((provider, i) => sold(provider, [0.1, 1, 2][i]));
	const costAt = (offer: Model) => rank(ask(FIELD, [MODELS[0], MODELS[2], ...resold], { offers: [offer], bar: 10 })).rows[0].attempt.cost;
	near(costAt(resold[1]), 1);
	near(costAt(resold[2]), 2);
});

test("time weighs what the wait costs, and a plan makes its models cheaper", () => {
	const field = [...twice("fast-1", "low", 0.7, 2, 3), ...twice("slow-1", "low", 0.7, 1, 30)];
	const models = [model("fast-1"), model("slow-1")];
	assert.equal(named(rank(ask(field, models)).pick), "slow-1:low");
	assert.equal(named(rank(ask(field, models, { waitCost: 30 })).pick), "fast-1:low");
	const plan = rank(ask(field, models, { subscriptions: new Map([["fast", 0.1]]) }));
	assert.equal(named(plan.pick), "fast-1:low");
	near(plan.pick?.cost, 2 / 0.7);
});

test("only what fits is offered, each model once, and the order never depends on the order of the data", () => {
	const reseller = { ...model("strong-1"), provider: "another", id: "resold/strong-1" };
	const offers = [reseller, ...MODELS.map((offer) => (offer.key === "middle-1" ? { ...offer, inputs: ["text"] } : offer))];
	const image = rank(ask(FIELD, MODELS, { offers, needs: ["image"] }));
	assert.deepEqual(image.rows.map(named), ["strong-1:high", "cheap-1:low"]);
	assert.deepEqual(rank(ask(FIELD.toReversed(), MODELS.toReversed(), { offers: offers.toReversed(), needs: ["image"] })), image);
});
