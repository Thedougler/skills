#!/usr/bin/env node
// `label-issues`: labels the open Forgejo issues of the current repository. omp's model role `judge` picks the labels
// that need judgement, and dates alone decide `stale`.
import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { parseArgs, promisify } from "node:util";

const HELP = `Usage: label-issues [<number>...] [options]

Labels the open Forgejo issues in the repository of the current directory: all of them, or only the numbers you pass.
Umbrella issues and Renovate's Dependency Dashboard are skipped. Run it as often as you like: it only judges what is missing.

An issue without a level gets, from omp's model role "judge":
  p0 to p3            the effort it needs: p0 xhigh, p1 high, p2 medium, p3 low
  too-big             when it is more than one agent session can finish, and needs splitting
  docs-only           when only documentation or agent instructions change
An issue without a type gets bug or enhancement. One in needs-triage, or without a state, gets ready-for-agent,
needs-info or ready-for-human, or stays in needs-triage when it still needs investigation.

Every run also sets stale, without the judge: on an issue that was not opened, reopened or commented on in the last
14 days or 300 commits, whichever is shorter. It comes off after new activity. An issue in progress is never stale.

Options:
  --relabel            Judge the level and too-big again on issues that have a level, and replace them.
  --dry-run            Print the changes without making them.
  --timeout <seconds>  Stop after this long (default: 600). Finished issues keep their labels.
  -h, --help           Show this help.

Prints one line of JSON for each issue that changes, and nothing when none does.
Exits 0 when every issue is done, and 2 on an error.

Examples:
  label-issues                 {"number":7,"title":"...","add":["p2","enhancement"],"remove":[]}
  label-issues --dry-run
  label-issues 12 15 --relabel
  label-issues | jq .number
`;

const STATES = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "in-progress", "umbrella", "wontfix"];
// Renovate's own issue, which it keeps open and nobody works on.
const DASHBOARD = "Dependency Dashboard";
const STALE_DAYS = 14;
const STALE_COMMITS = 300;
// Issues worked on at once.
const WORKERS = 8;
// Characters sent for each issue. TypeSafe's Jev reads 32K tokens (`omp models --kind judge`), at about 3 characters each.
const BODY_BUDGET = 48_000;
const COMMENTS_BUDGET = 16_000;

const LEVEL = {
	type: "choice",
	instructions:
		"How much reasoning does the work in `issue` need from the agent that does it? Judge the difficulty of the decisions, not the urgency, the importance or the amount of work. Most complex issues are p1. Most well-specified issues are p2.",
	criteria: {
		p0: "Extra high effort: foundational work such as architecture, planning or a design that other work builds on, with many subtle judgement calls and trade-offs left open",
		p1: "High effort: complex work that needs judgement, because the approach or the cause is partly open, but that is not foundational",
		p2: "Medium effort: challenging work that is well specified and scoped, so the issue already settles what to do and where",
		p3: "Low effort: a mechanical, easy and unambiguous change, such as a rename, a version bump, a text fix or a setting",
	},
};
const TOO_BIG = {
	type: "noul",
	// The size of a ticket in the skill `to-tickets`. Without the first sentence, the judge finds nearly every issue too big.
	instructions:
		"A coding agent finishes a whole feature with its tests, across many files, in a single fresh context window. Does `issue` ask for clearly more than that, so that it has to be split into tickets that are each completed and verified on their own?",
	criteria: {
		true: "It is a program of work: several features or phases that would each fill a context window of their own",
		false: "It is one feature, fix, model, investigation or change, however difficult or detailed",
	},
};
// Above this, 23 of 27 umbrella issues count as too big, and 1 of 42 issues that a single pull request closed (2027-01-01).
const TOO_BIG_FROM = 0.6;
const DOCS_ONLY = {
	type: "noul",
	instructions: "Does the work in `issue` change only documentation or instructions for agents?",
	criteria: {
		true: "Every change is to documents, READMEs, skills or agent instruction files",
		false: "It changes code, configuration, tests, infrastructure or assets, or might have to",
	},
};
const TYPE = {
	type: "choice",
	instructions: "What kind of issue is `issue`?",
	criteria: {
		bug: "Something that exists is broken, wrong or fails",
		enhancement: "A new feature, an improvement, a cleanup, documentation or other new work",
	},
};
const STATE = {
	type: "choice",
	instructions: "What does `issue` need next? Its comments can answer a question that its text leaves open.",
	criteria: {
		"ready-for-agent": "An agent can finish it from this text alone: it says what should happen, where, and how to tell that it is done",
		"needs-info": "It waits on an answer that only the owner can give, about intent, product behavior, taste or priority",
		"ready-for-human": "It needs a person's hands or accounts, such as physical access, a purchase or a login",
		"needs-triage": "An agent has to investigate first: the cause, the place or the expected result is unclear",
	},
};

