---
name: bootstrap-project
description: Lay a new or young project's foundation before real development starts. Interviews the user for the real goal and researches current best practice, gotchas and incompatible dependencies. Settles every one-way-door decision (platform, stack, architecture, data, tooling, delivery) and writes them into the repo as a foundation doc and ADRs. Also fits a repo made from a template to the project, default README and AGENTS.md included, and sets up the user's coding-agent harness for it. Ends with an interview about what the project should achieve next. Use when the user starts a new project or repo, including from a template, wants to plan or architect before coding, asks which stack, engine, framework or database to build something on, or wants an early or messy repo judged and re-founded.
---

# Bootstrap Project

Starting a project is cheap, but maintaining one built on a foundation that formed by accident is not. This skill builds the foundation **first**, on purpose. It finds what the user is really trying to achieve and the best, most maintainable way to achieve it. It then settles the decisions that are expensive to change later and writes them down for every later session to build on.

It plans the product and leaves features and product code to later sessions. It does build the ground that work stands on. In the repo itself, it fits what a template brought to this project and sets up the user's agent harness. It finishes once the foundation is recorded and the harness is proven, with a closing interview that settles the next step.

## The stance

These four rules override everything else in this skill.

<!-- vale ai-tells.FigurativeIdioms["Clean slate"] = NO -->
<!-- vale ai-tells.MicDrop["Clean slate."] = NO -->

- **Goal first.** The measure of every choice is how well it serves the user's goal over the project's whole life. Speed of setup, ease, and familiarity are not measures. The aim is the **best** way: correct, maintainable, standard.
- **Clean slate.** What already exists is evidence of what someone did, never a reason to keep doing it. Existing code, configs, dependencies, folder layout, the user's earlier habits, and your own habitual picks don't get a head start. Each has to justify its place again, against the alternatives, on merit, for this goal. The cost of changing course is a fact to report, never an argument for staying: it only grows from here.
- **Stack-agnostic.** Candidates come from the goal and from research, never from defaults, and because the answer depends entirely on the goal, this skill doesn't recommend a technology. The harness is the user's choice: set up the one they use, and assume none.
- **Boring.** Among options that fully meet the goal, pick the mature, standard, widely understood, well-documented one: the choice no experienced engineer would raise an eyebrow at. Novelty has to buy something the goal needs, and each novel pick is an **innovation token** spent.

<!-- vale ai-tells.FigurativeIdioms["Clean slate"] = YES -->
<!-- vale ai-tells.MicDrop["Clean slate."] = YES -->

**Push back.** When the foundation in front of you is unsound, say so plainly and recommend a **rebuild**. Polishing a bad foundation produces a polished bad foundation. A rebuild preserves what the user needs, not what the code is. It delivers the **capabilities** the user confirms they need on the new foundation, and new tests written against those capabilities verify it. Old code and old tests are not ported. Only the **salvage** comes across (domain knowledge, real data, assets, and tests that pin down confirmed behaviour). A rebuilt project usually ends up noticeably smaller. You recommend, and the user decides. Delete or move their files only on their explicit yes. Template boilerplate nobody has touched is not theirs in this sense, and [TEMPLATE.md](TEMPLATE.md) covers it.

A **hard constraint** is different from precedent, because the goal or the outside world imposes it. Examples are a platform the product must run on, a licence it must be released under and a mandated system it must integrate with. Every claimed constraint gets checked with the user: "is this a requirement, or how it happens to be?" Only a confirmed constraint narrows the options, and it gets recorded with its cost.

When the user names a technology, treat it as a hypothesis: find the need behind it and research it against the alternatives. If they still choose it after hearing the case, that is their decision; record it as a constraint, trade-off included.

## Companion skills

This skill composes with Matt Pocock's engineering skills where they are installed, and works without them:

- Interview rounds: call the Skill tool with "grilling". If it is unavailable, run the rounds as in [INTERVIEW.md](INTERVIEW.md).
- Glossary and ADRs: call the Skill tool with "domain-modeling". If it is unavailable, follow [ADR-FORMAT.md](ADR-FORMAT.md) and keep a root `GLOSSARY.md` of domain terms.
- Reading legwork: call the Skill tool with "research" for decisions that need it. It reads in the background. Otherwise research inline as [RESEARCH.md](RESEARCH.md) says.
- Skills for the chosen stack: call the Skill tool with "expertise-first" once step 6 has decided it, before step 7 builds anything. If it is unavailable, step 10 covers them.
- A template's default README: call the Skill tool with "copywriting" in step 9, with the confirmed goal and the foundation doc as its brief. If it is unavailable, write it yourself as [TEMPLATE.md](TEMPLATE.md) says.
- Agent instruction file: call the Skill tool with "writing-for-agents" for the text and "domain-language" for its terms in step 10. If they are unavailable, use the Context part of [HARNESS.md](HARNESS.md) and the terms in `GLOSSARY.md`.
- Closing interview: call the Skill tool with "grill-with-docs" in step 11. Only a person can start it in some harnesses. There, call "grilling" and "domain-modeling" yourself, which is what it does. Where those are unavailable too, use [INTERVIEW.md](INTERVIEW.md) for the rounds and [ADR-FORMAT.md](ADR-FORMAT.md) for the records.
- Harness configuration: where the harness is omp (oh-my-pi), call the Skill tool with "extending-omp" in step 10. For any other harness, or if it is unavailable, [HARNESS.md](HARNESS.md) works from the harness's current docs.

