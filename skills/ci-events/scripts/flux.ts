/** Whether Flux runs a change, from `kubectl get kustomizations.kustomize.toolkit.fluxcd.io -A -o json`. */
import type { Verdict } from "./options.ts";

export interface Kustomization {
	metadata: { name: string; namespace: string };
	spec: { suspend?: boolean };
	status?: {
		lastAppliedRevision?: string;
		lastAttemptedRevision?: string;
		conditions?: { type: string; status: string; reason: string; message: string }[];
	};
}

/** `refs/heads/deploy@sha1:<sha>` or `deploy@sha1:<sha>`. */
const REVISION = /^(?:refs\/heads\/)?(.+)@sha1:([0-9a-f]{40})$/;
/** Not Ready for now, by itself: Flux tries again without anyone's help. */
const PASSING: Record<string, true> = { DependencyNotReady: true, Progressing: true, ProgressingWithRetry: true };
const NAMED = 3;

function revision(text: string | undefined) {
	const match = REVISION.exec(text ?? "");
	return match ? { branch: match[1] as string, sha: match[2] as string } : null;
}

/** The commits the verdict has to compare with the change. */
export const commits = (items: readonly Kustomization[]) =>
	new Set(
		items
			.flatMap(({ status }) => [revision(status?.lastAppliedRevision), revision(status?.lastAttemptedRevision)])
			.flatMap((seen) => (seen ? [seen.sha] : [])),
	);

/**
 * Live when every Kustomization that follows `branch` is Ready on a commit that contains the change. One that has
 * applied nothing yet counts as not ready: the change itself may have added it.
 */
export function rollout(items: readonly Kustomization[], branch: string, contains: (sha: string) => boolean): Verdict {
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
		if (condition?.status === "False" && !PASSING[condition.reason] && attempted && contains(attempted.sha))
			return {
				is: "failed",
				why: `Flux could not roll out ${metadata.name} (${condition.reason}): ${condition.message.slice(0, 500)}`,
				next: `kubectl -n ${metadata.namespace} describe kustomizations.kustomize.toolkit.fluxcd.io ${metadata.name}`,
			};
		waiting.push(metadata.name);
	}
	const all = ready + waiting.length;
	if (all === 0) return { is: "blocked", why: `rollout not observable: the cluster has no Flux Kustomization that follows ${branch}` };
	if (waiting.length === 0) return { is: "passed", kustomizations: all };
	const more = waiting.length > NAMED ? ` and ${waiting.length - NAMED} more` : "";
	return {
		is: "pending",
		state: "running",
		why: `${ready} of ${all} Kustomizations rolled out; waiting for ${waiting.slice(0, NAMED).join(", ")}${more}`,
	};
}
