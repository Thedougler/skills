/** What the command prints: the choice first, then the ranking, then where it comes from. */
import type { Loaded } from "./cache.ts";
import { benchmark, KINDS, type Kind } from "./kinds.ts";
import type { Offers } from "./offers.ts";
import { closest, type Options, UsageError } from "./options.ts";
import type { Ranking, Row } from "./rank.ts";
import { SOURCES } from "./sources.ts";

const round = (value: number | undefined, digits: number) => (value === undefined ? undefined : Number(value.toFixed(digits)));
const points = (share: number) => round(share * 100, 1) as number;

/** Exactly as the harness takes the pair. */
export function selector({ provider, id, effort }: Pick<Row, "provider" | "id" | "effort">, from: Offers["from"]): string {
	if (from === "omp") return `${provider}/${id}${effort === "default" ? "" : `:${effort === "none" ? "off" : effort}`}`;
	return effort === "default" ? id : `${id} ${effort}`;
}

/** The fields of a pair in `--json`. The names are stable. */
export const FIELDS: Record<string, [about: string, value: (row: Row, from: Offers["from"]) => unknown]> = {
	pair: ["the pair as the harness takes it", selector],
	provider: ["who serves it", (row) => row.provider],
	model: ["the model's ID at that provider", (row) => row.id],
	effort: ["the effort level; default when the model has no such setting", (row) => row.effort],
	lab: ["who made it", (row) => row.lab],
	quality: ["the success rate to expect on the task's benchmark, in percent", (row) => points(row.quality)],
	error: ["one standard error of quality, in points", (row) => points(row.error)],
	atLeast: ["true when every score is at its benchmark's top, so quality can be higher", (row) => row.atLeast],
	benchmarks: ["how many benchmarks of this kind measured the pair", (row) => row.benchmarks],
	cost: ["US dollars per completed task at list price, retries included", (row) => round(row.cost, 4)],
	minutes: ["minutes per completed task, retries included", (row) => round(row.minutes, 2)],
	attemptCost: ["US dollars for one attempt", (row) => round(row.attempt.cost, 4)],
	attemptMinutes: ["minutes for one attempt", (row) => round(row.attempt.minutes, 2)],
	costEstimated: ["true when no benchmark of this kind measured its cost", (row) => row.estimated.cost],
	minutesEstimated: ["true when no benchmark of this kind measured its time", (row) => row.estimated.minutes],
	subscription: ["true when its provider is on a plan", (row) => row.subscription],
	spend: ["what the ranking minimises: cost after any plan, plus the price of the wait", (row) => round(row.spend, 4)],
	clears: ["true when it clears the bar and every limit", (row) => row.clears],
	misses: ["what it misses", (row) => row.misses],
	frontier: ["true when no other pair is at least as good in quality, cost and time", (row) => row.frontier],
	evidence: ["its scores, each with source, date, cost, minutes, who measured it and link", (row) => row.evidence],
};

export function checkFields(fields: string[]) {
	const odd = fields.find((field) => !(field in FIELDS));
	if (odd) throw new UsageError(`--fields has no "${odd}". Closest: ${closest(odd, Object.keys(FIELDS)).join(", ")}; --list fields shows all.\nExample: pick-model --task coding --json --fields pair,quality,cost`);
}

/** The rows to print: without `--all`, only those worth choosing between. */
const worth = (ranking: Ranking, all: boolean) => ranking.rows.filter((row) => all || row === ranking.pick || (row.clears && row.frontier));

export interface Report {
	options: Options;
	ranking: Ranking;
	offers: Offers;
	loaded: Loaded[];
	waitCost: number;
}

/** The sign that it is time for the next pair up: https://arxiv.org/abs/2610.34491 moves up only after a failed check. */
const MOVE_UP = "the check still fails after one retry";

const notesOf = ({ options, offers, loaded, ranking }: Report) => [
	...((KINDS[options.task] as Kind).note ? [(KINDS[options.task] as Kind).note as string] : []),
	...offers.notes,
	...(ranking.doubts.length ? [`${ranking.doubts.join(", and ")}: if much depends on it, compare on your own task`] : []),
	...loaded.flatMap(({ source, state, problems }) => problems.map((problem) => `${SOURCES[source].title}${state === "old copy" ? " (old copy used)" : state === "failed" ? " (missing)" : ""}: ${problem}`)),
];