Facts are your job, and decisions are the user's. Look up anything the environment or the web can answer, and dispatch lookups to subagents started with a fresh context window. Put every decision to the user and wait.

## Process

Copy this checklist into your working notes and tick it as you go. **Write as you go**: a long bootstrap can be cut off, and whatever is only in the conversation is lost. Start `docs/foundation.md` as soon as the destination is confirmed. Save research notes with their sources the moment you read them, and tick each step when it is done. A later session can then resume from the files alone.

```text
- [ ] 1. Survey
- [ ] 2. Destination
- [ ] 3. Chart
- [ ] 4. Research
- [ ] 5. Premortem
- [ ] 6. Decide
- [ ] 7. Prove
- [ ] 8. Record
- [ ] 9. Fit the template
- [ ] 10. Set up the harness
- [ ] 11. Closing interview
```

### 1. Survey

Read what is present: files, manifests, lockfiles, configs, CI, docs, agent instructions and other harness configuration, commit history, existing `docs/foundation.md` and `docs/adr/`. Build an **inventory** of every technical choice already made, each with its evidence (file and line), and judge the state of the foundation underneath it. If the repo came from a template ([TEMPLATE.md](TEMPLATE.md) says how to tell), list what the template brought as its own group.

If a `docs/foundation.md` already exists, this is a re-run. Work from it, and check the repo for drift from what it records, template verdicts and harness setup included. Where a decision changed, correct its ADR and its line in the foundation doc.

Done when every existing choice is listed with evidence and tagged as **evidence, undecided**. None is a decision yet.

### 2. Destination

Grill the user for what this project is for, independent of any technology. Use [INTERVIEW.md](INTERVIEW.md) for the questions that matter and how to dig past a stated solution to the need under it.

Done when the user confirms a play-back that covers:

- the goal in one or two sentences, and who it serves
- what success looks like
- the **quality attributes** ranked
- the confirmed hard constraints and the non-goals
- the horizon (how long it must live, how big it may grow, who will maintain it)
- each agent harness that will work on it

### 3. Chart

Walk every area in [DECISION-AREAS.md](DECISION-AREAS.md), plus the add-ons for this kind of project. Mark each area:

- **One-way door**: expensive to reverse once code depends on it. Decide now.
- **Two-way door**: cheap to change later. Pick the boring default now and move on.
- **Deferred**: better decided later. Record the trigger that reopens it (the **last responsible moment**).
- **Not applicable**: with the reason.

Done when every area has a mark, and every inventory item from step 1 maps to an area or belongs to step 9.

### 4. Research

For each one-way door, research the real candidates against primary sources, as [RESEARCH.md](RESEARCH.md) describes. Versions, maintenance status, licences and compatibility change constantly, so look them up now and date them. Memory is not a source. Then check the chosen set **as a set**: every pair that touches must be compatible on versions, platforms, runtime model, build tooling and licence.

Done when every one-way door has at least two real candidates assessed with dated, cited sources saved in the repo, and every touching pair in the provisional set has a compatibility verdict.

### 5. Premortem

Imagine it is a year from now and the project is in trouble because of its foundation. Work the three passes in [PREMORTEM.md](PREMORTEM.md). The last one gives the **verdict** on the existing state, including the rebuild call.

Done when every risk has a mitigation or the user's explicit acceptance, every inventory item has a keep, replace, or remove verdict with its reason (except what steps 9 and 10 judge), and (for an existing repo) the user has confirmed the list of capabilities to preserve and you have a rebuild or renovate call.

### 6. Decide

Put the recommendations to the user in interview rounds. For each one-way door, give the recommended option and the strongest alternative, with why one is better for this goal and what it costs. Include the existing-state verdict and, where it applies, the rebuild recommendation, stated plainly.

Done when the user has decided every one-way door. If no human is available to answer, mark every decision **proposed**, list the open questions with your recommended answers, skip step 7, and go on from step 8. Steps 9 and 10 then do only what is right under any answer, as their files say.

