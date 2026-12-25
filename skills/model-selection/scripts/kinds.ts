/** The kinds of task, and the benchmarks that stand for each. Edit this file when a benchmark retires or a better one comes. */

export interface Benchmark {
	title: string;
	/** The CSV in Epoch AI's archive, and its columns. Without `score`, the archive's own metadata names the column. */
	file?: string;
	columns?: { score?: string; effort?: string; cost?: string; minutes?: [column: string, minutesPerUnit: number]; tokens?: string };
	/** `run`: the cost is for the whole benchmark, so it compares models but isn't the cost of a task. */
	costOf?: "run";
	/** Whoever publishes the benchmark and sells models of its own, under each name it goes by. */
	sellers?: readonly string[];
	/** What to know before trusting it. */
	caveat?: string;
	url: string;
}

const page = (name: string) => `https://epoch.ai/benchmarks/${name}`;

// Left out: SWE-bench Verified and SWE-bench Pro (answers leaked), GPQA Diamond (at its ceiling), Terminal-Bench (no
// effort levels, few new models), DTBench (one narrow topic), and ARC Prize's own site, whose terms forbid programs.
// Epoch AI reviews benchmarks at https://epoch.ai/benchmarks/reviews.
export const BENCHMARKS = {
	deepswe: {
		title: "DeepSWE",
		caveat: "Epoch AI's review calls it flawed: hidden tests fail some correct solutions, above all from models that write many tests",
		url: "https://deepswe.datacurve.ai",
	},
	vulcanbench: {
		title: "VulcanBench Frontier v4",
		caveat: "23 tasks run once each by one maintainer, and the best pairs solve all of them",
		url: "https://vulcanbench.com/leaderboard.html",
	},
	cursorbench: {
		title: "CursorBench",
		file: "cursorbench_external.csv",
		columns: { score: "Score", effort: "Reasoning level", cost: "Cost per task", tokens: "Tokens per task" },
		sellers: ["xai", "cursor"],
		caveat: "private tasks, run by Cursor, which belongs to the maker of Grok",
		url: page("cursorbench"),
	},
	frontiercode: {
		title: "FrontierCode",
		file: "frontiercode_external.csv",
		columns: { effort: "Reasoning effort" },
		sellers: ["cognition"],
		caveat: "run by Cognition, which sells the SWE models",
		url: page("frontiercode"),
	},
	frontierswe: {
		title: "FrontierSWE",
		file: "frontierswe_external.csv",
		columns: { cost: "Average cost (USD)", minutes: ["Average duration (hours)", 60] },
		url: page("frontierswe"),
	},
	mirrorcode: { title: "MirrorCode", file: "mirrorcode.csv", url: page("mirrorcode") },
	apex_agents: { title: "APEX-Agents", file: "apex_agents_external.csv", url: page("apex-agents") },
	critpt: {
		title: "CritPt v2",
		file: "critpt_v2_external.csv",
		columns: { cost: "Cost" },
		costOf: "run",
		url: page("critpt-v2"),
	},
	frontiermath: { title: "FrontierMath Tiers 1-3", file: "frontiermath_tiers_1_3_v2.csv", url: page("frontiermath-tiers-1-3-v2") },
	frontiermath_4: { title: "FrontierMath Tier 4", file: "frontiermath_tier_4_v2.csv", url: page("frontiermath-tier-4-v2") },
	arc_agi_1: { title: "ARC-AGI-1", file: "arc_agi_external.csv", columns: { cost: "Cost per task" }, url: page("arc-agi") },
	arc_agi_2: { title: "ARC-AGI-2", file: "arc_agi_2_external.csv", columns: { cost: "Cost per task" }, url: page("arc-agi-2") },
	proofbench: {
		title: "ProofBench",
		file: "proofbench_external.csv",
		columns: { effort: "Reasoning effort", cost: "Cost per test (USD)", minutes: ["Latency (seconds)", 1 / 60] },
		url: page("proofbench"),
	},
	scicode: { title: "SciCode", file: "scicode_external.csv", columns: { score: "Score" }, url: page("scicode") },
	furniture_assembly: { title: "Furniture Assembly", file: "furniture_assembly.csv", url: page("furniture-assembly") },
	gdp_pdf: { title: "GDP.pdf", file: "gdp_pdf_external.csv", columns: { score: "GDP.pdf score" }, url: page("gdp-pdf") },
	aa_index: {
		title: "Artificial Analysis Intelligence Index",
		caveat: "a mix of office work, coding, science and general knowledge, a quarter each",
		url: "https://artificialanalysis.ai/leaderboards/models",
	},
} as const satisfies Record<string, Benchmark>;

export type BenchmarkId = keyof typeof BENCHMARKS;
export const benchmark = (id: string): Benchmark | undefined => (BENCHMARKS as Record<string, Benchmark>)[id];

export interface Kind {
	title: string;
	/** What each benchmark counts for: 1 when it is this kind of task, less when it is only close, or its caveat is serious. */
	weights: Partial<Record<BenchmarkId, number>>;
	/** Quality is the success rate to expect on this benchmark. */
	quality: BenchmarkId;
	/** Cost and time are for one task of this benchmark. */
	size: BenchmarkId;
	needs?: string[];
	/** US dollars an hour, when this kind's usual wait differs from `WAIT_COST`. */
	waitCost?: number;
	/** Printed with every answer. */
	note?: string;
}

/** The mean hourly wage in the United States, as https://arxiv.org/abs/2610.34491 uses it to price an agent's time. */
export const WAIT_COST = 33.54;

export const KINDS = {
	coding: {
		title: "agentic coding: change a real repository, with tools and tests",
		weights: { deepswe: 1, vulcanbench: 0.5, cursorbench: 1, frontiercode: 0.5, frontierswe: 0.5, mirrorcode: 0.5, aa_index: 0.5 },
		quality: "deepswe",
		size: "deepswe",
	},
	agent: {
		title: "long-running agent work: hours on one goal, in code or in office tools",
		weights: { frontierswe: 1, mirrorcode: 1, apex_agents: 1, deepswe: 0.5, cursorbench: 0.5, vulcanbench: 0.5, aa_index: 0.5 },
		quality: "frontierswe",
		size: "frontierswe",
	},
	reasoning: {
		title: "hard reasoning: maths, science and puzzles with one right answer",
		weights: { critpt: 1, frontiermath: 1, frontiermath_4: 1, arc_agi_2: 1, proofbench: 0.5, scicode: 0.5, aa_index: 0.5 },
		quality: "critpt",
		size: "proofbench",
	},
	simple: {
		title: "simple work in volume: classify, extract, rewrite, short answers",
		weights: { arc_agi_1: 1, scicode: 0.5, arc_agi_2: 0.5, aa_index: 0.5 },
		quality: "arc_agi_1",
		size: "proofbench",
		// Work in volume runs about ten items at once, so each one's wait counts a tenth.
		waitCost: WAIT_COST / 10,
		note: "no current benchmark measures routine work by effort level, so short puzzles stand in and are harder than your task: test the pick on a sample of your own items",
	},
	vision: {
		title: "vision: read photos, diagrams and document pages",
		weights: { furniture_assembly: 1, gdp_pdf: 1 },
		quality: "furniture_assembly",
		size: "proofbench",
		needs: ["image"],
	},
} as const satisfies Record<string, Kind>;

export type KindId = keyof typeof KINDS;
