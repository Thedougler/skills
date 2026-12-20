# ADR format

Use this only when the "domain-modeling" skill is unavailable; its format is the same.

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

The value is the *why*. Keep it short. In a bootstrap, keep **Considered Options** for every one-way door: the research is the reason the decision holds, and it stops the same alternative being re-proposed in six months. Add the dated sources that settled it as a last line.

## What gets an ADR

A decision earns one when it is hard to reverse, a future reader would wonder why, and there was a real trade-off. In a bootstrap that means every one-way-door decision, every confirmed hard constraint (it is invisible in the code), and every deliberate departure from what the repo did before. Two-way doors get a line in `docs/foundation.md` instead.

## When a decision changes

Write a new ADR for the new decision, list the old approach under its Considered Options with why it was dropped, and delete the old ADR. Git keeps it.
