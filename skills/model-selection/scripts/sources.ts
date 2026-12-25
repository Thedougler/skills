/** The sources: where each is, how long its answer keeps, and how it becomes results and models. */
import { csv, unzip } from "./formats.ts";
import { BENCHMARKS, type Benchmark } from "./kinds.ts";
import { splitEffort, toKey } from "./names.ts";
import type { By, Model, Observation, Price } from "./types.ts";

export interface Parsed {
	observations: Observation[];
	models?: Model[];
	/** What the source no longer gives as expected. The rest of its answer still counts. */
	problems: string[];
	/** The day the data is from, when the source says. */
	date?: string;
}

const number = (text: unknown): number | undefined => {
	if (text === null || text === undefined || text === "") return undefined;
	const value = Number(text);
	return Number.isFinite(value) ? value : undefined;
};
const positive = (text: unknown) => {
	const value = number(text);
	return value !== undefined && value > 0 ? value : undefined;
};
const percent = (share: number) => Math.round(share * 1000) / 10;
const latest = (dates: (string | undefined)[]) => dates.filter((date) => date !== undefined).sort().at(-1);

function needColumns(row: Record<string, unknown> | undefined, columns: string[], where: string) {
	const missing = columns.filter((column) => !row || !(column in row));
	if (missing.length) throw new Error(`${where} has no ${missing.join(", ")}: its format changed`);
}

/** Which day a row was measured, from whichever column says so. */
const measured = (row: Record<string, string>) => (row["Started at"] || row["Run date"] || row["Last updated"] || "").slice(0, 10) || undefined;

function who(row: Record<string, string>, spec: Benchmark): By {
	// A lab's own announcement is the source of some rows that others collected.
	if (/system card|model card|self-reported|announcement/i.test(`${row.Source} ${row.Notes}`)) return "vendor";
	if (!spec.sellers) return "independent";
	return spec.sellers.includes(toKey(row.Organization ?? "")) ? "vendor" : "interested";
}

/** Epoch AI's archive of benchmark results: one CSV per benchmark, with the effort level in the model's version. */
export function epoch(archive: Uint8Array): Parsed {
	const specs = Object.entries<Benchmark>(BENCHMARKS).filter(([, spec]) => spec.file);
	const wanted = new Set(["benchmark_metadata.csv", "model_metadata.csv", ...specs.map(([, spec]) => spec.file)]);
	const files = unzip(archive, (name) => wanted.has(name));
	const about = new Map(csv(files.get("benchmark_metadata.csv") ?? "").map((row) => [row.source_file, row]));
	const groups = new Map(csv(files.get("model_metadata.csv") ?? "").map((row) => [row.model_version, row.model_group]));
	const [observations, problems]: [Observation[], string[]] = [[], []];
	for (const [id, spec] of specs) {
		const text = files.get(spec.file ?? "");
		if (!text) {
			problems.push(`${id}: ${spec.file} is not in the archive`);
			continue;
		}
		const [rows, meta, columns] = [csv(text), about.get(spec.file ?? ""), spec.columns ?? {}];
		const column = columns.score ?? meta?.score_column ?? "Best score (across scorers)";
		try {
			needColumns(rows[0], ["Model version", column], `${id} (${spec.file})`);
		} catch (error) {
			problems.push((error as Error).message);
			continue;
		}
		const [scale, floor, ceiling] = [number(meta?.scale) ?? 1, number(meta?.random_baseline) ?? 0, number(meta?.score_ceiling) ?? 1];
		const best = new Map<string, Observation>();
		for (const row of rows) {
			const score = number(row[column]);
			if (score === undefined || !row["Model version"]) continue;
			const { name, effort } = splitEffort(row["Model version"], columns.effort && row[columns.effort]);
			const minutes = columns.minutes && positive(row[columns.minutes[0]]);
			const group = groups.get(row["Model version"]);
			const seen: Observation = {
				benchmark: id,
				source: "epoch",
				name,
				aliases: group ? [group] : undefined,
				lab: row.Organization || undefined,
				effort: effort ?? "default",
				score: Math.min(1, Math.max(0, (score * scale - floor) / (ceiling - floor))),
				raw: percent(score * scale),
				cost: columns.cost ? positive(row[columns.cost]) : undefined,
				minutes: minutes && minutes * (columns.minutes?.[1] ?? 1),
				outputTokens: columns.tokens ? positive(row[columns.tokens]) : undefined,
				date: measured(row),
				by: who(row, spec),
				url: spec.url,
			};
			// Of two rows for one pair, keep the newer one, or the lower score of the same day.
			const pair = `${name}:${seen.effort}`;
			const other = best.get(pair);
			const newer = (seen.date ?? "").localeCompare(other?.date ?? "");
			if (!other || newer > 0 || (newer === 0 && seen.score < other.score)) best.set(pair, seen);
		}
		observations.push(...best.values());
	}
	return { observations, problems, date: latest(observations.map((seen) => seen.date)) };
}