export function json(report: Report): string {
	const { options, ranking, offers, loaded, waitCost } = report;
	const fields = options.fields.length ? options.fields : Object.keys(FIELDS);
	const show = (row?: Row) => row && Object.fromEntries(fields.map((field) => [field, FIELDS[field][1](row, offers.from)]));
	const rows = worth(ranking, options.all);
	const next = ranking.moreEffort;
	return JSON.stringify({
		task: options.task,
		benchmark: KINDS[options.task].quality,
		bar: points(ranking.bar),
		best: ranking.best && { pair: ranking.best.name, quality: points(ranking.best.quality) },
		waitCost,
		pick: show(ranking.pick),
		fallback: show(ranking.fallback),
		nextUp: show(ranking.nextUp),
		moveUpWhen: ranking.nextUp && MOVE_UP,
		moreEffort: next && { effort: next.effort, measured: Boolean(next.row), addsLittle: next.little, pair: show(next.row) },
		nearest: show(ranking.nearest),
		rows: rows.slice(0, options.top).map(show),
		total: { shown: Math.min(options.top, rows.length), worthChoosing: rows.length, measured: ranking.rows.length },
		unmeasured: options.models.length ? ranking.unmeasured.map(({ id, provider, efforts }) => ({ model: id, provider, efforts })) : undefined,
		notes: notesOf(report),
		sources: loaded.map(({ source, state, copy }) => ({ source, state, data: copy?.date, fetched: copy && new Date(copy.at).toISOString(), credit: SOURCES[source].credit })),
	});
}

const money = (value: number) => (value >= 10 ? value.toFixed(1) : value >= 0.1 ? value.toFixed(2) : value.toPrecision(2));
const time = (minutes: number) => (minutes >= 90 ? `${(minutes / 60).toFixed(1)} h` : minutes >= 10 ? `${minutes.toFixed(0)} min` : `${minutes.toFixed(1)} min`);
const cost = (row: Row) => (row.cost === undefined ? "cost ?" : `${row.estimated.cost ? "~" : ""}$${money(row.cost)}`);
const minutes = (row: Row) => (row.minutes === undefined ? "time ?" : `${row.estimated.minutes ? "~" : ""}${time(row.minutes)}`);
const quality = (row: Row) => `${row.atLeast ? "≥" : ""}${(row.quality * 100).toFixed(0)}% ±${(row.error * 100).toFixed(0)}`;
const signed = (value: number, text: (size: number) => string) => `${value < 0 ? "-" : "+"}${text(Math.abs(value))}`.replace(/^-(\D*0(?:\.0+)?)$/, "+$1");

/** What another pair gives and takes, against the pick. */
function change(pick: Row, row: Row): string {
	const parts = [`${signed((row.quality - pick.quality) * 100, (size) => size.toFixed(0))} points`];
	if (row.cost !== undefined && pick.cost !== undefined) parts.push(signed(row.cost - pick.cost, (size) => `$${money(size)}`));
	if (row.minutes !== undefined && pick.minutes !== undefined) parts.push(signed(row.minutes - pick.minutes, time));
	return parts.join(", ");
}

function table(lines: string[][]): string[] {
	const widths = lines[0].map((_, column) => Math.max(...lines.map((line) => line[column].length)));
	return lines.map((line) => line.map((cell, column) => (column === line.length - 1 ? cell : cell.padEnd(widths[column]))).join("  "));
}

/** One score as published, `*` when it isn't from an independent party. */
const score = ({ benchmark: id, raw, by }: Row["evidence"][number]) => `${id} ${round(raw, 1)}${by === "vendor" ? "(vendor)" : by === "interested" ? "*" : ""}`;

function evidence(row: Row, from: Offers["from"], fetched: Map<string, string>): string[] {
	return [
		`${selector(row, from)}`,
		...row.evidence.map((seen) =>
			[
				`  ${benchmark(seen.benchmark)?.title} ${round(seen.raw, 1)}%`,
				seen.cost !== undefined && `$${money(seen.cost)} as reported`,
				seen.minutes !== undefined && time(seen.minutes),
				seen.by,
				seen.date ?? `undated, fetched ${fetched.get(seen.source)}`,
				`via ${SOURCES[seen.source].title}`,
				seen.url,
			]
				.filter(Boolean)
				.join(", "),
		),
	];
}

