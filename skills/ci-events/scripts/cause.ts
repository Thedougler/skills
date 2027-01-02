/** Why a job failed: the lines of its log that say so, picked from everything it printed. */

// biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escapes are what it strips.
const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;
const STAMP = /^\uFEFF?(\d{4}-\d\d-\d\dT[\d:.]+Z) ?/;
/** What a task runner puts before each line: mise and concurrently `[task] `, turbo `pkg:task: `, BuildKit `#12 `. */
const LABEL = /^(?:\[([\w@./:-]+)\]|([\w@./-]+:[\w-]+):|(#\d+)) ?/;
/** A task's own last word, and that of mise: it says that a task failed, never why. */
const TRAILER =
  /^(?:ERROR task failed|ERROR \d+ task\(s\) failed|ERROR: process .* did not complete|exited with (?:status|code) \d+|Finished in \S+)|Process completed with exit code|ELIFECYCLE|Command failed with exit code|The process '.*' failed with exit code/;
/** The command that mise shows before it runs it. */
const ECHO = /^\$ /;
const TASK_FAILED = /^(?:ERROR\b|exited with (?:status|code) [1-9])/;
/** One line per failed test, as test runners print at the end. */
const SUMMARY =
  /^(?:FAILED|ERROR) \S+(?:::| - )|^FAIL:? \S|^--- FAIL: |^\s*[✘✖×●] (?!\d)|^not ok \d|^test .* \.\.\. FAILED/;
/** A program's own error message, as pytest quotes it from the output that a failed assertion holds: it says why the summary's test failed. */
const QUOTED = /^E {2,}\[?(?:error|fatal)\]?:/i;
const ERROR =
  /(?:^|[\s[(:])(?:error|fatal|panic|exception|failed|fail|failure)(?:\[[\w-]+\])?(?:[\s:\])]|$)|\w(?:Error|Exception)\b|^E {2,}|panicked at|\b[1-9]\d* (?:errors?|failures?|violations?)\b|command not found|No such file|Permission denied|would reformat|timed out|[✗✘]/i;
/** A count of nothing, or a line about failure that is not one. */
const FINE =
  /\b(?:0|no) (?:errors?|failures?|failed|violations?|problems?)\b|\b(?:errors?|failures?|failed|violations?|invalid): ?0\b|continue-on-error|fail-fast|\bPASS(?:ED)?\b|[✓✔]/i;
/** A check that passed, between the lines of one that failed. */
const PASSED = /^\s*(?:ok\b|[✓✔])/;
const LONGEST = 300;
const LINES_AFTER = 3;

export interface StepTimes {
  started_at: string | null;
  completed_at: string | null;
}

export interface Cause {
  /** The tasks that failed, when the step ran several with labelled output. */
  tasks: string[];
  /** The lines that name the cause first; the failed task's last lines when none does. */
  lines: string[];
  /** No line names the cause: these are the last ones, so the end tells most. */
  tail: boolean;
}

export const plain = (log: string) => log.replace(ANSI, "");

/** The step's own lines up to its error, without the script GitHub echoes first, and the errors it reported itself. */
function stepLines(
  log: string,
  step: StepTimes | undefined,
): { printed: string[]; reported: string[] } {
  const from = Date.parse(step?.started_at ?? "");
  const to = Date.parse(step?.completed_at ?? "") + 1000; // GitHub gives a step's times to the second.
  const all = plain(log)
    .split("\n")
    .map((raw) => {
      const stamp = STAMP.exec(raw);
      return {
        at: stamp ? Date.parse(stamp[1] as string) : Number.NaN,
        text: raw.slice(stamp?.[0].length ?? 0).trimEnd(),
      };
    });
  const own = all.filter((line) => line.at >= from && line.at < to);
  const texts = (own.length > 0 ? own : all).map((line) => line.text);
  // The steps beside this one can share its first and last second: it ends at its exit line and begins at its `Run` line.
  const exit = texts.findIndex((text) =>
    text.startsWith("##[error]Process completed with exit code"),
  );
  const end =
    exit === -1
      ? texts.findLastIndex((text) => text.startsWith("##[error]"))
      : exit;
  const upToError = end === -1 ? texts : texts.slice(0, end + 1);
  const start = upToError.findLastIndex((text) =>
    text.startsWith("##[group]Run "),
  );
  const printed: string[] = [];
  const reported: string[] = [];
  let echoed = false;
  for (const text of upToError.slice(Math.max(start, 0))) {
    if (text.startsWith("##[group]Run ")) echoed = true;
    else if (text.startsWith("##[endgroup]")) echoed = false;
    else if (text.startsWith("##[error]"))
      reported.push(text.slice("##[error]".length));
    else if (
      !echoed &&
      !/^##\[(?:group|start-action|end-action|debug)/.test(text)
    )
      printed.push(text);
  }
  return {
    printed,
    reported: reported
      .filter((text) => !TRAILER.test(text))
      .map((text) => text.slice(0, LONGEST)),
  };
}

export function cause(
  log: string,
  step: StepTimes | undefined,
  most: number,
): Cause {
  const { printed, reported } = stepLines(log, step);
  const lines = printed.map((text) => {
    const label = LABEL.exec(text);
    return {
      label: label ? (label[1] ?? label[2] ?? label[3] ?? "") : "",
      text,
      bare: text.slice(label?.[0].length ?? 0),
    };
  });
  const labels = new Set(lines.map((line) => line.label).filter(Boolean));
  const failed = new Set(
    lines
      .filter((line) => line.label && TASK_FAILED.test(line.bare))
      .map((line) => line.label),
  );
  const tasks = labels.size > 1 ? [...failed] : [];
  const telling = lines.filter(
    (line) =>
      /[\p{L}\p{N}]/u.test(line.bare) &&
      !TRAILER.test(line.bare) &&
      !ECHO.test(line.bare),
  );
  const labelled =
    tasks.length > 0
      ? telling.filter((line) => failed.has(line.label))
      : telling;
  // A task that runs alone can print without its label.
  const own =
    labelled.length > 0 ? labelled : telling.filter((line) => !line.label);
  // One failed task is named once, in `tasks`.
  const texts = own.map((line) =>
    (tasks.length === 1 ? line.bare : line.text).slice(0, LONGEST),
  );

  const quoted = texts[own.findIndex((line) => QUOTED.test(line.bare))];
  const picked = new Set<string>([
    ...(quoted ? [quoted] : []),
    ...texts.filter((text) => SUMMARY.test(text)),
  ]);
  texts.forEach((text, i) => {
    if (!ERROR.test(text) || FINE.test(text)) return;
    texts.slice(i, i + 1 + LINES_AFTER).forEach((near, after) => {
      if (!PASSED.test(own[i + after]?.bare ?? "")) picked.add(near);
    });
  });
  const told =
    picked.size > 0
      ? [...picked]
      : texts.slice(-Math.max(most - reported.length, 1));
  return {
    tasks,
    lines: [...new Set([...reported, ...told])].slice(0, most),
    tail: picked.size === 0 && reported.length === 0,
  };
}
