# ADR format

Use the template here only when the "domain-modeling" skill is unavailable. Its format is the same. [Changed decisions](#changed-decisions) applies either way.

ADRs live in `docs/adr/`, numbered in sequence: `0001-slug.md`, `0002-slug.md`. Scan for the highest number and add one. Create the folder when the first ADR is written.

## Template

```md
# {Short title of the decision}

{1-3 sentences: the context, what was decided, and why it wins for this project's goal.}

## Considered Options

- {Option}: {why it lost, in a line}

## Consequences

- {What this commits the project to; what it rules out; what to watch.}
```

The value is the *why*. Write it in a few sentences. In a bootstrap, keep **Considered Options** for every one-way door: the research is the reason for the decision, and it stops the same alternative being re-proposed in six months. Add the dated sources behind the decision as a last line.

## What gets an ADR

A decision gets one when it is hard to reverse, a future reader would wonder why, and there was a real trade-off. In a bootstrap that means every one-way-door decision, every confirmed hard constraint (it is invisible in the code), and every deliberate departure from what the repo did before. Two-way doors get a line in `docs/foundation.md` instead.

## Changed decisions

When a decision changes, correct the ADR of its topic where it stands, so that it reads as if written today, and list the old approach under its Considered Options with why it was dropped. Add an ADR only for a topic that none covers. Git keeps the history.
