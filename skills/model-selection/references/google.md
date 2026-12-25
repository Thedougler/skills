# Google

**What effort does.** Gemini calls it the thinking level. The model adjusts its thinking to each request, and the level sets how far it goes. Google points to the level, not to an output limit, as the way to get cheaper answers.

**Levels.** They differ by model: some go down to `minimal`, some stop at `high`, some reach `xhigh`. The default is often `high`, so an agent without a level already pays for a high one. Google warns that `xhigh` can overthink a simple prompt such as extraction, and use up the output limit. Read the `EFFORT` line before you raise it.

**Traps**

- Thinking tokens are billed as output.
- Some models charge more above a prompt size, and others don't. Give `--context`.
- Caching is automatic and best effort. It starts only above a minimum prompt size, and promises no lifetime. Google has announced a price for cache writes on newer models, so read the caching page before you count on it.
- The model needs its thought blocks and signatures back unchanged in later turns, to go on with its reasoning. Check that the harness returns them.
- Benchmarks and aggregators may list the same model under a preview name. `--list unmatched` shows what didn't join.

**Official pages:** [models](https://ai.google.dev/gemini-api/docs/models), [thinking](https://ai.google.dev/gemini-api/docs/thinking), [prices](https://ai.google.dev/gemini-api/docs/pricing), [caching](https://ai.google.dev/gemini-api/docs/caching).
