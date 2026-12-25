# xAI

**What effort does.** It steers how much Grok reasons before it answers. On the multi-agent models the same field sets how many agents work together, which multiplies the tokens.

**Levels.** Newer models take `low` to `xhigh` and default to `high`. Most can't turn reasoning off, and refuse `none`.

**Traps**

- Above the long-context size, the whole request pays a higher rate. Agents get there in long sessions, so give `--context`.
- Each server has its own cache. A harness that doesn't send `prompt_cache_key` hits it less often, and then pays more than the ranking says.
- The model works best when it gets its encrypted reasoning back each turn. Without it, the API still answers 200, and the results get worse. Chat Completions has no field for it, so an agent should use the Responses API.
- Faster service tiers cost a multiple of the listed price.
- An alias moves to the next version by itself. Pin the full ID when you want the pair that you measured.
- Cursor and xAI belong together, so this skill counts CursorBench's Grok scores as the vendor's own.

**Official pages:** [models](https://docs.grok.com/developers/models), [reasoning](https://docs.grok.com/developers/model-capabilities/text/reasoning), [prices](https://docs.grok.com/developers/pricing), [cache hits](https://docs.grok.com/developers/advanced-api-usage/prompt-caching/maximizing-cache-hits).
