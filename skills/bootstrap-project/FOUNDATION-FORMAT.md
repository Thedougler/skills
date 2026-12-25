# Foundation doc format

`docs/foundation.md` is the **index** of the foundation: one place to see the whole of it at low resolution. Write each decision's reasoning in its ADR. Here, give a one-line gist that links to it. Limit the doc to what someone can read in five minutes.

```md
# Foundation

## Destination

{The goal in one or two sentences, independent of technology.}

- **Serves**: {who, where, on what}
- **Success**: {how we will know, at six months and at two years}
- **Quality attributes, ranked**: 1. {attribute} 2. {attribute} 3. {attribute}
- **Horizon**: {lifespan, growth, who maintains it}
- **Agent harnesses**: {each one in use, by whom, and where it runs}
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

## Template

{Only when the repo came from a template.}

- **Source**: {template and version}, {synced by what / no longer synced}. Project changes go through {the supported way}.
- **Verdicts**: {element}: keep / configure: {how} / remove, because {reason}.

## Agent harness

- **Always-loaded context**: {harness}: {before} to {after} tokens, {measured with what, or estimated}, {date}. Loaded in every session: {item}, because {reason}.
- **Proof**: {harness and version}: {task a fresh agent did}, {result}, {date} / **unproven**: {what, and the prompt that would prove it}.
- **Waiting for the user's yes**: {change}, because {reason}.
- **Research**: [{harness and version}]({path to the dated notes}).

| Area | Decision and why | Lives in |
| --- | --- | --- |
| {Context, skills, tools, permissions, environment, commands, hooks and checks} | {one line; name the harness where they differ} | {path in the repo} |

## Foundation work

{Ordered work that comes before features and that steps 9 and 10 have not done, each item small and checkable. Typically: CI that runs the project's commands, the test suite's fixtures and test data, configuration and secrets, observability, then a walking skeleton that runs end to end on the chosen stack. For a rebuild: then each capability to preserve, with its test.}

1. {Step}

## Next

{From the closing interview: what the user wants the project to achieve next, in order.}

- **Next step**: {one named step}

## Open questions

- {Question}. Recommended: {answer}.

## Sources

{Research notes and primary sources not already cited in an ADR, with the date read.}
```

Rules:

- Every one-way door in the table links an ADR. Every two-way door is one line with no ADR.
- This doc and the ADRs agree. If the two disagree, the ADR is wrong or the line is: fix one.
- No step-by-step setup commands: those belong in the README or scripts, where people run them and update them.
