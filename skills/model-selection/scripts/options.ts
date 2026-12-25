/** The command line: what an agent can ask for, and what it is told when it asks wrongly. */
import { parseArgs } from "node:util";
import { KINDS, type KindId } from "./kinds.ts";
import { BARS, type Bar } from "./rank.ts";

/** In the order an agent should act on them. Documented in the help text. */
export const EXIT = { ok: 0, usage: 2, partial: 3, noneClears: 4, noData: 69 } as const;

export class UsageError extends Error {}
export class NoData extends Error {}

export const LISTS = ["kinds", "bars", "benchmarks", "sources", "fields", "unmatched"] as const;

export const HELP = `pick-model: the leanest model and effort level that completes a task, from live benchmarks and prices

  pick-model --task coding
  pick-model --task reasoning --bar hard --subscription anthropic
  pick-model --task simple --max-cost 0.05 --needs image
  pick-model --task coding --model opus-5-6 --all        every effort level of one model
  printf 'gpt-6.2-sol low,high\\nglm-5.4\\n' | pick-model --task coding --available -

What the task is
  --task KIND          ${Object.keys(KINDS).join(", ")} (--list kinds explains them)
  --bar BAR            ${Object.keys(BARS).join(", ")}, or a success rate in percent; default standard
  --context TOKENS     the largest request: leaves out models it doesn't fit, and counts long-context prices
  --needs LIST         image, pdf, audio, video, tools

What you can call
  --available FROM     omp, catalogue, a file, or - for standard input; default omp where it is installed.
                       One model per line: ID, then its effort levels if they differ from the catalogue's
  --provider LIST      only these providers
  --model LIST         only models whose ID contains one of these
  --subscription LIST  providers on a plan; their use counts as a tenth of the list price, or provider=SHARE

What counts
  --wait-cost USD      what an hour of waiting costs; default 33.54, or a tenth for simple;
                       0 when nobody waits
  --max-cost USD       per completed task
  --max-minutes N      per completed task
  --min-evidence N     how many benchmarks must have measured the pair; default 1, or 2 from hard up

What to print
  --top N              rows of the ranking; default 5
  --all                also pairs that others beat on quality, cost and time, or that miss the bar
  --evidence           each score behind the rows: source, date, who measured it and link
  --json               one JSON object; --fields LIST limits each pair to these fields (--list fields)
  --refresh            fetch every source again
  --list WHAT          ${LISTS.join(", ")}

Set ARTIFICIAL_ANALYSIS_API_KEY, in the environment or in the repo's .env.local or .env, to add that source: more models
and measured costs (free key: https://artificialanalysis.ai/data-api).

Exit code: 0 a pair clears the bar; 3 the same, with a source missing or old; 4 none clears it, and the nearest is shown;
2 wrong usage; 69 no data.`;

export interface Options {
	task: KindId;
	bar: Bar | number;
	available?: string;
	providers: string[];
	models: string[];
	subscriptions: Map<string, number>;
	context?: number;
	needs: string[];
	maxCost?: number;
	maxMinutes?: number;
	waitCost?: number;
	minEvidence?: number;
	top: number;
	all: boolean;
	evidence: boolean;
	json: boolean;
	fields: string[];
	refresh: boolean;
	list?: (typeof LISTS)[number];
	help: boolean;
}

/** How alike two names are, from 0 to 1, by the pairs of letters they share. */
function alike(a: string, b: string): number {
	const pairs = (text: string) => new Set([...text.toLowerCase()].map((_, i, all) => all.slice(i, i + 2).join("")));
	const [left, right] = [pairs(a), pairs(b)];
	return (2 * left.intersection(right).size) / (left.size + right.size);
}
export const closest = (name: string, valid: Iterable<string>, count = 3) =>
	[...new Set(valid)].toSorted((a, b) => alike(name, b) - alike(name, a) || (a < b ? -1 : 1)).slice(0, count);

