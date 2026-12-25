# OpenAI

**What effort does.** It steers how much the model reasons. Reasoning tokens are hidden, billed as output, and take room in the context. The model also adapts within a level, and spends less on an easy task. OpenAI advises against raising effort as the first way to recover quality. Improve the prompt and the check first.

**Levels.** Each model takes its own subset of `none` to `max`. Newer ones refuse `none`, and the default is usually `medium`. OpenAI advises `xhigh` only where your own evals show a clear gain. Some models also have a pro mode, which the ranking treats as a model of its own. With persistent reasoning, a model can work on one task for up to a day.

**Traps**

- Above a context threshold, the whole request pays the long rate, output included, and cached input counts toward the threshold. Give `--context` when an agent's history grows that far.
- Newer models charge for cache writes. Reads are the cheapest part of an agent's bill, and one changed token early in the prompt loses them.
- Changing the effort level can change the prefix, and so miss the cache. The Responses API has a configuration update that avoids it.
- An output limit that is too small ends the response during reasoning: you pay and don't get an answer.
- Some models call functions only through the Responses API, and some levels work only there.
- A Codex login and an API key are different providers in most harnesses, with different limits. Pass the one on your plan to `--subscription`.

**Official pages:** [models](https://developers.openai.com/api/docs/models), [reasoning](https://developers.openai.com/api/docs/guides/reasoning), [prices](https://developers.openai.com/api/docs/pricing), [prompt caching](https://developers.openai.com/api/docs/guides/prompt-caching).
