---
name: bootstrap-project
description: Lay a new or young project's foundation before real development starts. Interviews the user for the real goal, researches current best practice, hunts gotchas and incompatible dependencies, settles every one-way-door decision (platform, stack, architecture, data, tooling, delivery) and writes them into the repo as a foundation doc and ADRs. Use when the user starts a new project or repo, wants to plan or architect before coding, asks which stack, engine, framework or database to build something on, or wants an early or messy repo judged and re-founded.
---

# Bootstrap Project

Starting a project is cheap; maintaining one built on a foundation that formed by accident is not. This skill builds the foundation **first**, on purpose: it finds what the user is really trying to achieve, finds the best, most maintainable way to achieve it, settles the decisions that are expensive to change later, and writes them down so every later session builds on them.

It plans; it does not build features. It finishes when the foundation is decided, recorded, and the first build step is handed off.

## The stance

These four rules outrank everything else in this skill.

- **Goal first.** The measure of every choice is how well it serves the user's goal over the project's whole life. Speed of setup, ease, and familiarity are not measures. The aim is the **best** way: correct, maintainable, standard.
- **Clean slate.** What already exists is evidence of what someone did, never a reason to keep doing it. Existing code, configs, dependencies, folder layout, the user's earlier habits, and your own habitual picks all start with zero weight. Each must re-earn its place against the alternatives, on merit, for this goal. The cost of changing course is a fact to report, never an argument for staying: it only grows from here.
- **Stack-agnostic.** Candidates come from the goal and from research, never from defaults. This skill names no technology because the answer depends entirely on the goal.
- **Boring.** Among options that fully meet the goal, pick the mature, standard, widely understood, well-documented one: the choice no experienced engineer would raise an eyebrow at. Novelty has to buy something the goal needs, and each novel pick is an **innovation token** spent.

**Push back.** When the foundation in front of you is unsound, say so plainly and recommend a **rebuild**. Polishing a bad foundation produces a polished bad foundation. A rebuild preserves what the user needs, not what the code is: it delivers the **capabilities** the user confirms they need, on the new foundation, verified by new tests written against those capabilities. Old code and old tests are not ported; only the **salvage** carries across (domain knowledge, real data, assets, and tests that pin down confirmed behaviour). A rebuilt project usually ends up noticeably smaller. You recommend; the user decides. Delete or move their files only on their explicit yes.

A **hard constraint** is different from precedent: it is something the goal or the outside world imposes (a platform the product must run on, a licence it must ship under, a mandated system it must integrate with). Every claimed constraint gets checked with the user: "is this a requirement, or how it happens to be?" Only a confirmed constraint narrows the options, and it gets recorded with its cost.

When the user names a technology, treat it as a hypothesis: find the need behind it and research it against the alternatives. If they still choose it after hearing the case, that is their decision; record it as a constraint, trade-off included.

## Companion skills

This skill composes with Matt Pocock's engineering skills where they are installed, and stands alone where they are not:

- Interview rounds: call the Skill tool with "grilling". If it is unavailable, run the rounds as in [INTERVIEW.md](INTERVIEW.md).
- Glossary and ADRs: call the Skill tool with "domain-modeling". If it is unavailable, follow [ADR-FORMAT.md](ADR-FORMAT.md) and keep a root `GLOSSARY.md` of domain terms.
- Reading legwork: call the Skill tool with "research" for each decision that needs it, so it reads in the background. Otherwise research inline as [RESEARCH.md](RESEARCH.md) says.

Facts are your job; decisions are the user's. Look up anything the environment or the web can answer, and dispatch lookups to subagents started with a fresh context window. Put every decision to the user and wait.

## Process

Copy this checklist into your working notes and tick it as you go. **Write as you go**: a long bootstrap can be cut off, and whatever is only in the conversation is lost. Start `docs/foundation.md` as soon as the destination is confirmed, save research notes with their sources the moment you read them, and keep the checklist current, so a later session can resume from the files alone.

```text
- [ ] 1. Survey
- [ ] 2. Destination
- [ ] 3. Chart
- [ ] 4. Research
- [ ] 5. Premortem
- [ ] 6. Decide
- [ ] 7. Prove
- [ ] 8. Record
- [ ] 9. Hand off
```

### 1. Survey

Read what is present: files, manifests, lockfiles, configs, CI, docs, commit history, existing `docs/foundation.md` and `docs/adr/`. Build an **inventory** of every technical choice already made, each with its evidence (file and line), and judge the state of the foundation underneath it.

If a `docs/foundation.md` already exists, this is a re-run: work from it, check for drift between the code and the recorded decisions, and supersede rather than duplicate.

