/** What the sources are turned into, and what the ranking works on. */

/** The effort levels that benchmarks report, weakest first. */
export const EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "persistent"] as const;

/** `default`: the model has no effort setting. `unknown`: it has one, and the benchmark doesn't say which level it ran. */
export type Effort = string;

/** US dollars per million tokens. */
export interface Price {
	input: number;
	output: number;
	cacheRead?: number;
	/** The price of a request with more input tokens than this. */
	long?: { over: number; input: number };
}

/** One model as one provider sells it. */
export interface Model {
	/** The same for a model at every provider, such as `claude-opus-5-5`. */
	key: string;
	provider: string;
	/** Exactly as the provider or the harness takes it. */
	id: string;
	lab: string;
	family?: string;
	/** Empty when the model has no effort setting. */
	efforts: Effort[];
	price?: Price;
	context?: number;
	/** `text`, `image`, `pdf`, `audio`, `video`. Unset when the source doesn't say. */
	inputs?: string[];
	tools?: boolean;
}

/**
 * Who measured it. `independent`: nobody who sells a model. `interested`: a company that sells a competing model.
 * `vendor`: the model's own maker.
 */
export type By = "independent" | "interested" | "vendor";

/** One result of one benchmark, for one model at one effort level. */
export interface Observation {
	benchmark: string;
	source: string;
	/** The model's name as the source writes it, without the effort. */
	name: string;
	/** Other names the source gives for the same model. */
	aliases?: string[];
	lab?: string;
	effort: Effort;
	/** From 0 (chance) to 1 (the best score possible). */
	score: number;
	/** The score as published, in percent. */
	raw: number;
	/** US dollars for one attempt at one task. */
	cost?: number;
	/** Tokens of one attempt, to price it at today's rates. */
	usage?: { input: number; cached: number; output: number };
	minutes?: number;
	outputTokens?: number;
	/** Output tokens per second. */
	speed?: number;
	date?: string;
	by: By;
	url: string;
}
