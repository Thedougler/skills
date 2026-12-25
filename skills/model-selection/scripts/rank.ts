/** The choice: the leanest pair of model and effort level that completes the task. */
import { fitAmount, fitQuality, type Point } from "./fit.ts";
import { KINDS, type Kind, type KindId } from "./kinds.ts";
import { joiner, toKey } from "./names.ts";
import { EFFORTS, type Effort, type Model, type Observation, type Price } from "./types.ts";

/** How good a pair must be, as a share of the best measured quality, and how many benchmarks must say so. */
export const BARS = {
	easy: { share: 0.6, evidence: 1 },
	standard: { share: 0.8, evidence: 1 },
	hard: { share: 0.9, evidence: 2 },
	critical: { share: 0.97, evidence: 2 },
} as const;
export type Bar = keyof typeof BARS;

/** Pairs that spend within this factor of the leanest are too close to tell apart. */
const CLOSE = 1.2;
/** A gain in quality under two points is within the noise of these benchmarks. */
const GAIN = 0.02;
/** A step up that is worth a retry shows above the usual standard error, which is three to five points. */
const STEP = 0.05;
/** A standard error over this leaves a pair anywhere between useless and the best. */
const UNSURE = 0.2;

export interface Ask {
	kind: KindId;
	/** A named bar, or the success rate to reach in percent. */
	bar: Bar | number;
	observations: Observation[];
	/** Every model on sale: it joins the names and gives list prices. */
	catalogue: Model[];
	/** The models this harness can call. */
	offers: Model[];
	/** US dollars that an hour of waiting costs. 0: nobody waits. */
	waitCost: number;
	/** Providers on a plan, and the share of the list price that their use costs. */
	subscriptions?: Map<string, number>;
	/** Input tokens of the largest request. */
	context?: number;
	needs?: string[];
	minEvidence?: number;
	/** Per completed task. */
	maxCost?: number;
	maxMinutes?: number;
}

export interface Row {
	key: string;
	provider: string;
	id: string;
	lab: string;
	effort: Effort;
	/** The success rate to expect, from 0 to 1, with its standard error. */
	quality: number;
	error: number;
	atLeast: boolean;
	/** How many benchmarks of this kind measured the pair, vendors' own claims left out. */
	benchmarks: number;
	/** US dollars at list price and minutes, per completed task. */
	cost?: number;
	minutes?: number;
	attempt: { cost?: number; minutes?: number };
	/** True when the number comes from other benchmarks or other pairs. */
	estimated: { cost: boolean; minutes: boolean };
	subscription: boolean;
	/** What the ranking minimises: money after any plan, and time at its price. */
	spend?: number;
	clears: boolean;
	misses: string[];
	/** No other pair is better in one of quality, cost and time, and as good in the rest. */
	frontier: boolean;
	evidence: Observation[];
}

export interface Ranking {
	/** The success rate that the bar asks for. */
	bar: number;
	best?: { name: string; quality: number };
	pick?: Row;
	fallback?: Row;
	nextUp?: Row;
	/** The next effort level of the pick's model. No row: nobody measured it. */
	moreEffort?: { effort: Effort; row?: Row; little?: boolean };
	/** The pair that comes closest, when none clears the bar. */
	nearest?: Row;
	/** The pairs that clear the bar, leanest first, then the others, best first. */
	rows: Row[];
	/** Effort levels on offer that no benchmark of this kind measured. */
	unmeasured: { key: string; provider: string; id: string; efforts: Effort[] }[];
	/** Why a run of your own would tell more about the pick than these numbers do. */
	doubts: string[];
	/** Names that no model on sale fits. */
	unmatched: string[];
	/** Results left out because the source doesn't say which effort level ran. */
	unknownEffort: number;
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] as number | undefined;
/** Labs don't calibrate their levels against each other. A model without a setting counts as the middle one. */
const level = (effort: Effort) => (EFFORTS as readonly string[]).indexOf(effort === "default" ? "medium" : effort);
/** What a million tokens of agent work cost: most of the input comes from the cache. DeepSWE's runs have about this mix. */
const blend = (price: Price) => 0.05 * price.input + 0.95 * (price.cacheRead ?? price.input) + 0.005 * price.output;
const paid = (price?: Price) => (price && blend(price) > 0 ? price : undefined);

/** Of several offers of one model: a plan first, then the lab itself, then the lowest price. */
function onePerModel(offers: Model[], plans: Map<string, number>, own: (offer: Model) => boolean): Map<string, Model> {
	const rank = (offer: Model) => [plans.has(offer.provider) ? 0 : 1, own(offer) ? 0 : 1, paid(offer.price) ? blend(offer.price as Price) : 1e9];
	const sorted = offers.toSorted((a, b) => {
		const [left, right] = [rank(a), rank(b)];
		const at = left.findIndex((value, i) => value !== right[i]);
		return at >= 0 ? left[at] - right[at] : compare(`${a.provider}/${a.id}`, `${b.provider}/${b.id}`);
	});
	const chosen = new Map<string, Model>();
	for (const offer of sorted) if (!chosen.has(offer.key)) chosen.set(offer.key, offer);
	return chosen;
}

