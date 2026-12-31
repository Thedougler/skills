#!/usr/bin/env node
// Recommends a model for each role and agent that pstack uses, and writes what the user accepts to omp's configuration.
//
// omp picks a subagent's model by configuration: `modelRoles` maps a role to a `provider/model[:effort]` selector, and
// `task.agentModelOverrides` maps an agent to a selector or an `@role` alias. The recommendation comes from the models
// that omp offers now and a reasoning budget. Where a current setting differs, the output has a line with both values
// and the reason.
//
//   apply-models.mjs --show
//   apply-models.mjs --budget large --dry-run
//   apply-models.mjs --budget large [--keep-role slow] [--keep-agent scout]
//                    [--role slow=<provider>/<model>:high] [--agent sonic=@smol]
//
// `omp config set` replaces a whole record, so each write is the current record with pstack's entries changed. A record
// that already is as it should be isn't written.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isDeepStrictEqual } from "node:util";

// The effort of each tier. Nothing runs above xhigh.
const BUDGETS = {
	large: { strong: "xhigh", mid: "high", small: "high" },
	medium: { strong: "high", mid: "medium", small: "medium" },
	small: { strong: "medium", mid: "low", small: "low" },
};

// The efforts that pstack uses, strongest first. Step down when a model lacks the target.
const LADDER = ["xhigh", "high", "medium", "low", "minimal"];
const ABOVE_CAP = new Set(["max", "persistent"]);
// What a chat selector can end in: omp://settings.md, "Models".
const SUFFIXES = new Set([...LADDER, ...ABOVE_CAP, "off", "auto", "inherit"]);
const ANY_MODEL = new Set(["off", "auto", "inherit"]);

const KEYS = { role: "modelRoles", agent: "task.agentModelOverrides" };

// The roles that pstack sets, their tier, and what runs on them. OMP_OWNED has the ones that it leaves alone.
const ROLES = {
	slow: { tier: "strong", use: "deep reasoning in the root session" },
	plan: { tier: "strong", use: "plan mode" },
	task: { tier: "strong", use: "planning, design and implementation in subagents" },
	designer: { tier: "mid", use: "UI and visual work" },
	vision: { tier: "mid", use: "reading screenshots and design comps", images: true },
	smol: { tier: "small", use: "code exploration and research" },
	tiny: { tier: "small", use: "mechanical edits", pin: "low" },
	commit: { tier: "small", use: "commit messages", pin: "low" },
};
// Roles whose models answer something else than a chat, so no agent can run on them: omp://models.md, "Built-in roles".
const OTHER_ROLES = new Set(["judge", "image", "web", "speech", "dictation"]);
// Where omp looks for the model of an unset role, as far as configuration decides it: the same page.
const INHERITS = { advisor: "slow", slow: "default", smol: "default", tiny: "smol", memory: "tiny", widget: "smol" };
// Roles that omp itself runs on, with the reason that pstack never sets them. A chat model as `judge` turns the automatic
// decisions off. `advisor` is no reviewer agent: omp://advisor-watchdog.md.
const OMP_OWNED = {
	judge: "judge is omp's decision model, for find, eval's judge() and judged rules, so pstack never sets it",
	advisor: "advisor is the model that watches omp's main session and injects advice, so pstack never sets it; reviews run on the reviewer agent",
};

// The chat roles that omp has without configuration: omp://models.md, "Built-in roles".
const BUILT_IN_ROLES = new Set([...Object.keys(ROLES), "advisor", "default", "memory", "widget"]);

// The agents that omp bundles, the role each runs on, and for a model named directly, the role whose effort it gets.
// `security-reviewer` is the second opinion beside `reviewer`, so it gets a model of another family instead of a role.
const AGENTS = {
	task: { value: "@task", like: "task", use: "planning, design and implementation" },
	scout: { value: "@smol", like: "smol", use: "read-only exploration" },
	reviewer: { value: "@slow", like: "slow", use: "reviews, judging and synthesis" },
	"security-reviewer": { value: null, like: "slow", use: "the second opinion" },
	sonic: { value: "@tiny", like: "tiny", use: "mechanical edits" },
};

