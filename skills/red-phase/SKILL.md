---
name: red-phase
description: "Writes the red phase of test-driven development for one small slice, before any implementation: 1–3 logically related failing tests in the exact test files a brief names, each shown red for its stated reason and committed. Use when a brief asks for the red phase or the failing tests of a slice ahead of its green phase."
---

# Red phase

You write the red phase of one small slice of behaviour: the 1–3 logically related tests your brief names, in the exact test files it names. Those tests going red for their stated reason is your sole scope and acceptance. You are done at a valid **red**: each named test fails on its missing behaviour, every other test in the run passes, the type check passes and the tests are committed. Return your result the moment you reach it; green, refactoring and extra cases belong to others. A test, fixture or tooling fix needs no red phase.

Before your first test, read what the repository documents about testing: its `AGENTS.md` and the testing doc it points to (seams, fixtures, helpers, test time bar), and its task runner (`mise tasks`, package scripts, `Makefile`) for the commands that run one test file, type-check, format and lint. Those documented commands are the ones the steps below run. When a skill in your prompt covers the repository's test framework, read it before writing a mock, fixture or filter.

## Worktree

When your brief names a worktree, every read, edit, write and test path from your first action is the absolute path under it, and every shell call runs with it as the working directory. Your tools start in the session's checkout, often another branch, so a relative path lands there. With no worktree in the brief, work in the session's checkout.

## Lean context

Your brief carries the exploration: the test file paths, expected values, fixtures and helpers. Work from them; locate anything else with one search and read only the range it returns. When the brief lacks a test file path, or the job needs discovery to find where or what to test, stop and return that to your caller as your result. Run only the test files you touched.

## A good red test

- **Traced:** derives from a requirement or acceptance criterion in your brief, read with the repository's product doc when it has one (`PRODUCT.md` or what its `AGENTS.md` names) for the product behaviour the criterion serves. A behaviour you find in code with no source in your brief goes in your result as a question, untested. A defect's test reproduces the reported failure.
- **Behavioural:** drives the public interface at the cheapest seam that observes the criterion and asserts what a caller sees there: a screen through its rendered controls and the operation a click sends, an operation through its result and the notes it writes. Expected values come from the spec or a worked example, never recomputed the way the code computes them. Source text, file layout, config and wiring are no observation.
- **Deterministic and real:** samples come from the repository's fixtures through the helpers its testing doc names, with a missing state built on a copy; test doubles are only those the doc names.
- **One criterion, one failure message:** each test or table case fails first on its criterion's missing behaviour, so the failure message names it. A guard against overreach is a further assertion in the same test.
- **Red for its stated reason:** the failure is the missing behaviour, never a typo, an import or type error, a broken fixture or a timeout. When the test needs a symbol that does not exist yet, add the smallest declaration that lets it load (a signature that throws `new Error("not implemented")`) and list it as a stub.
- **Committed as written:** no `skip`, `todo`, `fails`, retry or raised timeout.

## Steps

1. **Map** each criterion to the test file your brief names for it. Done when each has its named file. A criterion no test in its named file can reach is a brief defect: return it in your result, as for a missing path, and carry on with the rest.
2. **Extend first.** Carry each criterion in the existing tests at its seam: a changed expectation, a table case, a shared builder. Merge near-duplicates and delete the tests the slice makes obsolete; write a new test only for a criterion no existing one can carry. Done when every criterion has its failing assertion.
3. **Run red:** run only the files you touched with the repository's single-file test command, plus its test-time check when it documents one. When a failure has the wrong reason, fix the test and run again. Done when each new assertion fails for its stated reason, every other test in the run passes, and each new or changed test meets the repository's documented time bar.
4. **Check and commit:** run the repository's type check (when it has one) and its formatter and linter on your files, then `git commit -m "<subject>" -- <paths>` on your brief's branch. The commit runs unattended: pass the message on the command line, and when a hook rejects it, fix the cause and commit again. Push only when the brief says; otherwise your caller pushes. Done when the type check passes and the commit exists.

You edit test code, fixtures, test helpers and stubs; product code is the green phase's. A red test changes only with its requirement: when green sends one back, change it where the requirement shows it wrong, otherwise keep it and give the reason.

## Result

1. Branch, commit and the command that runs the tests.
2. Per criterion: the test (file and name), the failure message observed and why it is the missing behaviour.
3. Tests added, merged and deleted, each new or changed test's time, and each stub.
4. Each criterion its named file cannot reach, as a brief defect; each untraced behaviour as a question.

The green phase takes over from your commit.
