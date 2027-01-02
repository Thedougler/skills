/** Wakes a watch when GitHub says its pull request changed, by way of `gh event listen`. */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

export interface Listener {
  /** The event stream is open: a change to the pull request wakes the watch. */
  attached: () => boolean;
  stop: () => void;
}

/** Listens until it is stopped. */
export function listen(repo: string, pr: string, wake: () => void): Listener {
  // https://cli.github.com/manual/gh_event_listen: events may repeat or be missed during reconnect.
  // Re-read on each event and attachment. A missing CLI or unsupported account leaves polling in place.
  if (
    process.env.GITHUB_API_URL &&
    process.env.GITHUB_API_URL !== "https://api.github.com"
  )
    return { attached: () => false, stop: () => {} };
  const events = [
    "state.changed",
    "head.changed",
    "merge_conflict",
    "check_suite.status.changed",
  ]
    .map((name) => `com.github.pull_request.${name}.v1`)
    .join(",");
  const child = spawn(
    "gh",
    [
      "event",
      "listen",
      "--resource",
      `https://github.com/${repo}/pull/${pr}`,
      "--event",
      events,
      "--follow",
    ],
    {
      env: { ...process.env, GH_PROMPT_DISABLED: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const changes = createInterface({ input: child.stdout });
  const status = createInterface({ input: child.stderr });
  let attached = false;
  child.on("error", () => {});
  child.on("close", () => {
    attached = false;
  });
  changes.on("line", wake);
  // Context7: /cli/cli at v2.108.0, pkg/cmd/event/listen/listen.go. It says "Listening for events." on each attachment, then
  // a note, and another line when the stream ends or can't be opened, which is no reason to ask GitHub anything.
  status.on("line", (line) => {
    if (line.startsWith("Listening for events")) {
      attached = true;
      wake();
    } else if (!line.startsWith("Changes made")) attached = false;
  });
  // A signal ends Node without running the watch's `finally`, so the child goes here; the signal then ends the watch.
  const signals = ["SIGHUP", "SIGINT", "SIGTERM"] as const;
  const stopped = (signal: NodeJS.Signals) => {
    child.kill();
    process.kill(process.pid, signal);
  };
  for (const signal of signals) process.once(signal, stopped);
  return {
    attached: () => attached,
    stop: () => {
      for (const signal of signals) process.off(signal, stopped);
      changes.close();
      status.close();
      child.kill();
    },
  };
}
