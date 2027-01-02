/** Read the `paths-ignore` filter of a project's ci.yml, without inferring that a workflow it can't read skips CI. */
import { type Api, optional } from "./github.ts";

export interface ChangedFile {
  filename: string;
  status: string;
  previous_filename?: string;
}

// https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#git-diff-comparisons
// The API can return more paths than Actions checks. Check the entire change, not just the first 300.
const WORKFLOW = ".github/workflows/ci.yml";
/** Paths of plain names, `*` and `**`. A `!`, `?`, `+` or `[` is a rule that this does not read. */
const PLAIN = /^[\w./*-]+$/;

/** https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#filter-pattern-cheat-sheet */
function matcher(pattern: string): RegExp {
  const source = pattern.replace(
    /\*\*\/|\*\*|\*|[.]/g,
    (part) => ({ "**/": "(?:.*/)?", "**": ".*", "*": "[^/]*" })[part] ?? "\\.",
  );
  return new RegExp(`^${source}$`);
}

/** The paths that alone start no run of `event` on `branch`; null when the workflow is not one that this can read. */
export function ignored(
  workflow: string,
  event: "push" | "pull_request",
  branch: string,
): RegExp[] | null {
  const on = /^on:\n((?:(?:[ \t].*)?(?:\n|$))*)/m.exec(
    workflow.replaceAll("\r\n", "\n"),
  )?.[1];
  if (!on) return null;
  const events = on.replace(/^[ \t]*#.*\n/gm, "").split(/(?=^ {2}\w+:)/m);
  const own = events.find((text) => text.startsWith(`  ${event}:\n`));
  if (!own) return null;
  const [, ...keys] = own.split(/(?=^ {4}[\w-]+:)/m);
  const known = event === "push" ? [`    branches: [${branch}]`] : [];
  const [paths, ...others] = keys
    .map((key) => key.trimEnd())
    .filter((key) => !known.includes(key));
  if (!paths || others.length > 0 || keys.length !== known.length + 1)
    return null;
  const list = "((?:\\n {6}- .+)+)";
  const named = /^ {4}paths-ignore: \*(\w+)$/.exec(paths)?.[1];
  const found = named
    ? new RegExp(`^ {4}paths-ignore: &${named}${list}`, "m").exec(
        on.replace(/^[ \t]*#.*\n/gm, ""),
      )
    : new RegExp(`^ {4}paths-ignore:(?: &\\w+)?${list}$`).exec(paths);
  const patterns = found?.[1]
    ?.trim()
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s*- /, "")
        .replace(/^(["'])(.*)\1$/, "$2")
        .trim(),
    );
  return patterns?.every((pattern) => PLAIN.test(pattern))
    ? patterns.map(matcher)
    : null;
}

export async function skipsCi(
  api: Api,
  sha: string,
  target: { pr: number; count: number } | { branch: string },
): Promise<boolean> {
  const lookup = await optional(
    api.get<{ content?: string }>(
      `contents/${WORKFLOW}?ref=${sha}`,
      Number.POSITIVE_INFINITY,
    ),
  );
  const workflow = Buffer.from(lookup?.content ?? "", "base64").toString();
  const texts =
    "pr" in target
      ? ignored(workflow, "pull_request", "")
      : ignored(workflow, "push", target.branch);
  if (!texts) return false;
  const isText = (path: string) => texts.some((text) => text.test(path));
  // https://docs.github.com/en/rest/pulls/pulls#list-pull-requests-files and /rest/commits/commits#get-a-commit
  // Both endpoints cap the complete changed-file list at 3,000 entries.
  if ("pr" in target && !(target.count > 0 && target.count < 3000))
    return false;
  const path =
    "pr" in target
      ? `pulls/${target.pr}/files?per_page=100`
      : `commits/${sha}?per_page=100`;
  const files = await optional(
    api.list<ChangedFile>(
      path,
      "pr" in target ? undefined : "files",
      "pr" in target ? 0 : Number.POSITIVE_INFINITY,
    ),
  );
  return (
    !!files?.length &&
    files.length < 3000 &&
    (!("pr" in target) || files.length === target.count) &&
    files.every(
      (file) =>
        isText(file.filename) &&
        (file.previous_filename
          ? isText(file.previous_filename)
          : file.status !== "renamed"),
    )
  );
}