type Issue = { number: number; title: string; body: string; createdAt: string; labels: { name: string }[] };
type TimelineEvent = { type: string; created_at: string; body: string | null };
type Answer = { choice: string; noul: number };
type Judge = { ask(state: object, questions: object): Promise<Record<string, Answer>>; stop(): void };

const runAsync = promisify(execFile);
const fgj = async (...args: string[]) => (await runAsync("fgj", args, { maxBuffer: 64 * 1024 * 1024 })).stdout;
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function fail(text: string): never {
	console.error(`label-issues: ${text}`);
	process.exit(2);
}

/** omp's gateway, with the user's own credentials and fallbacks: omp://auth-broker-gateway.md, "stdio". */
function startJudge(): Judge {
	const omp = spawn("omp", ["auth-gateway", "stdio"], { stdio: ["pipe", "pipe", "inherit"] });
	const waiting = new Map<number, PromiseWithResolvers<Record<string, Answer>>>();
	let ended: Error | undefined;
	let id = 0;
	const end = (error: Error) => {
		ended ??= error;
		for (const { reject } of waiting.values()) reject(ended);
		waiting.clear();
	};
	omp.on("error", end);
	omp.stdin.on("error", end);
	omp.on("close", () => end(new Error("omp auth-gateway ended without an answer")));
	createInterface({ input: omp.stdout }).on("line", (line) => {
		const answer = JSON.parse(line);
		const request = waiting.get(answer.id);
		waiting.delete(answer.id);
		if (answer.status === 200) request?.resolve(answer.body.answers);
		else request?.reject(new Error(`the judge failed: ${line}`));
	});
	return {
		ask(state, questions) {
			if (ended) return Promise.reject(ended);
			const request = Promise.withResolvers<Record<string, Answer>>();
			waiting.set(++id, request);
			omp.stdin.write(`${JSON.stringify({ id, path: "/v1/systemone", body: { model: "@judge", state, questions } })}\n`);
			return request.promise;
		},
		stop: () => void omp.kill(), // it can stay up after its input ends
	};
}

/** An issue without activity since this time is stale. */
async function staleBefore(repo: string): Promise<number> {
	const days = Date.now() - STALE_DAYS * 24 * 60 * 60 * 1000;
	const query = `limit=1&page=${STALE_COMMITS}&stat=false&verification=false&files=false`;
	const commits = JSON.parse(await fgj("api", `repos/${repo}/commits?${query}`)) as { commit: { committer: { date: string } } }[];
	return commits.length ? Math.max(days, Date.parse(commits[0].commit.committer.date)) : days;
}

async function timeline(repo: string, number: number): Promise<TimelineEvent[]> {
	const pages = JSON.parse(await fgj("api", "--paginate", "--slurp", `repos/${repo}/issues/${number}/timeline`));
	return (pages as (TimelineEvent[] | null)[]).flatMap((page) => page ?? []);
}

function questionsFor(names: Set<string>, relabel: boolean): Record<string, object> {
	const judged = Object.keys(LEVEL.criteria).some((level) => names.has(level));
	const state = STATES.find((name) => names.has(name));
	return {
		...((!judged || relabel) && { level: LEVEL, tooBig: TOO_BIG }),
		...(!judged && !names.has("docs-only") && { docsOnly: DOCS_ONLY }),
		...(!Object.keys(TYPE.criteria).some((type) => names.has(type)) && { type: TYPE }),
		...((!state || state === "needs-triage") && { state: STATE }),
	};
}