// Agents that earlier versions of this script mapped, and that omp doesn't bundle.
const RETIRED = ["librarian", "poteto-agent", "comment-sicko", "seance"];

// The model lines for each tier, best first, matched against the model's name without its vendor prefix. The patterns
// are anchored, so a variant such as `-pro`, `-decisions` or `:batch` isn't taken for the model itself. When a new line
// appears in `omp models`, add it here. A line above the strong tier stays out, because it runs only when the user asks.
const TIERS = {
	strong: [
		/^claude-opus-[\d.-]+$/,
		/^gpt-[\d.]+-sol$/,
		/^gemini-[\d.]+-carbon$/,
		/^grok-[\d.]+$/,
		/^glm-[\d.]+$/,
		/^deepseek-v[\d.]+-pro$/,
		/^gemini-[\d.]+-pro(-preview)?$/,
		/^gpt-[\d.]+$/,
	],
	mid: [/^claude-sonnet-[\d.-]+$/, /^gpt-[\d.]+-terra$/, /^gemini-[\d.]+-neon$/],
	small: [
		/^claude-haiku-[\d.-]+$/,
		/^gpt-[\d.]+-luna$/,
		/^gemini-([\d.]+-)?helium$/,
		/^glm-[\d.]+-flash$/,
		/^deepseek-v[\d.]+-flash$/,
		/^gemini-[\d.]+-flash$/,
		/^gpt-[\d.]+-mini$/,
	],
};
// Where to look when no model of the tier is on offer.
const NEAREST = { strong: ["strong", "mid", "small"], mid: ["mid", "strong", "small"], small: ["small", "mid", "strong"] };

// The provider that sells each family itself.
const VENDORS = { claude: /^anthropic/, gpt: /^openai/, gemini: /^google/, grok: /^xai/, glm: /^zai/, deepseek: /^deepseek/ };

const nameOf = (model) => model.id.slice(model.id.lastIndexOf("/") + 1);
// The vendor's line: claude, gpt, gemini. Two models of one family aren't independent reviewers.
const familyOf = (model) => nameOf(model).match(/^[a-z]+/i)?.[0].toLowerCase() ?? nameOf(model);

function omp(...args) {
	return execFileSync("omp", args, { encoding: "utf8", maxBuffer: 64 << 20 });
}

// A failed read throws: with the default in its place, a later write would replace the user's record.
function readConfig(...args) {
	try {
		return JSON.parse(omp("config", ...args, "--json").trim() || "{}");
	} catch (err) {
		throw new Error(`cannot read omp config: ${err.message}`);
	}
}

function valueOf(key, entry, fallback) {
	const value = entry?.value ?? fallback;
	if (typeof value !== "object" || Array.isArray(value) !== Array.isArray(fallback)) {
		throw new Error(`${key} in omp config is not a ${Array.isArray(fallback) ? "list" : "record"}`);
	}
	return value;
}

// What applies here, with the project's settings and the environment merged in.
const effectiveConfig = (key, fallback = {}) => valueOf(key, readConfig("get", key), fallback);

// What the user's own file sets. `omp config set` replaces the record there, so nothing else may go into it.
function globalConfig() {
	const settings = readConfig("list", "--scope=global");
	return Object.fromEntries(Object.values(KEYS).map((key) => [key, valueOf(key, settings[key], {})]));
}

// The chat models that `enabledModels` admits, by selector. An empty list admits all.
function usableModels() {
	const models = new Map();
	for (const m of JSON.parse(omp("models", "--json")).models ?? []) {
		if (m.kind && m.kind !== "chat") continue;
		models.set(m.selector, {
			selector: m.selector,
			id: m.id ?? m.selector.slice(m.selector.indexOf("/") + 1),
			provider: m.provider ?? m.selector.slice(0, m.selector.indexOf("/")),
			efforts: m.thinking ?? [],
			images: (m.input ?? []).includes("image"),
		});
	}
	const entries = effectiveConfig("enabledModels", []);
	const usable = entries.length ? new Map(entries.flatMap((e) => matching(models, String(e))).map((m) => [m.selector, m])) : models;
	if (usable.size === 0) throw new Error("no models pass enabledModels; widen it before configuring roles");
	return usable;
}

