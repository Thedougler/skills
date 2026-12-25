# Anthropic

**What effort does.** It steers all output: thinking, text, and how many tool calls the model makes and how long they are. It doesn't cap tokens, so a low level still thinks on a hard problem. Each model has its own calibration, which makes the same level a new setting after an upgrade: rank again.

**Levels.** `low` to `max`. Newer models default to `medium`, older ones to `high`, so an agent without a level can change when its model does. Always set it. Anthropic itself says that `max` often adds little over `xhigh`. At `low`, the smaller models are more likely to skip a search or a check in long agent prompts.

**Traps**

- Newer models use a tokenizer that makes about 30% more tokens of the same text. Compare costs per task, never per token, across that line.
- Cache reads cost a few percent of the input price, and the share differs by model. Writes cost more than input. An agent whose prompt prefix never changes pays mostly for reads.
- Changing the effort level between requests can empty the cache. Newer models can take the new level on a message, which keeps it.
- Most models charge one price up to the full context, but not all. The command counts the exception once you give `--context`.
- Thinking counts toward `max_tokens`. At high levels, a small limit cuts the answer off.
- On most newer models thinking can't be turned off, and asking for it is an error.

**Official pages:** [models](https://platform.claude.com/docs/en/models/overview), [effort](https://platform.claude.com/docs/en/build-with-claude/effort), [prices](https://platform.claude.com/docs/en/about-claude/pricing), [prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching).
