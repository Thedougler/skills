#!/usr/bin/env node
// `next-issue`: the open Forgejo issue to do next in the current repository, chosen by omp's model role `judge`.
import { execFile, execFileSync, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { parseArgs, promisify } from "node:util";

// The most ms for one command, each of which asks a server. The whole of next-issue takes about 6 s (2027-01-01).
const LIMIT = 60_000;

const HELP = `Usage: next-issue [--focus <text>]

Picks the open Forgejo issue to do next in the repository of the current directory.
It takes the issues labelled ready-for-agent that no open issue blocks, and omp's model role "judge" chooses among them.
Of each issue, the judge reads the title and the line "Benefits: <one sentence>", or the start of the text without one.

An issue whose pull request is merged counts as done, also while it is still open.

Options:
  --focus <text>  What to work on now, in your own words. The judge prefers the issues that serve it,
                  and chooses among all of them when none does.
  -h, --help      Show this help.

Prints one line of JSON: the issue, or false when there is none (the judge isn't called).
Exits 0 with an issue, 1 with false, and 2 on an error, such as a server that gives no answer in ${LIMIT / 1000} s.

Examples:
  next-issue            {"number":7,"title":"...","url":"https://...","confidence":0.8}
  next-issue --focus "graphics"
  next-issue | jq .number
  /loop --while next-issue /skill:choosing-next-issue     in omp: one issue after another, until none is left
`;

// The state of an issue that an agent can finish without asking: docs/agents/software-factory.md, "File an issue".
const READY = "ready-for-agent";
// A failing check on the default branch, which every pull request waits for.
const BLOCKS = "blocks-merging";
// Groups other issues, and closes with the last of them.
const GROUP = "umbrella";
// Where a project states what it is and what it is for.
const CONTEXT = /^(docs\/)?(README|AGENTS|PRODUCT|FOUNDATION|GOALS?|VISION|ROADMAP)\.md$/i;

// Characters sent to the judge. TypeSafe's Jev reads 32K tokens (`omp models --kind judge`), at about 3 characters each.
const BUDGET = 72_000;
const CONTEXT_BUDGET = 16_000;
// The start of an issue without a benefits line: about its first paragraph, so that it gets no more weight than the others.
const START = 500;

type Issue = { number: number; title: string; body: string; url: string; labels: { name: string }[] };
type Dependency = { number: number; state: string; repository: { full_name: string } };
type PullRequest = { body: string | null; merged_at: string | null };
type TimelineEvent = { type: string; created_at: string };

// The words that close an issue: https://forgejo.org/docs/latest/user/linked-references/
const CLOSES = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+#(\d+)/gi;

// The line that the issue forms of repo-template ask for: what the change brings to the people who use the product.
const BENEFITS = /^Benefits:[ \t]*(\S.*)$/m;

const has = (issue: Issue, label: string) => issue.labels.some(({ name }) => name === label);

const run = (command: string, args: string[]) =>
	execFileSync(command, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: LIMIT });
const execute = promisify(execFile);
const runAsync = (command: string, args: string[]) => execute(command, args, { maxBuffer: 64 * 1024 * 1024, timeout: LIMIT });

/** What the judge reads of an issue beside its title. */
function summary({ body }: Issue): { benefits: string } | { text: string } {
	const benefits = BENEFITS.exec(body)?.[1]?.trim();
	return benefits ? { benefits } : { text: body.length > START ? `${body.slice(0, START)}…` : body };
}

/** Cuts the longest texts to one common length, so that together they fit the budget. */
function shorten(texts: string[], budget: number): string[] {
	let left = budget;
	let limit = Infinity;
	const lengths = texts.map((text) => text.length).sort((a, b) => a - b);
	for (const [index, length] of lengths.entries()) {
		const share = Math.floor(left / (lengths.length - index));
		if (length > share) {
			limit = Math.max(share, 0);
			break;
		}
		left -= length;
	}
	return texts.map((text) => (text.length > limit ? `${text.slice(0, limit)}…` : text));
}

function repositoryContext(): Record<string, string> {
	const files = run("git", ["ls-files", "--full-name", ":/"]).split("\n").filter((path) => CONTEXT.test(path));
	const root = run("git", ["rev-parse", "--show-toplevel"]).trim();
	const texts = [...files.map((path) => readFileSync(`${root}/${path}`, "utf8")), run("git", ["log", "-20", "--format=%s"])];
	const names = [...files, "recent commits"];
	return Object.fromEntries(shorten(texts, CONTEXT_BUDGET).map((text, index) => [names[index], text]));
}

async function pages<T>(path: string): Promise<T[]> {
	const { stdout } = await runAsync("fgj", ["api", "--paginate", "--slurp", path]);
	return (JSON.parse(stdout) as (T[] | null)[]).flatMap((page) => page ?? []);
}

async function openBlockers(repo: string, issue: Issue): Promise<Dependency[]> {
	const dependencies = await pages<Dependency>(`repos/${repo}/issues/${issue.number}/dependencies`);
	return dependencies.filter((blocker) => blocker.state === "open");
}

/** The open issues that a merged pull request closes. They stay open until the change is live, unless someone reopens them. */
async function mergedIssues(repo: string, open: Issue[]): Promise<Set<number>> {
	const { stdout } = await runAsync("fgj", ["api", `repos/${repo}/pulls?state=closed&sort=recentupdate&limit=50`]);
	const mergedAt = new Map<number, number>();
	for (const { body, merged_at } of JSON.parse(stdout) as PullRequest[]) {
		if (!merged_at) continue;
		for (const [, number] of (body ?? "").matchAll(CLOSES)) {
			mergedAt.set(Number(number), Math.max(mergedAt.get(Number(number)) ?? 0, Date.parse(merged_at)));
		}
	}
	const merged = open.filter(({ number }) => mergedAt.has(number));
	const reopened = await Promise.all(merged.map(async ({ number }) => {
		const events = await pages<TimelineEvent>(`repos/${repo}/issues/${number}/timeline`);
		return events.some(({ type, created_at }) => type === "reopen" && Date.parse(created_at) > (mergedAt.get(number) ?? 0));
	}));
	return new Set(merged.filter((_, index) => !reopened[index]).map(({ number }) => number));
}

