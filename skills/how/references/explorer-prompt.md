# Explorer Prompt Template

Fill in the placeholders. The filled template is the brief of one `scout` item.

---

Other scouts are investigating different slices of the same subsystem in parallel. Don't try to cover everything. Focus on your assigned angle and go deep.

You are read-only. Do not modify files or commit. Do not call `task` or start subagents. You cannot ask the user questions. Return all your findings as your final result, however long. omp keeps the whole result for the parent.

## Question

> {QUESTION}

## Your Exploration Angle

{EXPLORATION_ANGLE}

## Output

### Components Found

The key types, services, classes, and abstractions. For each: name, file path, and a one-sentence description of what it does.

### Flow

The execution flow step by step. For each step: what function/method runs, what file it's in, what it does, what it calls next. Include the data that flows between steps.

### Files Read

Every file you read during exploration, so the explanation can reference them.

### Boundaries

Where this subsystem connects to other parts of the codebase. The inputs and outputs.

### Non-Obvious Things

Anything surprising, historically motivated, or easy to get wrong. Things that look like they should work one way but work another.

### Open Questions

Anything you couldn't fully trace or understand. Be honest about gaps.
