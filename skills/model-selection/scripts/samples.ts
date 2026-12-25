/** Small samples of what the sources answered on 2026-12-25, for the tests. */
import { deflateRawSync } from "node:zlib";

/** A ZIP archive, as Epoch AI serves its CSV files. */
export function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
	const [bodies, directory]: [Buffer[], Buffer[]] = [[], []];
	let at = 0;
	for (const [name, text] of Object.entries(files)) {
		const [title, data] = [Buffer.from(name), deflateRawSync(text)];
		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(title.length, 26);
		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(8, 10);
		central.writeUInt32LE(data.length, 20);
		central.writeUInt16LE(title.length, 28);
		central.writeUInt32LE(at, 42);
		bodies.push(local, title, data);
		directory.push(central, title);
		at += 30 + title.length + data.length;
	}
	const listing = Buffer.concat(directory);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(Object.keys(files).length, 10);
	end.writeUInt32LE(listing.length, 12);
	end.writeUInt32LE(at, 16);
	return new Uint8Array(Buffer.concat([...bodies, listing, end]));
}

export const EPOCH = {
	"benchmark_metadata.csv": `benchmark,in_eci,source_file,score_column,scale,random_baseline,score_ceiling,release_date,superseded_by
MirrorCode,True,mirrorcode.csv,Best score (across scorers),1.0,0.0,1.0,2026-06-26,
Furniture Assembly,True,furniture_assembly.csv,Best score (across scorers),1.0,0.3,1.0,2026-09-23,
CursorBench,False,,,1.0,0.0,1.0,2026-03-11,
`,
	"model_metadata.csv": `model_version,model_group,date,display_name,organization,country,accessibility,training_compute_flop
claude-opus-5-5_medium,Claude Opus 5.5,2026-09-22,Claude Opus 5.5 (medium),Anthropic,United States of America,API access,
kimi-k3.1-pro-together_max,Kimi K3.1 Pro,2026-10-23,"Kimi K3.1 Pro (Together, max)",Moonshot,China,Open weights (restricted use),2.0001e+25
`,
	"cursorbench_external.csv": `Model version,Score,Reasoning level,Cost per task,Tokens per task,Steps per task,Release date,Organization,Country,Training compute (FLOP),Training compute notes,Name,Rank,Source,Notes
claude-opus-5-5_max,0.5810000000000001,Max,11.88,213070,144,2026-09-22,Anthropic,United States of America,,,Claude Opus 5.5 Max,8,https://cursor.com/cursorbench,
claude-opus-5-5_low,0.42700000000000005,Low,1.43,19497,32,2026-09-22,Anthropic,United States of America,,,Opus 5.5 Low,30,https://cursor.com/cursorbench,
grok-4.7_high,0.46,High,6.88,65850,84,2026-09-21,xAI,United States of America,,,Grok 4.7 High,26,https://cursor.com/cursorbench,
`,
	"furniture_assembly.csv": `Model version,mean_score,Best score (across scorers),Release date,Organization,Country,Training compute (FLOP),Training compute notes,stderr,Log viewer,Logs,Started at,id
claude-opus-5-5_max,0.8,0.8,2026-09-22,Anthropic,United States of America,,"one ""quoted"" note,
on two lines",0.02,,,2026-09-24T23:14:51.000Z,a1
kimi-k3.1-pro-together_max,0.3,,2026-10-23,Moonshot,China,,,0.02,,,2026-10-24T23:14:51.000Z,a2
`,
};

export const DEEPSWE = {
	generated_at: "2026-09-22T06:27:15.860279+00:00",
	rows: [
		{
			model: "gpt-5-6-luna",
			reasoning_effort: "max",
			pass_rate: 0.671875,
			mean_cost_usd: 3.028116810267857,
			mean_duration_seconds: 1122.9470243995536,
			mean_output_tokens: 73399.70758928571,
			mean_input_tokens: 15443718.330357144,
			mean_cache_tokens: 14666893,
		},
		{ model: "kimi-k2-7-code", reasoning_effort: null, pass_rate: 0.305, mean_cost_usd: 2.8, mean_duration_seconds: 2163, mean_output_tokens: null },
	],
};

export const VULCAN = `rank,model,lab,harness,effort,best_effort,n,combined_33,combined_33_se,code_quality,passed,mean_minutes,mean_usd,mean_raw_tokens,median_output_tokens,mean_output_tokens,report,protocol,passed_of,combined_timeouts_zero
3,Grok 4.7,xAI,Cursor,extra-high,True,23,93.1465,0.3240,84.3544,23,28.4804,,3938126.9,86932.0,84468.7,benchmarks/swe-v4-grok47-cursor-v320.html,code-quality-maintenance-v3.20,23,
60,Opus 5.5,Anthropic,Claude Code,low,False,23,86.3631,1.3003,72.5336,17,13.6903,1.695309,2771589.6,16167.0,29314.5,benchmarks/swe-v4-opus55-v315.html,code-quality-maintenance-v3.15,23,
71,GPT-5.6 Luna,OpenAI,Codex,max,True,23,84.1469,1.3494,65.3505,19,44.0992,0.448386,11882951.7,59554.0,110535.3,benchmarks/swe-v4-gpt55-luna-v35.html,code-quality-maintenance-v3.5,23,
`;