interface DeepSweRow {
	model: string;
	reasoning_effort: string | null;
	pass_rate: number;
	[measure: string]: unknown;
}

/** DeepSWE's leaderboard: pass rate, cost, tokens and seconds of each configuration. */
export function deepswe(answer: unknown): Parsed {
	const { rows, generated_at } = answer as { rows?: DeepSweRow[]; generated_at?: string };
	needColumns(rows?.[0], ["model", "reasoning_effort", "pass_rate"], "DeepSWE's leaderboard");
	const observations = (rows ?? []).map((row): Observation => {
		const [input, cached, output, seconds] = [
			positive(row.mean_input_tokens),
			number(row.mean_cache_tokens),
			positive(row.mean_output_tokens),
			positive(row.mean_duration_seconds),
		];
		return {
			benchmark: "deepswe",
			source: "deepswe",
			name: row.model,
			effort: row.reasoning_effort ? (splitEffort("", row.reasoning_effort).effort ?? "unknown") : "unknown",
			score: row.pass_rate,
			raw: percent(row.pass_rate),
			cost: positive(row.mean_cost_usd),
			usage: input !== undefined && cached !== undefined && output !== undefined ? { input, cached, output } : undefined,
			minutes: seconds && seconds / 60,
			outputTokens: output,
			date: generated_at?.slice(0, 10),
			by: "independent",
			url: BENCHMARKS.deepswe.url,
		};
	});
	return { observations, problems: [], date: generated_at?.slice(0, 10) };
}

/** VulcanBench's board: tasks solved, minutes, dollars and tokens of each model at each effort level. */
export function vulcanbench(text: string): Parsed {
	const rows = csv(text);
	needColumns(rows[0], ["model", "lab", "effort", "passed", "passed_of"], "VulcanBench's board");
	const observations = rows.flatMap((row): Observation[] => {
		const [passed, of] = [number(row.passed), positive(row.passed_of)];
		if (passed === undefined || of === undefined) return [];
		return [
			{
				benchmark: "vulcanbench",
				source: "vulcanbench",
				name: row.model,
				lab: row.lab,
				effort: splitEffort("", row.effort).effort ?? "default",
				score: passed / of,
				raw: percent(passed / of),
				cost: positive(row.mean_usd),
				minutes: positive(row.mean_minutes),
				outputTokens: positive(row.mean_output_tokens),
				by: "independent",
				url: BENCHMARKS.vulcanbench.url,
			},
		];
	});
	return { observations, problems: [] };
}

interface AnalysisModel {
	name: string;
	slug: string;
	model_creator?: { name?: string };
	evaluations?: { artificial_analysis_intelligence_index?: number | null };
	artificial_analysis_intelligence_index_cost?: { cost_per_task?: { total_cost?: number | null } | null } | null;
	performance_v3?: { mean_output_tokens_per_second?: number | null } | null;
}

/** The pages of Artificial Analysis' free list of language models, with one entry per effort level. */
export function analysis(pages: unknown[]): Parsed {
	const models = pages.flatMap((page) => (page as { data?: AnalysisModel[] }).data ?? []);
	needColumns(models[0] as unknown as Record<string, unknown>, ["name", "evaluations"], "Artificial Analysis' list");
	const observations = models.flatMap((model): Observation[] => {
		const index = number(model.evaluations?.artificial_analysis_intelligence_index);
		if (index === undefined) return [];
		const { name, effort } = splitEffort(model.name);
		return [
			{
				benchmark: "aa_index",
				source: "artificial-analysis",
				name,
				aliases: [model.slug],
				lab: model.model_creator?.name,
				effort: effort ?? "default",
				score: index / 100,
				raw: index,
				cost: positive(model.artificial_analysis_intelligence_index_cost?.cost_per_task?.total_cost),
				speed: positive(model.performance_v3?.mean_output_tokens_per_second),
				by: "independent",
				url: BENCHMARKS.aa_index.url,
			},
		];
	});
	return { observations, problems: [] };
}

