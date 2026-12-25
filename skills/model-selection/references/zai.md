# Z.ai (GLM)

**What effort does.** `reasoning_effort` steers how deep GLM thinks. The default is `max`, so an agent without a level runs at the most expensive one.

**Levels.** Newer models have three real levels: `low`, `high` and `max`. The API refuses any other. The Coding Plan accepts the usual names and maps them instead: `medium` runs as `high`, and `xhigh` as `max`. So `medium` and `high` are the same setting there, and a benchmark's `high` is what your `medium` gets.

**Traps**

- The Coding Plan and the standard API have separate keys and separate billing. Name the plan's provider with `--subscription`.
- Newer models always think, and turning it off is an error on the API.
- GLM keeps its earlier reasoning in the context for coding work. The harness must return those blocks unchanged, or quality and cache hits drop.
- Caching is automatic, with nothing to set.
- Claude Code, for one, needs a suffix on the model's name for the full context.
- Z.ai recommends `max` for coding. Check that against the ranking: the price of a task at `max` can pass that of a stronger model at a low level.

**Official pages:** [prices](https://docs.z.ai/guides/overview/pricing), [effort](https://docs.z.ai/guides/capabilities/thinking), [thinking modes](https://docs.z.ai/guides/capabilities/thinking-mode), [Coding Plan models](https://docs.z.ai/devpack/latest-model), [caching](https://docs.z.ai/guides/capabilities/cache).
