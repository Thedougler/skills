#!/usr/bin/env bash
# Builds the three sample repos used by these evals under the directory given.
set -euo pipefail
out="${1:?usage: build-fixtures.sh <dir>}"
mkdir -p "$out"; out="$(cd "$out" && pwd)"

# site: Astro + AI SDK (bundles a skill) + Tailwind 4 + ntfy env vars
A="$out/site"; mkdir -p "$A/src/pages"; cd "$A"; git init -q
cat > package.json <<'J'
{ "name": "portfolio", "private": true, "type": "module",
  "scripts": { "dev": "astro dev", "build": "astro build" },
  "dependencies": { "astro": "^7.5.2", "ai": "^7.1.16", "@ai-sdk/anthropic": "*", "tailwindcss": "^4.1.0", "@tailwindcss/vite": "^4.1.0" } }
J
cat > astro.config.mjs <<'J'
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
export default defineConfig({ output: 'server', vite: { plugins: [tailwindcss()] } });
J
cat > src/pages/index.astro <<'J'
---
const title = "Nick's homelab";
---
<html><body class="p-8"><h1 class="text-3xl">{title}</h1></body></html>
J
printf 'NTFY_URL=https://ntfy.example.net\nNTFY_TOPIC=contact\nANTHROPIC_API_KEY=\n' > .env.example
printf 'node_modules\n.env\n' > .gitignore
npm install -q
git add -A; git commit -qm init

# homelab: Flux + Helm + Terraform (Cloudflare v5) + a contributor-only skill
B="$out/homelab"; mkdir -p "$B/clusters/prod/flux-system" "$B/apps/jellyfin" "$B/terraform" "$B/.agents/skills/review-pr"; cd "$B"; git init -q
cat > clusters/prod/flux-system/gotk-sync.yaml <<'Y'
apiVersion: source.toolkit.fluxcd.io/v1
kind: GitRepository
metadata: { name: flux-system, namespace: flux-system }
spec: { interval: 1m, url: ssh://git@github.com/example/homelab, ref: { branch: main } }
---
apiVersion: kustomize.toolkit.fluxcd.io/v1
kind: Kustomization
metadata: { name: apps, namespace: flux-system }
spec: { interval: 10m, path: ./apps, prune: true, sourceRef: { kind: GitRepository, name: flux-system } }
Y
cat > apps/jellyfin/helmrelease.yaml <<'Y'
apiVersion: helm.toolkit.fluxcd.io/v2
kind: HelmRelease
metadata: { name: jellyfin, namespace: media }
spec:
  interval: 30m
  chart: { spec: { chart: jellyfin, version: "2.1.0", sourceRef: { kind: HelmRepository, name: jellyfin, namespace: flux-system } } }
  values: { persistence: { config: { size: 5Gi } } }
Y
printf 'resources:\n  - jellyfin/helmrelease.yaml\n' > apps/kustomization.yaml
cat > terraform/main.tf <<'T'
terraform {
  required_providers {
    cloudflare = { source = "cloudflare/cloudflare", version = "~> 5.0" }
  }
}
variable "zone_id" { type = string }
resource "cloudflare_dns_record" "jellyfin" {
  zone_id = var.zone_id
  name    = "jellyfin"
  type    = "CNAME"
  content = "tunnel.example.net"
  proxied = true
  ttl     = 1
}
T
cat > .agents/skills/review-pr/SKILL.md <<'S'
---
name: review-pr
description: Review pull requests to this repo for style and changelog entries.
---
# Review PR
Check that each PR has a changelog line and follows the repo's YAML formatting.
S
printf '# Agents\nKubernetes homelab managed by Flux. Terraform manages Cloudflare DNS.\n' > AGENTS.md
git add -A; git commit -qm init

# api: FastAPI + SQLModel (both bundle skills) with a stale coverage map
C="$out/api"; mkdir -p "$C/app" "$C/docs/agents"; cd "$C"; git init -q
cat > pyproject.toml <<'P'
[project]
name = "inventory-api"
version = "0.1.0"
requires-python = ">=3.12"
dependencies = ["fastapi[standard]>=0.128", "sqlmodel>=0.0.27"]
P
cat > app/main.py <<'P'
from fastapi import FastAPI
app = FastAPI()
@app.get("/health")
def health():
    return {"ok": True}
P
cat > docs/agents/expertise.md <<'M'
# Expertise coverage

Checked: 2026-09-02.

| Technology | Version | Evidence | Skill | Source | Kind |
|---|---|---|---|---|---|
| FastAPI | 0.115 | uv.lock | fastapi | bundled in `fastapi` | bundled |
| SQLModel | 0.0.22 | uv.lock | sqlmodel | bundled in `sqlmodel` | bundled |
M
printf '.venv\n__pycache__\n' > .gitignore
uv lock -q; uv sync -q
git add -A; git commit -qm init
echo "Fixtures in $out"
