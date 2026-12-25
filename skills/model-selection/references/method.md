# How pick-model ranks

For whoever changes the command or needs to defend a choice.

## From sources to a choice

1. **Join.** Each source names models its own way. `names.ts` turns a name into the ID that models.dev gives the model, by rules that hold for every lab, and splits off the effort level. `--list unmatched` shows the names that fit no model on sale. A result that doesn't say its effort level is never given to one.
2. **Quality.** Few pairs ran the same benchmarks, so `fit.ts` fits an item response model: each pair has one ability, and each benchmark a difficulty and a slope. Epoch AI's [Capabilities Index](https://epoch.ai/data/eci-documentation/methodology) links benchmarks the same way. The quality shown is the success rate that the pair's ability gives on the kind's main benchmark. A score over 95% or under 5% says only "at least" or "at most".
3. **Cost, time and tokens.** Tasks differ in size between benchmarks, and pairs differ in thrift. `fit.ts` separates the two, and gives each pair's amount for one task of the kind's reference benchmark. DeepSWE's costs are its token counts at today's prices, cache reads included. The other costs are as reported. An amount without a direct measurement is estimated and marked `~`.
4. **Per completed task.** Cost and time per attempt, divided by the success rate.
5. **The pick.** Among the pairs at or above the bar, the least of cost plus the price of the wait. Pairs within 20% of it count as equal. Of those it takes the lowest effort level, and at the same level the pair that more benchmarks measured.

## Choices behind the defaults

| Default | Why |
|---|---|
| Bars at 60, 80, 90 and 97% of the best measured quality | A bar relative to the best keeps its meaning when benchmarks get harder or models get better |
| At least two benchmarks from `hard` up | One lucky benchmark is enough to mislead when a mistake is costly |
| $33.54 for an hour's wait | The mean hourly wage in the United States, as [this study](https://arxiv.org/abs/2610.34491) prices an agent's time. Waiting often outweighs the API bill |
| A plan counts as a tenth of the list price | [Published measurements](https://wokey.ai/claude-max-limits) put the use that a plan includes at ten times its price or more. The tenth keeps quota from looking free. `provider=SHARE` sets your own |
| A vendor's own results are shown, never counted | A lab chooses what it publishes about its own model |
| A competitor's benchmark counts half | The numbers are useful, and the publisher has an interest |

Effort levels aren't calibrated between labs, and a benchmark measures a model together with its harness. Both are reasons to trust a gap of ten points and to test a gap of three.

## Change it

- **To add a benchmark,** put it in `BENCHMARKS` in `scripts/kinds.ts` with its column names, and to the kinds it stands for. Prefer one that reports the effort level, that others than the model's maker run, and that the best pairs don't solve completely. [Epoch AI reviews many](https://epoch.ai/benchmarks/reviews).
- **To add a source,** write a parser and an entry to `SOURCES` in `scripts/sources.ts`, with how long its answer keeps. Read its terms first: some forbid programs or republishing.
- **When a source changes its format,** the command says which source and what is missing. Put the new form into `scripts/samples.ts`, see a test fail, then fix the parser.

Run `node --test` in `scripts/`. The tests don't use the network.
