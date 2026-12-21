# Detection

How to find the technologies a repo uses, and which of them need a skill.

## Where to look

Read evidence, newest source of truth first. Lockfiles beat manifests for versions; manifests beat docs.

| Kind | Where |
|---|---|
| Languages and runtimes | file extensions in use, `.tool-versions`, `.nvmrc`, `.python-version`, `rust-toolchain.toml`, `go.mod` `go` line, `engines` in `package.json`, Dockerfile base images |
| Libraries and frameworks | `package.json` + lockfile, `pyproject.toml` / `requirements*.txt` + `uv.lock` / `poetry.lock`, `go.mod`, `Cargo.toml`, `Gemfile`, `composer.json`, `pom.xml` / `build.gradle*`, `*.csproj`, `pubspec.yaml`, `mix.exs` |
| Framework config | `astro.config.*`, `next.config.*`, `vite.config.*`, `svelte.config.*`, `tailwind.config.*`, `nuxt.config.*`, `angular.json`, and similar named config files |
| Data stores | ORM and driver dependencies, migration folders, `docker-compose*.yml` services, connection-string environment variables |
| External services | SDK dependencies, environment variable names in `.env.example` and deploy config (`STRIPE_*`, `SUPABASE_*`, `NTFY_*`), webhook handlers, API base URLs in config |
| Infrastructure and deploy | `Dockerfile`, compose files, Kubernetes manifests, Helm charts, Kustomize, Flux or Argo objects, Terraform / OpenTofu, Pulumi, Ansible, Nix, platform files (`vercel.json`, `wrangler.toml`, `fly.toml`) |
| Build, test and quality tools | test runner and linter configs, bundlers, monorepo tools (`turbo.json`, `nx.json`, workspaces), schema and codegen tools |
| CI and automation | `.github/workflows/`, `.gitlab-ci.yml`, Renovate or Dependabot config |

Also read the work itself: the task, the plan, and the issue. A technology the work will add is in scope before it appears in any manifest.

## Does it need a skill?

A technology needs coverage when the work will make decisions with it or write more than a few obvious lines against it, and getting it wrong is easy because of version-specific APIs, conventions, configuration, defaults or gotchas.

- **Yes**: languages, frameworks, databases and ORMs, external services and their SDKs, infrastructure and deployment tools, auth, payments, queues, anything with its own config language or schema.
- **Usually no**: small utilities used through a handful of obvious calls (a date formatter, a class-name joiner, a UUID helper), transitive dependencies the code never touches, and tools the repo runs but the work does not change (a formatter run as-is).
- **Ask** when unsure. The user's answer goes in the coverage map either way, so it is asked once.

Group by what a skill would cover, not by package. `@astrojs/react`, `@astrojs/mdx` and `astro` are one technology, Astro. A family that ships as many packages but is used as one thing is one entry.

## Versions

Record the version the repo actually resolves (from the lockfile), or the pinned image tag, chart version, provider constraint or runtime version. The major version is what coverage is checked against. A version range with no lockfile is recorded as the range, and the gap check uses its lowest major.