/** Whether a provider is the lab's own, such as `openai-codex` for `openai`. */
export const isOwn = (offer: Model) => offer.provider === offer.lab || offer.provider.startsWith(`${offer.lab}-`) || (offer.lab === "zhipuai" && offer.provider.startsWith("zai"));

/** What each model usually costs: the lab's own price, or the middle one when only others sell it. */
function listPrices(catalogue: Model[]): Map<string, Price> {
	const prices = new Map<string, Price>();
	for (const [key, sold] of Map.groupBy(catalogue, (model) => model.key)) {
		const [own, all] = [sold.filter(isOwn), sold].map((models) => models.flatMap(({ price }) => paid(price) ?? []).toSorted((a, b) => blend(a) - blend(b)));
		const usual = own[0] ?? all[Math.floor(all.length / 2)];
		if (usual) prices.set(key, usual);
	}
	return prices;
}

/** The leanest of the rows. Among those too close to tell apart: the lower effort level, then the better measured. */
function leanest(rows: Row[]): Row | undefined {
	const least = Math.min(...rows.map((row) => row.spend ?? Number.POSITIVE_INFINITY));
	const close = rows.filter((row) => (row.spend ?? Number.POSITIVE_INFINITY) <= least * CLOSE);
	return close.toSorted((a, b) => level(a.effort) - level(b.effort) || b.benchmarks - a.benchmarks || (a.spend ?? 0) - (b.spend ?? 0) || b.quality - a.quality || compare(a.id, b.id))[0];
}

function doubts(pick: Row, rows: Row[]): string[] {
	const found: string[] = [];
	if (pick.benchmarks < 2) found.push("one benchmark measured the pick");
	const rival = rows.find((row) => row.clears && row.key !== pick.key && (row.spend ?? Number.POSITIVE_INFINITY) <= (pick.spend ?? 0) * CLOSE);
	if (pick.error > 0.1) found.push(`its quality is only known to ±${(pick.error * 100).toFixed(0)} points`);
	if (rival) found.push(`${rival.id} ${rival.effort} costs about the same`);
	const worse = rows.find((row) => row.key === pick.key && level(row.effort) > level(pick.effort) && row.benchmarks >= pick.benchmarks && row.quality < pick.quality - STEP);
	if (worse) found.push(`its ${worse.effort} effort scores ${((pick.quality - worse.quality) * 100).toFixed(0)} points lower on ${worse.benchmarks} benchmarks`);
	return found;
}

const dominates = (a: Row, b: Row) => {
	const [left, right] = [a, b].map((row) => [-row.quality, row.cost ?? Number.POSITIVE_INFINITY, row.minutes ?? Number.POSITIVE_INFINITY]);
	return left.every((value, i) => value <= right[i]) && left.some((value, i) => value < right[i]);
};

