# Building

How to fill a confirmed gap, or the uncovered part of a vendor skill, with a skill you write.

Build only after the routes in [SOURCING.md](SOURCING.md) have come back empty or every candidate failed the trust bar. Use the `skill-creator` skill for the structure, the test runs and the description tuning; this file adds what a technology skill needs on top.

## Ground it in primary sources

A built skill exists to replace memory, so nothing in it may come from memory.

- **Sources, in order**: the maker's documentation for the version the repo uses, the maker's changelog and migration guides, the package's own type definitions, schemas and source, and the maker's examples. A documentation lookup tool (such as Context7) counts when it serves the maker's docs. Blog posts and forum answers are leads to check, not sources.
- **Version-pinned**: state the version range the skill covers in its first lines, and write for that version only.
- **Cited**: end the skill with its sources and the date you read them. A later session checks them when the version moves.
- If you cannot reach primary sources, do not build from memory. Report the gap as open.

## What goes in

Write the guidance an expert would give someone using this technology in this repo, not a tutorial:

- The current, idiomatic way to do the things this repo does with it, with short examples.
- Version-specific facts: APIs added, renamed or removed in recent majors, changed defaults, deprecations to avoid.
- Gotchas, limits and failure modes, with what to do instead.
- How to verify work (commands, checks, test helpers the maker provides).
- Pointers to the maker's docs for anything deeper, so the skill stays short.

Keep it narrow and skip anything a capable engineer already does without help. When a vendor skill already covers most of the technology, build only the missing part, and say in the description which skill it complements.

## Shape

- Name it after the technology, plus the part it covers when it is partial: `ntfy`, `astro-actions`. Lowercase letters, digits and hyphens.
- The description says what the technology is, which versions, and when to use it, including the file types, config files and API names that should trigger it.
- Put it at repo scope in `.agents/skills/<name>/`, made visible to every agent the repo uses (a link or copy under `.claude/skills/<name>/` for Claude Code).
- Ship text only unless the skill genuinely needs a script; a script needs its own tests.
- Never edit a vendor skill to add the missing part. A separate skill survives the vendor's updates.

## Test and record

Run `skill-creator`'s loop with a few realistic tasks from this repo, with and without the skill, and keep it only if the runs with it are better. Mark it in the coverage map as built, with its sources, the version it covers and the date.

If the skill would help in other repos too, tell the user, so they can decide whether to publish it to their own skills collection. If the maker later publishes an official skill, replace yours with it.