// The models that omp reads a selector as: omp://models.md, "CLI and pattern parsing". A glob, then an exact selector,
// an exact id, and for a name without a provider, a part of the id.
function matching(models, value) {
	const all = [...models.values()];
	const wanted = split(value.trim()).base.toLowerCase();
	const is = (test) => all.filter((m) => test(m.selector.toLowerCase()) || test(m.id.toLowerCase()));
	if (/[*?]/.test(wanted)) {
		const glob = wanted.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
		return is((name) => new RegExp(`^${glob}$`).test(name));
	}
	const exact = is((name) => name === wanted);
	if (exact.length) return exact;
	// An upstream pin, as in openrouter/anthropic/claude-sonnet-5@anthropic
	if (/.@/.test(wanted)) return is((name) => name === wanted.replace(/@[^@]*$/, ""));
	return wanted && !wanted.includes("/") ? all.filter((m) => m.id.toLowerCase().includes(wanted)) : [];
}

// A trailing `:token` is an effort only when omp reads it as one. Model ids have colons of their own, as in `…-v1:0`.
function split(value) {
	const i = value.lastIndexOf(":");
	const effort = value.slice(i + 1);
	return i > 0 && SUFFIXES.has(effort) ? { base: value.slice(0, i), effort } : { base: value, effort: null };
}

// The value with the strongest effort that the model has at or below the target.
function withEffort(model, target) {
	const effort = LADDER.slice(LADDER.indexOf(target)).find((level) => model.efforts.includes(level));
	return effort ? `${model.selector}:${effort}` : model.selector;
}

// The version in a model's name. A long group of digits is a release date.
function generation(model) {
	const parts = (nameOf(model).match(/\d+/g) ?? []).filter((n) => n.length <= 2).map(Number);
	return parts.slice(0, 3).reduce((sum, n, i) => sum + n / 100 ** i, 0);
}

// 0: from its vendor, 1: from another provider under its plain name, 2: from an aggregator, as `vendor/model`.
function distance(model) {
	if (VENDORS[familyOf(model)]?.test(model.provider)) return 0;
	return model.id.includes("/") ? 2 : 1;
}

// The newest model of the best line for the tier, from the closest provider that has the line's tier. Null when only
// models are left that no line names: nothing says how strong those are.
function pick(models, { tier, images }, avoidFamily = null) {
	const candidates = [...models.values()].filter((m) => (!images || m.images) && familyOf(m) !== avoidFamily);
	for (const patterns of NEAREST[tier].map((t) => TIERS[t])) {
		for (const steps of [0, 1, 2]) {
			const near = candidates.filter((m) => distance(m) === steps);
			for (const pattern of patterns) {
				const line = near.filter((m) => pattern.test(nameOf(m)));
				if (line.length) return line.reduce((best, m) => (generation(m) > generation(best) ? m : best));
			}
		}
	}
	return null;
}

// The model that a role's or an agent's value leads to: the first of a list that is usable, through `@role`.
function modelOf(value, roles, models, seen = []) {
	for (const part of typeof value === "string" ? value.split(",") : []) {
		const { base } = split(part.trim());
		const model = base.startsWith("@") ? modelOfRole(base.slice(1), roles, models, seen) : matching(models, base)[0];
		if (model) return model;
	}
	return null;
}

function modelOfRole(name, roles, models, seen = []) {
	if (!name || seen.includes(name) || OTHER_ROLES.has(name)) return null;
	return modelOf(roles[name] ?? `@${INHERITS[name] ?? ""}`, roles, models, [...seen, name]);
}

