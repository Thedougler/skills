---
name: domain-language
description: Researches the established terminology of a project's domain on the web, then corrects everything agents read to use it (instruction files, skills, prompts, docs, the glossary, ADRs, code comments). Required every time you write, edit or review a prompt, an AGENTS.md, a skill, project docs or an issue description, when asked to fix or audit a project's terminology, and when agents misread an instruction. To define new terms or model a domain, use domain-modeling.
---

# Domain language

Every concept has a **correct term**: the most specific name its field has established that is true of what the project does. It carries the field's practice with it. "Modal dialog" brings focus handling, Escape and an inert background; "popup" brings none of them.

## The order

1. **Domain:** name the project's field, reading almost none of its prose.
2. **Web search:** write out the field's terms, each with its source.
3. **Compare:** only now, read the project against those terms.
4. **Correct:** every wrong term, everywhere it occurs.
5. **Report.**

**The correct terms enter your context before the project's wording does.** Wording already in your context steers what you search for and what you accept as right. So until the table in step 2 is written out, the glossary, docs, ADRs, instruction files, source code and the text to be fixed stay unread.

Some of the project's wording is in your context already: instruction files your harness loaded, the user's message, a text you just wrote. Treat it as unverified, and search before you read any further.

Every step is required, however short the text. The result is corrected files, not a list of suggestions. The scope follows the request:

- **Fix or audit a project:** everything agents read in it.
- **Write or edit one text:** the terms in that text. Research its subject first, then fix each wrong term everywhere in the project.

## 1. Determine the domain

Use only what the user said, the dependency manifest, and file and folder names. If those don't settle it, read the README's opening lines and stop there. Name the field, its subfields and the technologies; for one text, those its subject belongs to. The field is what the project is about, not only what it is built with: a podcast editor is audio production first, TypeScript second.

Done when one sentence names all three.

## 2. Research the terminology on the web

Search for the standards, official documentation and reference works of each subfield and technology. Build each search from the field's words, not from phrases copied from the project: a search for a wrong term finds pages that repeat it. Open the page that defines each term, then write out this table:

| Term | Meaning | Easily confused with | Source |
|---|---|---|---|

Your memory and the project's own wording are not sources, even for a term you are sure of. When sources disagree, follow the standard or technology the project builds on. Without a search tool, fetch a search engine's results page by URL. Without any web access, stop and tell the user.

Done when you have run web searches in this session, the table is written out and covers every subfield and technology from step 1, and each row links to a page you opened.

## 3. Compare the project with the terms

For a project, list the files agents read (`git ls-files` shows hidden directories too): `AGENTS.md` and other instruction files, skills, prompts, agent definitions, READMEs, docs, the glossary, ADRs, issue templates, code comments and docstrings. For one text, take that text and the glossary entries it touches. Read them all against the table, with the code and tests that show what they describe, and list every wording that is:

- **Wrong:** the term means something else in the field ("encrypted password" for a password hash).
- **Too general:** a more specific term is also true ("security check" for authorization).
- **Described, not named:** a phrase stands in for a term ("don't make it twice if they retry" is idempotency).
- **Vague:** nothing says when it is met ("robust", "works properly").
- **Overloaded:** one word has two meanings ("account" for the customer and for the login).
- **Inconsistent:** one concept has two names ("workspace" here, "project" there).
- **Hedged:** the reader is left to decide whether it applies ("try to", "where appropriate", "consider").

Check what each correct term implies against the code. When only part of it holds, use the narrower term, or state the exception. When the table lacks a concept, search the web for it, again in the field's words, and add its row before you name it. A name the project coined for something with no established equivalent is correct and stays.

Done when every file in scope is read, and every item has its correct term and source or is a missing decision for step 5.

## 4. Correct it everywhere

The field's term wins over local wording, so correct the glossary too. Search the whole project for each old wording and its variants, and fix every occurrence, so that one concept has one name.

- **Be concise:** let the term replace the explanation it makes redundant. Explain it in a few words, once, only where the reader may not know it.
- **Be direct:** turn a hedge into the plain instruction or the condition it stands for. "Validate input where appropriate" becomes "validate input at the API boundary" when that is where the code does it. Turn a vague word into the observable behavior, and name the test that checks it.
- **Keep the meaning:** every original instruction, limit, exception and real option survives.
- **Keep identifiers, commands, API names and file paths exact:** renaming them changes behavior. Report one that contradicts the correct term.
- **Leave alone:** quotations, changelogs and other historical records, generated files, and vendored files such as installed skills. In an ADR, correct the wording and keep the decision. Report a file synced from another repository with its source, because the next sync overwrites a local fix.

When you change a heading, update the links to it. Done when a search for each old wording finds only what this list leaves alone.

## 5. Report

Give one row for each corrected term: `| Was | Now | Source | Files |`. Then list what applies:

- **Missing decisions:** a target, scope or choice that no source states. Ask the author the exact question. "Make it fast" becomes "Which operation is slow, for whom, and what time is good enough?", because a number you made up would read as their requirement.
- **Not changed:** identifiers that contradict the correct term, and synced files with their source.
- **Glossary gaps:** terms the project uses and its glossary lacks, for `domain-modeling`.

## Examples

**The project's own term is wrong.** The user calls the project a podcast editor, and its manifest lists an FFmpeg package. The domain is audio production, so the agent searches for audio level standards. [EBU R 128](https://tech.ebu.ch/docs/r/r128.pdf) defines loudness normalization, measured in LUFS, and says peak normalization leaves programmes at different loudness. Both terms go in the table. Only then does the agent open the glossary: "Volume normalization: sets every episode to the same peak volume." The code runs FFmpeg's `loudnorm=I=-16`, which its [documentation](https://ffmpeg.org/ffmpeg-filters.html#loudnorm) calls EBU R128 loudness normalization to an integrated loudness target. The glossary becomes:

> Loudness normalization: brings every episode to an integrated loudness of -16 LUFS.

`AGENTS.md`, two docs and a code comment get the same term. `normalizeVolume()` keeps its name and is reported. An agent now measures LUFS instead of scaling to the highest peak; one that read the glossary first would have kept "volume".

**A phrase stands in for a term.** The user asks for an issue: "Make sure we don't get double orders when the app retries." That wording is unverified. The domain is online ordering over an HTTP API, so the agent searches for retrying HTTP `POST` requests safely and finds [idempotent requests](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Idempotency-Key), which carry an idempotency key. Then `orders.test.ts` shows one `requestId` sent twice and one order created. The issue says:

> Order creation is idempotent, with `requestId` as the idempotency key. `orders.test.ts` checks this.
