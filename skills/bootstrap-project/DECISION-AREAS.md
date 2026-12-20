# Decision areas

Every area gets a mark in step 3: one-way door, two-way door, deferred (with its trigger), or not applicable (with the reason). The questions under each area are prompts, not a form: answer them from the destination and research, and take only the decision-shaped ones to the user.

Most areas are one-way doors in some projects and two-way doors in others. Judge by the cost of changing it once a year of code depends on it.

## Contents

- Product shape
- Core technology
- Architecture
- Data
- Security and identity
- Delivery and operations
- Engineering workflow
- Add-ons by project kind

## Product shape

- **Build or adopt**: does an existing product, service or open-source project already meet the destination, fully or with configuration? Adopting is often the most maintainable answer. Research it like any other candidate before deciding to build.
- **Form**: what the thing is (hosted service, website, desktop app, mobile app, game, command-line tool, library, plugin, firmware, data pipeline, a mix). A mix is several products sharing a core: decide what is shared.
- **Targets**: every platform, OS, browser, device class and minimum version. Each target multiplies testing and constrains every later pick.
- **Distribution**: how it reaches users, and whose rules apply on the way (store review, package registry policy, signing, notarisation, export rules).
- **Connectivity**: online only, offline-capable, offline-first, sync between devices.
- **Tenancy**: one user, one household, many isolated customers, a public audience.
- **Accessibility and language**: accessibility standard to meet; translation, locale formats, right-to-left text. Retrofitting either is expensive.
- **Licence**: the project's own licence, and which dependency licences that allows. Check licence compatibility before any dependency is chosen.

## Core technology

- **Language and runtime**: driven by targets, ecosystem fit for the domain, performance needs, and who maintains it.
- **Primary framework or engine**: the piece the whole codebase will be shaped around. The most expensive swap in most projects.
- **Interface technology**: how users see and touch it (UI toolkit, rendering approach, terminal UI, API only).
- **Build and package tooling**: build system, package manager, lockfiles, reproducible builds.
- **Toolchain pinning**: how language, runtime and tool versions are fixed for every machine and CI.

## Architecture

- **Overall shape**: single deployable, modular single deployable, several services, client and server split, plugin host. Start with the simplest shape the goal allows; splitting later is cheaper than merging.
- **Module boundaries**: the main parts and the interfaces between them. Deep modules: a lot of behaviour behind a small interface.
- **Extension model**: does anyone outside the core add behaviour (plugins, mods, scripting, themes)? Designing for it later breaks every extension.
- **State and concurrency**: where state lives, who may change it, threading or async model, how work is scheduled.
- **Interfaces and contracts**: API style, schema-first or code-first, versioning and deprecation policy, wire formats.
- **Error handling**: how errors are represented, propagated, reported to users and to operators.

## Data

- **Storage**: kind of store for each kind of data (relational, document, key-value, files, embedded, in memory), and who owns each.
- **Schema change**: how schemas and stored formats evolve; migrations forward and back; versioned save or file formats.
- **Identity of records**: identifier scheme; whether IDs are exposed, guessable, sortable, generated offline.
- **Time**: storage in UTC with zone kept where it matters; calendars, recurrence, daylight saving.
- **Numbers and money**: precision, rounding, currency; never binary floating point for money.
- **Text**: encoding, normalisation, collation and search across languages.
- **Large files**: where blobs live, how they are referenced, uploaded, served, cleaned up.
- **Search, caching, queues**: needed now, or a deferred area with a trigger?
- **Backup and restore**: what is backed up, how often, where, and how a restore is tested.
- **Retention and privacy**: what personal data is held, why, for how long, how it is exported and erased.
- **Import and export**: open formats in and out; avoiding user lock-in.

## Security and identity

- **Threat model**: who might attack it, what they would want, what the worst outcome is.
- **Authentication and authorisation**: who users are, how they prove it, what each may do; roles versus finer-grained permissions.
- **Secrets**: where keys and credentials live in development, CI and production; rotation.
- **Supply chain**: dependency vetting, pinning, automated update policy, provenance, software bill of materials.
- **Input and output handling**: validation at boundaries, encoding on output, file and archive handling, sandboxing of untrusted content.
- **Compliance**: regulations that apply to the data or the users.

## Delivery and operations

- **Where it runs**: user devices, own hardware, a hosting provider, an edge network, a store. Portability between providers if lock-in matters.
- **Environments**: local, preview, staging, production; how close local is to production.
- **Configuration**: how config is supplied and validated; one artefact promoted across environments.
- **Infrastructure as code**: whether the running environment is described in the repo.
- **Release and versioning**: version scheme, changelog, release automation, rollback path, update channel for installed software.
- **Observability**: logs, metrics, traces, crash and error reporting, health checks; what "healthy" means.
- **Capacity and cost**: expected load, growth path, cost ceiling.

## Engineering workflow

- **Repository layout**: one repo or several; folder structure by feature or by layer; where generated code goes.
- **Quality gates**: formatter, linter, type checking, all enforced in CI and runnable locally with one command.
- **Testing strategy**: which seams are tested and at what level; test framework; fixtures and test data; end-to-end coverage of the main journeys; how tests stay fast.
- **Continuous integration**: what runs on every change, on which platforms, how long it may take.
- **Dependency updates**: automated, batched, reviewed; who merges them.
- **Development environment**: one command from fresh clone to running app and passing tests.
- **Documentation**: README, architecture overview (the foundation doc), ADRs, glossary, contributor guide.
- **Branching and review**: branch model, review rules, commit conventions.

## Add-ons by project kind

Add the questions for every kind that applies.

- **Game**: engine versus framework versus custom; asset pipeline and formats; save format and versioning; determinism (replays, lockstep networking); networking model and authority; input devices; target hardware budgets (frame time, memory); platform certification and store rules; modding.
- **Web application**: rendering model (server, static, client, hybrid); browser support; search engine and link preview needs; session handling; real-time updates; content management.
- **Mobile application**: native versus cross-platform; minimum OS versions; store review rules; background execution limits; push notifications; offline storage; deep links.
- **Command-line tool**: distribution (package managers, single binary, script); config and data locations per OS conventions; exit codes and machine-readable output; shell completion; signals and long-running behaviour.
- **Library or SDK**: public API surface and stability promise; semantic versioning; supported runtime matrix; packaging for each ecosystem; documentation generation; deprecation policy.
- **Self-hosted service**: install and upgrade path; container versus native; reverse proxy and TLS; state location and backups; resource limits; running behind a home network.
- **Data or ML**: reproducibility; data versioning and lineage; experiment tracking; evaluation sets; model serving and monitoring; privacy of training data.
- **Features built on AI models**: provider abstraction and switching cost; evaluation of output quality; cost per request; latency; privacy of prompts; fallback when the model fails.
- **Embedded or IoT**: toolchain and hardware abstraction; over-the-air update with rollback; power budget; security of the device in hostile hands.
- **Real-time or multiplayer**: authority model; latency tolerance; reconnection and state recovery; cheating.
