/** Whether a cluster runs a change that ships as an image, from `kubectl get <WORKLOADS> -A -o json`. */
import type { Verdict } from "./options.ts";

export const WORKLOADS =
  "deployments.apps,statefulsets.apps,daemonsets.apps,cronjobs.batch";

interface PodTemplate {
  spec: {
    containers: { image: string }[];
    initContainers?: { image: string }[];
  };
}
export interface Workload {
  kind: string;
  metadata: { name: string; namespace: string; generation?: number };
  spec: {
    replicas?: number;
    template?: PodTemplate;
    jobTemplate?: { spec: { template: PodTemplate } };
  };
  status?: {
    observedGeneration?: number;
    replicas?: number;
    updatedReplicas?: number;
    availableReplicas?: number;
    desiredNumberScheduled?: number;
    updatedNumberScheduled?: number;
    numberAvailable?: number;
    conditions?: {
      type: string;
      status: string;
      reason?: string;
      message?: string;
    }[];
  };
}
/** A workload that runs a release of the image. */
export interface Release {
  workload: Workload;
  tag: string;
  /** The abbreviated commit in its tag. */
  commit: string;
}

/**
 * The workloads that run a release of `image`: a tag `<branch>-<commit>`, with anything after another hyphen. A tag of
 * another form is no release, such as the build of a pull request that a preview runs.
 */
export function releases(
  items: readonly Workload[],
  image: string,
  branch: string,
): Release[] {
  return items.flatMap((workload) => {
    const pod = (
      workload.spec.template ?? workload.spec.jobTemplate?.spec.template
    )?.spec;
    for (const container of [
      ...(pod?.containers ?? []),
      ...(pod?.initContainers ?? []),
    ]) {
      if (!container.image.startsWith(`${image}:`)) continue;
      const tag = container.image.slice(image.length + 1).split("@")[0] ?? "";
      const commit =
        tag.startsWith(`${branch}-`) &&
        /^[0-9a-f]{7,40}(?=-|$)/.exec(tag.slice(branch.length + 1))?.[0];
      if (commit) return [{ workload, tag, commit }];
    }
    return [];
  });
}

/** Kubernetes calls a rollout complete when every pod is updated and available, and no old one runs. */
function complete({ kind, metadata, spec, status = {} }: Workload): boolean {
  // A CronJob has no pods to replace: its next Job runs the release.
  if (kind === "CronJob") return true;
  if ((status.observedGeneration ?? 0) < (metadata.generation ?? 0))
    return false;
  if (kind === "DaemonSet") {
    const wanted = status.desiredNumberScheduled ?? 0;
    return (
      (status.updatedNumberScheduled ?? 0) >= wanted &&
      (status.numberAvailable ?? 0) >= wanted
    );
  }
  const wanted = spec.replicas ?? 1;
  const updated = status.updatedReplicas ?? 0;
  return (
    updated >= wanted &&
    (status.replicas ?? 0) <= updated &&
    (status.availableReplicas ?? 0) >= wanted
  );
}

/** Live when every workload that runs a release of `image` has rolled out one that contains the change. */
export function rollout(
  running: readonly Release[],
  image: string,
  contains: (commit: string) => boolean,
): Verdict {
  if (running.length === 0)
    return {
      is: "blocked",
      why: `rollout not observable: the cluster runs no release of ${image}`,
    };
  const waiting: string[] = [];
  for (const { workload, tag, commit } of running) {
    const { kind, metadata, status } = workload;
    if (!contains(commit)) {
      waiting.push(`${metadata.name} runs ${tag}, which is without the change`);
      continue;
    }
    if (complete(workload)) continue;
    // Context7: /websites/kubernetes_io, "Deployment status ProgressDeadlineExceeded"
    const stuck = status?.conditions?.find(
      (c) => c.type === "Progressing" && c.status === "False",
    );
    if (stuck)
      return {
        is: "failed",
        why: `${metadata.name} could not roll out ${tag} (${stuck.reason}): ${(stuck.message ?? "").slice(0, 500)}`,
        next: `kubectl -n ${metadata.namespace} describe ${kind.toLowerCase()} ${metadata.name}`,
      };
    waiting.push(`${metadata.name} is rolling out ${tag}`);
  }
  if (waiting.length === 0) return { is: "passed", workloads: running.length };
  return {
    is: "pending",
    state: "running",
    why: waiting.join("; "),
    progress: true,
  };
}
