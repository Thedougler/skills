// Run: node --test forge.test.ts
// The real `forge` runs the real `fgj` of this project (.config/mise/conf.d/template.toml) against a small Forgejo, which
// answers as Forgejo 15 does. So an update of `fgj` that takes a step away fails here. Needs `fgj`, `git` and `jq` on PATH.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { once } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, type TestContext, test } from "node:test";

type Json = Record<string, any>;
type Issue = { title: string; body: string; labels: string[]; needs: number[]; state?: string; repo?: string };

const FORGE = join(import.meta.dirname, "forge.ts");
const TOKEN = "secret-token-12345678";
const AT = "2027-01-01T12:00:00Z";
const REPO_LABELS = ["bug", "umbrella"];
const ORG_LABELS = ["p1", "ready-for-agent", "ready-for-human"];
const FORM = {
	name: "Bug report",
	file_name: ".github/ISSUE_TEMPLATE/1-bug-report.yml",
	labels: ["bug"],
	body: [
		{ type: "markdown", attributes: { value: "Report one bug." }, validations: null },
		{ type: "textarea", attributes: { label: "What happened", description: "What you saw." }, validations: { required: true } },
		{ type: "textarea", attributes: { label: "Summary", value: "Benefits: " }, validations: { required: true } },
		{ type: "input", attributes: { label: "Version" }, validations: {} },
	],
};
const RUN = {
	id: 4089, index_in_repo: 437, title: "fix: sort", workflow_id: "ci.yml", event: "push", trigger_event: "push", status: "failure",
	need_approval: false, commit_sha: "d4753dbddcb86d411397dc13fb3ceaab124bffa0", prettyref: "main",
	created: AT, started: AT, stopped: AT, updated: AT, duration: 1,
};

