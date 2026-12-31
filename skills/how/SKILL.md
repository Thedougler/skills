---
name: how
description: "Use for \"how does X work\", code walkthroughs before changing something, and placement / ownership / layering questions (\"where should this live\", \"which package owns this\", \"is this the right layer\"). Explains subsystem architecture, runtime flow, onboarding mental models. Use why for motivation."
disable-model-invocation: true
---

# How

Explore the codebase to answer "how does X work?" questions. Produce architectural explanations at the level of a senior engineer onboarding onto a subsystem, enough to build a working mental model, not so much that it reads like annotated source code.

Children are read-only by their briefs. A `scout` item explores each angle, and a `reviewer` item writes the explanation. How to batch, brief, and read results is in the Delegation section of `skill://poteto-mode`.

`context` holds the question and the subsystem scope every child shares. Each item's brief is the filled prompt template.

## 1. Assess complexity

If the scope is ambiguous, state your interpretation and explore. The user can redirect.

- **Simple** (a single module, a small utility, a narrow question such as "how does function X work"): no scouts. Spawn one `reviewer` that explores and explains in one pass, built from `skill://how/references/explainer-prompt.md` without the findings section and what it says about other agents. Go to step 4.
- **Complex** (a subsystem spanning multiple files or services, a cross-cutting feature, a full architectural overview): go to step 2.

When in doubt, take the simple path.

## 2. Explore (complex only)

Decompose the question into 2 to 4 angles, each a distinct slice of the subsystem. Start one `scout` per angle in a single `task` call, each with `skill://how/references/explorer-prompt.md` and its angle filled in.

```json
{
  "context": "Question: how does request routing work in the gateway? Repository at the current workspace. Read-only exploration.",
  "tasks": [
    {
      "name": "RouteMatching",
      "agent": "scout",
      "task": "<explorer prompt with the route-matching angle filled in>",
      "solutionSpace": "one angle given, which files to read and how deep to trace are open"
    },
    {
      "name": "MiddlewareChain",
      "agent": "scout",
      "task": "<explorer prompt with the middleware-chain angle filled in>",
      "solutionSpace": "one angle given, which files to read and how deep to trace are open"
    }
  ]
}
```

## 3. Synthesize (complex only)

Once every scout has returned, spawn one `reviewer` with `skill://how/references/explainer-prompt.md` and all their findings filled in. When the findings run long, pass each scout's `agent://<id>` instead.

## 4. Present

Present the reviewer's explanation. Light edits for clarity or context from the conversation are fine. Do not substantially rewrite it.

## Output format

The explanation uses the sections defined in `skill://how/references/explainer-prompt.md`, dropping any that do not apply: Overview, Key Concepts, How It Works, Where Things Live, Gotchas.
