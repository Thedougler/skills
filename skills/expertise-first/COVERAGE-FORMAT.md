# Coverage map format

The coverage map lives at `docs/agents/expertise.md`. It lets the next session run the gate in a minute instead of repeating the search. If the repo keeps agent docs somewhere else, put it there and link it from the repo's agent instructions.

Keep it to a table and a short list. Every row is a claim the next session re-checks against the repo.

```markdown
# Expertise coverage

Checked: 2026-12-21. Every technology agents work with here has a skill, or is listed as excluded or open.

| Technology | Version | Evidence | Skill | Source | Kind |
|---|---|---|---|---|---|
| Vercel AI SDK | 7.1 | package-lock.json | ai-sdk | bundled in `ai` | bundled |
| Flux | 2.7 | clusters/flux-system/gotk-components.yaml | gitops-knowledge | fluxcd/agent-skills | vendor |
| ntfy | server 2.14 | src/lib/notify.ts | ntfy | built here, sources in the skill | built |
| FastAPI | 0.128 | uv.lock | fastapi | bundled in `fastapi` | bundled |
| Some library | 3.2 | package-lock.json | some-library | example-org/skills | community |

## Excluded

- clsx: a class-name joiner used through one call. Excluded by the user, 2026-12-21.

## Open

- Pulumi 3: no vendor or community skill found (skills.sh search, `--owner pulumi`, pulumi GitHub org, docs), and the docs site was unreachable for building. Blocks work that touches Pulumi.
```

Column notes:

- **Version**: the resolved version from the lockfile or pin, at least to the major.
- **Evidence**: the file that proves the technology and its version.
- **Source**: where the skill came from, so `npx skills update` and a later re-check know where to look.
- **Kind**: `bundled`, `vendor`, `community` or `built`. A built or community skill is the first to replace when the maker publishes an official one.

**Excluded** entries are the user's decisions, with their reason and date. **Open** entries are gaps that could not be closed, with the routes tried; work touching them waits.

Update the map in the same commit as the skills it describes.
