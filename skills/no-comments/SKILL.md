---
name: no-comments
description: "Spawn a `reviewer` to audit the comments and suppressions in a diff or files, delete and fix what it finds, and offer encodings for claimed constraints. Use for /skill:no-comments."
disable-model-invocation: true
---

# No comments

Spawn a `reviewer` to audit the comments. Act on accepted findings.

Defer to its fresh perspective.

## Scope

Use the caller's files or diff. Otherwise use the current diff against the base branch, default `main`, including the working tree.

## Steps

1. Start one `reviewer` item, per the Delegation section of the **poteto-mode** skill (`skill://poteto-mode`). Pass the scope, and have it read and follow `skill://no-comments/references/comment-audit.md`. Do not restate the rules in the brief. The reviewer edits nothing, so its deletions are proposals until you accept them.
2. Inspect its report against the code. Reject any file edits, scope escapes, exception-protected deletions, misstated `MUST KILL` reasons, and flags that treat kept intentional code as guilty. Reshape flags on our-code surprises stay actionable. Do not keep those comments. A keep survives only with proof it is about something we cannot change. Audit missed scoped lint and TypeScript suppressions. Correctness or safety suppressions stay actionable `MUST KILL`s. Overrule a deletion only with an exact exception and scoped proof. Before accepting thin `IMPORTANT` or `do not remove` kills or keeps, run the **how** skill (`skill://how`) or the **why** skill (`skill://why`) on their symbol. If a kill is ambiguous, let it stand. If a keep is refuted or still ambiguous, delete it. Revert any edits and rerun one rejected report with the failure named. Reject a second, report it open, and fail `/skill:no-comments`.
3. Delete every comment and suppression that an accepted finding kills. Constraint comments go through step 5 instead. Fix trivial accepted flags directly by deleting a dead path, dropping a parameter, or using the real API. If any fix needs a shape, run the **architect** skill (`skill://architect`) once for the accepted set and surrounding code. Stop at the sketch. Architect shapes. Step 4 implements.
4. Implement the smallest root-cause fix in scope. Remove every named workaround. If the root cause is out of scope, land the smallest in-scope fix and report the rest open. The **principle-fix-root-causes** (`skill://principle-fix-root-causes`) and **principle-redesign-from-first-principles** (`skill://principle-redesign-from-first-principles`) skills guide intent only. Neither authorizes widening the fence nor fixing instances outside it. Never bolt on symptom guards.
5. Constraint comments say `do not remove`, `do not change wording`, or `talk to X before changing`. Leave keeps about things we cannot change. Offer the cheapest in-scope type, runtime, test, or CI lint. Wait for interactive approval. Unattended and eval require caller pre-approval. If approved, encode then delete. Otherwise delete, report the constraint open, and sketch out-of-scope work.
6. Report the deletion count, overruled deletions, reruns, architect sketch, fixes, encoding offers, encodings, unenforced constraints, and other open work.