/** A checkout whose `origin` is a Forgejo with these issues, and `forge` in it. */
async function checkout(t: TestContext, { issues = {}, owner = "org", origin, forms = [FORM] }: { issues?: Record<number, Partial<Issue>>; owner?: "org" | "user"; origin?: string; forms?: Json[] | null } = {}) {
	const folder = mkdtempSync(join(tmpdir(), "forge-"));
	const held = new Map(Object.entries(issues).map(([n, issue]): [number, Issue] =>
		[Number(n), { title: `Issue ${n}`, body: "", labels: [], needs: [], ...issue }]));
	const comments: Json[] = [];
	/** What changed the server, and the answer that a test wants instead. */
	const changes: string[] = [];
	const seen: string[] = [];
	const broken = new Set<string>();
	/** Issue 65 as an automated run finds it when it gets `ready-for-agent`. */
	let taken: Issue | undefined;
	let host = "";

	const labels = (owner === "org" ? [...REPO_LABELS, ...ORG_LABELS] : REPO_LABELS).map((name, i) => ({ id: i + 1, name, color: "ededed", description: "" }));
	const shown = (n: number) => {
		const { needs, labels: names, repo = "r", ...issue } = held.get(n) as Issue;
		return {
			id: n, number: n, state: "open", ...issue, labels: labels.filter(({ name }) => names.includes(name)), html_url: `http://${host}/o/${repo}/issues/${n}`,
			user: { login: "agents" }, created_at: AT, updated_at: AT, repository: { owner: "o", name: repo, full_name: `o/${repo}` },
		};
	};
	const label = (n: number, ids: number[]) => {
		const issue = held.get(n) as Issue;
		issue.labels = labels.filter(({ id }) => ids.includes(id)).map(({ name }) => name);
		if (issue.labels.includes("ready-for-agent")) taken ??= structuredClone(issue);
	};
	const answer = (method: string, path: string, query: URLSearchParams, sent: string): [number, unknown?] => {
		const json = (): Json => JSON.parse(sent);
		if (path === "/loki/api/v1/query_range") {
			const lines = ["[ci/checks] ⭐ Run Main make", "[ci/checks]   | the sorter jammed", "[ci/checks]   ❌  Failure - Main make", "[ci/checks] 🏁  Job failed"];
			return [200, { data: { result: [{ stream: { k8s_pod_name: "runner-1" }, values: lines.map((line, i) => [String(1e18 + i), line]) }] } }];
		}
		const page = (all: unknown[]) => {
			const size = Number(query.get("limit") ?? 30);
			return all.slice((Number(query.get("page") ?? 1) - 1) * size).slice(0, size);
		};
		const at = path.replace("/api/v1/", "").replace(/^repos\/o\/[rx]\/?/, "");
		if (at === "version") return [200, { version: "15.0.0+gitea-1.22.0" }];
		if (at === "user") return [200, { id: 1, login: "agents" }];
		if (at === "users/agents/tokens")
			return [200, page([{ name: "old", scopes: ["all"], token_last_eight: "00000000" }, { name: "now", scopes: ["write:issue", "read:package"], token_last_eight: TOKEN.slice(-8) }])];
		if (at === "") return [200, { name: "r", full_name: "o/r", owner: { login: "o" }, html_url: `http://${host}/o/r` }];
		if (at === "labels") return [200, page(labels.slice(0, REPO_LABELS.length))];
		if (at === "orgs/o/labels" && owner === "org") return [200, page(labels.slice(REPO_LABELS.length))];
		if (at === "issue_templates") return [200, forms];
		const run = { ...RUN, html_url: `http://${host}/o/r/actions/runs/437` };
		if (at === "actions/runs") return [200, { workflow_runs: Number(query.get("run_number")) === RUN.index_in_repo ? page([run]) : [] }];
		if (at === `actions/runs/${RUN.id}`) return [200, run];
		if (at === "actions/tasks") return [200, { workflow_runs: page([{ id: 326, name: "checks", run_number: 437, status: "failure", created_at: AT, run_started_at: AT, updated_at: AT }]) }];
		if (at === `commits/${RUN.commit_sha}/statuses`) return [200, []];
		if (at === "issues" && method === "POST") {
			const n = Math.max(0, ...held.keys()) + 1;
			held.set(n, { title: json().title, body: json().body, labels: [], needs: [] });
			label(n, json().labels ?? []);
			return [201, shown(n)];
		}
		const upload = /^issues\/(comments\/)?\d+\/assets$/.exec(at);
		if (upload) {
			const [, name] = /name="attachment"; filename="([^"]+)"\r\n(?:.+\r\n)*\r\npixels\r\n/.exec(sent) ?? [];
			if (name?.endsWith(".html")) return [422, { message: "This file extension or type is not allowed to be uploaded." }];
			return name ? [201, { name, browser_download_url: `http://${host}/attachments/${upload[1] ? "comment-" : ""}${name}` }] : [400];
		}
		const comment = comments[Number(/^issues\/comments\/(\d+)$/.exec(at)?.[1]) - 1];
		if (comment) return [200, Object.assign(comment, method === "PATCH" && { body: json().body })];
		const [, number, what] = /^issues\/(\d+)\/?(\w*)$/.exec(at) ?? [];
		const n = Number(number);
		const issue = held.get(n);
		if (!issue) return [404, { message: "The target couldn't be found." }];
		if (what === "labels") {
			if (method === "POST") label(n, [...shown(n).labels.map(({ id }) => id), ...json().labels]);
			if (method === "PUT") label(n, json().labels);
			return [200, shown(n).labels];
		}
		if (what === "comments" && method === "POST") {
			const id = comments.length + 1;
			comments.push({ id, body: json().body, html_url: `http://${host}/o/r/issues/${n}#issuecomment-${id}`, user: { login: "agents" } });
			return [201, comments.at(-1)];
		}
		if (what === "comments") return [200, []];
		if (what === "blocks") return [200, page([...held.keys()].filter((other) => held.get(other)?.needs.includes(n)).map(shown))];
		if (what === "dependencies") {
			if (method === "GET") return [200, page(issue.needs.map(shown))];
			const { owner: o, repo, index } = json();
			const there = issue.needs.includes(index);
			if (o !== "o" || repo !== (held.get(index)?.repo ?? "r") || !held.has(index) || there === (method === "POST")) return [500, { message: "" }];
			issue.needs = method === "POST" ? [...issue.needs, index] : issue.needs.filter((one) => one !== index);
			return [201, shown(index)];
		}
		if (method === "PATCH") Object.assign(issue, { title: json().title || issue.title, body: json().body ?? issue.body });
		return [200, shown(n)];
	};
	const server = createServer(async (request, response) => {
		const url = new URL(request.url as string, "http://localhost");
		let sent = "";
		for await (const chunk of request.setEncoding("latin1")) sent += chunk;
		sent = Buffer.from(sent, "latin1").toString();
		const what = `${request.method} ${url.pathname.replace(/^\/api\/v1\/(repos\/o\/[rx]\/)?/, "")}`;
		seen.push(what + url.search);
		if (request.method !== "GET") changes.push(what);
		const [status, body] = broken.has(what) ? [500, { message: "" }] : answer(request.method as string, url.pathname, url.searchParams, sent);
		response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body === undefined ? { message: "not found" } : body));
	});
	await once(server.listen(0, "127.0.0.1"), "listening");
	t.after(() => {
		server.close();
		server.closeAllConnections();
		rmSync(folder, { recursive: true });
	});
	host = `127.0.0.1:${(server.address() as AddressInfo).port}`;

	mkdirSync(join(folder, "config/fgj"), { recursive: true });
	writeFileSync(join(folder, "config/fgj/config.yaml"), `hosts:\n  ${host}:\n    hostname: ${host}\n    api_protocol: http\n    token: ${TOKEN}\n`);
	execFileSync("git", ["init", "-q", folder]);
	execFileSync("git", ["-C", folder, "remote", "add", "origin", origin ?? `http://${host}/o/r.git`]);
	writeFileSync(join(folder, "shot.png"), "pixels");
	// `gh` that only says how it was called, and `forge` as an agent calls it. An installed `ci-events` is left out, so that
	// the one beside this skill runs.
	mkdirSync(join(folder, "bin"));
	writeFileSync(join(folder, "bin/gh"), `#!/bin/sh\nprintf '[%s]' gh "$@"\nexit 7\n`);
	writeFileSync(join(folder, "bin/forge"), `#!/bin/sh\nexec '${process.execPath}' '${FORGE}' "$@"\n`);
	for (const name of ["gh", "forge"]) chmodSync(join(folder, "bin", name), 0o755);
	const path = (process.env.PATH ?? "").split(":").filter((place) => !existsSync(join(place, "ci-events")));
	const env = {
		...process.env, PATH: [join(folder, "bin"), ...path].join(":"), XDG_CONFIG_HOME: join(folder, "config"), XDG_CACHE_HOME: join(folder, "cache"),
		FORGEJO_URL: `http://${host}`, FORGEJO_TOKEN: TOKEN, LOKI_URL: `http://${host}`, FGJ_TOKEN: "", FGJ_HOST: "",
	};
	const sh = (command: string, args: string[], input = "") => {
		const { promise, resolve } = Promise.withResolvers<{ exit: number; out: string; err: string }>();
		const child = execFile(command, args, { cwd: folder, env }, (error, out, err) => resolve({ exit: error ? Number(error.code) : 0, out, err }));
		child.stdin?.end(input);
		return promise;
	};
	return {
		host, folder, comments, changes, seen, broken, sh,
		issue: (n: number) => held.get(n) as Issue,
		taken: () => taken,
		forge: (...args: string[]) => sh("forge", args),
		forgeWith: (input: string, ...args: string[]) => sh("forge", args, input),
	};
}

