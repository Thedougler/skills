---
name: homelab-project-onboarding
description: "Integrates a project repository into Nick's homelab: CI on the self-hosted runners, its image built and delivered by Flux image automation, and its app on the K3s cluster with doors, Homepage, Gatus and Vaultwarden secrets. Use when creating a repo that should run on the homelab, moving an existing repo's CI onto the homelab runners, or deploying a project's image onto the cluster."
---

# Homelab project onboarding

Bring a project onto the homelab end to end. The work spans two repos: the project's own (CI, Dockerfile) and `~/homelab-ops` (runners, image automation, the app's manifests). The `AGENTS.md` and `.omp/RULES.md` files in homelab-ops hold the conventions and every doc named in this skill. Read both before the first change, even when you start in the project's repo.

**Done when**, for each part in scope:

- the project's CI has a green run on the homelab runners for your commit (run URL and SHA);
- a `main` run of its image workflow pushed a release tag, and `flux get images policy <project> -n flux-system` selects it;
- the app's Flux Kustomization is Ready and its pod is Ready on that digest;
- its LAN and tailnet addresses answer, its Homepage tile shows (with its widget where Homepage has one), and its Gatus checks pass;
- your reply lists each new address as a full URL (homelab-ops `AGENTS.md`, "Tell Nick every address change").

