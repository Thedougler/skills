/** Putting results of different benchmarks on one scale, when no pair ran them all. */

/** One value of one pair on one benchmark. */
export interface Point {
	pair: string;
	test: string;
	value: number;
	weight: number;
}

const logit = (share: number) => Math.log(share / (1 - share));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
/** Beyond these, a benchmark is too easy or too hard to say how good a pair is, only that it is at least or at most so good. */
const [LOW, HIGH] = [0.05, 0.95];

const groupBy = (points: Point[], by: "pair" | "test") => Map.groupBy(points, (point) => point[by]);

/** The points that reach the anchor through shared pairs. A benchmark with no pair in common can't be compared. */
function linked(points: Point[], anchor: string): Point[] {
	const [tests, pairs] = [new Set([anchor]), new Set<string>()];
	for (let size = 0; size < tests.size + pairs.size; ) {
		size = tests.size + pairs.size;
		for (const { test, pair } of points) {
			if (tests.has(test)) pairs.add(pair);
			if (pairs.has(pair)) tests.add(test);
		}
	}
	return points.filter((point) => pairs.has(point.pair));
}

export interface Quality {
	/** The success rate to expect on the anchor benchmark. */
	quality: number;
	/** One standard error, in the same unit. */
	error: number;
	/** Every result is at the top of its benchmark, so the real quality can be higher. */
	atLeast: boolean;
}

/**
 * Each pair's success rate on the anchor benchmark, from a two-parameter item response model:
 * `logit(score) = slope(test) * ability(pair) + ease(test)`, by alternating least squares with weak priors. Epoch AI links
 * benchmarks with missing results the same way: https://epoch.ai/data/eci-documentation/methodology
 */
export function fitQuality(all: Point[], anchor: string): Map<string, Quality> {
	const points = linked(all, anchor);
	const [byPair, byTest] = [groupBy(points, "pair"), groupBy(points, "test")];
	const ability = new Map([...byPair.keys()].map((pair) => [pair, 0]));
	const line = new Map([...byTest.keys()].map((test) => [test, { slope: 1, ease: 0 }]));
	const lineOf = (test: string) => line.get(test) ?? { slope: 1, ease: 0 };
	const expected = ({ pair, test }: Point) => lineOf(test).slope * (ability.get(pair) ?? 0) + lineOf(test).ease;
	/** What a point asks for. One beyond the limits asks for nothing once the pair is beyond them too. */
	const target = (point: Point) => {
		if (point.value > HIGH) return Math.max(expected(point), logit(HIGH));
		if (point.value < LOW) return Math.min(expected(point), logit(LOW));
		return logit(point.value);
	};
	for (let round = 0; round < 300; round++) {
		let moved = 0;
		for (const [test, seen] of byTest) {
			const total = seen.reduce((sum, point) => sum + point.weight, 0);
			const mean = (of: (point: Point) => number) => seen.reduce((sum, point) => sum + point.weight * of(point), 0) / total;
			const [x, y] = [mean((point) => ability.get(point.pair) ?? 0), mean(target)];
			const spread = mean((point) => ((ability.get(point.pair) ?? 0) - x) ** 2) * total;
			const shared = mean((point) => ((ability.get(point.pair) ?? 0) - x) * (target(point) - y)) * total;
			// The prior says that a benchmark tells pairs apart as well as the average one does.
			const slope = Math.max(0.2, (shared + 1) / (spread + 1));
			line.set(test, { slope, ease: y - slope * x });
		}
		const size = Math.exp([...line.values()].reduce((sum, { slope }) => sum + Math.log(slope), 0) / line.size);
		for (const fitted of line.values()) fitted.slope /= size;
		for (const [pair, seen] of byPair) {
			const [pull, information] = seen.reduce(
				([pull, information], point) => {
					const { slope, ease } = lineOf(point.test);
					return [pull + point.weight * slope * (target(point) - ease), information + point.weight * slope ** 2];
				},
				[0, 0.05],
			);
			moved = Math.max(moved, Math.abs(pull / information - (ability.get(pair) ?? 0)));
			ability.set(pair, pull / information);
		}
		if (moved < 1e-7) break;
	}
	const inside = points.filter((point) => point.value >= LOW && point.value <= HIGH);
	const freedom = Math.max(1, inside.length - byPair.size - 2 * byTest.size);
	const spread = Math.sqrt(inside.reduce((sum, point) => sum + point.weight * (target(point) - expected(point)) ** 2, 0) / freedom);
	const { slope, ease } = lineOf(anchor);
	return new Map(
		[...byPair].map(([pair, seen]) => {
			const quality = sigmoid(slope * (ability.get(pair) ?? 0) + ease);
			const information = seen.reduce((sum, point) => sum + point.weight * lineOf(point.test).slope ** 2, 0.05);
			const error = ((slope * spread) / Math.sqrt(information)) * quality * (1 - quality);
			return [pair, { quality, error, atLeast: seen.every((point) => point.value > HIGH) }];
		}),
	);
}

/**
 * Each pair's amount (dollars, minutes, tokens) for one task of the anchor benchmark, when
 * `log(amount) = pair + size(test)`: a benchmark with bigger tasks takes every pair more, in proportion.
 */
export function fitAmount(all: Point[], anchor: string): Map<string, number> {
	const points = linked(all, anchor);
	const [byPair, byTest] = [groupBy(points, "pair"), groupBy(points, "test")];
	if (!byTest.has(anchor)) return new Map();
	const [own, size] = [new Map<string, number>(), new Map<string, number>()];
	const mean = (seen: Point[], other: (point: Point) => number) =>
		seen.reduce((sum, point) => sum + point.weight * (Math.log(point.value) - other(point)), 0) / seen.reduce((sum, point) => sum + point.weight, 0);
	for (let round = 0; round < 300; round++) {
		let moved = 0;
		for (const [pair, seen] of byPair) {
			const next = mean(seen, (point) => size.get(point.test) ?? 0);
			moved = Math.max(moved, Math.abs(next - (own.get(pair) ?? 0)));
			own.set(pair, next);
		}
		for (const [test, seen] of byTest) size.set(test, mean(seen, (point) => own.get(point.pair) ?? 0));
		if (moved < 1e-7) break;
	}
	return new Map([...own].map(([pair, amount]) => [pair, Math.exp(amount + (size.get(anchor) ?? 0))]));
}