### 7. Prove

Paper compatibility is a claim. For every high-risk claim (an unusual pairing, a platform target, a performance budget), build a **tracer bullet**: the smallest end-to-end slice that exercises the chosen pieces together. Build it out of main, in a throwaway directory or a `prototype/<name>` branch. Where the user has the "prototype" skill, call the Skill tool with "prototype" for it. Ask before you install anything system-wide.

Done when every high-risk claim is either proven by running it or marked unproven in the foundation doc.

### 8. Record

Write the foundation into the repo:

- `docs/foundation.md` from [FOUNDATION-FORMAT.md](FOUNDATION-FORMAT.md): the index of the whole foundation.
- One ADR per one-way-door decision and per confirmed hard constraint, in `docs/adr/`. Two-way doors get only a line in the foundation doc. When an existing ADR covers the topic, correct it as [ADR-FORMAT.md](ADR-FORMAT.md#changed-decisions) says, also where another skill asks for a new one.
- Domain terms surfaced in the interview, in `GLOSSARY.md`.

Step 10 points every later session at these files.

If the repo already keeps decision records somewhere, add to that log instead: one log beats two.

Done when re-reading the files shows every decided one-way door with an ADR linked from the foundation doc, every deferred area with its trigger, and nothing in the foundation doc that contradicts an ADR.

### 9. Fit the template

If nothing in the repo came from a template, note what you checked and go on. Otherwise work [TEMPLATE.md](TEMPLATE.md): each element the template brought gets one verdict for this project (keep, configure, or remove), and you carry the verdicts out in the repo.

Done when no placeholder, example or unused template element is left, the README describes this project, every kept element is configured and works, and the foundation doc records each verdict with its reason. What agents load, call or start in is on the same list and gets settled in step 10.

### 10. Set up the harness

The **harness** is the program that runs the agent, with everything it loads, can call and starts in. Set it up so that an agent's reasoning goes to issues, pull requests and code, and none of it to infrastructure, setup or boilerplate. Every run does this step, re-runs included, and the bootstrap is unfinished without it. Work [HARNESS.md](HARNESS.md) for each harness from step 2, and write the configuration into the repo now rather than onto the work list.

Done when, for each harness:

- its current official docs and practice are researched, with dated, cited sources saved in the repo
- context, skills, tools, permissions, environment, commands, and hooks are each configured for this project, or recorded as not needed, with the reason
- the always-loaded context is measured before and after, and everything left in it has a reason
- the instruction file has no template default text in the project's own parts
- a fresh agent has done a small real task in the project without setup trouble or hints, or the foundation doc says what is unproven
- the foundation doc records each decision and where it lives, and every change that needs the user's yes has their answer

### 11. Closing interview

End by interviewing the user about their goals for the project, now that everything is recorded and configured. Give them the summary first. It covers the goal and the one-way doors decided, with the rebuild call if there is one. It also says what changed in the template and the harness, and what is unproven.

Then ask what they want the project to achieve next. Build on the confirmed goal and the foundation, and ask only what the docs don't already answer. Good subjects are what comes first and for whom, what the first release must do, what can wait, and how they will judge it. Write each answer into the docs as soon as it is agreed. Terms go in `GLOSSARY.md` and decisions in an ADR. Goals and their order go in the foundation doc. An answer that changes an earlier decision goes back to the step that made it.

The one named next step comes out of this interview. The product itself is still unbuilt, so choose where the work goes on:

- The foundation work list in `docs/foundation.md` (CI, the test suite, configuration and secrets, observability, the walking skeleton) feeds the user's normal build flow, such as `/to-spec` then `/to-tickets` then `/implement` if they use Matt Pocock's skills.
- A project still foggy after this (more than one session of open decisions) suits `/wayfinder`.
- Steps only a human can take (accounts, credentials, provisioning) suit `/wizard`.
- If they use those skills and have not configured this repo, tell them to run `/setup-matt-pocock-skills`.

Done when the user has the summary, every question about what comes next is answered or listed as open, the answers are in the docs, and the user has agreed to one named next step. If no human is available to answer, list the goal questions under "Open questions" with your recommended answers, and report the interview as outstanding.

---

Builds on ideas from Matt Pocock's skills (MIT, github.com/mattpocock/skills), MADR, Michael Nygard's ADRs, Dan McKinley's "Choose Boring Technology", and Gary Klein's premortem. The harness step rests on Anthropic's "Effective context engineering for AI agents", OpenAI's "Harness engineering", "Evaluating AGENTS.md" (arXiv 2602.11988) and SetupBench (arXiv 2507.09063). The template step rests on the Copier and cruft documentation.
