# Set up and repair ci-events

## Tell it what live means

`.github/ci-events.json` on the project's default branch names its rollout. Without one, a watch `--until live` ends once CI passes on the default branch, on the merge commit or a newer one. Its `done` line then has `stage: "main"`, and `why` says that there is no rollout to follow. Add the file to every project that deploys.

A change that the `paths-ignore` list of the project's `ci.yml` covers entirely, and that has no push run, doesn't deploy. It ends with `stage: "live"`, and `why` says that CI was skipped.

If a merge hasn't started a run on the default branch after 5 minutes, as in a project without workflows, the watch goes on to the next stage.

The file takes one of two forms. Both read the cluster with `kubectl` and its current context, except the Flux form on Forgejo, which reads commit statuses. Without access to the cluster, the watch ends at the last stage it can see and says so.

### Flux applies the repository

```json
{"live": {"branch": "deploy", "flux": true}}
```

`branch` is the branch a promotion moves. `flux` means that Flux applies it: live then needs every Flux Kustomization Ready on a commit that contains the change.

On Forgejo, live comes from the commit statuses `flux/<kustomization>` on the deploy branch. Flux sets them through a notification `Provider` of type `gitea`, whose `spec.commitStatusExpr` must be:

```yaml
commitStatusExpr: "'flux/' + event.involvedObject.name"
```

- **Which Kustomizations count:** when `kubectl` reaches the cluster that applies the repository, exactly its Kustomizations. Otherwise, those that reported on the last deployed commits. A change that removes a Kustomization is then pending until the next deployment, and `why` names that Kustomization.
- **Reverts:** the watch ends with exit 1 if a later pull request or `git revert` undid the change. `why` names the revert.

### The project publishes an image

Another repository's manifests run the image:

```json
{"live": {"image": "ghcr.io/owner/app", "workflow": "image.yml"}}
```

`image` is the image without a tag. Live needs every workload that runs a release of it to have rolled out one that contains the change. A release's tag is `<default branch>-<commit>`, with anything after another hyphen, such as `main-1a2b3c4d5e6f-1798022712`. Other tags, such as a preview's, don't count.

`workflow` is the project's own workflow file that builds the image on the default branch. A change that this workflow skips has nothing to roll out, so it is live once CI passes there.

Leave `workflow` out when another repository builds the image:

```json
{"live": {"image": "ghcr.io/owner/app"}}
```

The watch then waits for a release with every change. A change that doesn't build an image ends at the time limit, with exit 4.

## Log in

- **GitHub:** `gh auth login`, or `GH_TOKEN`.
- **Forgejo:** `FORGEJO_URL` and `FORGEJO_TOKEN`, a token that can read the repository and its issues. Set them in the environment or in `~/.config/homelab/forgejo.env`. With `FORGEJO_TOKEN` alone, every server but GitHub counts as Forgejo.
- **Logs on Forgejo:** its API has none. Set `LOKI_URL` in the same place to a Loki that keeps the runners' logs, and `job_failed` has `log` and a `cause` from it. Without Loki, `cause` gives the job's page.

`ci-events --help` lists the permissions and scopes.

With many watches running, a look can take longer than `--interval`. Leave that flag at its default.

## Install the command

`ci-events` needs Node 22.18 or later. Run `scripts/ci-events.ts` from this skill's folder by its absolute path, or link it once:

```sh
ln -s "<this skill's folder>/scripts/ci-events.ts" ~/.local/bin/ci-events
```

## Repair the command

Fix the cause in the skill's source repository, because the next update replaces an installed copy. Add a case that fails on it to `tests/ci-events/ci-events.test.ts` there, or to `tests/ci-events/forgejo.test.ts` when it is about Forgejo. Then run that file with `node --test` until it passes.

| File | Holds |
|---|---|
| `scripts/watch.ts` | The stages |
| `scripts/options.ts` | The flags, `--help` and the exit codes |
| `scripts/target.ts` | The choice of the server and its login |
| `scripts/github.ts` | The requests |
| `scripts/forgejo.ts` | What Forgejo answers, in GitHub's shapes |
| `scripts/flux.ts`, `scripts/image.ts` | Whether a rollout has the change |
| `scripts/cause.ts` | The choice of failure lines |
| `scripts/limits.ts` | The rate limits, which GitHub has and Forgejo doesn't |
| `scripts/shared.ts` | The files that processes share |
