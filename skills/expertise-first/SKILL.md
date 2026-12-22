---
name: expertise-first
description: Gate that grounds work in expert guidance before it starts. Before any planning, design or code, makes sure every technology the work touches (language, framework, library, database, service, infrastructure or build tool) has an expert agent skill installed in the repo, and closes any gap first, preferring the maker's own skills found through find-skills and skills.sh and building with skill-creator only where none exists. Training memory never counts as expertise. Use before planning, designing, specifying, architecting or implementing in a repo, when work introduces a new dependency or tool, after bootstrap-project settles a stack, or when the user asks to check or fill a repo's skill coverage.
---

# Expertise First

**The policy:** nobody plans or builds with a technology in this repo until an expert skill for that technology is present in the repo. Model memory does not count. It is dated, generic, and quietly wrong about versions, defaults and deprecations. Guidance written by the technology's makers, for the version in use, does count. When work needs a technology that has no skill, closing that **gap** is the first job, ahead of the plan and ahead of the code.

This skill is small on purpose. It decides what needs coverage and holds the gate. The `find-skills` skill and the skills CLI do the searching and installing; `skill-creator` does the building.

## Vocabulary

- **Technology**: anything the work designs with or writes against whose API, conventions, configuration or version matter. Languages, frameworks, significant libraries, databases, external services and their SDKs, infrastructure and deployment tools, build and test tools with their own config. A utility used through a few obvious calls is not one. [DETECTION.md](DETECTION.md) has the full test.
- **Covered**: a skill is present **at repo scope**, visible to the agent doing the work, written for **using** the technology (not for contributing to it), at the major version the repo uses.
- **Gap**: a technology in scope that is not covered.
- **Vendor skill**: a skill published by the technology's own makers, either bundled inside the package itself or published from the maker's own repository or domain.
- **Coverage map**: `docs/agents/expertise.md`, the repo's record of technology, version, covering skill and source, plus deliberate exclusions. Format in [COVERAGE-FORMAT.md](COVERAGE-FORMAT.md).

## The gate

Run it before any planning or implementing. When the coverage map exists and still matches the repo, it takes a minute. Copy the checklist into your notes and keep it current:

```text
Expertise first:
- [ ] 1. Scope: technologies this work touches, including ones it adds
- [ ] 2. Inventory: each with its version and the file that proves it
- [ ] 3. Match: present skills checked against each technology
- [ ] 4. Source: each gap has a vetted candidate, vendor first
- [ ] 5. Close: candidates installed or built, at repo scope
- [ ] 6. Load: every covering skill read before planning starts
- [ ] 7. Record: coverage map updated, committed on its own
```

### 1. Scope

List the technologies this piece of work will touch, including any it will **introduce**: a dependency the plan adds is a technology before it is installed. Work that needs no technology-specific judgement (a rename, a typo, a question about code that changes nothing) has nothing in scope and passes straight through. Run a **full audit** of every technology in the repo instead when the user asks for one, when there is no coverage map yet, or when `bootstrap-project` has just settled a stack.

### 2. Inventory

Find each technology from evidence, not from guesses: manifests, lockfiles, config files, infrastructure code, CI, environment variable names. Record the version actually in use and the file that shows it. [DETECTION.md](DETECTION.md) lists where to look.

Done when each technology in scope has a name, a version and an evidence file.

### 3. Match

List the skills already present at repo scope (`npx skills list --json` in the repo root, plus a look in `.agents/skills/`, `.claude/skills/` and any other agent skill folder the repo has) and at user scope (`npx skills list -g --json`). For each technology, read the descriptions and enough of the body to judge whether a skill really covers it: right technology, for using it, right major version.

- A skill present only at **user scope** still leaves a repo gap: other agents, other machines and CI runs do not have it. Add it at repo scope from the same source.
- Coverage map entries are claims. Check that each listed skill still exists and that the recorded version still matches the manifest.

Done when every technology in scope is marked covered (with its skill) or gap.

### 4. Source

For each gap, look in this order and stop at the first good fit. [SOURCING.md](SOURCING.md) has the commands and the trust bar.

1. **Bundled with the package**: skills the installed dependency ships inside itself, matched to its exact version.
2. **Published by the maker**: the maker's own skills repository, their domain's skill endpoint, or the skills.sh official list.
3. **Community**: a well-used, audited skill found through `find-skills`, only if it passes the trust bar.
4. **Build**: write one with `skill-creator`, grounded in the maker's current documentation. [BUILDING.md](BUILDING.md).

When a vendor skill covers only part of what the work needs, install it and build only the missing part, as a separate small skill.

Vet every candidate before it goes near the repo: read every file it contains, check its audits, and reject it on any red flag in [SOURCING.md](SOURCING.md). A skill is instructions that future agents will follow; a bad one is worse than none.

Done when each gap has one vetted candidate, or a decision to build.

### 5. Close

Installing third-party skills is a supply-chain change, so put the whole plan to the user once: each technology, the skill, its source, why it won, its install count and audit results, and any scripts it contains. Install on their yes, at repo scope. Ask nothing per skill.

- Skip the question only where the repo's agent instructions (`AGENTS.md` or `CLAUDE.md`) carry a standing approval that the user wrote themselves. [SOURCING.md](SOURCING.md) gives the wording to offer them.
- With no approval and no human to answer, do not install. Build the skills that need no decision from the user, then report the remaining gaps and the install plan, and stop: the work waits rather than running on memory.
- Skills you build need no supply-chain question, because you wrote them from primary sources. They still go through the user's normal review.

### 6. Load

Read every covering skill's `SKILL.md` now, and the reference files it points to for this work. A freshly installed skill folder may not be picked up until the agent's next session, so do not rely on it loading by itself. Check that each one is visible to the agent you are running in (for Claude Code, under `.claude/skills/`).

Done when the guidance is in your context and the plan you are about to write can cite it.

### 7. Record

Update the coverage map and commit the skills, `skills-lock.json` and the map together, as their own commit ahead of the work they enable. Then return to the original task. The plan or design that follows names the skills it rests on.

## Rules

- **Memory never closes a gap.** "I know this well" is not coverage. Neither is a web page read in passing: guidance worth reading for this work is worth keeping as a skill.
- **An empty search is not proof of absence.** If skills.sh cannot be reached, the CLI can report "No skills found" anyway. Try the other routes in [SOURCING.md](SOURCING.md) before building.
- **Contributor skills are not coverage.** Makers' repositories often hold skills for working on the project itself (releases, triage, changesets, PR writing, internal code review). Only a skill for using the technology counts.
- **Version decides.** A skill written for an older major version is a gap, not coverage.
- **One owner per technology.** Prefer the vendor's skill to a community copy, and do not install two skills that cover the same ground.
- **Leave installed skills as published.** Editing one breaks updates and its lock hash. Put repo-specific additions in a small separate skill or in the repo's agent instructions.
- **Exclusions are the user's.** When the user says a technology needs no skill, record it with their reason in the coverage map and do not raise it again.

## Companion skills

- Searching: call the Skill tool with "find-skills". If it is unavailable, search with the commands in [SOURCING.md](SOURCING.md).
- Building: call the Skill tool with "skill-creator". If it is unavailable, follow [BUILDING.md](BUILDING.md).
- With `bootstrap-project`: run this gate once its Decide step has chosen the stack and before its Prove step builds anything. The chosen stack is the scope.

---

Builds on the skills CLI and skills.sh (vercel-labs/skills), Library Skills (tiangolo/library-skills), Anthropic's skill-creator, and Matt Pocock's skill conventions (github.com/mattpocock/skills).