const EXAMPLE = "pick-model --task coding --bar standard";
const wrong = (message: string, example = EXAMPLE) => new UsageError(`${message}\nExample: ${example}`);

export function parse(args: string[]): Options {
	const text = { type: "string" } as const;
	const many = { type: "string", multiple: true } as const;
	const flag = { type: "boolean" } as const;
	const values = (() => {
		try {
			return parseArgs({
				args,
				options: {
					task: text,
					bar: text,
					available: text,
					provider: many,
					model: many,
					subscription: many,
					context: text,
					needs: many,
					"max-cost": text,
					"max-minutes": text,
					"wait-cost": text,
					"min-evidence": text,
					top: text,
					all: flag,
					evidence: flag,
					json: flag,
					fields: many,
					refresh: flag,
					list: text,
					help: { ...flag, short: "h" },
				},
			}).values;
		} catch (error) {
			throw wrong(`${(error as Error).message.split(". ")[0]}. pick-model --help lists every option.`);
		}
	})();
	const number = (name: "context" | "max-cost" | "max-minutes" | "wait-cost" | "min-evidence" | "top", least = 0) => {
		const given = values[name];
		if (given === undefined) return undefined;
		const value = Number(given.replaceAll("_", ""));
		if (given === "" || !Number.isFinite(value) || value < least) throw wrong(`--${name} takes a number from ${least} up, not "${given}".`, `${EXAMPLE} --${name} ${Math.max(least, 5)}`);
		return value;
	};
	const words = (given: string[] = []) => given.flatMap((part) => part.split(",")).map((word) => word.trim()).filter(Boolean);

	const list = LISTS.find((name) => name === values.list);
	if (values.list !== undefined && !list) throw wrong(`--list takes one of ${LISTS.join(", ")}, not "${values.list}".`, "pick-model --list kinds");
	const kinds = Object.keys(KINDS) as KindId[];
	const task = kinds.find((kind) => kind === values.task);
	if (!task && !values.help && !list)
		throw wrong(values.task === undefined ? `--task is missing. It takes one of ${kinds.join(", ")}.` : `--task takes one of ${kinds.join(", ")}, not "${values.task}".`);
	const named = Object.keys(BARS).find((bar) => bar === (values.bar ?? "standard")) as Bar | undefined;
	const bar = named ?? Number(values.bar);
	if (values.bar === "" || !(typeof bar === "string" || (bar > 0 && bar < 100)))
		throw wrong(`--bar takes ${Object.keys(BARS).join(", ")} or a percentage between 0 and 100, not "${values.bar}".`);
	const needs = words(values.needs);
	const inputs = ["image", "pdf", "audio", "video", "tools"];
	const odd = needs.find((need) => !inputs.includes(need));
	if (odd) throw wrong(`--needs takes ${inputs.join(", ")}, not "${odd}".`, `${EXAMPLE} --needs image,tools`);
	const subscriptions = new Map(
		words(values.subscription).map((plan) => {
			const [provider, share = "0.1"] = plan.split("=");
			if (share === "" || !(Number(share) >= 0 && Number(share) <= 1)) throw wrong(`--subscription takes provider=SHARE with a share from 0 to 1, not "${plan}".`, `${EXAMPLE} --subscription anthropic=0.1`);
			return [provider, Number(share)] as const;
		}),
	);
	return {
		task: task ?? "coding",
		bar,
		available: values.available,
		providers: words(values.provider),
		models: words(values.model),
		subscriptions,
		context: number("context"),
		needs,
		maxCost: number("max-cost"),
		maxMinutes: number("max-minutes"),
		waitCost: number("wait-cost"),
		minEvidence: number("min-evidence", 1),
		top: number("top", 1) ?? 5,
		all: values.all ?? false,
		evidence: values.evidence ?? false,
		json: values.json ?? false,
		fields: words(values.fields),
		refresh: values.refresh ?? false,
		list,
		help: values.help ?? false,
	};
}
