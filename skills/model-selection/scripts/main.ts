/** `pick-model`'s work: gather, rank, report. Its command line is in options.ts, its choice in rank.ts. */
import { load } from "./cache.ts";
import { BENCHMARKS, type Benchmark, KINDS, type Kind, WAIT_COST } from "./kinds.ts";
import { offered } from "./offers.ts";
import { EXIT, HELP, NoData, type Options, parse, UsageError } from "./options.ts";
import { BARS, rank } from "./rank.ts";
import { checkFields, FIELDS, json, text } from "./report.ts";
import { SOURCES } from "./sources.ts";

/** Everything outside this process, so that a test can stand in for it. */
export interface World {
	env: Record<string, string | undefined>;
	/** The folder for the sources' answers. */
	cache: string;
	fetch: (url: string, init?: RequestInit) => Promise<Response>;
	/** A command's stdout; rejects when it fails, with `code: "ENOENT"` when it does not exist. */
	exec: (command: string, args: string[]) => Promise<string>;
	stdin: () => Promise<string>;
	now: () => number;
	print: (text: string) => void;
	note: (text: string) => void;
}

/** The lists that need no data. */
function listing(list: Options["list"]): Record<string, unknown>[] | undefined {
	switch (list) {
		case "kinds":
			return Object.entries<Kind>(KINDS).map(([name, { title, weights }]) => ({ name, about: title, benchmarks: Object.keys(weights).join(", ") }));
		case "bars":
			return Object.entries(BARS).map(([name, { share, evidence }]) => ({ name, about: `${share * 100}% of the best measured quality`, evidence: `${evidence} or more benchmarks` }));
		case "benchmarks":
			return Object.entries<Benchmark>(BENCHMARKS).map(([name, { title, caveat, url }]) => ({ name, about: title, caveat: caveat ?? "", url }));
		case "sources":
			return Object.entries(SOURCES).map(([name, { credit, hours, key }]) => ({ name, about: credit, kept: `${hours} h`, key: key ?? "no key" }));
		case "fields":
			return Object.entries(FIELDS).map(([name, [about]]) => ({ name, about }));
		default:
			return undefined;
	}
}

async function work(options: Options, world: World): Promise<number> {
	const show = (rows: Record<string, unknown>[]) => world.print(options.json ? JSON.stringify(rows) : rows.map((row) => Object.values(row).filter(Boolean).join("  ")).join("\n"));
	if (options.help) {
		world.print(HELP);
		return EXIT.ok;
	}
	const list = listing(options.list);
	if (list) {
		show(list);
		return EXIT.ok;
	}
	checkFields(options.fields);
	const loaded = await Promise.all(Object.keys(SOURCES).map((source) => load(source, world, options.refresh)));
	const catalogue = loaded.flatMap(({ copy }) => copy?.models ?? []);
	const observations = loaded.flatMap(({ copy }) => copy?.observations ?? []);
	const failed = loaded.flatMap(({ source, problems }) => problems.map((problem) => `${SOURCES[source].title}: ${problem}`));
	if (!catalogue.length || !observations.length) throw new NoData(`no ${catalogue.length ? "benchmark results" : "catalogue of models"} to rank from. ${failed.join("; ")}`);

	const offers = await offered(options, catalogue, world);
	const waitCost = options.waitCost ?? (KINDS[options.task] as Kind).waitCost ?? WAIT_COST;
	const ranking = rank({ ...options, kind: options.task, waitCost, observations, catalogue, offers: offers.models });
	if (options.list === "unmatched") {
		show(ranking.unmatched.map((name) => ({ name })));
		return EXIT.ok;
	}
	world.print((options.json ? json : text)({ options, ranking, offers, loaded, waitCost }));
	if (!ranking.pick) return EXIT.noneClears;
	return failed.length ? EXIT.partial : EXIT.ok;
}

export async function main(args: string[], world: World): Promise<number> {
	try {
		return await work(parse(args), world);
	} catch (error) {
		if (!(error instanceof UsageError || error instanceof NoData)) throw error;
		world.note(`pick-model: ${error.message}`);
		return error instanceof UsageError ? EXIT.usage : EXIT.noData;
	}
}