An app from an upstream image (no repo of Nick's) starts at [Deploy](#4-deploy).

## 1. Scope

List which parts apply: CI only, a published image, a deployed app, public exposure. Nick decides what the app does and whether it is public. Ask him with `ask` (options and a recommendation) before you build, and carry on with the parts his answer doesn't change. Every other choice has a standard answer in the docs named in this skill: use it. **Done when** each part is marked in or out, and exposure is private (LAN and tailnet) unless Nick named a public hostname.

## 2. CI on the homelab runners

Every project calls one shared CI job, which runs the project's `ci:<name>` mise tasks, and only those whose `sources` a change touches. List every file a check reads in its `sources`: if one is missing, the check silently doesn't run.

- **New repo:** create it from the template with `gh repo create Thedougler/<name> --private --template Thedougler/repo-template`, then follow "Start a project" in its README: delete the template-only files, pin the tools in `mise.toml`, and write each check as a `ci:<name>` task with its `sources`. The README also lists the `runs-on` label set for each platform. Set artifact retention to 2 days with `gh api -X PUT repos/Thedougler/<name>/actions/permissions/artifact-and-log-retention -F days=2`, because artifacts on private repos are Nick's only billed GitHub storage and he wants GitHub free or cheap. An upload keeps that default. An upload that a person or a deploy downloads later states `retention-days`, and the repo setting rises to match.
- **Existing repo:** copy the template's `.github/workflows/ci.yml` as it is, turn each check into a `ci:<name>` task with its `sources`, and delete the workflow jobs it replaces. runner-dispatch serves Linux, Windows, and macOS jobs for every Thedougler repo with nothing to register (homelab-ops `docs/services/runner-dispatch.md`).
- **Public repo:** do nothing more. The shared job runs a fork's pull request on GitHub's own runner.
- **Outgrown the shared pool** (its in-flight cap, Docker-in-Docker, a GPU): give the project its own ARC scale set in homelab-ops, modeled on `immich-lora-datasets-docker` with its egress policy (`docs/services/github-runner.md`), and pass its label as the shared job's `runs-on` input. Image builds alone never need one: they run on the shared BuildKit.

Write and validate the workflows with the `github-actions` skill. A custom label goes in the project's `.github/actionlint.yaml`. **Done when** a run on your commit is green on a self-hosted runner, followed with the `ci-events` skill.

## 3. Image

Follow homelab-ops `docs/services/image-automation.md`, "Onboarding a project", step 1. The project's `image.yml` calls the homelab-ops `app-image.yml` at `@main` and builds only when a change touches its `paths`. The Dockerfile's `smoke` stage is the image's test. Start from the template's `.github/workflows/image.yml.example` and `Dockerfile.example`: drop `.example` from both names, and narrow `paths` to the Dockerfile's inputs when they are few. Prove the image in that smoke stage and on the cluster; Nick's laptop runs no trial containers. **Done when** a `main` run pushed `main-<12 hex>-<unix time>`. Note the run's `release` and `digest` outputs for the first deploy.

## 4. Deploy

Do all homelab-ops work on a branch in `~/worktrees/homelab-ops/<branch>` cut from `origin/main`, and land it through a pull request, which the merge gate merges on green. Read the `flux-cli` and `k3s` skills first.

- **Image automation:** steps 2 and 3 of "Onboarding a project": one input in `clusters/homelab/image-automation/first-party-images.yaml`, and the marker on the image line, which starts at the release tag and digest from step 3. From then on Flux opens the digest pull requests; Renovate leaves `ghcr.io/thedougler/**` alone.
- **Manifests:** the app layout and file names in homelab-ops `AGENTS.md`, "Cluster manifests"; steps and checks in `runbooks/flux.md`, "Adding an app". Copy the closest live app: `apps/production/suggestarr/` (web app with state), `avtt-preview/` (first-party Deployment), `immich-lora-datasets/` (first-party CronJob with an ExternalSecret). A private GHCR image pulls with `imagePullSecrets: [{name: ghcr-pull}]`.
- **Sizing:** Git sets no CPU or memory; the LimitRange and VPA size the pod (`docs/flux.md`, "Memory").
- **Network:** `production` denies by default, so the app ships an `access.yaml` admitting only its real callers (`docs/services/public-access.md`, "Backend access").
- **Secrets:** each new secret is a Vaultwarden item in organisation `Kubernetes`, made with the `vaultwarden-item-via-eso-bridge` skill and read by an ExternalSecret in the app's directory (`docs/services/external-secrets.md`).
- **Wiring:** the app's line in its environment's `kustomization.yaml`, its `healthChecks` entry in `clusters/homelab/apps-<env>.yaml`, an `inventory/workloads.yml` entry, and `docs/services/<app>.md` with its line in `docs/README.md`.

**Done when** `mise run lint` passes locally and the pull request's CI (which runs `lint:k8s`) is green.

## 5. Doors, Homepage, Gatus

- **Private doors:** a Traefik Ingress on `<app>.lan` and a `tailscale`-class Ingress through the ingress ProxyGroup, as `suggestarr/ingress.yaml` has (`docs/services/tailscale-operator.md`). The LAN name is a `lan_extra_hosts` entry in `inventory/hosts.yml` on the ingress VIP, applied by the router's play in `ansible/` with `--check --diff` first, using the `openwrt` skill.
- **Homepage:** the `gethomepage.dev/*` annotations on the LAN Ingress, with the app's service widget and its credential through a per-app ExternalSecret; an app with no widget joins the doc's list (`docs/services/homepage.md`).
- **Gatus:** the sidecar checks every Traefik Ingress; the `gatus.home-operations.com/endpoint` annotation names the health path, and a tailnet check goes in `clusters/homelab/gatus/config.yaml` (`docs/services/gatus.md`).
- **Public** (only when Nick says so; a one-way door under `.omp/RULES.md`): `docs/services/public-access.md`, "Adding a public service".

**Done when** these ride the deploy pull request, or a follow-up one.

## 6. Land and verify

Follow each pull request with `ci-events`. Merge the project's pull request with the command its own `AGENTS.md` names. After the homelab-ops merge, verify with the `flux-cli` skill ("Verify after pushing"): the Kustomization's applied revision, the pod Ready on the release digest, `curl` on each door, the tile in Homepage's `/api/services`, the Gatus endpoint statuses, and one real request through the app. A Homepage credential from a new ExternalSecret loads after `kubectl -n production rollout restart deploy/homepage`. **Done when** every line of the done list at the top holds. Report it with the run URLs, pull request numbers, and addresses.
