---
name: domain-modeling
description: Builds and sharpens a project's domain model. Use when discussing codebase terminology, writing or editing a GLOSSARY.md, or recording, correcting or merging ADRs.
---

# Domain Modeling

Actively build and sharpen the project's domain model as you design. This is the *active* discipline. Challenge terms and invent edge-case scenarios. Write the glossary and decisions down the moment they crystallise. (Merely *reading* `GLOSSARY.md` for vocabulary is not this skill: that's a one-line habit any skill can do. This skill is for when you're changing the model, not just consuming it.)

## File structure

Most repos have one [bounded context](https://martinfowler.com/bliki/BoundedContext.html), in the DDD sense:

```text
/
├── GLOSSARY.md
├── docs/
│   └── adr/
│       ├── 0001-event-sourced-orders.md
│       └── 0002-postgres-for-write-model.md
└── src/
```

If a `GLOSSARY-MAP.md` exists at the root, the repo has multiple contexts. The map has the path of each one:

```text
/
├── GLOSSARY-MAP.md
├── docs/
│   └── adr/                          ← system-wide decisions
├── src/
│   ├── ordering/
│   │   ├── GLOSSARY.md
│   │   └── docs/adr/                 ← context-specific decisions
│   └── billing/
│       ├── GLOSSARY.md
│       └── docs/adr/
```

Create files lazily: only when you have something to write. If no `GLOSSARY.md` exists, create one when the first term is resolved. If no `docs/adr/` exists, create it when the first ADR is needed.

## During the session

### Challenge against the glossary

When the user uses a term that conflicts with the existing language in `GLOSSARY.md`, call it out immediately. "Your glossary defines 'cancellation' as X, but you seem to mean Y. Which is it?"

### Sharpen fuzzy language

When the user uses vague or overloaded terms, propose a precise canonical term. "You're saying 'account': do you mean the Customer or the User? Those are different things."

### Qualify generic nouns

When a generic noun (action, event, status, type) would mean two things in one context, **qualify** it with the concept that owns it. Write **Message Action** instead of **Action**. Across contexts, leave it bare: the context already **qualifies** it.

### Discuss concrete scenarios

When domain relationships are being discussed, stress-test them with specific scenarios. Invent scenarios that probe edge cases and force the user to be precise about the boundaries between concepts.

### Cross-reference with code

When the user states how something works, check whether the code agrees. Surface each contradiction: "Your code cancels entire Orders, but you just said partial cancellation is possible. Which is right?"

### Update GLOSSARY.md inline

When a term is resolved, update `GLOSSARY.md` right there. Don't batch these up: capture them as they happen. Use the format in [GLOSSARY-FORMAT.md](./GLOSSARY-FORMAT.md).

`GLOSSARY.md` is a glossary and nothing else. Details of the code go in the code, and decisions in an ADR.

### Offer ADRs sparingly

An ADR is a current, living document on one topic. First look in `docs/adr/` for a page that covers the topic.

- When one page covers it, offer to [correct that page](./ADR-FORMAT.md#changed-decisions) where it stands.
- When several pages cover it, offer to [merge them into one](./ADR-FORMAT.md#merging-pages).
- When none covers it, offer a new page if the decision passes the [three tests](./ADR-FORMAT.md#tests-for-a-new-page). Otherwise skip the ADR.

Use the format in [ADR-FORMAT.md](./ADR-FORMAT.md).
