/** The models that this harness can call. */
import { readFile } from "node:fs/promises";
import { joiner, toKey } from "./names.ts";
import { closest, NoData, type Options, UsageError } from "./options.ts";
import { isOwn } from "./rank.ts";
import type { Model } from "./types.ts";

export interface Offers {
	models: Model[];
	/** `omp`: a pair is written as omp's selector, `provider/id:level`. */
	from: "omp" | "catalogue" | "list";
	notes: string[];
}

interface Reach {
	exec: (command: string, args: string[]) => Promise<string>;
	stdin: () => Promise<string>;
}

interface OmpModel {
	provider: string;
	id: string;
	/** Null when the model can't think. */
	thinking: string[] | null;
	input?: string[];
	contextWindow?: number;
	cost?: { input: number; output: number; cacheRead?: number; longContext?: { inputThreshold: number; input: number } };
}

/** `provider/id` or `id` on each line, then the effort levels if they differ from the catalogue's. */
function fromLines(text: string, find: (id: string) => Model | undefined, labs: Set<string>): Model[] {
	return text
		.split("\n")
		.map((line) => line.replace(/#.*/, "").trim())
		.filter(Boolean)
		.map((line) => {
			const [id, ...levels] = line.split(/[\s,]+/);
			const listed = find(id);
			const prefix = id.slice(0, Math.max(0, id.indexOf("/")));
			return {
				...listed,
				key: listed?.key ?? toKey(id),
				id,
				provider: labs.has(prefix) ? prefix : (listed?.lab ?? "unknown"),
				lab: listed?.lab ?? "unknown",
				efforts: levels.length ? levels : (listed?.efforts ?? []),
			};
		});
}

function fromOmp(text: string, find: (id: string) => Model | undefined): Model[] {
	const { models } = JSON.parse(text) as { models: OmpModel[] };
	return models
		// Batch endpoints answer hours later, so no agent can work with one.
		.filter(({ id }) => !id.endsWith(":batch"))
		.map(({ provider, id, thinking, input, contextWindow, cost }) => {
			const listed = find(id);
			return {
				key: listed?.key ?? toKey(id),
				provider,
				id,
				lab: listed?.lab ?? provider,
				family: listed?.family,
				// omp lists the levels above "off", and can turn thinking off for any model that allows it.
				efforts: [...(listed?.efforts.includes("none") ? ["none"] : []), ...(thinking ?? [])],
				price: cost && { ...cost, long: cost.longContext && { over: cost.longContext.inputThreshold, input: cost.longContext.input } },
				context: contextWindow,
				// omp only tells text from images, and the catalogue knows the rest.
				inputs: input && [...new Set([...input, ...(listed?.inputs ?? []).filter((kind) => kind !== "image")])],
				tools: listed?.tools,
			};
		});
}

export async function offered(options: Options, catalogue: Model[], { exec, stdin }: Reach): Promise<Offers> {
	const [join, byKey] = [joiner(catalogue), new Map(catalogue.toReversed().map((model) => [model.key, model]))];
	// The lab's own entry says most about a model, and the lab's own ID can be an alias that only the catalogue resolves.
	const aliases = new Map<string, Model>();
	for (const model of catalogue)
		if (isOwn(model)) {
			byKey.set(model.key, model);
			aliases.set(model.id, model);
		}
	const find = (id: string) => aliases.get(id) ?? byKey.get(join([id]) ?? "");
	const providers = new Set(catalogue.map((model) => model.provider));
	const fromCatalogue = (notes: string[]): Offers => ({
		// A reseller also lists altered versions under the name of the model they are made from.
		models: catalogue.filter((model) => (options.providers.length ? options.providers.includes(model.provider) && find(model.id)?.key === model.key : isOwn(model))),
		from: "catalogue",
		notes,
	});

	const { available } = options;
	if (available === "catalogue") return check(fromCatalogue([]), options, providers);
	if (available && available !== "omp") {
		const text =
			available === "-"
				? await stdin()
				: await readFile(available, "utf8").catch(() => {
						throw new UsageError(`--available takes omp, catalogue, - or a file, and "${available}" is none of these.\nExample: pick-model --task coding --available models.txt`);
					});
		// omp's own list works from a file too, such as one from another machine.
		const models = text.trimStart().startsWith("{") ? fromOmp(text, find) : fromLines(text, find, providers);
		if (!models.length) throw new UsageError("--available got no models. Give one ID per line.\nExample: printf 'gpt-6.2-sol\\n' | pick-model --task coding --available -");
		const unknown = models.filter((model) => !byKey.has(model.key)).map((model) => model.id);
		return check({ models, from: text.trimStart().startsWith("{") ? "omp" : "list", notes: unknown.length ? [`Not in the catalogue, so not ranked: ${unknown.join(", ")}`] : [] }, options, providers);
	}
	try {
		return check({ models: fromOmp(await exec("omp", ["models", "--json"]), find), from: "omp", notes: [] }, options, providers);
	} catch (error) {
		if (error instanceof UsageError) throw error;
		if ((error as { code?: string }).code !== "ENOENT") throw new NoData(`omp models --json failed: ${(error as Error).message.split("\n")[0]}`);
		if (available === "omp") throw new UsageError("omp isn't installed here. Give your models another way.\nExample: pick-model --task coding --available models.txt");
		return check(fromCatalogue(["These are the models that labs sell themselves: give the ones you can call with --available"]), options, providers);
	}
}

/** Keeps the providers and models asked for, and refuses a name that nothing matches. */
function check(offers: Offers, { providers, models }: Options, known: Set<string>): Offers {
	const here = new Set(offers.models.map((model) => model.provider));
	for (const provider of providers)
		if (!here.has(provider)) throw new UsageError(`No model here comes from provider "${provider}". Closest: ${closest(provider, here.size ? here : known).join(", ")}.\nExample: pick-model --task coding --provider ${closest(provider, here.size ? here : known, 1)}`);
	const kept = offers.models.filter((model) => !providers.length || providers.includes(model.provider));
	const matches = (model: Model, name: string) => `-${toKey(model.id)}-`.includes(`-${toKey(name)}-`) || model.key === toKey(name);
	for (const name of models)
		if (!kept.some((model) => matches(model, name))) {
			const near = closest(name, kept.map((model) => model.id));
			throw new UsageError(`No model here is called "${name}". Closest: ${near.join(", ")}.\nExample: pick-model --task coding --model ${near[0]}`);
		}
	return { ...offers, models: models.length ? kept.filter((model) => models.some((name) => matches(model, name))) : kept };
}
