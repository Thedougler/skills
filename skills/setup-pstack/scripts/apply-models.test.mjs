import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "apply-models.mjs");

// A stub `omp` answering the four commands the script uses, in sh because each case calls it several times.
// $STUB_DIR has models.json, list.json (the user's layer for `config list`), get-<key>.json for each set key (the user's
// and the project's layers merged), and calls, which gets a line for each write.
const STUB = `#!/bin/sh
case "$1 $2" in
"models --json") cat "$STUB_DIR/models.json" ;;
"config get")
	if [ "$STUB_FAIL_GET" = "$3" ]; then echo boom >&2; exit 3; fi
	if [ -f "$STUB_DIR/get-$3.json" ]; then cat "$STUB_DIR/get-$3.json"; fi ;;
"config list")
	case "$STUB_FAIL_GET" in modelRoles|task.agentModelOverrides) echo boom >&2; exit 3 ;; esac
	cat "$STUB_DIR/list.json" ;;
"config set") printf '{"key":"%s","value":%s}\\n' "$3" "$4" >>"$STUB_DIR/calls" ;;
"config path") echo "$STUB_DIR" ;;
*) echo "stub omp: unsupported $*" >&2; exit 2 ;;
esac
`;

const LEVELS = ["low", "medium", "high", "xhigh", "max"];
const model = (provider, id, thinking = LEVELS) => ({
	provider,
	kind: "chat",
	id,
	selector: `${provider}/${id}`,
	thinking,
	input: ["text", "image"],
});

const TWO_FAMILIES = [
	model("acme", "claude-opus-5-5"),
	model("acme", "claude-sonnet-5-5"),
	model("acme", "claude-haiku-5-5"),
	model("beta", "gemini-3-pro"),
];
const ONE_FAMILY = TWO_FAMILIES.slice(0, 3);

let root;
let n = 0;

before(() => {
	root = mkdtempSync(join(tmpdir(), "apply-models-test-"));
});

after(() => rmSync(root, { recursive: true, force: true }));

// Runs the script against a fresh stub state and returns what it did.
function run(args, { catalog = TWO_FAMILIES, config = {}, project = {}, failGet = null, agentFiles = [] } = {}) {
	const dir = join(root, `case-${n++}`);
	const bin = join(dir, "bin");
	const state = join(dir, "state");
	for (const d of [bin, state]) mkdirSync(d, { recursive: true });
	writeFileSync(join(bin, "omp"), STUB);
	chmodSync(join(bin, "omp"), 0o755);
	writeFileSync(join(state, "models.json"), JSON.stringify({ models: catalog }));
	const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
	for (const key of new Set([...Object.keys(config), ...Object.keys(project)])) {
		const value = isRecord(config[key]) && isRecord(project[key]) ? { ...config[key], ...project[key] } : (project[key] ?? config[key]);
		writeFileSync(join(state, `get-${key}.json`), JSON.stringify({ key, value }));
	}
	writeFileSync(
		join(state, "list.json"),
		JSON.stringify(Object.fromEntries(Object.entries(config).map(([key, value]) => [key, { value }]))),
	);
	for (const name of agentFiles) {
		mkdirSync(join(state, "agents"), { recursive: true });
		writeFileSync(join(state, "agents", `${name}.md`), `---\nname: ${name}\n---\n`);
	}
	const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, STUB_DIR: state };
	if (failGet) env.STUB_FAIL_GET = failGet;
	else delete env.STUB_FAIL_GET;
	const result = spawnSync(process.execPath, [SCRIPT, ...args], { env, encoding: "utf8" });
	const log = join(state, "calls");
	const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [];
	const written = (key) => calls.find((c) => c.key === key)?.value;
	return { ...result, calls, written };
}

