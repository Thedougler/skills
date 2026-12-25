# Research

How to research a one-way door so the decision holds for years.

## Sources, in order of trust

1. **Primary**: what the owner publishes. That is the official documentation, specifications and standards, licence files, the maintainers' own statements and the project's own repository (releases, changelog, issues, roadmap).
2. **Ecosystem data**: what others record about it. Look at download trends and release history in the package registry, and at security advisory databases. Platform vendors publish guidance too.
3. **Experience reports**: postmortems, migration write-ups, conference talks by people who ran it in production. Good for gotchas. Weigh them by how close their context is to this project.
4. **Opinion**: blog posts, rankings, forum threads. Leads only, never a reason.

Follow every claim back to the source that owns it. Record the URL and the date you read it. Without web access, say so in the foundation doc. Mark each claim about a version, a status or compatibility as **unverified**.

## Finding candidates

Start from the need, not from names you know. Search for how the problem is solved today (current standards, what the platform vendor recommends, what mature projects of this kind use) and list every candidate that could meet the destination. Include the option the repo already uses as one candidate among the others, with no head start.

Drop candidates that fail a hard constraint or the top-ranked quality attribute. Keep at least two real contenders.

## Assessing a candidate

For each contender, find out:

- **Fit**: how well it serves the ranked quality attributes, shown with evidence rather than adjectives.
- **Maturity**: age, stable major version, track record in projects like this one.
- **Health**: whether it is actively maintained. Look at release cadence, recent activity, number of active maintainers, governance or backing, and how issues and security reports are handled.
- **Longevity**: whether it will still be supported. Look at who funds it, its licence history (recent licence changes are a warning), deprecation or end-of-life dates, and its long-term-support schedule.
- **Adoption**: how widely it is used for this kind of project. Look at how many people already know it, and at the quality of its documentation.
- **Compatibility**: with every other piece it will touch (below).
- **Cost of ownership**: operational burden, upgrade pain between majors, lock-in, money.

Warning signs:

- only one maintainer, or an archived or stalled repo
- frequent breaking changes
- a recent licence change
- a vendor-only feature that traps data
- documentation that trails the code
- "it works if you pin to an old version"

**Boring wins ties.** When two contenders both meet the goal, take the one that is more standard and better understood. Spend an innovation token only when the novel option buys something the destination ranks highly, and say which token it is.

## Checking the set

Choices are not independent. Build a compatibility matrix of every pair of chosen pieces that touch, and check each pair on:

- **Versions**: are the current supported versions compatible with each other, now and on their announced roadmaps?
- **Platforms**: does each piece support every target in the destination?
- **Runtime model**: threading, async model, memory model, process model.
- **Build tooling**: do they build together in one toolchain without hacks?
- **Licences**: is the combination allowed under the project's licence and distribution model?
- **Data formats and protocols**: do they speak to each other natively, or through glue that must be maintained?

A pair that is compatible only through a workaround is a risk for [PREMORTEM.md](PREMORTEM.md) and a candidate for a tracer bullet in step 7.

## Writing it down

Write the research for a one-way door into its ADR, with the options considered and why each lost. Cite the dated sources behind the decision. Longer research notes go where the repo keeps such notes (`docs/research/` if nowhere), linked from the ADR. Harness research from step 10 goes in the same place, with the harness's version, linked from the foundation doc's "Agent harness" section.