export function text(report: Report): string {
	const { options, ranking, offers, loaded, waitCost } = report;
	const { pick, fallback, nextUp, moreEffort, nearest, best } = ranking;
	const kind: Kind = KINDS[options.task];
	const name = (id: string) => benchmark(id)?.title ?? id;
	const pair = (row: Row) => selector(row, offers.from);
	const numbers = (row: Row) => `${quality(row)}, ${cost(row)}, ${minutes(row)}`;
	const lines = [
		`${options.task}, ${typeof options.bar === "number" ? "your bar" : options.bar}: at least ${(ranking.bar * 100).toFixed(0)}% on ${name(kind.quality)}${best ? ` (best measured: ${best.name}, ${(best.quality * 100).toFixed(0)}%)` : ""}`,
		"",
	];
	if (pick) lines.push(`PICK      ${pair(pick)}  ${numbers(pick)}`);
	if (pick) lines.push(fallback ? `FALLBACK  ${pair(fallback)}  ${numbers(fallback)}` : "FALLBACK  no pair from another lab and provider clears the bar");
	if (pick) lines.push(nextUp ? `NEXT UP   ${pair(nextUp)}  ${change(pick, nextUp)}. Move when ${MOVE_UP}` : "NEXT UP   nothing on offer is measurably better");
	if (pick && moreEffort) {
		const { effort, row, little } = moreEffort;
		lines.push(`EFFORT    ${effort}${row ? `: ${change(pick, row)}${little ? `, so it ${row.quality < pick.quality - 0.02 ? "does worse" : "adds little"}` : ""}` : " is not measured"}`);
	}
	if (nearest) lines.push("No pair clears the bar.", `NEAREST   ${pair(nearest)}  ${numbers(nearest)}: ${nearest.misses.join("; ")}`);
	if (!pick && !nearest) lines.push("No pair on offer has a measurement for this kind of task.");

	const rows = worth(ranking, options.all);
	const shown = rows.slice(0, options.top);
	if (shown.length) {
		const head = ["pair", "quality", "cost", "time", options.all ? "scores; what it misses" : "scores"];
		lines.push("", ...table([head, ...shown.map((row) => [pair(row), quality(row), cost(row), minutes(row), [row.evidence.map(score).join(" "), ...row.misses].join("; ")])]));
	}
	const more = [rows.length > shown.length && `${rows.length - shown.length} more with --top ${rows.length}`, !options.all && ranking.rows.length > rows.length && `${ranking.rows.length - rows.length} that are beaten or miss the bar with --all`];
	if (more.some(Boolean)) lines.push(`(${more.filter(Boolean).join("; ")})`);
	if (options.models.length) for (const { id, efforts } of ranking.unmeasured) lines.push(`Not measured: ${id} ${efforts.join(", ")}`);
	const day = (at = 0) => new Date(at).toISOString().slice(0, 10);
	const fetched = new Map(loaded.map(({ source, copy }) => [source, day(copy?.at)]));
	if (options.evidence) lines.push("", ...shown.flatMap((row) => evidence(row, offers.from, fetched)));

	lines.push(
		"",
		`Per completed task of ${name(kind.size)}'s size, retries included, list prices. ~ estimated, ≥ at least, * run by a competitor. An hour's wait counts as $${waitCost}.`,
		...notesOf(report).map((note) => `Note: ${note}`),
	);
	const used = loaded.filter((source) => source.copy);
	lines.push(`Data: ${used.map(({ source, copy }) => `${SOURCES[source].credit}, ${copy?.date ? `to ${copy.date}` : `fetched ${fetched.get(source)}`}`).join("; ")}`);
	const off = loaded.filter((source) => source.state === "off").map(({ source }) => `${SOURCES[source].title} (set ${SOURCES[source].key})`);
	if (off.length) lines.push(`Not used: ${off.join(", ")}`);
	return lines.join("\n");
}