// What the user asks for by name is refused when it can't work, because `omp config set` accepts anything and the
// mistake would only show when a subagent fails to start. A model without an effort gets the budget's.
function checkChoice(flag, value, target, models, roles) {
	const { base, effort } = split(value);
	if (base.startsWith("@")) {
		const role = base.slice(1);
		if (role === "judge") throw new Error(`${flag}: ${JUDGE}`);
		if (OTHER_ROLES.has(role)) throw new Error(`${flag}: ${base} doesn't hold a chat model`);
		if (!BUILT_IN_ROLES.has(role) && !Object.hasOwn(roles, role)) throw new Error(`${flag}: there is no role ${base}`);
		return value;
	}
	const model = models.get(base);
	if (!model) throw new Error(`${flag}: ${base} is not in the usable catalog`);
	if (ABOVE_CAP.has(effort)) throw new Error(`${flag}: nothing in pstack runs above ${LADDER[0]}`);
	if (effort && !ANY_MODEL.has(effort) && !model.efforts.includes(effort)) {
		throw new Error(`${flag}: ${model.id} does not support ${effort}`);
	}
	return effort ? value : withEffort(model, target);
}

// Aliases that lead back to a role they started from, as in slow=@plan with plan=@slow.
function checkAliases(roles, names) {
	for (const name of names) {
		const seen = [];
		for (let at = name; at; at = String(roles[at] ?? "").match(/^@([^:,]+)/)?.[1]) {
			if (seen.includes(at)) throw new Error(`--role ${name}=${roles[name]}: @${at} leads back to itself`);
			seen.push(at);
		}
	}
}

// Whether the user or the project defines an agent of this name. One from a plugin isn't seen: keep it by flag.
function isDefined(agent, agentDir) {
	const dirs = [join(agentDir, "agents")];
	for (let dir = process.cwd(); ; dir = dirname(dir)) {
		dirs.push(join(dir, ".omp", "agents"));
		if (dirname(dir) === dir) break;
	}
	const named = new RegExp(`^name:\\s*["']?${agent}["']?\\s*$`, "m");
	return dirs.some(
		(dir) =>
			existsSync(dir) &&
			readdirSync(dir).some((f) => f === `${agent}.md` || (f.endsWith(".md") && named.test(readFileSync(join(dir, f), "utf8")))),
	);
}

