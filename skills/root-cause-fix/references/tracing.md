# Tracing a problem to its root

## Contents

- The causal chain
- Several causes at once
- Techniques
- Chains by domain: code, config and infra drift, flaky tests, data, dependencies, performance

## The causal chain

Write the chain as numbered links, each with the evidence that proves it:

```text
1. Symptom: invoice shows $50.96, expected $50.97      (user report, repro test)
2. invoiceTotal() sums 0.15 * 19.99 * 3 as floats      (src/invoice.js:12, logged value 50.9649999…)
3. Prices are stored as float dollars everywhere        (src/cart.js, src/refunds.js, schema)
4. Root: money has no exact type; nothing stops float math on it
```

Each step down asks either "why did this happen?" or "what allowed that?". "Why" finds the mechanism; "what allowed" finds the missing check, the duplicated source of truth or the hidden dependency. The root is usually found by the second kind of question.

Stop when the "can it come back by any route?" test from `SKILL.md` passes. Five links is a rule of thumb, not a target; stop when you reach the root, whether that is two links down or eight.

## Several causes at once

Many failures need several conditions at once (each necessary, only jointly sufficient). A single "why" chain picks one branch and misses the others. When more than one condition had to hold:

- Draw a small fault tree: the symptom at the top, joined by **AND** (all needed) or **OR** (any one is enough) to the conditions below it.
- Each OR branch is a separate route back to the symptom: it needs its own fix or guard.
- An AND branch can be broken at any one condition, so break it at the condition that makes the class impossible, and consider guarding a second one for depth.

## Techniques

- **Bisect**: when the problem appeared between two known states, automate the check and run `git bisect run <check>`. The first bad commit names the change, not always the root: ask what that change exposed.
- **History**: `git log -S'<string>'`, `git log -p -- <file>`, `git blame` on the line. Read the commit message and the linked issue; the original reason often shows the assumption that broke.
- **Differential run**: same input through two versions, two configs or two environments, and diff the outputs, the rendered config or the environment variables. The first difference points at the cause.
- **Boundary logging**: log at the boundaries between components with a unique tag (`[RCF-1a2b]`) so the first wrong value is visible and the logs are easy to remove.
- **Minimise**: cut inputs, steps and config one at a time while the loop stays red; what remains is load-bearing.
- **Ask the reverse**: "how is this ever right?" often finds the hidden condition (an order, a default, a time of day) that usually holds.

## Chains by domain

### Code

The proximate cause is usually a line; the root is usually a representation or a contract. Look for: a type that admits invalid values, the same rule computed in several places, an unchecked assumption about input, an error swallowed upstream, a default that hides a missing value. Class search: the same function, operator or API used elsewhere; copies of the same logic.

### Config and infrastructure drift

The symptom differs between environments or appears after a deploy. Look for: the same value defined in more than one place, hand edits on a host, a renamed key that one consumer did not follow, a silent default when a key is missing, templates rendered differently per environment. Diff the fully rendered config per environment (for example `docker compose config`, `kubectl diff`, `helm template`, `terraform plan`) rather than reading the sources. The root is almost always a missing single source of truth or a missing validation; the class is every other key and every other environment.

### Flaky tests

A flaky test is a deterministic test of a non-deterministic input. Find the input:

- **Time**: wall clock, time zones, day of week, month end, daylight saving. Look for direct calls to the clock.
- **Order**: test order, hash or set iteration order, file listing order.
- **Shared state**: module globals, caches, singletons, database rows, temp files, environment variables left by an earlier test.
- **Concurrency**: races, unawaited async work, thread pools.
- **External**: network, ports, other services, the filesystem.
- **Randomness**: unseeded random values.

Raise the reproduction rate (run the test in a loop, shuffle the order, fake the clock to a weekend or midnight, run in parallel) until it fails reliably, then trace. The root is the hidden input; the fix injects or controls it; the class is every other test and every other piece of code that reads the same input directly.

### Data

Bad data in storage is a symptom. Find what wrote it (the code path, the import, the migration, the manual edit) and why nothing rejected it. Fix the writer, add a constraint or validation at the boundary, then repair the existing data with a script that is checked in, not a hand edit.

### Dependencies and upgrades

Read the dependency's changelog and diff between the two versions. The root is usually our reliance on undocumented behaviour or a missing contract. Fix our code to the documented behaviour and add a contract test at the boundary; pin only as a labelled mitigation.

### Performance

Measure first: a baseline timing, a profile, a query plan. The root is usually an algorithm, an N+1 pattern, missing indexing or unbounded work. Guard it with a benchmark or a budget check in CI where the project supports one.