async function label(repo: string, issue: Issue, cutoff: number, judge: Judge, relabel: boolean, dryRun: boolean) {
	const names = new Set(issue.labels.map(({ name }) => name));
	const events = await timeline(repo, issue.number);
	const comments = events.filter(({ type }) => type === "comment");
	const active = Math.max(
		Date.parse(issue.createdAt),
		...events.filter(({ type }) => type === "comment" || type === "reopen").map(({ created_at }) => Date.parse(created_at)),
	);

	const wanted = new Set(names);
	const set = (name: string, on: boolean) => (on ? wanted.add(name) : wanted.delete(name));
	const choose = (among: string[], name: string) => {
		for (const other of among) set(other, other === name);
	};

	const questions = questionsFor(names, relabel);
	if (Object.keys(questions).length > 0) {
		const text = {
			title: issue.title,
			text: issue.body.slice(0, BODY_BUDGET),
			comments: comments.map(({ body }) => body ?? "").join("\n\n---\n\n").slice(-COMMENTS_BUDGET),
		};
		const answers = await judge.ask({ issue: text }, questions);
		if (answers.level) choose(Object.keys(LEVEL.criteria), answers.level.choice);
		if (answers.tooBig) set("too-big", answers.tooBig.noul > TOO_BIG_FROM);
		if (answers.docsOnly) set("docs-only", answers.docsOnly.noul > 0.5);
		if (answers.type) set(answers.type.choice, true);
		if (answers.state) choose(STATES, answers.state.choice);
	}
	set("stale", active < cutoff && !names.has("in-progress"));

	const add = [...wanted].filter((name) => !names.has(name));
	const remove = [...names].filter((name) => !wanted.has(name));
	if (add.length + remove.length === 0) return;
	if (!dryRun) {
		const flags = [...add.flatMap((name) => ["--add-label", name]), ...remove.flatMap((name) => ["--remove-label", name])];
		await fgj("issue", "edit", String(issue.number), "-R", repo, ...flags);
	}
	console.log(JSON.stringify({ number: issue.number, title: issue.title, add, remove }));
}

function options() {
	try {
		const { values, positionals } = parseArgs({
			allowPositionals: true,
			options: {
				relabel: { type: "boolean", default: false },
				"dry-run": { type: "boolean", default: false },
				timeout: { type: "string", default: "600" },
				help: { type: "boolean", short: "h", default: false },
			},
		});
		const wrong = positionals.find((text) => !/^#?\d+$/.test(text));
		if (wrong) throw new Error(`${wrong} is not an issue number, such as: label-issues 12`);
		if (!(Number(values.timeout) > 0)) throw new Error("--timeout takes a number of seconds, such as: label-issues --timeout 120");
		return { ...values, numbers: new Set(positionals.map((text) => Number(text.replace("#", "")))) };
	} catch (error) {
		return fail(`${message(error)}\nSee label-issues --help.`);
	}
}

async function main() {
	const { numbers, relabel, "dry-run": dryRun, timeout, help } = options();
	if (help) return void process.stdout.write(HELP);

	const repo = JSON.parse(await fgj("repo", "view", "--json", "nameWithOwner")).nameWithOwner as string;
	const open = JSON.parse(await fgj("issue", "list", "-L", "0", "--json", "number,title,body,createdAt,labels")) as Issue[];
	const unknown = [...numbers].filter((number) => !open.some((issue) => issue.number === number));
	if (unknown.length > 0) fail(`no open issue in ${repo} has the number ${unknown.join(", ")}`);
	const issues = open.filter(({ number, title, labels }) =>
		(numbers.size === 0 || numbers.has(number)) && title !== DASHBOARD && !labels.some(({ name }) => name === "umbrella"));
	if (issues.length === 0) return;

	const cutoff = await staleBefore(repo);
	const judge = startJudge();
	const running = new Set<number>();
	const timer = setTimeout(() => {
		judge.stop();
		fail(`stopped after ${timeout} seconds, while it waited for Forgejo or the judge on ${[...running].map((n) => `#${n}`).join(", ")}. Run it again to go on.`);
	}, Number(timeout) * 1000);
	const queue = issues.values();
	await Promise.all(Array.from({ length: WORKERS }, async () => {
		for (const issue of queue) {
			running.add(issue.number);
			try {
				await label(repo, issue, cutoff, judge, relabel, dryRun);
			} catch (error) {
				console.error(`label-issues: #${issue.number}: ${message(error)}`);
				process.exitCode = 2;
			}
			running.delete(issue.number);
		}
	}));
	clearTimeout(timer);
	judge.stop();
}

await main().catch((error) => fail(message(error)));
