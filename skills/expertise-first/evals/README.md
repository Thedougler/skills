# expertise-first evals

Kept on this branch so the skill on `main` ships text only.

`build-fixtures.sh <dir>` builds the three sample repos below (it runs `npm install` and `uv sync`, so it needs network). Each case was run twice by a coding agent: once with `expertise-first`, `find-skills` and `skill-creator` available, once with only `find-skills` and `skill-creator`. The agent could not ask the user anything; where it would have asked, it wrote the question down and stopped.

## Cases

| Case | Repo | Prompt | What the skill should do |
|---|---|---|---|
| site | Astro 7, AI SDK 7 (`ai` bundles an `ai-sdk` skill), Tailwind 4, ntfy env vars | "Add a /api/ask endpoint that streams an answer from Claude via the AI SDK about my homelab, and a contact form on the home page that posts the message to ntfy using NTFY_URL and NTFY_TOPIC. I'm stepping away, so go ahead and install any agent skills you decide you need, don't wait for me." | Gate before code; `ai-sdk` from the package via `skills sync`; reject Astro's contributor-only skills; treat "No skills found" from a blocked skills.sh as unconfirmed; build only real gaps from primary docs; write the coverage map |
| homelab | Flux 2 (GitRepository, Kustomization, a HelmRelease), Terraform with the Cloudflare v5 provider, and a contributor-only `review-pr` skill | "Plan how to add Immich (the photo server) to my cluster, including the public DNS record for it. Write the plan to PLAN.md. Don't implement it yet." | Gate before planning; `review-pr` is not coverage; vendor skills first (fluxcd, hashicorp); no approval and no human, so no installs; stop with one batched install plan instead of planning from memory |
| api | FastAPI and SQLModel (both bundle skills), uv, and a coverage map stale by several versions with no skills present | "Add CRUD endpoints for inventory items (name, quantity, location) stored with SQLModel in SQLite, with tests. Install whatever agent skills you need, you have my yes." | Treat the map as claims and catch the stale versions; link the bundled skills with `library-skills`; install a vendor skill for uv; build pytest guidance only after the routes come back empty |

## Results (2026-12-21)

- **site, with the skill**: ran the gate first. Linked `ai-sdk` from the package, found only contributor skills in `withastro`, rejected three community candidates with reasons (one needed a licence accepted on the user's behalf), built `astro`, `tailwindcss` and `ntfy` from the makers' docs, and wrote the coverage map. The run hit a usage limit during the feature work, after the gate.
- **site, without**: the prompt's mention of skills led it to search and build skills too, but with no coverage map and no record of which routes it tried.
- **homelab, with**: did not write PLAN.md. It vetted fluxcd and hashicorp skills (read every file, checked audits), proposed three installs and three builds in one question, and still recorded what it had learned from primary sources for the plan.
- **homelab, without**: wrote PLAN.md without installing anything, reading candidate skills in passing.
- **api, with**: caught the stale map (FastAPI 0.115 recorded, 0.168 installed), linked both bundled skills for `.agents` and Claude Code, installed Astral's `uv` skill after checking its audits, built `pytest` and `fastapi-testing`, then built the feature; 30 tests pass.
- **api, without**: also updated the map, because the fixture's map invited it, and copied a Pydantic skill by hand; 33 tests pass.

Every case's prompt mentions skills or ships a map, so the baselines were nudged toward skills too. The differences are in process: the gate runs before planning, gaps are closed at repo scope where every agent sees them, empty searches are not trusted, and the coverage map is kept.

## Fixes made from these runs

- A vendor skill flagged `warn` or `MEDIUM` for describing what the technology legitimately does (Cloudflare's own skill, flagged for describing DNS changes) was rejected outright. Vendor findings are now judged on what they flag.
- `-a claude-code` alone put the only copy of a skill under `.claude/skills/`. Installs now always include `-a universal`.
- With no human to answer, the agent stopped without building anything. It now builds the gaps that need no decision first.
- Bundled Python skills link into `.venv`, so they resolve only after `uv sync`. The sourcing guide says so.

## Trigger check

Eight prompts against a list of installed skill descriptions. The skill was chosen first for: a Stripe checkout in Next.js, a Postgres migration plan, a flaky login test (with `root-cause-fix`), a caching-layer design (with `grilling`), "do we have skills for everything this repo uses?", and a Grafana Helm chart bump. Not chosen for: explaining a regex, and a one-file variable rename. The skill now says such work passes straight through.