describe("apply-models", () => {
	test("a failing config read writes nothing and exits nonzero", () => {
		for (const key of ["modelRoles", "task.agentModelOverrides", "enabledModels"]) {
			const r = run(["--budget", "large"], { failGet: key });
			assert.notEqual(r.status, 0, `${key}: exit status`);
			assert.equal(r.calls.length, 0, `${key}: config set calls`);
		}
	});

	test("role keys outside pstack's roles survive a write", () => {
		const r = run(["--budget", "large"], {
			config: { modelRoles: { default: "acme/claude-opus-5-5", custom: "beta/gemini-3-pro" } },
		});
		assert.equal(r.status, 0, r.stderr);
		const roles = r.written("modelRoles");
		assert.equal(roles.default, "acme/claude-opus-5-5");
		assert.equal(roles.custom, "beta/gemini-3-pro");
		assert.ok(roles.plan, "pstack roles are still filled");
	});

	test("only the user's own layer is written: the project's roles are read but not copied into it", () => {
		const r = run(["--budget", "large"], {
			config: { modelRoles: { default: "acme/claude-opus-5-5" } },
			project: { modelRoles: { projonly: "beta/gemini-3-pro", slow: "beta/gemini-3-pro" } },
		});
		assert.equal(r.status, 0, r.stderr);
		const roles = r.written("modelRoles");
		assert.equal(roles.projonly, undefined);
		assert.equal(roles.slow, "acme/claude-opus-5-5:xhigh");
		assert.match(r.stdout, /^.*\bslow\b.*\bproject\b.*$/m);
	});

	const RECOMMEND_CONFIG = {
		modelRoles: { slow: "beta/gemini-3-pro:low", custom: "beta/gemini-3-pro" },
		"task.agentModelOverrides": { scout: "acme/claude-opus-5-5", mine: "@advisor" },
	};

	test("--dry-run prints each differing recommendation with both values and a reason, and writes nothing", () => {
		const r = run(["--budget", "large", "--dry-run"], { config: RECOMMEND_CONFIG });
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.stdout, /^- role slow: beta\/gemini-3-pro:low -> acme\/claude-opus-5-5:xhigh: .+$/m);
		assert.match(r.stdout, /^- agent scout: acme\/claude-opus-5-5 -> @smol: .+$/m);
		assert.equal(r.calls.length, 0);
	});

	test("without --dry-run the recommendations are written, and roles and agents outside pstack keep their values", () => {
		const r = run(["--budget", "large"], { config: RECOMMEND_CONFIG });
		assert.equal(r.status, 0, r.stderr);
		assert.equal(r.written("modelRoles").slow, "acme/claude-opus-5-5:xhigh");
		assert.equal(r.written("modelRoles").custom, "beta/gemini-3-pro");
		assert.equal(r.written("task.agentModelOverrides").scout, "@smol");
		assert.equal(r.written("task.agentModelOverrides").mine, "@advisor");
	});

	test("--keep-role and --keep-agent keep the current value, and the rest still gets its recommendation", () => {
		const r = run(["--budget", "large", "--keep-role", "slow", "--keep-agent", "scout"], { config: RECOMMEND_CONFIG });
		assert.equal(r.status, 0, r.stderr);
		assert.equal(r.written("modelRoles").slow, "beta/gemini-3-pro:low");
		assert.equal(r.written("task.agentModelOverrides").scout, "acme/claude-opus-5-5");
		assert.ok(r.written("modelRoles").plan, "other roles are still recommended");
		assert.ok(r.written("task.agentModelOverrides").reviewer, "other agents are still recommended");
		assert.equal(r.written("task.agentModelOverrides").mine, "@advisor");
	});

	test("a second run with the same flags on the config the first run wrote makes no config set call", () => {
		const flags = ["--budget", "large", "--keep-role", "slow", "--keep-agent", "scout"];
		const first = run(flags, { config: RECOMMEND_CONFIG });
		assert.equal(first.status, 0, first.stderr);
		assert.ok(first.written("modelRoles"), "the first run writes modelRoles");
		const second = run(flags, {
			config: {
				modelRoles: first.written("modelRoles"),
				"task.agentModelOverrides": first.written("task.agentModelOverrides"),
			},
		});
		assert.equal(second.status, 0, second.stderr);
		assert.equal(second.calls.length, 0);
	});

	test("an unknown --role name is rejected without writing", () => {
		const r = run(["--budget", "large", "--role", "bogus=acme/claude-opus-5-5"]);
		assert.notEqual(r.status, 0);
		assert.equal(r.calls.length, 0);
	});

	test("a judge or advisor role that was set is left as found, since omp owns both", () => {
		for (const [role, value] of [["judge", "typesafe/jev-preview"], ["advisor", "beta/gemini-3-pro:low"]]) {
			const r = run(["--budget", "large"], { config: { modelRoles: { [role]: value } } });
			assert.equal(r.status, 0, `${role}: ${r.stderr}`);
			assert.equal(r.written("modelRoles")[role], value, role);
		}
	});

	test("an unset judge or advisor role is not filled, since omp owns both", () => {
		for (const role of ["judge", "advisor"]) {
			const r = run(["--budget", "large"]);
			assert.equal(r.status, 0, `${role}: ${r.stderr}`);
			assert.equal(r.written("modelRoles")?.[role], undefined, role);
		}
	});

	test("--role judge and --role advisor are rejected, pointing at omp's roles", () => {
		const cases = [
			{ role: "judge", stderr: /decision model|find|omp/i },
			{ role: "advisor", stderr: /advisor/ },
		];
		for (const { role, stderr } of cases) {
			const r = run(["--budget", "large", "--role", `${role}=acme/claude-opus-5-5`]);
			assert.notEqual(r.status, 0, role);
			assert.equal(r.calls.length, 0, role);
			assert.match(r.stderr, new RegExp(role), role);
			assert.match(r.stderr, stderr, role);
		}
		const advisor = run(["--budget", "large", "--role", "advisor=acme/claude-opus-5-5"]);
		assert.match(advisor.stderr, /main session/i);
	});

	test("code review runs on the slow model: reviewer is @slow", () => {
		const r = run(["--budget", "large"]);
		assert.equal(r.status, 0, r.stderr);
		assert.equal(r.written("task.agentModelOverrides").reviewer, "@slow");
	});

	test("an effort suffix omp accepts is read as the effort, not as part of the model id", () => {
		const own = ["minimal", ...LEVELS, "persistent"];
		const chosen = {
			slow: "auto", plan: "off", commit: "inherit",
			task: own[0], designer: own[1], vision: own[2], smol: own[3], tiny: own[4],
		};
		const flags = Object.entries(chosen).flatMap(([role, suffix]) => ["--role", `${role}=acme/claude-opus-5-5:${suffix}`]);
		const r = run(["--budget", "large", ...flags, "--agent", "sonic=acme/claude-opus-5-5:low"], {
			catalog: [model("acme", "claude-opus-5-5", own)],
		});
		assert.equal(r.status, 0, r.stderr);
		for (const [role, suffix] of Object.entries(chosen)) {
			assert.equal(r.written("modelRoles")[role], `acme/claude-opus-5-5:${suffix}`);
		}
		assert.equal(r.written("task.agentModelOverrides").sonic, "acme/claude-opus-5-5:low");
	});

	test("nothing runs above xhigh: neither a budget nor a chosen effort goes past it", () => {
		const catalog = [model("acme", "claude-opus-5-5", [...LEVELS, "persistent"]), model("beta", "gemini-3-pro")];
		for (const args of [
			["--budget", "unlimited"],
			["--budget", "large", "--role", "slow=acme/claude-opus-5-5:max"],
			["--budget", "large", "--agent", "task=acme/claude-opus-5-5:persistent"],
		]) {
			const r = run(args, { catalog });
			assert.notEqual(r.status, 0, args.join(" "));
			assert.equal(r.calls.length, 0, args.join(" "));
		}
	});

	test("code runs on the strong model, one effort step lower for each smaller budget", () => {
		for (const [budget, effort] of Object.entries({ large: "xhigh", medium: "high", small: "medium" })) {
			const r = run(["--budget", budget]);
			assert.equal(r.status, 0, r.stderr);
			assert.equal(r.written("modelRoles").task, `acme/claude-opus-5-5:${effort}`, budget);
		}
	});

	test("a custom role in modelRoles is a valid --agent target, and an undefined one is rejected", () => {
		const catalog = [...TWO_FAMILIES, model("beta", "gemini-4-carbon")];
		const config = { modelRoles: { careful: "beta/gemini-4-carbon" } };
		const r = run(["--budget", "large", "--agent", "reviewer=@careful"], { catalog, config });
		assert.equal(r.status, 0, r.stderr);
		assert.equal(r.written("task.agentModelOverrides").reviewer, "@careful");

		const bad = run(["--budget", "large", "--agent", "reviewer=@nowhere"], { catalog, config });
		assert.notEqual(bad.status, 0);
		assert.equal(bad.calls.length, 0);
		assert.match(bad.stderr, /@nowhere/);
	});

	test("a role that cannot run an agent is refused, and nothing is written", () => {
		const cases = [
			{ args: ["--agent", "reviewer=@web"], config: { modelRoles: { web: "web/parallel" } }, stderr: /@web/ },
			{ args: ["--role", "plan=@plan"], config: {}, stderr: /plan/ },
		];
		for (const { args, config, stderr } of cases) {
			const r = run(["--budget", "large", ...args], { config });
			assert.notEqual(r.status, 0, args.join(" "));
			assert.equal(r.calls.length, 0, args.join(" "));
			assert.match(r.stderr, stderr, args.join(" "));
		}
	});

	test("security-reviewer gets a second-opinion model from another family than reviewer", () => {
		for (const config of [{}, { "task.agentModelOverrides": { "security-reviewer": "@judge" } }]) {
			const r = run(["--budget", "large"], { config });
			assert.equal(r.status, 0, r.stderr);
			assert.equal(r.written("task.agentModelOverrides")["security-reviewer"], "beta/gemini-3-pro:xhigh");
			assert.doesNotMatch(r.stdout, /no independent second opinion/);
		}
	});

	test("with one family, security-reviewer keeps no second opinion and the run says so", () => {
		const r = run(["--budget", "large"], { catalog: ONE_FAMILY });
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.stdout, /no independent second opinion/);
	});

	test("a second opinion is a model from a known strong line, or none", () => {
		const catalog = [...ONE_FAMILY, model("apple", "on-device", [])];
		const r = run(["--budget", "large"], { catalog });
		assert.equal(r.status, 0, r.stderr);
		assert.match(r.stdout, /no independent second opinion/);
		assert.doesNotMatch(String(r.written("task.agentModelOverrides")?.["security-reviewer"]), /^apple\//);
	});

	test("a working second opinion is kept when the reviewer is given in another form omp accepts", () => {
		for (const reviewer of ["claude-opus-5-5:high", "gone/x,acme/claude-opus-5-5"]) {
			const config = { "task.agentModelOverrides": { reviewer, "security-reviewer": "beta/gemini-3-pro:xhigh" } };
			const r = run(["--budget", "large", "--keep-agent", "reviewer"], { config });
			assert.equal(r.status, 0, `${reviewer}: ${r.stderr}`);
			assert.equal(r.written("task.agentModelOverrides")["security-reviewer"], "beta/gemini-3-pro:xhigh", reviewer);
			assert.doesNotMatch(r.stdout, /no independent second opinion/, reviewer);
		}
	});

	const RECOMMEND_CASES = [
		{
			vendor: "Claude",
			catalog: [
				model("acme", "claude-opus-5-6"),
				model("acme", "claude-opus-4-8"),
				model("acme", "claude-sonnet-5-6"),
				model("acme", "claude-haiku-5-5"),
			],
			expect: { slow: "claude-opus-5-6", designer: "claude-sonnet-5-6", smol: "claude-haiku-5-5" },
		},
		{
			vendor: "GPT",
			catalog: [
				model("acme", "gpt-6.2-sol"),
				model("acme", "gpt-6.1-sol"),
				model("acme", "gpt-6.1-terra"),
				model("acme", "gpt-6-luna"),
				model("acme", "gpt-6-luna-decisions"),
			],
			expect: { slow: "gpt-6.2-sol", designer: "gpt-6.1-terra", smol: "gpt-6-luna" },
		},
		{
			vendor: "Gemini",
			catalog: [
				model("acme", "gemini-4-carbon"),
				model("acme", "gemini-4-argon"),
				model("acme", "gemini-4-neon"),
				model("acme", "gemini-helium"),
				model("acme", "gemini-3.1-pro-preview"),
			],
			expect: { slow: "gemini-4-carbon", designer: "gemini-4-neon", smol: "gemini-helium" },
		},
	];

	for (const { vendor, catalog, expect } of RECOMMEND_CASES) {
		test(`the recommendation picks ${vendor}'s current models over older and nested variants`, () => {
			const r = run(["--budget", "large"], { catalog });
			assert.equal(r.status, 0, r.stderr);
			for (const [role, id] of Object.entries(expect)) {
				const selector = r.written("modelRoles")[role];
				assert.ok(selector, `role ${role} is written`);
				assert.equal(selector.replace(/:[a-z]+$/, ""), `acme/${id}`, role);
			}
		});
	}

	test("when an aggregator lists the same model before its vendor, slow is the vendor's", () => {
		const catalog = [model("hub", "anthropic/claude-opus-5-6"), model("acme", "claude-opus-5-6")];
		const r = run(["--budget", "large"], { catalog });
		assert.equal(r.status, 0, r.stderr);
		assert.equal(r.written("modelRoles").slow.split(":")[0], "acme/claude-opus-5-6");
	});

	test("a tier is searched at every provider before a weaker tier is taken", () => {
		const catalog = [model("hub", "anthropic/claude-opus-5-6"), model("google", "gemini-3-flash")];
		const r = run(["--budget", "large"], { catalog });
		assert.equal(r.status, 0, r.stderr);
		assert.equal(r.written("modelRoles").slow, "hub/anthropic/claude-opus-5-6:xhigh");
		assert.equal(r.written("modelRoles").smol, "google/gemini-3-flash:high");
	});

	test("after a large run on an empty config, task.agentModelOverrides holds exactly omp's five bundled agents", () => {
		const r = run(["--budget", "large"]);
		assert.equal(r.status, 0, r.stderr);
		assert.deepEqual(
			Object.keys(r.written("task.agentModelOverrides")).sort(),
			["reviewer", "scout", "security-reviewer", "sonic", "task"],
		);
	});

	test("an old mapping for a retired agent is removed unless an agent file of that name exists", () => {
		const config = {
			"task.agentModelOverrides": { librarian: "@smol", "poteto-agent": "@smol", "comment-sicko": "@smol", seance: "@smol" },
		};
		const r = run(["--budget", "large"], { config });
		assert.equal(r.status, 0, r.stderr);
		const agents = r.written("task.agentModelOverrides");
		for (const name of ["librarian", "poteto-agent", "comment-sicko", "seance"]) {
			assert.equal(agents[name], undefined, `${name} is removed`);
			assert.match(r.stdout, new RegExp(`^- agent ${name}: @smol -> \\(removed\\): .+$`, "m"));
		}
	});

	test("a retired agent whose agent file exists keeps its mapping", () => {
		const config = { "task.agentModelOverrides": { librarian: "@smol" } };
		const r = run(["--budget", "large"], { config, agentFiles: ["librarian"] });
		assert.equal(r.status, 0, r.stderr);
		assert.equal(r.written("task.agentModelOverrides").librarian, "@smol");
	});

	test("enabledModels takes the globs and bare ids that omp takes, not only full selectors", () => {
		for (const globs of [["acme/claude-opus-5-5:high", "beta/*"], ["claude-opus-5-5", "gemini-3-pro"], ["opus", "gemini"]]) {
			const r = run(["--budget", "large", "--dry-run"], { config: { enabledModels: globs } });
			assert.equal(r.status, 0, `${globs}: ${r.stderr}`);
			assert.match(r.stdout, /^- role slow: unset -> acme\/claude-opus-5-5:xhigh/m, String(globs));
			assert.doesNotMatch(r.stdout, /claude-sonnet/, String(globs));
		}
	});

	test("an unavailable explicit model is rejected, not substituted", () => {
		const r = run(["--budget", "large", "--role", "plan=nowhere/missing-model"]);
		assert.notEqual(r.status, 0);
		assert.equal(r.calls.length, 0);
	});

	test("an explicit agent selector with an unsupported effort is rejected", () => {
		const catalog = [model("acme", "claude-opus-5-5", ["low", "medium"]), ...ONE_FAMILY.slice(1)];
		const r = run(["--budget", "large", "--agent", "sonic=acme/claude-opus-5-5:max"], { catalog });
		assert.notEqual(r.status, 0);
		assert.equal(r.calls.length, 0);
	});

	test("a model chosen for an agent without an effort gets the budget's effort", () => {
		const r = run(["--budget", "large", "--agent", "security-reviewer=beta/gemini-3-pro"]);
		assert.equal(r.status, 0, r.stderr);
		assert.equal(r.written("task.agentModelOverrides")["security-reviewer"], "beta/gemini-3-pro:xhigh");
	});

	test("a stale persisted role is re-picked instead of failing", () => {
		const r = run(["--budget", "large"], { config: { modelRoles: { plan: "gone/old-model" } } });
		assert.equal(r.status, 0, r.stderr);
		assert.equal(r.written("modelRoles").plan, "acme/claude-opus-5-5:xhigh");
	});
});
