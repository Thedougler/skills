// Run: node --test names.test.ts
// The names are as the sources wrote them on 2026-12-25.
import assert from "node:assert/strict";
import { test } from "node:test";
import { joiner, splitEffort } from "./names.ts";

const catalogue = [
	{ key: "claude-opus-5-5", lab: "anthropic" },
	{ key: "gpt-6-1-sol", lab: "openai" },
	{ key: "deepseek-v4-1-flash-1017", lab: "deepseek" },
	{ key: "deepseek-v4-1-flash-1214", lab: "deepseek" },
	{ key: "mistral-large-4", lab: "mistral" },
];

test("one model joins across sources that name it differently, and a doubtful name joins nothing", () => {
	const join = joiner(catalogue);
	for (const [name, lab] of [["claude-opus-5-5"], ["Opus 5.5", "Anthropic"], ["anthropic/claude-opus-5.5"], ["claude-opus-5-5-20260922"]])
		assert.equal(join([name as string], lab), "claude-opus-5-5", name);
	assert.equal(join(["mistral-large-4-0"]), "mistral-large-4");
	assert.equal(join(["together-build-7", "GPT-6.1 Sol"]), "gpt-6-1-sol", "an alias from the source's own metadata");
	assert.equal(join(["DeepSeek V4.1 Flash"], "DeepSeek"), null, "two snapshots fit");
	assert.equal(join(["Opus 5"], "Anthropic"), null, "a different model with a similar name");
	assert.equal(join(["Sol", "6.1"], "OpenAI"), null, "a nickname without its version");
});

test("the effort level comes off the name and stays with the result", () => {
	assert.deepEqual(splitEffort("claude-opus-5-5_xhigh"), { name: "claude-opus-5-5", effort: "xhigh" });
	assert.deepEqual(splitEffort("Gemini 4 Neon", "Extra High"), { name: "Gemini 4 Neon", effort: "xhigh" });
	assert.deepEqual(splitEffort("GLM-5.3 (Max, Default Fallback)"), { name: "GLM-5.3", effort: "max" });
	assert.deepEqual(splitEffort("gpt-6-astra_promax"), { name: "gpt-6-astra-pro", effort: "max" });
	assert.deepEqual(splitEffort("claude-opus-5-5_unknown"), { name: "claude-opus-5-5", effort: "unknown" });
	assert.deepEqual(splitEffort("GPT-6.1 Terra (Non-reasoning)"), { name: "GPT-6.1 Terra", effort: "none" });
	assert.deepEqual(splitEffort("MiniMax-M3 (Reasoning)"), { name: "MiniMax-M3", effort: undefined }, "on, at no named level");
	assert.deepEqual(splitEffort("mimo-v2.6-pro"), { name: "mimo-v2.6-pro", effort: undefined });
});