interface CatalogueModel {
	id: string;
	family?: string;
	canonical_model_id?: string;
	status?: string;
	reasoning_options?: { type: string; values?: (string | null)[] }[];
	tool_call?: boolean;
	modalities?: { input?: string[]; output?: string[] };
	limit?: { context?: number };
	cost?: { input: number; output: number; cache_read?: number; tiers?: { input: number; tier?: { type?: string; size?: number } }[] };
}

function price(cost: CatalogueModel["cost"]): Price | undefined {
	if (!cost) return undefined;
	const tier = cost.tiers?.find((tier) => tier.tier?.type === "context" && tier.tier.size);
	return {
		input: cost.input,
		output: cost.output,
		cacheRead: cost.cache_read,
		long: tier?.tier?.size ? { over: tier.tier.size, input: tier.input } : undefined,
	};
}

/** models.dev's catalogue: what each provider sells, at which price, with which effort levels. */
export function catalogue(answer: unknown): Model[] {
	const models: Model[] = [];
	for (const [provider, { models: sold }] of Object.entries(answer as Record<string, { models?: Record<string, CatalogueModel> }>))
		for (const model of Object.values(sold ?? {})) {
			if (model.status === "deprecated" || !model.modalities?.output?.includes("text")) continue;
			const canonical = model.canonical_model_id ?? model.id;
			models.push({
				key: toKey(canonical),
				provider,
				id: model.id,
				lab: canonical.includes("/") ? canonical.slice(0, canonical.indexOf("/")) : provider,
				family: model.family,
				efforts: (model.reasoning_options?.find((option) => option.type === "effort")?.values ?? []).filter((value) => value !== null),
				price: price(model.cost),
				context: positive(model.limit?.context),
				inputs: model.modalities.input,
				tools: model.tool_call,
			});
		}
	if (!models.length) throw new Error("models.dev lists no models: its format changed");
	return models;
}

type Get = (url: string, headers?: Record<string, string>) => Promise<Response>;

export interface Source {
	title: string;
	/** How it wants to be credited. */
	credit: string;
	/** How long its answer keeps, and why. */
	hours: number;
	/** The environment variable with its key. Without it, the source is off. */
	key?: string;
	load: (get: Get, key: string) => Promise<Parsed>;
}

const ANALYSIS_API = "https://artificialanalysis.ai/api/v2/language/models/free";

export const SOURCES: Record<string, Source> = {
	"models.dev": {
		title: "models.dev",
		credit: "models.dev",
		// New models and prices come in several times a day.
		hours: 12,
		load: async (get) => ({
			observations: [],
			models: catalogue(await (await get("https://models.dev/api.json")).json()),
			problems: [],
		}),
	},
	epoch: {
		title: "Epoch AI",
		credit: "Epoch AI, epoch.ai/benchmarks, CC BY 4.0",
		// Its data page shows a new archive every day.
		hours: 24,
		load: async (get) => epoch(new Uint8Array(await (await get("https://epoch.ai/data/benchmark_data.zip")).arrayBuffer())),
	},
	deepswe: {
		title: "DeepSWE",
		credit: "DeepSWE, deepswe.datacurve.ai",
		// It changes when its maintainers add models, weeks apart.
		hours: 72,
		load: async (get) => deepswe(await (await get("https://deepswe.datacurve.ai/artifacts/v1.1/leaderboard-live.json")).json()),
	},
	vulcanbench: {
		title: "VulcanBench",
		credit: "VulcanBench, vulcanbench.com",
		// It changes about once a week, and its server lets caches keep it for a day.
		hours: 24,
		load: async (get) => {
			const answer = await get("https://vulcanbench.com/assets/data/swe-v4-board.csv");
			const modified = Date.parse(answer.headers.get("last-modified") ?? "");
			return { ...vulcanbench(await answer.text()), date: modified ? new Date(modified).toISOString().slice(0, 10) : undefined };
		},
	},
	"artificial-analysis": {
		title: "Artificial Analysis",
		credit: "Artificial Analysis, https://artificialanalysis.ai",
		// The free plan allows 100 requests a day.
		hours: 24,
		key: "ARTIFICIAL_ANALYSIS_API_KEY",
		load: async (get, key) => {
			const pages: { pagination?: { has_more?: boolean } }[] = [];
			do pages.push(await (await get(`${ANALYSIS_API}?page=${pages.length + 1}`, { "x-api-key": key })).json());
			while (pages.at(-1)?.pagination?.has_more);
			return analysis(pages);
		},
	},
};
