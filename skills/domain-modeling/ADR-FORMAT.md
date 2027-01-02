# ADR format

An ADR is a current, living document on one topic. It isn't a message board or a log of decisions. It reads as if written today. One page tells a reader what holds now and why.

ADRs live in `docs/adr/`. Create that directory only when the first ADR is needed.

## Template

```md
# {Short title of the decision}

{1-3 sentences: what's the context, what did we decide, and why.}
```

An ADR can be one paragraph. Its value is the decision and the reason for it, not filled-in sections.

## Optional sections

Most ADRs don't need these:

- **Considered options**: only when the reason against a rejected alternative still helps a reader
- **Consequences**: only when a downstream effect isn't obvious

## Changed decisions

The code says _what_ the app does, and stays the source of truth for it. An ADR adds _why_. When a decision changes, do all of this in the same change:

1. Rewrite the page of its topic where it stands. Leave out notes such as "superseded by", "changed by" and "replaces". Git has the history.
2. Move the old approach to **Considered options** when its reason still helps, such as when somebody would propose it again. Otherwise delete it.
3. Correct every doc, code comment and open issue that repeats the old decision. Search for its terms and its numbers, and for the ADR's file name.

It's done when a search finds the old decision only where it is named as a rejected option.

## Merging pages

When two or more pages share a topic, merge them into one:

1. Keep the file whose title and number fit the topic best.
2. Move every current fact and its reason into it, each one once. Where pages disagree, the later decision holds. Check it against the code, and ask the user when that doesn't settle it.
3. Delete the other files, and point every link to them at the page that stays.

Delete a page that no longer passes the [three tests](#tests-for-a-new-page), once its current facts have a place elsewhere.

## Numbering

First look for the page that covers the topic: search the titles and the text in `docs/adr/`. When there is one, update it and leave its number alone.

A new number is only for a topic that none covers. Name the file `0001-slug.md`, `0002-slug.md` and so on, one above the highest number in `docs/adr/`.

## Tests for a new page

Write a new page only when no page covers the topic and all three of these are true:

1. **Hard to reverse**: changing your mind later costs a lot
2. **Surprising without context**: a future reader will look at the code and wonder why it was done this way
3. **The result of a real trade-off**: there were real alternatives, and you picked one for specific reasons

If a decision is easy to reverse, skip it: you'll just reverse it. If it isn't surprising, nobody will wonder why. Without a real alternative, there's nothing to record beyond "we did the obvious thing."

### What qualifies

- **Architectural shape.** "We're using a monorepo." "The write model is event-sourced, the read model is projected into Postgres."
- **Integration patterns between contexts.** "Ordering and Billing communicate through domain events, not synchronous HTTP."
- **Technology choices with lock-in.** Database, message bus, auth provider, deployment target. Not every library: just the ones that would take a quarter to swap out.
- **Boundary and scope decisions.** "Customer data is owned by the Customer context. Other contexts reference it by ID only." Record what is out of scope as well as what is in.
- **Deliberate deviations from the obvious path.** "We're using manual SQL instead of an ORM because X." Anything where a reasonable reader would assume the opposite. These stop the next engineer from "fixing" something that was deliberate.
- **Constraints not visible in the code.** "We can't use AWS because of compliance requirements." "Response times must be under 200 ms because of the partner API contract."
- **Rejected alternatives when the rejection isn't obvious.** If you considered GraphQL and picked REST for subtle reasons, record it. Otherwise someone will suggest GraphQL again in six months.