/**
 * The shape is Artificial Analysis' own and the numbers are invented, because the free API's terms are for internal use:
 * https://artificialanalysis.ai/data-api
 */
export const ANALYSIS = {
	tier: "free",
	intelligence_index_version: 5.1,
	pagination: { page: 1, page_size: 200, total_pages: 1, has_more: false },
	data: [
		{
			id: "cd684ea4-b475-4269-b001-d469d06d8a7a",
			name: "GLM-5.3 (Max)",
			slug: "glm-5-3",
			release_date: "2026-08-18",
			model_creator: { id: "67437eb6", name: "Z.ai", color: "#1c7ff8" },
			evaluations: { artificial_analysis_intelligence_index: 40 },
			artificial_analysis_intelligence_index_cost: { total_cost: 1000, cost_per_task: { total_cost: 1.5 } },
			pricing: { price_1m_input_tokens: 1.4, price_1m_output_tokens: 4.4 },
			performance_v3: { mean_output_tokens_per_second: 50, mean_time_to_first_token_seconds: 2 },
		},
	],
};

const effort = (...values: string[]) => [{ type: "effort", values }];
export const MODELS_DEV = {
	anthropic: {
		id: "anthropic",
		models: {
			"claude-opus-5-5": {
				id: "claude-opus-5-5",
				family: "claude-opus",
				canonical_model_id: "anthropic/claude-opus-5-5",
				reasoning_options: effort("low", "medium", "high", "xhigh", "max"),
				tool_call: true,
				modalities: { input: ["text", "image", "pdf"], output: ["text"] },
				limit: { context: 1000000, output: 128000 },
				cost: { input: 4, output: 20, cache_read: 0.2, cache_write: 5 },
			},
		},
	},
	openai: {
		id: "openai",
		models: {
			"gpt-5.6-luna": {
				id: "gpt-5.6-luna",
				family: "gpt-luna",
				canonical_model_id: "openai/gpt-5.6-luna",
				reasoning_options: effort("low", "medium", "high", "xhigh", "max"),
				tool_call: true,
				modalities: { input: ["text", "image"], output: ["text"] },
				limit: { context: 1050000, output: 128000 },
				cost: {
					input: 0.2,
					output: 1.2,
					cache_read: 0.02,
					tiers: [{ input: 0.4, output: 1.8, cache_read: 0.04, tier: { type: "context", size: 272000 } }],
				},
			},
			"gpt-image-3": {
				id: "gpt-image-3",
				canonical_model_id: "openai/gpt-image-3",
				modalities: { input: ["text"], output: ["image"] },
				limit: { context: 0, output: 0 },
			},
		},
	},
	moonshotai: {
		id: "moonshotai",
		models: {
			"kimi-k3.1-pro": {
				id: "kimi-k3.1-pro",
				canonical_model_id: "moonshotai/kimi-k3.1-pro",
				reasoning_options: effort("low", "high", "max"),
				tool_call: true,
				modalities: { input: ["text", "image"], output: ["text"] },
				limit: { context: 1048576, output: 1048576 },
				cost: { input: 2, output: 8, cache_read: 0.2 },
			},
		},
	},
	deepseek: {
		id: "deepseek",
		models: {
			"deepseek-flash": {
				id: "deepseek-flash",
				family: "deepseek-flash",
				canonical_model_id: "deepseek/deepseek-v4.1-flash-1214",
				reasoning_options: effort("low", "high", "max"),
				tool_call: true,
				modalities: { input: ["text"], output: ["text"] },
				limit: { context: 1000000, output: 384000 },
				cost: { input: 0.15, output: 0.6, cache_read: 0.003 },
			},
		},
	},
	xai: {
		id: "xai",
		models: {
			"grok-4.7": {
				id: "grok-4.7",
				canonical_model_id: "xai/grok-4.7",
				reasoning_options: effort("low", "medium", "high", "xhigh"),
				tool_call: true,
				modalities: { input: ["text", "image"], output: ["text"] },
				limit: { context: 500000, output: 500000 },
				cost: { input: 2, output: 6, cache_read: 0.5 },
			},
		},
	},
};

/** What `omp models --json` prints, for a user with two providers. */
export const OMP = {
	models: [
		{
			provider: "anthropic",
			kind: "chat",
			id: "claude-opus-5-5",
			selector: "anthropic/claude-opus-5-5",
			thinking: ["low", "medium", "high", "xhigh", "max"],
			input: ["text", "image"],
			contextWindow: 1000000,
			cost: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
		},
		{
			provider: "openai-codex",
			kind: "chat",
			id: "gpt-5.6-luna",
			selector: "openai-codex/gpt-5.6-luna",
			thinking: ["low", "medium", "high", "xhigh", "max"],
			input: ["text", "image"],
			contextWindow: 272000,
			cost: { input: 0.2, output: 1.2, cacheRead: 0.02, cacheWrite: 0.25 },
		},
		{ provider: "openai-codex", kind: "chat", id: "gpt-3.5-turbo", selector: "openai-codex/gpt-3.5-turbo", thinking: null, input: ["text"] },
	],
};
