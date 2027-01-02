/** Whether Flux runs a change: from its Kustomizations in a cluster, or from the statuses that it sets on commits. */
import type { Verdict } from "./options.ts";

export interface Kustomization {
  kind?: string;
  metadata: { name: string; namespace: string };
  spec: {
    suspend?: boolean;
    sourceRef?: { kind: string; name: string; namespace?: string };
  };
  status?: {
    lastAppliedRevision?: string;
    lastAttemptedRevision?: string;
    conditions?: {
      type: string;
      status: string;
      reason: string;
      message: string;
    }[];
  };
}

/** `refs/heads/deploy@sha1:<sha>` or `deploy@sha1:<sha>`. */
const REVISION = /^(?:refs\/heads\/)?(.+)@sha1:([0-9a-f]{40})$/;
/** Not Ready for now, by itself: Flux tries again without anyone's help. */
const PASSING: Record<string, true> = {
  DependencyNotReady: true,
  Progressing: true,
  ProgressingWithRetry: true,
};
const NAMED = 3;

function revision(text: string | undefined) {
  const match = REVISION.exec(text ?? "");
  return match ? { branch: match[1] as string, sha: match[2] as string } : null;
}

interface GitSource {
  kind: "GitRepository";
  metadata: { name: string; namespace: string };
  spec: { url: string };
}
export const FOLLOWERS =
  "kustomizations.kustomize.toolkit.fluxcd.io,gitrepositories.source.toolkit.fluxcd.io";

/** The Kustomizations that Flux applies from `repo` on a server other than GitHub; null when this cluster doesn't follow it. */
export function followers(
  items: readonly (Kustomization | GitSource)[],
  repo: string,
): string[] | null {
  const key = (namespace: string, name: string) => `${namespace}/${name}`;
  const sources = new Set<string>();
  for (const { kind, metadata, spec } of items) {
    if (
      kind !== "GitRepository" ||
      !("url" in spec) ||
      /[@/.]github\.com[:/]/.test(spec.url)
    )
      continue;
    if (spec.url.replace(/(?:\.git)?\/?$/, "").endsWith(`/${repo}`))
      sources.add(key(metadata.namespace, metadata.name));
  }
  const names = items.flatMap(({ kind, metadata, spec }) => {
    const from =
      kind === "Kustomization" && "sourceRef" in spec && !spec.suspend
        ? spec.sourceRef
        : undefined;
    return from?.kind === "GitRepository" &&
      sources.has(key(from.namespace ?? metadata.namespace, from.name))
      ? [metadata.name]
      : [];
  });
  return names.length > 0 ? names : null;
}

/** The commits the verdict has to compare with the change. */
export const commits = (items: readonly Kustomization[]) =>
  new Set(
    items
      .flatMap(({ status }) => [
        revision(status?.lastAppliedRevision),
        revision(status?.lastAttemptedRevision),
      ])
      .flatMap((seen) => (seen ? [seen.sha] : [])),
  );

/**
 * Live when every Kustomization that follows `branch` is Ready on a commit that contains the change. One that has
 * applied nothing yet counts as not ready: the change itself may have added it.
 */
export function rollout(
  items: readonly Kustomization[],
  branch: string,
  contains: (sha: string) => boolean,
): Verdict {
  const waiting: string[] = [];
  let ready = 0;
  for (const { metadata, spec, status } of items) {
    const applied = revision(status?.lastAppliedRevision);
    const attempted = revision(status?.lastAttemptedRevision);
    const source = applied ?? attempted;
    if (spec.suspend || (source && source.branch !== branch)) continue;
    const condition = status?.conditions?.find((c) => c.type === "Ready");
    if (condition?.status === "True" && applied && contains(applied.sha)) {
      ready++;
      continue;
    }
    if (
      condition?.status === "False" &&
      !PASSING[condition.reason] &&
      attempted &&
      contains(attempted.sha)
    )
      return {
        is: "failed",
        why: `Flux could not roll out ${metadata.name} (${condition.reason}): ${condition.message.slice(0, 500)}`,
        next: `kubectl -n ${metadata.namespace} describe kustomizations.kustomize.toolkit.fluxcd.io ${metadata.name}`,
      };
    waiting.push(metadata.name);
  }
  const all = ready + waiting.length;
  if (all === 0)
    return {
      is: "blocked",
      why: `rollout not observable: the cluster has no Flux Kustomization that follows ${branch}`,
    };
  if (waiting.length === 0) return { is: "passed", kustomizations: all };
  return unfinished(all, waiting);
}

/** A commit status, as GitHub's API shows it. */
export interface Status {
  id: number;
  context: string;
  state: string;
  description: string | null;
}
/** What Flux says of one Kustomization at one commit. */
export interface Said {
  state: "ready" | "failed" | "waiting";
  why: string;
}

/**
 * Flux's commit statuses, by Kustomization. Their context is `flux/<name>`: the Provider's `commitStatusExpr` is
 * `'flux/' + event.involvedObject.name`.
 * Context7: /fluxcd/notification-controller at v1.10.2, internal/notifier/gitea.go. Every event without an error becomes `success`, such as "dependency not ready", so only the
 * reason in the description tells that a Kustomization is Ready.
 */
export function said(statuses: readonly Status[]): Map<string, Said> {
  const newest = new Map<string, Said>();
  for (const { context, state, description } of [...statuses].sort(
    (a, b) => b.id - a.id,
  )) {
    const name = /^flux\/(.+)$/.exec(context)?.[1];
    if (!name || newest.has(name)) continue;
    const why = description ?? "";
    const ready = state === "success" && why === "reconciliation succeeded";
    newest.set(name, {
      why,
      state: ready
        ? "ready"
        : state === "failure" || state === "error"
          ? "failed"
          : "waiting",
    });
  }
  return newest;
}

/** Live when the last word on every Kustomization in `names` is that it is Ready, on a commit that contains the change. */
export function reported(
  names: Iterable<string>,
  last: ReadonlyMap<string, Said & { commit: string; contains: boolean }>,
): Verdict {
  const all = [...names];
  const waiting: string[] = [];
  for (const name of all) {
    const word = last.get(name);
    if (word?.contains && word.state === "failed")
      return {
        is: "failed",
        why: `Flux could not roll out ${name} at ${word.commit.slice(0, 10)}: ${word.why}`,
        next: `kubectl get kustomizations.kustomize.toolkit.fluxcd.io -A --field-selector metadata.name=${name} -o yaml`,
      };
    if (!word?.contains || word.state !== "ready") waiting.push(name);
  }
  if (waiting.length === 0) return { is: "passed", kustomizations: all.length };
  return unfinished(all.length, waiting);
}

function unfinished(all: number, waiting: readonly string[]): Verdict {
  const more =
    waiting.length > NAMED ? ` and ${waiting.length - NAMED} more` : "";
  return {
    is: "pending",
    state: "running",
    why: `${all - waiting.length} of ${all} Kustomizations rolled out; waiting for ${waiting.slice(0, NAMED).join(", ")}${more}`,
    progress: true,
  };
}
