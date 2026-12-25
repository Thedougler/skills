# DeepSeek

**What effort does.** It steers how much the model thinks. Thinking is on by default, at `high`, and `none` turns it off.

**Levels.** The real levels are `low`, `high` and `max`. Other names are mapped to one of these, and not always the nearest: `medium` and `xhigh` can both run as `high`. Check the table on the thinking page before you pay for a step that isn't one.

**Traps**

- The API's model names are aliases. The model behind one changes, and older names can lead to the newest model. Benchmarks measure a dated snapshot, so a pair that ranks well may not be what the alias serves today. Look at the evidence's date and the pricing page.
- DeepSeek's own API charges half outside its peak hours, which are on the pricing page. The ranking doesn't count that. Work that can wait costs half.
- Cache reads on DeepSeek's own API cost very little. Other hosts of the same open weights often charge several times more for them, which can outweigh a lower input price. The ranking counts each provider's own rates.
- With tools in the request, the model needs the reasoning of all earlier turns back.

**Official pages:** [models and prices](https://api-docs.deepseek.com/quick_start/pricing), [thinking](https://api-docs.deepseek.com/guides/thinking_mode), [caching](https://api-docs.deepseek.com/guides/kv_cache).
