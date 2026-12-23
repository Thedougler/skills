/** What the watch tells its reader, and what it remembers having told. */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { World } from "./github.ts";
import type { Stage } from "./options.ts";

/** The change on the default branch, once merged. */
export interface Merge {
	sha: string;
	at: string;
	branch: string;
}

/** Where the watch stands: what a call that continues this one needs. */
export interface Place {
	stage: Stage;
	/** When this stage, or this head, began: the start of every "nothing happened for". */
	since: number;
	head: string;
	merge: Merge | null;
}

interface Memory extends Place {
	at: number;
	told: Record<string, string>;
}

/** How long a call that was cut short can be continued. */
const REMEMBERED = 60 * 60_000;

export const short = (sha: string) => sha.slice(0, 10);

const NAMED = 5;
/** The first few of these, and how many more there are. */
export function named(names: readonly string[], separator = ", ") {
	const more = names.length - NAMED;
	return names.slice(0, NAMED).join(separator) + (more > 0 ? `${separator}${more} more` : "");
}

export class Report {
	readonly #world: World;
	readonly #file: string;
	readonly #place: Place;
	/** Asked once: only failures are told beside the answer, and nothing is remembered. */
	readonly #once: boolean;
	/** What was told, by key; the value sums a failure up for a later call. */
	#told: Record<string, string> = {};
	readonly folder: string;

	constructor(world: World, folder: string, name: string, place: Place, once: boolean) {
		this.#world = world;
		this.folder = folder;
		this.#file = join(folder, `${name.replace(/[^\w.-]/g, "_")}.state.json`);
		this.#place = place;
		this.#once = once;
	}

	print(event: string, fields: object) {
		this.#world.print(JSON.stringify({ event, ...fields }));
	}

	told(key: string) {
		return key in this.#told;
	}

	/** Tell something once, in this call and in one that continues it; several keys are told in one line. */
	async tell(keys: string | string[], event: string, fields: object, summary = "") {
		const fresh = [keys].flat().filter((key) => !this.told(key));
		if (fresh.length === 0) return;
		if (!this.#once || event === "job_failed") this.print(event, fields);
		for (const key of fresh) this.#told[key] = summary;
		await this.remember();
	}

	/** Save a file for the reader; null when the folder can't be written. */
	async save(name: string, text: string): Promise<string | null> {
		const file = join(this.folder, name);
		try {
			await mkdir(this.folder, { recursive: true });
			await writeFile(file, text);
			return file;
		} catch (error) {
			this.#world.note(`ci-events: ${name} is not saved: ${error instanceof Error ? error.message : error}`);
			return null;
		}
	}

	async remember() {
		if (this.#once) return;
		const memory: Memory = { ...this.#place, at: this.#world.now(), told: this.#told };
		try {
			await mkdir(this.folder, { recursive: true });
			await writeFile(this.#file, JSON.stringify(memory));
		} catch {
			// Without a writable folder, a call that continues this one repeats what was told.
		}
	}

	/** Continue where a call that was cut short stopped, when its stage is still one of `stages`. */
	async recall(stages: readonly Stage[]) {
		if (this.#once) return;
		let memory: Memory;
		try {
			memory = JSON.parse(await readFile(this.#file, "utf8"));
		} catch {
			return;
		}
		const { at, told, ...place } = memory;
		if (this.#world.now() - at > REMEMBERED || !stages.includes(place.stage)) return;
		Object.assign(this.#place, place);
		this.#told = told;
		const reported = Object.values(told).filter(Boolean);
		if (reported.length > 0) this.print("resumed", { stage: place.stage, reported });
	}

	async forget() {
		await rm(this.#file, { force: true }).catch(() => {});
	}
}