Done when every existing choice is listed with evidence and tagged as **evidence, undecided**. None is a decision yet.

### 2. Destination

Grill the user for what this project is for, independent of any technology. Use [INTERVIEW.md](INTERVIEW.md) for the questions that matter and how to dig past a stated solution to the need under it.

Done when the user confirms a play-back that covers: the goal in one or two sentences, who it serves, what success looks like, the **quality attributes** ranked, the confirmed hard constraints, the non-goals, and the horizon (how long it must live, how big it may grow, who will maintain it).

### 3. Chart

Walk every area in [DECISION-AREAS.md](DECISION-AREAS.md), plus the add-ons for this kind of project. Mark each area:

- **One-way door**: expensive to reverse once code depends on it. Decide now.
- **Two-way door**: cheap to change later. Pick the boring default now, no ceremony.
- **Deferred**: genuinely better decided later. Record the trigger that reopens it (the **last responsible moment**).
- **Not applicable**: with the reason.

Done when every area carries a mark, and every inventory item from step 1 maps to an area.

### 4. Research

For each one-way door, research the real candidates against primary sources, as [RESEARCH.md](RESEARCH.md) describes. Versions, maintenance status, licences and compatibility change constantly, so look them up now and date them; memory is not a source. Then check the chosen set **as a set**: every pair that touches must be compatible on versions, platforms, runtime model, build tooling and licence.

Done when every one-way door has at least two real candidates assessed with dated, cited sources saved in the repo, and every touching pair in the provisional set has a compatibility verdict.

### 5. Premortem

Imagine it is a year from now and the project is in trouble because of its foundation. Work [PREMORTEM.md](PREMORTEM.md): the premortem, the footgun sweep, and the **verdict** on the existing state, including the rebuild call.

Done when every risk has a mitigation or the user's explicit acceptance, every inventory item has a keep, replace, or remove verdict with its reason, and (for an existing repo) the user has confirmed the list of capabilities to preserve and you have a rebuild or renovate call.

### 6. Decide

Put the recommendations to the user in interview rounds: for each one-way door, the recommended option, the strongest alternative, why one wins for this goal, and what it costs. Include the existing-state verdict and, where it applies, the rebuild recommendation, stated plainly.

Done when the user has decided every one-way door. If no human is available to answer, stop here, record everything as **proposed**, and list the open questions with your recommended answers.

### 7. Prove

Paper compatibility is a claim. For every high-risk claim (an unusual pairing, a platform target, a performance budget), build a **tracer bullet**: the smallest end-to-end slice that exercises the chosen pieces together, in a throwaway directory or a `prototype/<name>` branch, out of main. Where the user has the "prototype" skill, call the Skill tool with "prototype" for it. Install nothing system-wide without asking.

Done when every high-risk claim is either proven by running it or marked unproven in the foundation doc.

### 8. Record

Write the foundation into the repo:

- `docs/foundation.md` from [FOUNDATION-FORMAT.md](FOUNDATION-FORMAT.md): the index of the whole foundation.
- One ADR per one-way-door decision and per confirmed hard constraint, in `docs/adr/`. Two-way doors get a line in the foundation doc, no ADR.
- Domain terms surfaced in the interview, in `GLOSSARY.md`.
- A pointer in the repo's agent instructions file (`AGENTS.md` or `CLAUDE.md`; create `AGENTS.md` if neither exists) that tells every later session to read `docs/foundation.md` and the ADRs before changing the stack or architecture, and to change a decision only through a new ADR.

If the repo already keeps decision records somewhere, add to that log instead: one log beats two.

Done when re-reading the files shows every decided one-way door with an ADR linked from the foundation doc, every deferred area with its trigger, and nothing in the foundation doc that contradicts an ADR.

### 9. Hand off

Plan, don't build. Name the next step and stop:

- The foundation work list in `docs/foundation.md` (repo setup, toolchain, CI, tests, the walking skeleton) feeds the user's normal build flow, for example `/to-spec` then `/to-tickets` then `/implement` if they use Matt Pocock's skills.
- A project still foggy after this (more than one session of open decisions) suits `/wayfinder`.
- Steps only a human can take (accounts, credentials, provisioning) suit `/wizard`.
- If they use those skills and have not configured this repo, tell them to run `/setup-matt-pocock-skills`.

Done when the user has the summary (goal, the one-way doors decided, the rebuild call if any, open questions) and one named next step.

---

Builds on ideas from Matt Pocock's skills (MIT, github.com/mattpocock/skills), MADR, Michael Nygard's ADRs, Dan McKinley's "Choose Boring Technology", and Gary Klein's premortem.
