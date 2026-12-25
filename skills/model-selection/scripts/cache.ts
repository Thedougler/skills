/** Every source's results, from the disk while they are fresh and from the network when they are not. */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Parsed, SOURCES } from "./sources.ts";

/** Raise it when `Parsed` changes, so that copies in the old form are fetched again. */
const VERSION = 1;
/** Each source answers in under a second (measured), and the largest is 7.5 MB: this leaves room for a slow line. */
const DEADLINE_MS = 60_000;

export interface Copy extends Parsed {
	/** When it was fetched, in milliseconds since 1970. */
	at: number;
}

export interface Loaded {
	source: string;
	/** `off`: it needs a key that isn't set. */
	state: "ok" | "old copy" | "failed" | "off";
	copy?: Copy;
	/** What went wrong, or what the source no longer gives. */
	problems: string[];
}

interface Reach {
	env: Record<string, string | undefined>;
	cache: string;
	fetch: (url: string, init?: RequestInit) => Promise<Response>;
	now: () => number;
}

export async function load(source: string, { env, cache, fetch, now }: Reach, refresh: boolean): Promise<Loaded> {
	const { hours, key, load } = SOURCES[source];
	const secret = key ? env[key] : "";
	if (key && !secret) return { source, state: "off", problems: [] };
	const file = join(cache, `${source}.v${VERSION}.json`);
	const kept = await readFile(file, "utf8").then(
		(text) => JSON.parse(text) as Copy,
		() => undefined,
	);
	if (kept && !refresh && now() - kept.at < hours * 3_600_000) return { source, state: "ok", copy: kept, problems: kept.problems };
	try {
		const parsed = await load(async (url, headers) => {
			const answer = await fetch(url, { headers, signal: AbortSignal.timeout(DEADLINE_MS) });
			if (!answer.ok) throw new Error(`${new URL(url).hostname} answered ${answer.status}`);
			return answer;
		}, secret ?? "");
		const copy = { ...parsed, at: now() };
		// Written whole and then renamed, so that another run never reads half a file.
		const draft = `${file}.${process.pid}.${crypto.randomUUID()}`;
		await mkdir(cache, { recursive: true });
		await writeFile(draft, JSON.stringify(copy));
		await rename(draft, file);
		return { source, state: "ok", copy, problems: parsed.problems };
	} catch (error) {
		const { message, cause } = error as Error;
		const why = cause instanceof Error ? `${message}: ${cause.message}` : message;
		return { source, state: kept ? "old copy" : "failed", copy: kept, problems: [why] };
	}
}
