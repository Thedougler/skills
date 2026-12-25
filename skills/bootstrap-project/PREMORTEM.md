# Premortem

Go over the provisional foundation with the premortem and the footgun sweep, then give the verdict on what already exists.

## The premortem

Set the scene: it is a year from now and the project is in trouble because of its foundation. Write down every plausible story of how that happened. Good prompts:

- A dependency went unmaintained, changed licence, or broke compatibility with another piece.
- A target platform was added or changed and the stack could not follow.
- Data had to change shape and there was no migration path, or the save format had no version.
- Load, data size, or team size grew past what the architecture assumed.
- A security incident traced back to an early shortcut (secrets in the repo, no input validation, an auth scheme built by hand).
- Nobody could reproduce the build, or onboarding took days.
- Agents spent their sessions repairing the environment, guessing commands and following stale instructions, and little of them on the work.
- Leftovers of the template were taken for decisions, and new code was built on them.
- The test suite was slow, flaky, or tested implementation details, so it was ignored.
- A store, registry, or platform policy blocked distribution.
- Costs or operational burden exceeded what the maintainer can sustain.

For each story, write how likely and how bad it is, with the mitigation that goes into the foundation **now**. Each one ends as a mitigation in the plan, a changed decision, or the user's explicit acceptance of the risk.

## The footgun sweep

Footguns are the defaults that look fine on day one and hurt in month six. Sweep every chosen piece and every touching pair for:

- Defaults that are insecure, non-durable, or development-only and easy to release by accident.
- Version traps, such as an ecosystem mid-way through a major transition, a long-term-support line ending soon, or two pieces pinned to incompatible majors.
- Hidden coupling through global state, implicit configuration, magic file locations, or code generation that must be re-run.
- Platform edge cases: case-sensitive file systems, path separators, line endings, locale and time zone, clock skew, low-memory devices, small screens, slow networks.
- Data edge cases: empty, huge, duplicate, concurrent, partial, unicode, leap days, negative and zero amounts.
- Operational traps. Look for releases with no way to roll back and migrations that lock tables. Look too for logs that leak personal data, and for unbounded queues or caches.
- Licence traps, such as copyleft pulled in transitively, and assets, fonts or media without clear rights.

Use the research to find the gotchas reported by people who run these pieces in production. Look in issue trackers and migration guides, and in postmortems.

## The verdict on what exists

Skip this pass when the repo is empty. What a template brought and the harness configuration get their verdicts in steps 9 and 10, once the stack is decided, so a repo with only these counts as empty here.

**Capabilities first.** List what the existing project actually does that the user needs. Describe these user-facing capabilities and behaviours in the user's words rather than the code's. Confirm the list with the user. This list is what a rebuild must deliver, and it becomes the acceptance criteria in the foundation doc.

**Then judge each inventory item** from step 1 against the decided destination, without a head start for being there already:

- **Keep**: on merit, you would choose it for this goal today.
- **Replace**: something else serves the goal better. Say what, and why.
- **Remove**: it doesn't serve a confirmed goal.

**Then judge the foundation as a whole.** Recommend a **rebuild** when the foundation is unsound. That is so when the core technology is wrong for the goal, when the architecture fights the goal or lacks a coherent structure, or when there are so many replace verdicts that renovating means rewriting anyway. A rebuild means a fresh start on the decided foundation that delivers the confirmed capabilities, verified by new tests written against those capabilities.

Only the **salvage** comes across in a rebuild, and only where it passes on merit. It can include domain knowledge, real data and its formats, assets, and the capability list itself. Code and tests are not salvage by default. A test that pins down real, confirmed behaviour is a useful specification to rewrite against. Discard a test that mirrors implementation details, mocks everything, or doesn't assert any real behaviour. Expect a rebuilt project to be noticeably smaller than the one it replaces.

Recommend renovating in place only when the foundation itself gets keep verdicts and the problems are local. State the call plainly with its reasons, in the user's terms. The user decides, and their files are deleted or moved only on their explicit yes.