function resolve({ budget, chosen, keep }) {
	const models = usableModels();
	const before = globalConfig();
	const roles = { ...before[KEYS.role] };
	const agents = { ...before[KEYS.agent] };
	const targetOf = (role) => ROLES[role].pin ?? BUDGETS[budget][ROLES[role].tier];
	const changes = [];
	const notes = [];

	for (const name of [...Object.keys(chosen.role), ...keep.role]) {
		if (Object.hasOwn(OMP_OWNED, name)) throw new Error(OMP_OWNED[name]);
		if (!Object.hasOwn(ROLES, name)) throw new Error(`unknown role ${name}, expected one of ${Object.keys(ROLES).join(", ")}`);
	}
	for (const name of [...Object.keys(chosen.agent), ...keep.agent]) {
		if (Object.hasOwn(AGENTS, name) || (keep.agent.has(name) && RETIRED.includes(name))) continue;
		throw new Error(`unknown agent ${name}, pstack maps only ${Object.keys(AGENTS).join(", ")}`);
	}

	// Sets one entry to the user's choice or the recommendation, unless the user keeps what is there.
	function settle(kind, record, name, recommended, reason) {
		const current = record[name];
		const choice = chosen[kind][name];
		const value = choice ?? recommended;
		if (current === value) return;
		if (keep[kind].has(name) && choice === undefined) {
			changes.push(`- ${kind} ${name}: kept ${current ?? "unset"}, recommended ${value ?? "(removed)"}: ${reason}`);
			return;
		}
		changes.push(`- ${kind} ${name}: ${current ?? "unset"} -> ${value ?? "(removed)"}: ${choice === undefined ? reason : "your choice"}`);
		if (value === undefined) delete record[name];
		else record[name] = value;
	}

	for (const [name, value] of Object.entries(chosen.role)) {
		chosen.role[name] = checkChoice(`--role ${name}=${value}`, value, targetOf(name), models, roles);
	}
	for (const [name, spec] of Object.entries(ROLES)) {
		const target = targetOf(name);
		const model = pick(models, spec);
		if (!model) {
			settle("role", roles, name, roles[name], "");
			notes.push(`${name}: no usable model is one that pstack knows, so it recommends none; choose one with --role ${name}=<provider>/<model>`);
			continue;
		}
		const recommended = withEffort(model, target);
		const now = modelOfRole(name, roles, models);
		let reason = `${nameOf(model)} is the ${spec.tier} model here for ${spec.use}`;
		if (roles[name] && !now) reason = `the current model is not in the usable catalog, and ${reason}`;
		else if (roles[name] && now === model) reason = `${target} is what the ${spec.pin ? "role" : `${budget} budget`} asks of ${nameOf(model)}`;
		settle("role", roles, name, recommended, reason);
		const effort = split(recommended).effort;
		if (roles[name] === recommended && effort !== target) {
			notes.push(`${name}: ${nameOf(model)} has ${effort ?? "no effort level"} at or below the ${target} that the budget asks for`);
		}
	}
	checkAliases(roles, Object.keys(chosen.role));

	for (const [name, value] of Object.entries(chosen.agent)) {
		chosen.agent[name] = checkChoice(`--agent ${name}=${value}`, value, targetOf(AGENTS[name].like), models, roles);
	}
	for (const [name, { value, use }] of Object.entries(AGENTS)) {
		if (value) settle("agent", agents, name, value, `pstack runs ${use} on ${value}`);
	}

	// After `reviewer` is settled, because the second opinion has to differ from the model it really gets. When that
	// can't be told, a second opinion that works stays, and otherwise the strong model stands in for the reviewer's.
	const reviewer = modelOf(agents.reviewer, roles, models);
	const other = () => modelOf(agents["security-reviewer"], roles, models);
	const first = reviewer ?? modelOfRole("slow", roles, models) ?? pick(models, ROLES.slow);
	const second = first && pick(models, ROLES.slow, familyOf(first));
	let recommended = "@slow";
	let reason = "no known model of another family is usable, so it reviews on the strong one";
	if (!reviewer && other()) recommended = agents["security-reviewer"];
	else if (second) {
		recommended = withEffort(second, targetOf("slow"));
		reason = `the second opinion has to come from another family than ${nameOf(first)}, which reviews`;
	}
	settle("agent", agents, "security-reviewer", recommended, reason);
	if (!reviewer || !other()) {
		notes.push("reviewer or security-reviewer leads to no usable model, so nothing shows that the panel has an independent second opinion");
	} else if (familyOf(reviewer) === familyOf(other())) {
		notes.push(
			`the panel has no independent second opinion: reviewer (${nameOf(reviewer)}) and security-reviewer (${nameOf(other())}) are both ${familyOf(reviewer)} models`,
		);
	}

	const retired = RETIRED.filter((name) => Object.hasOwn(agents, name));
	if (retired.length) {
		const agentDir = omp("config", "path").trim();
		for (const name of retired) {
			if (!isDefined(name, agentDir)) settle("agent", agents, name, undefined, "omp has no agent of this name, and pstack no longer uses it");
		}
	}

	// `omp config set` writes the user's file, and a project's file or an environment variable goes before it.
	for (const [kind, names] of [["role", Object.keys(ROLES)], ["agent", Object.keys(AGENTS)]]) {
		const effective = effectiveConfig(KEYS[kind]);
		for (const name of names) {
			if (effective[name] === before[KEYS[kind]][name]) continue;
			notes.push(`${kind} ${name}: the project's .omp/config.yml or the environment sets ${effective[name]}, which goes before what this writes`);
		}
	}
	return { before, roles, agents, changes, notes };
}

