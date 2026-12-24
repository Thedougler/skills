/** Recognize the template CI filter without inferring that a different workflow configuration skips CI. */
import { type Api, optional } from "./github.ts";

interface ChangedFile {
	filename: string;
	status: string;
	previous_filename?: string;
}

// https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#git-diff-comparisons
// The API can return more paths than Actions checks. Check the entire change, not just the first 300.
const TEXT = /^(?:[^/]+\.md|(?:.*\/)?(?:README|AGENTS|CLAUDE)\.md|(?:docs|\.agents|\.claude|\.omp|\.impeccable|\.vscode)\/.+|LICENSE)$/;
const FILTER = [
	"*.md", "**/README.md", "**/AGENTS.md", "**/CLAUDE.md", "docs/**", ".agents/**", ".claude/**", ".omp/**",
	".impeccable/**", ".vscode/**", "LICENSE",
].map((path) => `      - ${path.startsWith("*") ? JSON.stringify(path) : path}\n`).join("");
const PUSH = `  push:\n    branches: [main]\n    paths-ignore: &text\n${FILTER}`;
const PULL = "  pull_request:\n    paths-ignore: *text\n";
const WORKFLOW = ".github/workflows/ci.yml";

export async function skipsCi(
	api: Api,
	sha: string,
	target: { pr: number; count: number } | { branch: string },
): Promise<boolean> {
	const lookup = await optional(
		api.get<{ content?: string }>(`contents/${WORKFLOW}?ref=${sha}`, Number.POSITIVE_INFINITY),
	);
	const workflow = Buffer.from(lookup?.content ?? "", "base64").toString();
	const on = /^on:\r?\n((?:[ \t].*(?:\r?\n|$))*)/m.exec(workflow)?.[1]?.replaceAll("\r\n", "\n");
	if (!on) return false;
	const events = on.replace(/^[ \t]*#.*\n/gm, "").split(/(?=^  \w+:)/m);
	if (!events.includes(PUSH) || ("pr" in target ? !events.includes(PULL) : target.branch !== "main")) return false;
	// https://docs.github.com/en/rest/pulls/pulls#list-pull-requests-files and /rest/commits/commits#get-a-commit
	// Both endpoints cap the complete changed-file list at 3,000 entries.
	if ("pr" in target && !(target.count > 0 && target.count < 3000)) return false;
	const path = "pr" in target ? `pulls/${target.pr}/files?per_page=100` : `commits/${sha}?per_page=100`;
	const files = await optional(api.list<ChangedFile>(path, "pr" in target ? undefined : "files", "pr" in target ? 0 : Number.POSITIVE_INFINITY));
	return !!files?.length && files.length < 3000 && (!("pr" in target) || files.length === target.count) && files.every(
		(file) => TEXT.test(file.filename) && (file.previous_filename ? TEXT.test(file.previous_filename) : file.status !== "renamed"),
	);
}
