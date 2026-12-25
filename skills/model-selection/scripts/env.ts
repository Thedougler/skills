/** The keys that a repo keeps in its `.env` files. */
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { parseEnv } from "node:util";

/**
 * The named variables from `.env.local` and `.env`, the nearest file first: the current folder, the root of its checkout,
 * then the main checkout, because a linked worktree doesn't get files that Git ignores. Other variables stay unread.
 */
export async function repoEnv(names: string[], folder: string, exec: (command: string, args: string[]) => Promise<string>): Promise<Record<string, string>> {
	// Without Git, or outside a repo, only the current folder counts.
	const [root, common] = (await exec("git", ["-C", folder, "rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"]).catch(() => "")).split("\n");
	const folders = new Set([folder, root, common && dirname(common)].filter(Boolean));
	const files = await Promise.all([...folders].flatMap((path) => [".env.local", ".env"].map((name) => readFile(join(path, name), "utf8").catch(() => ""))));
	const parsed = files.map((text) => parseEnv(text));
	const found: Record<string, string> = {};
	for (const name of names) {
		const value = parsed.find((file) => file[name])?.[name];
		if (value) found[name] = value;
	}
	return found;
}
