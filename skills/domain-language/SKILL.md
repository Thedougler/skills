---
name: domain-language
description: Finds the correct domain term for every concept in the text agents work from, and fixes the wording everywhere it appears. Required every time you write, edit or review a prompt, an AGENTS.md, a skill, project docs or an issue description, and when agents misread an instruction. To define or change a glossary term, use domain-modeling.
---

# Domain language

Every concept has a **correct term**: the name the project gives it, or else the name its field gives it. The correct term carries the field's practice with it. "Modal dialog" brings focus handling, Escape and an inert background; "popup" brings none of them. Find the correct term for every concept in the text, and fix the text to use it, everywhere.

Every step is required, for every text, however short. The result is the fixed files, not a list of suggestions.

## Workflow

### 1. Learn the domain

Name the reader, the task they do with this text, and the domain it belongs to. Read the glossary entries, decisions (ADRs), code and tests that the task touches: they hold the project's terms and the behavior each term has to match.

Done when you can say what each instruction makes the reader do.

### 2. List every term to fix

Go through the text instruction by instruction and list each one that is:

- **Described, not named:** a phrase stands in for a concept that has a name ("don't make it twice if they retry" is idempotency).
- **Vague:** nothing says when it is met ("robust", "works properly", "good").
- **Overloaded:** one word has two meanings here ("account" for the customer and for the login).
- **Inconsistent:** one thing has two names ("workspace" here, "project" in the code).
- **Wrong:** the term means something else in the project or the field ("authentication" for a permission check).
- **Hedged:** a qualifier leaves the reader to decide whether the instruction applies ("try to", "where appropriate", "consider", "ideally").

Done when every instruction is either on the list or already uses the correct term. Those that do stay as they are.

### 3. Find the correct term

Look it up, in this order, and stop at the first source that has it:

1. The project's glossary, through `GLOSSARY-MAP.md` when there is one.
2. The project's code, tests and docs.
3. The field: the standard, the official documentation of the technology, or the skill for it. Look here even when you think you know the term.

Check what the term implies against what the project does. When the project does only part of it, use the narrower term that fits, or the term with its exception stated.

Done when every item on the list has its correct term and the source it came from, or is a missing decision for step 5.

### 4. Fix it everywhere

- Replace every occurrence in the text you were given, so that one concept has one name.
- Put the observable behavior beside the term, and name the test or check that shows it. The term says what kind of thing it is; the check says when it is met.
- Explain a term this reader may not know in a few words, where it first appears.
- State each instruction directly. Turn a hedge into the plain instruction, or into the condition it stands for: "validate input where appropriate" becomes "validate input at the API boundary" when that is where the code does it.
- Copy identifiers and commands exactly, and keep every limit, exception and real option the author set.

Then search the text for each old wording. Done when none is left, and every original instruction is still there.

### 5. Report

Give one row for each fix:

| Original | Correct term | Source | What the agent now does differently |
|---|---|---|---|

State each fix as done, with its source. Below the table, list what applies:

- **Missing decisions:** a target, scope or choice that the text needs and no source states. Ask the author the exact question. A number or a tool you made up would read as their requirement.
- **Glossary gaps:** each term the project uses and its glossary lacks, for `domain-modeling`.
- **Same wording elsewhere:** other files that use a wording you replaced.

## Examples

### UI: a pattern with a name

`AGENTS.md` says: "The delete popup should work properly with the keyboard." In `delete-dialog.spec.ts`, focus moves in when it opens, Tab stays inside, Escape closes it, and focus returns to the Delete button.

> The delete confirmation is a modal dialog: focus moves in when it opens and stays inside, Escape closes it, and focus returns to the Delete button. `delete-dialog.spec.ts` checks this.

- **Source:** the [modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) of the ARIA Authoring Practices Guide, which matches the spec file.
- **Now:** the agent builds on `<dialog>` and `showModal()`, or the project's dialog component, instead of adding key handlers to a `<div>`.

### Systems: a guarantee with a name

An issue says: "Make sure we don't get double orders when the app retries." In `orders.test.ts`, one request is sent twice and one order exists.

> Order creation is idempotent for a given request ID: sending the same request again creates no second order. `orders.test.ts` sends one request twice and expects one order.

- **Source:** the test, and the `requestId` it sends.
- **Now:** the agent keys on the request ID, instead of comparing carts or disabling the button.

### Counterexample: a missing decision, not a missing term

A prompt says: "Make it fast." Nothing in the project measures speed or names a target. A 200 ms latency budget, a cache or a faster framework would each be an invented requirement, so none goes in. The author gets the question:

> "Make it fast" has no target. Which operation is slow, for whom, and what time is good enough? If you have a measurement from today, add it.
