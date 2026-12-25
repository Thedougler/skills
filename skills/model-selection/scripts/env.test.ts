// Run: node --test env.test.ts
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { repoEnv } from "./env.ts";

test("a key comes from the nearest .env file of the repo, and nothing else in it does", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "pick-model-env-"));
	t.after(() => rmSync(root, { recursive: true }));
	const [main, worktree] = [join(root, "main"), join(root, "worktree")];
	const folder = join(worktree, "src");
	for (const path of [main, folder]) mkdirSync(path, { recursive: true });
	const git = async () => `${worktree}\n${join(main, ".git")}\n`;
	const read = (exec = git) => repoEnv(["KEY"], folder, exec);

	assert.deepEqual(await read(), {}, "no file");
	writeFileSync(join(main, ".env"), 'export KEY="from main" # note\nOTHER=private\n');
	assert.deepEqual(await read(), { KEY: "from main" }, "a linked worktree falls back to the main checkout");
	writeFileSync(join(worktree, ".env"), "KEY=from-worktree\n");
	assert.deepEqual(await read(), { KEY: "from-worktree" });
	writeFileSync(join(worktree, ".env.local"), "KEY=from-local\n");
	assert.deepEqual(await read(), { KEY: "from-local" });
	const noGit = async () => Promise.reject(new Error("not a git repository"));
	assert.deepEqual(await read(noGit), {}, "outside a repo only the current folder counts");
});
