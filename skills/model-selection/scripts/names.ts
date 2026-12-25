/** Joining one model across sources that write its name differently, by rules and never by a table of models. */
import { EFFORTS, type Effort } from "./types.ts";

/** `Claude Opus 5.5`, `claude-opus-5.5` and `anthropic/claude-opus-5-5` become the same key. */
export const toKey = (name: string) =>
	name
		.slice(name.lastIndexOf("/") + 1)
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

/** A snapshot date at the end, such as `-20260922` or `-2026-09-22`. */
const DATE = /-20\d\d-?(?:0[1-9]|1[0-2])-?(?:[0-2]\d|3[01])$/;
/** A version written with a minor of zero: `large-4-0` is `large-4`. */
const ZERO = /(-\d+)-0$/;

const effortOf = (word: string): Effort | undefined => {
	const level = word.toLowerCase().replace(/[^a-z]/g, "").replace(/reasoning$|effort$/, "");
	if (level === "extrahigh") return "xhigh";
	if (level === "non") return "none";
	return [...EFFORTS, "unknown"].find((effort) => effort === level);
};

/**
 * The model's name and the effort level it ran at, from a name such as `gpt-6-1-sol_max` or `GLM-5.3 (Max)`. A level that
 * the source gives in a column of its own comes first. Without either, `effort` is undefined.
 */
export function splitEffort(text: string, column?: string): { name: string; effort: Effort | undefined } {
	const given = column ? effortOf(column) : undefined;
	const bracket = /^(.*?)\s*\(([^()]*)\)$/.exec(text);
	if (bracket) {
		const found = bracket[2].split(",").map(effortOf).find((effort) => effort !== undefined);
		return { name: found || given || /^reasoning\b/i.test(bracket[2]) ? bracket[1] : text, effort: given ?? found };
	}
	const cut = text.lastIndexOf("_");
	if (cut < 0) return { name: text, effort: given };
	const [name, suffix] = [text.slice(0, cut), text.slice(cut + 1)];
	// A pro mode runs the model several times, and providers sell it as a model of its own.
	const pro = /^pro(.+)$/.exec(suffix);
	const effort = effortOf(pro?.[1] ?? suffix);
	// Any other suffix, such as a token budget, is a setting that no harness offers as a level.
	return { name: pro && effort ? `${name}-pro` : name, effort: given ?? effort ?? "unknown" };
}

/**
 * Finds the catalogue's key for a model from the names a source gives it, best first. Returns null when none fits, or
 * when more than one model does.
 */
export function joiner(catalogue: Iterable<{ key: string; lab: string }>) {
	const labs = new Map<string, string>();
	for (const { key, lab } of catalogue) if (!labs.has(key)) labs.set(key, toKey(lab));

	const same = (key: string) => {
		const undated = key.replace(DATE, "");
		return [key, undated, undated.replace(ZERO, "$1")].find((form) => labs.has(form));
	};
	/** `opus-5-5` is `claude-opus-5-5` when only one model of that lab ends so. A name without a version fits too many. */
	const short = (key: string, lab: string) => {
		if (!/\d/.test(key)) return undefined;
		const ends = [...labs].filter(([full, owner]) => owner === lab && full.endsWith(`-${key}`));
		return ends.length === 1 ? ends[0][0] : undefined;
	};
	return (names: string[], lab?: string): string | null => {
		for (const name of names) {
			const found = same(toKey(name));
			if (found) return found;
		}
		if (lab)
			for (const name of names) {
				const found = short(toKey(name), toKey(lab));
				if (found) return found;
			}
		return null;
	};
}
