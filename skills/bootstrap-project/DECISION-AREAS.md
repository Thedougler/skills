# Decision areas

In step 3, give each area a mark: one-way door, two-way door, deferred (with its trigger), or not applicable (with the reason). The questions under each area are prompts, not a form: answer them from the destination and research, and take only the real decisions to the user.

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

- **Build or adopt**: whether something that exists already meets the destination, as it is or with configuration. It can be a product, a service or an open-source project. Adopting is often the most maintainable answer. Research it like any other candidate before deciding to build.
- **Form**: what the thing is (hosted service, website, desktop app, mobile app, game, command-line tool, library, plugin, firmware, data pipeline, a mix). A mix is several products sharing a core: decide what is shared.
- **Targets**: every platform, OS, browser, device class and minimum version. Each target multiplies testing and constrains every later pick.
- **Distribution**: how it reaches users and whose rules apply on the way (store review, package registry policy, signing, notarisation, export rules).
- **Connectivity**: online only, offline-capable, offline-first, sync between devices.
- **Tenancy**: whether it serves one user or household, many isolated customers or a public audience.
- **Accessibility and language**: the accessibility standard to meet. For language, also decide on translation, locale formats and right-to-left text. Retrofitting either is expensive.
- **Licence**: the project's own licence, and which dependency licences that allows. Check licence compatibility before any dependency is chosen.

## Core technology

- **Language and runtime**: driven by targets and performance needs, by ecosystem fit for the domain and by who maintains it.
- **Primary framework or engine**: the piece the whole codebase will be built around. The most expensive swap in most projects.
- **Interface technology**: how users see and touch it (UI toolkit and rendering approach, terminal UI or API only).
- **Build and package tooling**: build system, package manager, lockfiles, reproducible builds.
- **Toolchain pinning**: how language, runtime and tool versions are fixed for every machine and CI.

## Architecture

- **Overall structure**: how many deployables there are and how they divide the work. The options include one deployable (plain or modular), several services, a client and server split, and a plugin host. Start with the simplest structure that meets the goal, because splitting later is cheaper than merging.
- **Module boundaries**: the main parts and the interfaces between them. Deep modules: a lot of behaviour behind a small interface.
- **Extension model**: does anyone outside the core add behaviour (plugins, mods, scripting, themes)? Designing for it later breaks every extension.
- **State and concurrency**: where state lives and who may change it, the threading or async model and how work is scheduled.
- **Interfaces and contracts**: API style, schema-first or code-first, versioning and deprecation policy, wire formats.
- **Error handling**: how errors are represented, propagated, reported to users and to operators.

## Data

- **Storage**: kind of store for each kind of data (relational, document, key-value, files, embedded, in memory), and data ownership: which part of the system is responsible for each.
- **Schema change**: how schemas and stored formats evolve. This covers migrations forward and back, and versioned save or file formats.
- **Identity of records**: identifier scheme, and whether IDs are exposed, guessable, sortable, generated offline.
- **Time**: storage in UTC with zone kept where it matters. Calendars, recurrence and daylight saving belong here too.
- **Numbers and money**: precision, rounding and currency. Store money in a decimal or integer type, never in binary floating point.
- **Text**: encoding, normalisation, collation and search across languages.
- **Large files**: where blobs live, how they are referenced, uploaded, served, cleaned up.
- **Search, caching, queues**: needed now, or a deferred area with a trigger?
- **Backup and restore**: what is backed up, how often, where, and how a restore is tested.
- **Retention and privacy**: what personal data is held, why, for how long, how it is exported and erased.
- **Import and export**: open formats in and out, to avoid user lock-in.

## Security and identity

- **Threat model**: who might attack it and what they would want, and what the worst outcome is.
- **Authentication and authorisation**: who users are and how they prove it, and what each may do under roles or finer-grained permissions.
- **Secrets**: how keys and credentials are stored and rotated in development, in CI and in production.
- **Supply chain**: dependency vetting, pinning, automated update policy, provenance, software bill of materials.
- **Input and output handling**: validation at boundaries and encoding on output, with file and archive handling and sandboxing of untrusted content.
- **Compliance**: regulations that apply to the data or the users.

## Delivery and operations

- **Where it runs**, and portability between providers if lock-in matters:
  - user devices
  - own hardware
  - a hosting provider
  - an edge network
  - a store
- **Environments**: local, preview, staging and production, and how close local is to production.
- **Configuration**: how config is supplied and validated, with one artefact promoted across environments.
- **Infrastructure as code**: whether the running environment is described in the repo.
- **Release and versioning**: version scheme, changelog, release automation, rollback path, update channel for installed software.
- **Observability**: logs, metrics, traces, crash and error reporting, health checks, and what "healthy" means.
- **Capacity and cost**: expected load and growth path, within a cost ceiling.

## Engineering workflow

- **Repository layout**: one repo or several, with folders by feature or by layer. Decide where generated code goes too.
- **Quality gates**: formatter, linter, type checking, all enforced in CI and runnable locally with one command.
- **Testing strategy**: which seams are tested and at what level. Decide on the test framework, on fixtures and test data, on end-to-end coverage of the main journeys and on how tests remain fast.
- **Continuous integration**: what runs on every change and on which platforms, with a limit on how long it may take.
- **Dependency updates**: automated, batched, reviewed, and who merges them.
- **Development environment**: one command from fresh clone to running app and passing tests.
- **Agent harness**: which coding agents work on the project. Decide where each one runs (locally, in the cloud, in CI) and how much it may do unattended. Every project decides this and step 10 sets it up, so mark it a two-way door, never deferred or not applicable.
- **Documentation**: README, architecture overview (the foundation doc), ADRs, glossary, contributor guide.
- **Branching and review**: branch model and review rules, with commit conventions.

## Add-ons by project kind

Add the questions for every kind that applies.

- **Game**:
  - engine versus framework versus custom
  - asset pipeline and formats
  - save format and versioning
  - determinism (replays, lockstep networking)
  - networking model and authority
  - input devices
  - target hardware budgets (frame time, memory)
  - platform certification and store rules
  - modding
- **Web application**:
  - rendering model (server, static, client, hybrid)
  - browser support
  - search engine and link preview needs
  - session handling
  - real-time updates
  - content management
- **Mobile application**:
  - native versus cross-platform
  - minimum OS versions
  - store review rules
  - background execution limits
  - push notifications
  - offline storage
  - deep links
- **Command-line tool**:
  - distribution (package managers, single binary, script)
  - config and data locations per OS conventions
  - exit codes and machine-readable output
  - shell completion
  - signals and long-running behaviour
- **Library or SDK**:
  - public API surface and stability promise
  - semantic versioning
  - supported runtime matrix
  - packaging for each ecosystem
  - documentation generation
  - deprecation policy
- **Self-hosted service**:
  - install and upgrade path
  - container versus native
  - reverse proxy and TLS
  - state location and backups
  - resource limits
  - running behind a home network
- **Data or ML**:
  - reproducibility
  - data versioning and lineage
  - experiment tracking
  - evaluation sets
  - model serving and monitoring
  - privacy of training data
- **Features built on AI models**:
  - provider abstraction and switching cost
  - evaluation of output quality
  - cost per request
  - latency
  - privacy of prompts
  - fallback when the model fails
- **Embedded or IoT**:
  - toolchain and hardware abstraction
  - over-the-air update with rollback
  - power budget
  - security of the device in hostile hands
- **Real-time or multiplayer**:
  - authority model
  - latency tolerance
  - reconnection and state recovery
  - cheating
