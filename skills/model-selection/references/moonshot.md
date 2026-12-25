# Moonshot AI (Kimi)

**What effort does.** `reasoning_effort` steers how deep Kimi reasons. The newer flagship models always reason.

**Levels.** `low`, `high` and `max`, with `max` as the default. An agent without a level runs at the most expensive one, and most published scores are at `max` too. When the ranking shows the lower levels as not measured, compare them on your own task before you pay for `max`.

**Traps**

- Earlier reasoning stays in the context and is billed on every later turn. A long agent run costs more than its answers suggest.
- The harness must return the whole assistant message, reasoning and tool calls included.
- Reasoning counts toward `max_tokens`. A small limit cuts the answer off.
- The cache has a short and a long lifetime with different write prices. The long one is cheaper overall when more than a few minutes pass between turns.
- Many providers host the same open weights, at different prices and speeds.

**Official pages:** [reasoning effort](https://platform.kimi.ai/docs/guide/use-reasoning-effort), [thinking models](https://platform.kimi.ai/docs/guide/use-thinking-models), [prices](https://platform.kimi.ai/docs/pricing/chat), [caching](https://platform.kimi.ai/docs/guide/context-caching).