export function rank(ask: Ask): Ranking {
	const kind: Kind = KINDS[ask.kind];
	const plans = ask.subscriptions ?? new Map<string, number>();
	const list = onePerModel(ask.catalogue, new Map(), isOwn);
	const prices = listPrices(ask.catalogue);
	const join = joiner(list.values());

	// Every source writes names its own way. From here on, a pair is `<key>:<effort>`.
	const [unmatched, seen] = [new Set<string>(), [] as (Observation & { pair: string; key?: string })[]];
	for (const observation of ask.observations) {
		const key = join([observation.name, ...(observation.aliases ?? [])], observation.lab) ?? undefined;
		if (!key) unmatched.add(observation.name);
		const effort = observation.effort === "default" && key && list.get(key)?.efforts.length ? "unknown" : observation.effort;
		// A name without a match still helps to compare the benchmarks it ran.
		seen.push({ ...observation, effort, key, pair: `${key ?? `?${toKey(observation.name)}`}:${effort}` });
	}
	seen.sort((a, b) => compare(a.pair, b.pair) || compare(a.benchmark, b.benchmark) || compare(a.source, b.source) || a.score - b.score);
	const measured = seen.filter((observation) => observation.by !== "vendor");

	const weightOf = (observation: Observation) => (kind.weights as Record<string, number>)[observation.benchmark];
	const inKind = measured.filter(weightOf);
	const qualities = fitQuality(
		inKind.map((o) => ({ pair: o.pair, test: o.benchmark, value: o.score, weight: weightOf(o) * (o.by === "interested" ? 0.5 : 1) })),
		kind.quality,
	);

	/** Money and time measured on this kind of task stand. Other benchmarks count almost nothing beside them, and fill the gaps. */
	const near = (observation: Observation) => Boolean(weightOf(observation)) || observation.benchmark === kind.size;
	const amounts = (of: (observation: (typeof measured)[number]) => number | undefined, anchor: string = kind.size) => {
		const points = measured.flatMap((o): Point[] => {
			const value = of(o);
			return value ? [{ pair: o.pair, test: o.benchmark, value, weight: near(o) ? 1 : 0.01 }] : [];
		});
		return { fitted: fitAmount(points, anchor), direct: new Set(measured.filter((o) => near(o) && of(o)).map((o) => o.pair)) };
	};
	const costs = amounts(({ key, usage, cost }) => {
		const price = key ? prices.get(key) : undefined;
		if (!usage || !price) return cost;
		// Reported tokens at today's price, because prices change after a run.
		const cached = Math.min(usage.cached, usage.input);
		return ((usage.input - cached) * price.input + cached * (price.cacheRead ?? price.input) + usage.output * price.output) / 1e6;
	});
	const times = amounts((observation) => observation.minutes);
	// Tokens only serve to compare pairs, so they count on whichever benchmark reports them most.
	const counted = [...Map.groupBy(measured.filter((o) => o.outputTokens), (o) => o.benchmark)].toSorted((a, b) => b[1].length - a[1].length || compare(a[0], b[0]));
	const tokens = amounts((observation) => observation.outputTokens, counted[0]?.[0]).fitted;

	// Minutes per output token, for a pair whose time nobody measured: its own speed, else its model's, its family's or the median.
	const pace = new Map<string, number>();
	for (const [pair, minutes] of times.fitted) if (tokens.has(pair)) pace.set(pair, minutes / (tokens.get(pair) as number));
	const speeds = new Map(measured.flatMap((o) => (o.speed ? [[o.pair, o.speed] as const] : [])));
	const work = median([...speeds].flatMap(([pair, speed]) => (pace.has(pair) ? [(pace.get(pair) as number) * speed] : [])));
	const paceOf = (pair: string, key: string) => {
		const speed = speeds.get(pair);
		if (speed && work) return work / speed;
		const family = list.get(key)?.family;
		const of = (accept: (other: string) => boolean) => median([...pace].flatMap(([pair, value]) => (accept(pair.slice(0, pair.lastIndexOf(":"))) ? [value] : [])));
		return of((other) => other === key) ?? (family ? of((other) => list.get(other)?.family === family) : undefined) ?? of(() => true);
	};

	// What a pair wrote, when nobody counted it, from what it cost: output is about the same share of every pair's bill.
	const outputPrice = (pair: string) => prices.get(pair.slice(0, pair.lastIndexOf(":")))?.output;
	const perDollar = median(
		[...tokens].flatMap(([pair, count]) => {
			const [cost, price] = [costs.fitted.get(pair), outputPrice(pair)];
			return cost && price ? [(count * price) / cost] : [];
		}),
	);
	const written = (pair: string) => {
		const [cost, price] = [costs.fitted.get(pair), outputPrice(pair)];
		return tokens.get(pair) ?? (cost && price && perDollar ? (cost * perDollar) / price : undefined);
	};

	const testsOf = (pair: string) => new Set(inKind.filter((o) => o.pair === pair).map((o) => o.benchmark)).size;
	const known = [...qualities].filter(([pair]) => !pair.startsWith("?") && !pair.endsWith(":unknown"));
	const solid = known.filter(([pair]) => testsOf(pair) >= 2);
	const top = (solid.length ? solid : known).toSorted((a, b) => b[1].quality - a[1].quality || compare(a[0], b[0]))[0];
	const bar = typeof ask.bar === "number" ? ask.bar / 100 : BARS[ask.bar].share * (top?.[1].quality ?? 1);
	const evidence = ask.minEvidence ?? (typeof ask.bar === "number" ? 1 : BARS[ask.bar].evidence);

	const needs = [...new Set([...(kind.needs ?? []), ...(ask.needs ?? [])])];
	const fits = (offer: Model) => {
		const listed = list.get(offer.key);
		if (ask.context && (offer.context ?? listed?.context ?? 0) < ask.context) return false;
		// A harness may name fewer kinds of input than the model takes, so the catalogue counts too, except against a plain "no".
		return needs.every((need) => (need === "tools" ? (offer.tools ?? listed?.tools) : (offer.inputs ?? listed?.inputs)?.includes(need)));
	};
	const offers = onePerModel(ask.offers.filter(fits), plans, isOwn);

	const [rows, unmeasured]: [Row[], Ranking["unmeasured"]] = [[], []];
	for (const [key, offer] of [...offers].toSorted(([a], [b]) => compare(a, b))) {
		const missing: Effort[] = [];
		for (const effort of offer.efforts.length ? offer.efforts : ["default"]) {
			const pair = `${key}:${effort}`;
			const fitted = qualities.get(pair);
			if (!fitted) {
				missing.push(effort);
				continue;
			}
			const [listed, own] = [prices.get(key), paid(offer.price)];
			const long = own?.long ?? listed?.long;
			const surcharge = long && ask.context && ask.context > long.over ? long.input / (own ?? listed ?? { input: long.input }).input : 1;
			const base = costs.fitted.get(pair);
			const cost = base && base * surcharge * (own && listed ? blend(own) / blend(listed) : 1);
			const output = written(pair);
			const rate = paceOf(pair, key);
			const minutes = times.fitted.get(pair) ?? (output && rate ? output * rate : undefined);
			const perDone = (amount?: number) => amount && amount / fitted.quality;
			const row: Row = {
				key,
				provider: offer.provider,
				id: offer.id,
				lab: offer.lab,
				effort,
				...fitted,
				benchmarks: testsOf(pair),
				cost: perDone(cost),
				minutes: perDone(minutes),
				attempt: { cost, minutes },
				estimated: { cost: !costs.direct.has(pair), minutes: !times.direct.has(pair) },
				subscription: plans.has(offer.provider),
				clears: false,
				misses: [],
				frontier: false,
				evidence: seen.filter((o) => o.pair === pair && weightOf(o)).map(({ pair: _, key: __, ...o }) => o),
			};
			if (row.cost !== undefined && (row.minutes !== undefined || ask.waitCost === 0))
				row.spend = row.cost * (plans.get(offer.provider) ?? 1) + ((row.minutes ?? 0) / 60) * ask.waitCost;
			const percent = (share: number) => `${(share * 100).toFixed(1)}%`;
			if (fitted.quality < bar) row.misses.push(`quality ${percent(fitted.quality)} is under ${percent(bar)}`);
			if (row.benchmarks < evidence) row.misses.push(`${row.benchmarks} benchmark${row.benchmarks === 1 ? "" : "s"}, needs ${evidence}`);
			if (fitted.error > UNSURE) row.misses.push(`too uncertain: ±${Math.min(99, fitted.error * 100).toFixed(0)} points`);
			if (row.spend === undefined) row.misses.push(`no ${row.cost === undefined ? "cost" : "time"} measured`);
			if (ask.maxCost !== undefined && (row.cost ?? 0) > ask.maxCost) row.misses.push(`$${row.cost?.toFixed(2)} is over $${ask.maxCost}`);
			if (ask.maxMinutes !== undefined && (row.minutes ?? 0) > ask.maxMinutes) row.misses.push(`${row.minutes?.toFixed(1)} min is over ${ask.maxMinutes}`);
			row.clears = row.misses.length === 0;
			rows.push(row);
		}
		if (missing.length) unmeasured.push({ key, provider: offer.provider, id: offer.id, efforts: missing });
	}
	for (const row of rows) row.frontier = !rows.some((other) => dominates(other, row));

	const clearing = rows.filter((row) => row.clears);
	const pick = leanest(clearing);
	const order = (a: Row, b: Row) =>
		Number(b === pick) - Number(a === pick) ||
		Number(b.clears) - Number(a.clears) ||
		(a.clears ? (a.spend ?? 0) - (b.spend ?? 0) : b.quality - a.quality) ||
		compare(`${a.id}:${a.effort}`, `${b.id}:${b.effort}`);
	rows.sort(order);

	const next = pick && (offers.get(pick.key)?.efforts ?? []).filter((effort) => level(effort) > level(pick.effort)).toSorted((a, b) => level(a) - level(b))[0];
	const nextRow = next && rows.find((row) => row.key === pick.key && row.effort === next);
	const above = (step: number) => pick && leanest(clearing.filter((row) => row.quality >= pick.quality + step));
	return {
		bar,
		best: top && { name: top[0].replace(/^(.*):(.*)$/, (_, key: string, effort: string) => `${(list.get(key)?.id ?? key).split("/").at(-1)} ${effort}`), quality: top[1].quality },
		pick,
		fallback: pick && leanest(clearing.filter((row) => row.lab !== pick.lab && row.provider !== pick.provider)),
		nextUp: above(STEP) ?? above(GAIN),
		moreEffort: pick && next ? { effort: next, row: nextRow || undefined, little: nextRow ? nextRow.quality - pick.quality < GAIN : undefined } : undefined,
		nearest: pick ? undefined : rows.toSorted((a, b) => a.misses.length - b.misses.length || b.quality - a.quality || order(a, b))[0],
		rows,
		unmeasured,
		doubts: pick ? doubts(pick, rows) : [],
		unmatched: [...unmatched].sort(compare),
		unknownEffort: seen.filter((o) => o.effort === "unknown" && weightOf(o)).length,
	};
}
