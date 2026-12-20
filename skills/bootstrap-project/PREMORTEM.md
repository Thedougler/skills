# Premortem

Three passes over the provisional foundation: the premortem, the footgun sweep, and the verdict on what already exists.

## The premortem

Set the scene: it is a year from now, the project is in trouble, and the cause is in its foundation. Write down every plausible story of how that happened. Good prompts:

- A dependency went unmaintained, changed licence, or broke compatibility with another piece.
- A target platform was added or changed and the stack could not follow.
- Data had to change shape and there was no migration path, or the save format had no version.
- Load, data size, or team size grew past what the architecture assumed.
- A security incident traced back to an early shortcut (secrets in the repo, no input validation, an auth scheme built by hand).
- Nobody could reproduce the build, or onboarding took days.
- The test suite was slow, flaky, or tested implementation details, so it was ignored.
- A store, registry, or platform policy blocked distribution.
- Costs or operational burden exceeded what the maintainer can carry.

For each story: how likely, how bad, and the mitigation that lands **now**, in the foundation. Each one ends as a mitigation in the plan, a changed decision, or the user's explicit acceptance of the risk.

## The footgun sweep

Footguns are the defaults that look fine on day one and hurt in month six. Sweep every chosen piece and every touching pair for:

- Defaults that are insecure, non-durable, or development-only and easy to ship by accident.
- Version traps: an ecosystem mid-way through a major transition, a long-term-support line ending soon, two pieces pinned to incompatible majors.
- Hidden coupling: global state, implicit configuration, magic file locations, code generation that must be re-run.
- Platform edge cases: case-sensitive file systems, path separators, line endings, locale and time zone, clock skew, low-memory devices, small screens, slow networks.
- Data edge cases: empty, huge, duplicate, concurrent, partial, unicode, leap days, negative and zero amounts.
- Operational traps: no way to roll back, migrations that lock tables, logs that leak personal data, unbounded queues or caches.
- Licence traps: copyleft pulled in transitively, assets without clear rights, fonts and media.

Use the research to find the gotchas that the people who run these pieces in production report: issue trackers, migration guides, and postmortems are where they live.

## The verdict on what exists

Skip this pass when the repo is empty.

**Capabilities first.** List what the existing project actually does that the user needs: the user-facing capabilities and behaviours, in the user's words, not the code's. Confirm the list with the user. This list is what a rebuild must deliver, and it becomes the acceptance criteria in the foundation doc.

**Then judge each inventory item** from step 1 against the decided destination, with zero weight for being there already:

- **Keep**: it is what you would choose today, on merit, for this goal.
- **Replace**: something else serves the goal better. Say what, and why.
- **Remove**: it serves no confirmed goal.

**Then judge the foundation as a whole.** Recommend a **rebuild** when the foundation is unsound: the wrong core technology for the goal, an architecture that fights the goal, no coherent structure, or so many replace verdicts that renovating means rewriting anyway. A rebuild means a fresh start on the decided foundation that delivers the confirmed capabilities, verified by new tests written against those capabilities.

What a rebuild carries across is the **salvage**, and only things that pass on merit: domain knowledge, real data and its formats, assets, and the capability list itself. Code and tests are not salvage by default. A test that pins down real, confirmed behaviour is a useful specification to rewrite against; a test that mirrors the implementation, mocks everything, or asserts nothing meaningful is discarded. Expect a rebuilt project to be noticeably smaller than the one it replaces.

Recommend renovating in place only when the foundation itself earns keep verdicts and the problems are local. State the call plainly with its reasons, in the user's terms. The user decides; files are deleted or moved only on their explicit yes.
