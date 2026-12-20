# Foundation doc format

`docs/foundation.md` is the **index** of the foundation: one place to see the whole of it at low resolution. Each decision's reasoning lives in its ADR; the foundation doc gists it in a line and links. Keep it short enough to read in five minutes.

```md
# Foundation

## Destination

{The goal in one or two sentences, independent of technology.}

- **Serves**: {who, where, on what}
- **Success**: {how we will know, at six months and at two years}
- **Quality attributes, ranked**: 1. {attribute} 2. {attribute} 3. {attribute}
- **Horizon**: {lifespan, growth, who maintains it}
- **Non-goals**: {what it is not}

## Constraints

- {Constraint}: {who or what imposes it}. [ADR](adr/000N-slug.md)

## Decisions

| Area | Decision | Door | Record |
| --- | --- | --- | --- |
| {Area} | {What was chosen, one line} | one-way | [ADR 000N](adr/000N-slug.md) |
| {Area} | {Boring default} | two-way | (this line) |

## Deferred

- **{Area}**: decide when {trigger}. Leaning: {current best guess, if any}.

## Compatibility

{The touching pairs from research, each with its verdict and how it was checked: by documentation, or proven by a tracer bullet. Mark anything unproven.}

## Risks

- **{Risk}**: {mitigation now} / accepted by {user} on {date}.

## Existing state

{Only when the repo was not empty.}

- **Verdict**: {rebuild / renovate}, because {reasons}.
- **Capabilities to preserve** (acceptance criteria for the new foundation):
  - {Capability, in the user's words}
- **Salvage**: {what carries across and why}
- **Inventory**: {item}: keep / replace with {x} / remove, because {reason}.

## Foundation work

{Ordered setup that comes before feature work, each item small and checkable. Typically: repository and toolchain pinning, one-command dev setup, formatting and linting, test harness, CI, configuration and secrets, observability, then a walking skeleton that runs end to end on the chosen stack. For a rebuild: then each capability to preserve, with its test.}

1. {Step}

## Open questions

- {Question}. Recommended: {answer}.

## Sources

{Research notes and primary sources not already cited in an ADR, with the date read.}
```

Rules:

- Every one-way door in the table links an ADR. Every two-way door is one line with no ADR.
- Nothing here contradicts an ADR. If the two disagree, the ADR is wrong or the line is: fix one.
- No step-by-step setup commands: those belong in the README or scripts, where they are run and stay current.