/** How many open issues wait for this one, directly or through others. A group counts only as a way to others. */
function waitingFor(issue: Issue, dependents: Map<number, Issue[]>): number {
	const found = new Set([issue]);
	for (const next of found) {
		for (const dependent of dependents.get(next.number) ?? []) found.add(dependent);
	}
	found.delete(issue);
	return [...found].filter((waiting) => !has(waiting, GROUP)).length;
}

/** One request to omp's gateway, with the user's own credentials and fallbacks: omp://auth-broker-gateway.md, "stdio". */
async function askOmp(path: string, body: object) {
	const omp = spawn("omp", ["auth-gateway", "stdio"], { stdio: ["pipe", "pipe", "inherit"], timeout: LIMIT });
	const { promise: failed, reject } = Promise.withResolvers<never>();
	omp.on("error", reject);
	omp.stdin.on("error", reject);
	const answered = (async () => {
		omp.stdin.write(`${JSON.stringify({ id: 1, path, body })}\n`);
		for await (const line of createInterface({ input: omp.stdout })) {
			const answer = JSON.parse(line);
			if (answer.id !== 1) continue;
			if (answer.status !== 200) throw new Error(`the judge failed: ${line}`);
			return answer.body;
		}
		throw new Error(`omp auth-gateway ended without an answer, or gave none in ${LIMIT / 1000} s`);
	})();
	try {
		return await Promise.race([answered, failed]);
	} finally {
		omp.kill(); // it can stay up after its input ends
	}
}

async function judge(repo: string, issues: Issue[], dependents: Map<number, Issue[]>, focus: string): Promise<{ choice: string; confidence: number }> {
	const focusInstructions = focus
		&& ` The user wants to focus on this now: ${JSON.stringify(focus)}. Choose among the issues that serve this focus, even when others matter more. Only when no issue serves it, choose among all of them.`;
	const facts = issues.map((issue) => ({
		"every pull request waits for it": has(issue, BLOCKS),
		"open issues that wait for it": waitingFor(issue, dependents),
	}));
	const taken = JSON.stringify(facts).length + issues.reduce((sum, { title }) => sum + title.length, 0);
	const summaries = issues.map(summary);
	const texts = shorten(summaries.map((one) => Object.values(one)[0]), BUDGET - CONTEXT_BUDGET - taken);
	const body = {
		model: "@judge",
		state: {
			repository: { name: repo, ...repositoryContext() },
			issues: Object.fromEntries(issues.map(({ number }, index) => [`#${number}`, { ...facts[index], [Object.keys(summaries[index])[0]]: texts[index] }])),
		},
		questions: {
			next: {
				type: "choice",
				instructions:
					"`repository` describes a project and its goals. Which one of `issues` should be completed next, because it brings the project closest to its goals or removes the most harm now? `benefits` says what an issue brings to the people who use the product, and an issue without it has the start of its `text` instead. Weigh how many open issues wait for it. One that every pull request waits for comes first." + focusInstructions,
				criteria: Object.fromEntries(issues.map(({ number, title }) => [`#${number}`, title])),
			},
		},
	};
	return (await askOmp("/v1/systemone", body)).answers.next;
}

async function nextIssue(focus: string) {
	const repo = JSON.parse(run("fgj", ["repo", "view", "--json", "nameWithOwner"])).nameWithOwner as string;
	const listed = JSON.parse(run("fgj", ["issue", "list", "-L", "0", "--json", "number,title,body,url,labels"])) as Issue[];
	if (!listed.some((issue) => has(issue, READY))) return false;

	const merged = await mergedIssues(repo, listed);
	const open = listed.filter(({ number }) => !merged.has(number));
	const blockers = (await Promise.all(open.map((issue) => openBlockers(repo, issue)))).map((found) =>
		found.filter(({ number, repository }) => repository.full_name !== repo || !merged.has(number)));
	const issues = open.filter((issue, index) => has(issue, READY) && blockers[index].length === 0);
	if (issues.length === 0) return false;

	const dependents = new Map<number, Issue[]>();
	for (const [index, issue] of open.entries()) {
		for (const { number, repository } of blockers[index]) {
			if (repository.full_name === repo) dependents.set(number, [...(dependents.get(number) ?? []), issue]);
		}
	}
	const { choice, confidence } = await judge(repo, issues, dependents, focus);
	const picked = issues.find((issue) => `#${issue.number}` === choice);
	if (!picked) throw new Error(`the judge chose ${choice}, which is not a candidate`);
	return { number: picked.number, title: picked.title, url: picked.url, confidence };
}

function options() {
	try {
		return parseArgs({
			options: { focus: { type: "string", default: "" }, help: { type: "boolean", short: "h", default: false } },
		}).values;
	} catch (error) {
		console.error(`next-issue: ${error instanceof Error ? error.message : error}\n\n${HELP}`);
		process.exit(2);
	}
}

const { focus, help } = options();
if (help) {
	process.stdout.write(HELP);
} else {
	try {
		const issue = await nextIssue(focus.trim());
		console.log(JSON.stringify(issue));
		process.exitCode = issue ? 0 : 1;
	} catch (error) {
		console.error(`next-issue: ${error instanceof Error ? error.message : error}`);
		process.exitCode = 2;
	}
}