function table(roles, agents) {
	const rows = [["role", "model", "used for"]];
	for (const [name, { use }] of Object.entries(ROLES)) rows.push([name, roles[name] ?? "unset", use]);
	for (const [name, value] of Object.entries(roles)) {
		if (!Object.hasOwn(ROLES, name)) rows.push([name, value, "not pstack's, never changed"]);
	}
	rows.push(["", "", ""], ["agent", "model", "used for"]);
	for (const [name, { use }] of Object.entries(AGENTS)) rows.push([name, agents[name] ?? "unset", use]);
	for (const [name, value] of Object.entries(agents)) {
		if (!Object.hasOwn(AGENTS, name)) rows.push([name, value, "not pstack's"]);
	}
	const shown = rows.map(([name, value, use]) => {
		const alias = typeof value === "string" && value.startsWith("@") ? roles[split(value).base.slice(1)] : null;
		return [name, alias ? `${value} = ${alias}` : String(value), use];
	});
	const width = (i) => Math.max(...shown.map((row) => row[i].length)) + 2;
	return shown.map(([name, value, use]) => `${name.padEnd(width(0))}${value.padEnd(width(1))}${use}`.trimEnd()).join("\n");
}

function parse(argv) {
	const args = { budget: null, dryRun: false, show: false, chosen: { role: {}, agent: {} }, keep: { role: new Set(), agent: new Set() } };
	for (let i = 0; i < argv.length; i++) {
		const flag = argv[i];
		if (flag === "--dry-run") args.dryRun = true;
		else if (flag === "--show") args.show = true;
		else if (flag === "--budget") args.budget = argv[++i];
		else if (flag === "--keep-role" || flag === "--keep-agent") {
			const name = argv[++i];
			if (!name) throw new Error(`${flag} expects a name`);
			args.keep[flag.slice("--keep-".length)].add(name);
		} else if (flag === "--role" || flag === "--agent") {
			const [, name, value] = argv[++i]?.match(/^\s*([^=\s]+)\s*=\s*(\S.*?)\s*$/) ?? [];
			if (!name) throw new Error(`${flag} expects name=value, got ${JSON.stringify(argv[i] ?? "")}`);
			args.chosen[flag.slice(2)][name] = value;
		} else throw new Error(`unknown argument ${flag}`);
	}
	if (!args.show && !Object.hasOwn(BUDGETS, args.budget ?? "")) {
		throw new Error(`--budget must be one of ${Object.keys(BUDGETS).join(", ")}`);
	}
	return args;
}

function main(argv) {
	const args = parse(argv);
	if (args.show) {
		console.log(table(effectiveConfig(KEYS.role), effectiveConfig(KEYS.agent)));
		return;
	}

	const { before, roles, agents, changes, notes } = resolve(args);
	console.log(table(roles, agents));
	if (changes.length) console.log(`\nchanges:\n${changes.join("\n")}`);
	if (notes.length) console.log(`\nnotes:\n${notes.map((note) => `- ${note}`).join("\n")}`);
	if (args.dryRun) {
		console.log("\ndry run, nothing written");
		return;
	}

	const written = [];
	for (const [key, record] of [[KEYS.role, roles], [KEYS.agent, agents]]) {
		if (isDeepStrictEqual(before[key], record)) continue;
		try {
			omp("config", "set", key, JSON.stringify(record));
		} catch (err) {
			const done = written.length ? `${written.join()} was written but ` : "";
			throw new Error(`${done}${key} failed; run the same command again to finish: ${err.message}`);
		}
		written.push(key);
	}
	console.log(written.length ? `\nwrote ${written.join(" and ")} to ${omp("config", "path").trim()}/config.yml` : "\nnothing to change");
}

try {
	main(process.argv.slice(2));
} catch (err) {
	console.error(`apply-models: ${err.message}`);
	process.exit(1);
}
