---
name: root-cause-fix
description: Fixes problems once, at the root, so they cannot come back. Use when the user reports a bug, error, crash, failing or flaky test, broken build, config drift, or a problem that keeps recurring, or asks you to fix something.
---

# Root-Cause Fix

A problem is **fixed** when it cannot come back by any route. That takes three things: the cause is removed at its **root**, every other instance of the same **class** of mistake is closed, and a **guard** goes red if anyone brings it back. A change that only makes this one symptom go away is a **band-aid**, and a band-aid is a starting point, never the finished answer.

Run every step on every problem, scaled to its size: a typo-level root takes minutes, and the steps still apply.

## Vocabulary

- **Symptom**: what the user saw. The error, the wrong number, the red CI run.
- **Proximate cause**: the line, value or state that directly produced the symptom.
- **Root**: the deepest cause you can change whose removal makes the whole class impossible, or at least loud. A root is a property of the system (a missing check, a duplicated source of truth, a hidden dependency, a type that admits bad values), never "someone forgot" or "it was flaky".
- **Class**: every place the same mistake exists or could be made again: sibling call sites, other environments, copy-pasted config, the same pattern in other modules.
- **Guard**: something automatic that fails when the class reappears: a type, a schema, a test, a lint rule, a CI check, a validation that fails fast at startup.
- **Band-aid**: a change that hides the symptom while the root stays. Retries, sleeps, longer timeouts, catch-and-ignore, special-casing the one bad input, rounding at the end, skipping or rerunning a test, editing live state by hand, pinning a version to dodge a bug. [references/band-aids.md](references/band-aids.md) pairs each with the root question to ask instead.

## Workflow

Copy this checklist and keep it current as you go:

```text
Root-cause fix:
- [ ] 1. Red: one command reproduces the user's exact symptom
- [ ] 2. Root: causal chain written from symptom to root, every link evidenced
- [ ] 3. Class: every instance found, each fixed or ruled out with a reason
- [ ] 4. Fix: change made at the root, in the source of truth
- [ ] 5. Guard: regression test red then green, plus a guard for the class
- [ ] 6. Band-aids: earlier workarounds for this problem removed
- [ ] 7. Verify: repro green, suite green, guard proven by reintroducing the bug
- [ ] 8. Report: root, fix, class, guard, removed band-aids, residual risk
```

### 1. Red

Build a feedback loop that goes **red** on the user's exact symptom: a failing test, a script, a CLI run, a config render. If the `diagnosing-bugs` skill is available, run its feedback-loop and reproduce phases here; this skill takes over once the loop is red.

Done when you can name one command you have already run that shows the user's symptom, not a nearby one. When no loop is possible, say what you tried and ask the user for the environment or artifact that reproduces it.

### 2. Root

Walk the causal chain down from the symptom, asking "why did this happen?" and then "what allowed that?" at each link. Back every link with evidence: output, a line of code, a commit, a config diff. Unproven links are guesses; test them before building on them.

Keep going past the proximate cause. Stop at the root, and test it with one question: **once this is fixed, can the same symptom come back by any route?** If yes, the chain goes deeper. Common stopping points that are still not the root:

- "A person made a mistake": the root is what let the mistake happen silently.
- "The external service or network was flaky": the root is how this system handles that failure.
- "The value was wrong": the root is how a wrong value got in and why nothing rejected it.
- "It was a race / timing issue": the root is the shared state or ordering assumption.

Failures often have several causes that are each necessary and only jointly sufficient. Record each one; each may need its own fix and guard. [references/tracing.md](references/tracing.md) has techniques for tracing (bisect, history, differential runs, fault trees) and per-domain chains for code, config and infra drift, flaky tests, data and dependencies.

Done when the chain is written down, every link has evidence, and the root passes the "can it come back?" test.

### 3. Class

Search for every other place the same mistake lives: the same call pattern, the same copied value, the same config in other environments, the same assumption in sibling modules. Search by the mechanism (`grep` for the API, the key, the pattern), not just by the file the user named.

Done when you have a list of instances, each either fixed in step 4 or ruled out with a stated reason.

### 4. Fix at the source

Change the root itself, in the source of truth (code, config-as-code, schema, template, pipeline), never only in live or generated state. Prefer, in this order:

1. **Make the wrong state impossible**: one source of truth, a type or schema that cannot hold the bad value, generated config instead of copies, the dependency injected instead of hidden.
2. **Make it loud**: validate at the boundary and fail fast at startup or build time, with a message that names the fix.
3. **Document it**, only as a supplement to one of the above.

Pick the best and most maintainable fix, not the smallest diff. Follow existing patterns where they are sound; where an existing pattern is itself the root, fix the pattern.

When the root fix is much larger than the request (a redesign, a migration, another team's code), stop and tell the user: the root, the fix it needs, its cost, and what you would do now. That decision is theirs. Until they decide, leave any band-aid you apply labelled as described under [Temporary mitigations](#temporary-mitigations).

### 5. Guard

Lock the fix with two layers:

1. **Regression test**: turn the step 1 repro into a test at a seam that exercises the real pattern. Watch it fail before the fix and pass after. If the `tdd` skill is available, follow its rules for the test.
2. **Class guard**: something that catches the next instance of the class, not just this one. Pick the strongest that fits: type or schema > build or startup validation > lint rule or CI check > test. [references/guards.md](references/guards.md) lists guard options by kind of problem.

If no seam reaches the real pattern, that is itself a finding: report that the design prevents locking this bug down.

### 6. Remove band-aids

Search for earlier workarounds aimed at this problem: retries, sleeps, rerun flags, skipped tests, fudge factors, special cases, compatibility aliases, silent defaults, `TODO`/`HACK`/`FIXME` notes, manual runbook steps, pinned versions. With the root fixed they hide future regressions, so delete them and re-run the loop.

Done when each one found is removed, or kept with a written reason it is still needed.

### 7. Verify

- Re-run the step 1 command on the original, unminimised scenario: green.
- Run the full test suite and the project's checks (lint, types, build): green.
- **Prove the guard**: reintroduce the bug (revert the fix locally, or plant a new instance of the class) and watch the guard go red. Then restore. A guard you have not seen fail is unproven.
- Remove any debug instrumentation you added.

### 8. Report

Tell the user, briefly:

- **Root**: one or two sentences, the chain in short.
- **Fix**: what changed and where.
- **Class**: the other instances found and fixed.
- **Guard**: what now fails if this comes back.
- **Band-aids removed**: what was deleted.
- **Residual risk**: anything ruled out of scope, anything upstream, any follow-up.

Put the root in the commit or PR message too, so the next person learns from it.

## Temporary mitigations

A band-aid is acceptable only as a **mitigation** when harm is happening now (production down, data at risk, people blocked) and the root fix takes longer than the harm can wait. Then:

1. Apply the mitigation and say plainly that it is temporary.
2. Mark it in place with a `MITIGATION:` comment naming the root and the permanent fix.
3. Carry on with the permanent fix in the same piece of work. If it truly cannot happen now, leave a tracked follow-up (an issue or task) and report the problem as mitigated, not fixed.

## When the root is out of reach

When the root is in a dependency, a vendor, or another team's system:

- Fix at the deepest point you control, usually the boundary (an adapter, a wrapper, input validation).
- Guard that boundary with a contract test that pins the behaviour you rely on.
- Report upstream with a minimal reproduction when you can, and link it from the code.
- Tell the user the true root is outside the repository and what you did at the boundary.