describe("forge", { concurrency: true }, () => {
	test("one command files a linked ticket with its picture, and it gets its labels last", async (t) => {
		const at = await checkout(t, { issues: { 61: {}, 64: {} } });
		const { exit, out, err } = await at.forgeWith(
			"It jams.\n", "issue", "create", "--title", "--parent 5", "-F", "-", "--label=p1,ready-for-agent", "--parent", "61", "--blocked-by", "64", "--attach", "shot.png#The [first] screen",
		);
		assert.equal(exit, 0, err);
		assert.equal(out, `http://${at.host}/o/r/issues/65\n`);
		assert.match(err, /#65/);
		const ticket = at.issue(65);
		assert.equal(ticket.title, "--parent 5");
		assert.equal(ticket.body, `Part of #61\n\nIt jams.\n\n![The \\[first\\] screen](http://${at.host}/attachments/shot.png)`);
		assert.deepEqual([ticket.labels, ticket.needs], [["p1", "ready-for-agent"], [64]]);
		assert.deepEqual([at.issue(61).labels, at.issue(61).needs], [["umbrella"], [65]]);
		assert.deepEqual([at.taken()?.needs, at.taken()?.body], [[64], ticket.body]);
	});

	test("a wrong value is named with what is right, before anything is created", async (t) => {
		const at = await checkout(t, { issues: { 64: {} } });
		const create = (...args: string[]) => at.forge("issue", "create", "--title", "Sort", ...args);
		for (const [args, says] of [
			[["--label", "ready-for-agnt"], /ready-for-agnt.*ready-for-agent/],
			[["--attach", "none.png"], /none\.png/],
			[["--blocked-by", "64,99"], /#99/],
			[["--parent", "64", "--blocked-by", "64"], /#64/],
			[["--template", "Bugs"], /Bugs.*Bug report/],
		] as const) {
			const { exit, err } = await create(...args);
			assert.equal(exit, 2, err);
			assert.match(err, says);
			assert.match(err, /^ {2}forge /m);
		}
		assert.deepEqual(at.changes, []);
	});

	test("when a step after the creation fails, the error has the command that finishes the work", async (t) => {
		const at = await checkout(t, { issues: { 64: {} } });
		at.broken.add("POST issues/65/dependencies");
		const { exit, err } = await at.forge("issue", "create", "--title", "Sort", "--body", "It's on.", "--label", "ready-for-agent", "--blocked-by", "64", "--attach", "shot.png#It's");
		assert.equal(exit, 1);
		assert.match(err, new RegExp(`#65.*http://${at.host}/o/r/issues/65`));
		assert.deepEqual(at.issue(65).labels, []);
		const command = /^ {2}(forge issue edit 65 .*)$/m.exec(err)?.[1] as string;
		at.broken.clear();
		assert.equal((await at.sh("sh", ["-c", command])).exit, 0, command);
		assert.deepEqual([at.issue(65).needs, at.issue(65).labels], [[64], ["ready-for-agent"]]);
		assert.equal(at.issue(65).body, `It's on.\n\n![It's](http://${at.host}/attachments/shot.png)`);
	});

	test("links can be set and removed again and again", async (t) => {
		const at = await checkout(t, { issues: { 61: {}, 64: {}, 65: { body: "It jams." } } });
		const edit = async (...args: string[]) => {
			const { exit, out, err } = await at.forge("issue", "edit", ...args);
			assert.equal(exit, 0, err);
			return err + out;
		};
		const both = ["65", "--add-blocked-by", "64", "--parent", "61"];
		assert.match(await edit(...both), new RegExp(`#65.*http://${at.host}/o/r/issues/65`, "s"));
		const linked = structuredClone([at.issue(61), at.issue(65)]);
		assert.deepEqual([linked[0]?.labels, linked[0]?.needs, linked[1]?.needs, linked[1]?.body], [["umbrella"], [65], [64], "Part of #61\n\nIt jams."]);
		const changes = at.changes.length;
		const again = await edit(...both);
		assert.match(again, /#65 is already blocked by #64/);
		assert.match(again, /#65 is already part of #61/);
		await edit("61", "--add-sub-issue", "65");
		await edit("64", "--add-blocking", "65");
		assert.deepEqual([at.changes.length, at.issue(61), at.issue(65)], [changes, ...linked]);

		await edit("65", "--remove-parent", "--remove-blocked-by", "64");
		assert.deepEqual([at.issue(61).needs, at.issue(65).needs, at.issue(65).body], [[], [], "It jams."]);
		assert.match(await edit("65", "--remove-blocked-by", "64"), /#65 is not blocked by #64/);

		// The new text takes the place of the one that names the parent, and the same link twice is one.
		await edit("65", "--parent", "61");
		await edit("65", "--body", "It jams twice.", "--parent", "61", "--add-blocked-by", "64,#64");
		assert.deepEqual([at.issue(65).body, at.issue(65).needs], ["Part of #61\n\nIt jams twice.", [64]]);
	});

	test("the blockers of an issue don't turn into its sub-issues unasked", async (t) => {
		const at = await checkout(t, { issues: { 5: {}, 61: { needs: [5] }, 65: {} } });
		for (const args of [["edit", "65", "--parent", "61"], ["create", "--title", "Sort", "--label", "umbrella", "--blocked-by", "5"], ["edit", "65", "--add-sub-issue", "5", "--add-blocked-by", "61"]]) {
			const { exit, err } = await at.forge("issue", ...args);
			assert.equal(exit, 2, err);
			assert.match(err, /#(5|61)\b[^]*^ {2}forge issue/m);
		}
		assert.deepEqual(at.changes, []);
		assert.equal((await at.forge("issue", "edit", "61", "--add-sub-issue", "5,65")).exit, 0);
		assert.deepEqual(at.issue(61).needs, [5, 65]);
	});

	test("an issue in another repository is finished there", async (t) => {
		const at = await checkout(t, { issues: { 64: {}, 65: {}, 70: { repo: "x" } } });
		at.broken.add("POST issues/70/dependencies");
		const { exit, err } = await at.forge("issue", "edit", "65", "o/x#70", "--title", "New", "--add-blocked-by", "64");
		assert.equal(exit, 1);
		const command = /^ {2}(forge issue edit .*)$/m.exec(err)?.[1] as string;
		assert.match(command, new RegExp(` http://${at.host}/o/x/issues/70 `));
		at.broken.clear();
		assert.equal((await at.sh("sh", ["-c", command])).exit, 0, command);
		assert.deepEqual([65, 70].map((n) => [at.issue(n).title, at.issue(n).needs]), [["New", [64]], ["New", [64]]]);
	});

	test("a file that the server refuses gets another way on", async (t) => {
		const at = await checkout(t, { issues: { 65: {} } });
		writeFileSync(join(at.folder, "log.html"), "pixels");
		for (const args of [["edit", "65"], ["comment", "65", "--body", "Seen."]]) {
			const { exit, err } = await at.forge("issue", ...args, "--attach", "log.html#The log");
			assert.equal(exit, 1);
			assert.match(err, /picture or a \.zip/);
			assert.match(err, /^ {2}zip -j log\.html\.zip \S+ && forge issue .*--attach 'log\.html\.zip#The log'/m);
		}
	});

	test("--dry-run shows the changes and makes none", async (t) => {
		const at = await checkout(t, { issues: { 61: {}, 64: {}, 65: {} } });
		for (const [args, says] of [
			[["create", "--title", "Sort", "--label", "p1", "--parent", "61", "--attach", "shot.png"], [/Sort/, /p1/, /#61.*umbrella/, /shot\.png/]],
			[["edit", "65", "--title", "New", "--add-blocked-by", "64"], [/New/, /#65.*#64/]],
			[["comment", "65", "--body", "Seen.", "--attach", "shot.png"], [/#65/, /shot\.png/]],
		] as const) {
			const { exit, out, err } = await at.forge("issue", ...args, "--dry-run");
			assert.equal(exit, 0, err);
			for (const one of says) assert.match(out, one);
		}
		assert.equal((await at.forge("issue", "edit", "65", "--add-blocked-by", "99", "--dry-run")).exit, 2);
		assert.deepEqual(at.changes, []);
	});

	test("a picture goes where the text refers to it, in an issue and in a comment", async (t) => {
		const at = await checkout(t, { issues: { 65: { body: "See ![jam](./shot.png) here." } } });
		assert.equal((await at.forge("issue", "edit", "65", "--attach", "shot.png")).exit, 0);
		assert.equal(at.issue(65).body, `See ![jam](http://${at.host}/attachments/shot.png) here.`);
		const { exit, out, err } = await at.forge("issue", "comment", "65", "--body", "[log](shot.png)", "--attach", "shot.png");
		assert.equal(exit, 0, err);
		assert.match(out, /issues\/65#issuecomment-1\n/);
		assert.equal(at.comments[0]?.body, `[log](http://${at.host}/attachments/comment-shot.png)`);
	});

	test("an issue starts from its form, which also checks it", async (t) => {
		const at = await checkout(t);
		const create = (...args: string[]) => at.forge("issue", "create", "--title", "Sort", "--template", "bug report", ...args);
		const skeleton = await create();
		assert.equal(skeleton.exit, 2);
		assert.match(skeleton.out, /^### What happened\n\n<!-- .*required.*What you saw\..* -->\n\n### Summary\n\n<!-- .* -->\n\nBenefits: \n\n### Version\n/i);
		assert.match(skeleton.err, /--body-file/);
		const empty = await create("--body", skeleton.out);
		assert.equal(empty.exit, 2);
		assert.match(empty.err, /What happened.*Summary/);
		assert.deepEqual(at.changes, []);
		const none = await (await checkout(t, { forms: null })).forge("issue", "create", "--template", "bug");
		assert.equal(none.exit, 2);
		assert.match(none.err, /o\/r has no issue forms/);
		const filled = "### What happened\n\nIt jams.\n\n### Summary\n\nBenefits: it sorts.\n\n### Version\n\n_No response_\n";
		assert.equal((await create("--body", filled)).exit, 0);
		assert.equal((await create("--body", filled, "--label", "p1")).exit, 0);
		assert.deepEqual([at.issue(1).labels, at.issue(2).labels], [["bug"], ["p1"]]);
	});

	test("an issue shows its parent, sub-issues and blockers", async (t) => {
		const many = Array.from({ length: 60 }, (_, i) => 100 + i);
		const at = await checkout(t, {
			issues: { ...Object.fromEntries(many.map((n) => [n, {}])), 99: { labels: ["umbrella"], needs: many }, 61: { labels: ["umbrella"], needs: [64, 65] }, 64: { state: "closed" }, 65: { needs: [64], body: "Part of #61\n\nIt jams." } },
		});
		const text = (await at.forge("issue", "view", "65")).out;
		assert.match(text, /^Parent: .*#61/m);
		assert.match(text, /^Blocked by: .*#64.*closed/m);
		assert.match(text, /It jams\./);
		assert.match((await at.forge("issue", "view", "61")).out, /^Sub-issues: .*#64.*#65/ms);
		const json = JSON.parse((await at.forge("issue", "view", "65", "--json", "title,parent,subIssues,blockedBy,blocking")).out);
		const other = (n: number, state: string) => ({ number: n, title: `Issue ${n}`, state, url: `http://${at.host}/o/r/issues/${n}` });
		assert.deepEqual(json, { title: "Issue 65", parent: other(61, "OPEN"), subIssues: [], blockedBy: [other(64, "CLOSED")], blocking: [] });
		assert.equal((await at.forge("issue", "view", "64", "--json", "blocking", "--jq", ".blocking[].title")).out, "Issue 65\n");
		const fields = await at.forge("issue", "view", "64", "--json");
		assert.equal(fields.exit, 2);
		assert.match(fields.err, /blockedBy, blocking, body,.* parent,.* subIssues, title/);
		// More than Forgejo lists on one page.
		assert.equal((await at.forge("issue", "view", "99", "--json", "subIssues", "--jq", ".subIssues | length")).out, "60\n");
	});

	test("a run has one name less to know, and the logs of its failed jobs", async (t) => {
		const at = await checkout(t);
		for (const number of ["437", "4089"]) assert.match((await at.forge("run", "view", number)).out, /Run: #437/);
		const failed = await at.forge("run", "view", "4089", "--log-failed");
		assert.equal(failed.exit, 0, failed.err);
		assert.match(failed.out, /checks[^]*the sorter jammed/);
		const whole = await at.forge("run", "view", "437", "--log");
		assert.equal(whole.exit, 1);
		assert.match(whole.err, new RegExp(`http://${at.host}/o/r/actions/runs/437`));
		assert.match((await at.forge("run", "view", "12")).err, /forge run list/);
	});

	test("the labels are those an issue can have", async (t) => {
		const at = await checkout(t);
		assert.deepEqual(JSON.parse((await at.forge("label", "list", "--json", "name")).out).map(({ name }: Json) => name), [...REPO_LABELS, ...ORG_LABELS]);
		const ready = (await at.forge("label", "list", "--search", "READY", "--limit", "1")).out;
		assert.match(ready, /ready-for-agent/);
		assert.doesNotMatch(ready, /p1|ready-for-human/);
		const users = await checkout(t, { owner: "user" });
		assert.match((await users.forge("label", "list")).out, /umbrella/);
	});

	test("api fills in the repository, and every other argument and exit code stays", async (t) => {
		const at = await checkout(t);
		assert.equal((await at.forge("api", "--method=GET", "repos/{owner}/{repo}/labels", "-f", "q=--parent={owner}", "--jq", ".[0].name")).out, "bug\n");
		assert.ok(at.seen.includes(`GET labels?q=${encodeURIComponent("--parent={owner}")}`), at.seen.join("\n"));
		assert.match((await at.forge("api", "--help")).out, /page=1/);
		assert.equal((await at.forge("issue", "close", "99")).exit, 1);
	});

	test("auth status names the account and the scopes of its token, and not the token", async (t) => {
		const at = await checkout(t);
		const { exit, out, err } = await at.forge("auth", "status");
		assert.equal(exit, 0, err);
		assert.match(out, /agents/);
		assert.match(out, /write:issue.*read:package/);
		assert.doesNotMatch(out + err, /'all'|12345678/);
	});

	test("a project on GitHub gets gh, with the same arguments and exit code", async (t) => {
		const at = await checkout(t, { origin: "git@github.com:o/r.git" });
		assert.deepEqual(await at.forge("issue", "create", "--title=a b", "--parent", "1"), { exit: 7, out: "[gh][issue][create][--title=a b][--parent][1]", err: "" });
		const other = await checkout(t);
		for (const args of [["pr", "view", "https://github.com/o/r/pull/1"], ["issue", "view", "-c", "https://github.com/o/r/issues/1"], ["pr", "view", "--web", "https://github.com/o/r/pull/1"], ["issue", "list", "-R", "github.com/o/r"]])
			assert.equal((await other.forge(...args)).out, ["gh", ...args].map((one) => `[${one}]`).join(""));
	});
});
