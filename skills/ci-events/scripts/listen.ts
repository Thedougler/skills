/** Wakes a watch when GitHub says its pull request changed, by way of `gh event listen`. */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

/** Listens until the function it returns is called. */
export function listen(repo: string, pr: number, wake: () => void): () => void {
	// https://cli.github.com/manual/gh_event_listen: events may repeat or be missed during reconnect.
	// Re-read on each event and attachment. A missing CLI or unsupported account leaves polling in place.
	if (process.env.GITHUB_API_URL && process.env.GITHUB_API_URL !== "https://api.github.com") return () => {};
	const events = ["state.changed", "head.changed", "merge_conflict", "check_suite.status.changed"]
		.map((name) => `com.github.pull_request.${name}.v1`)
		.join(",");
	const child = spawn(
		"gh",
		["event", "listen", "--resource", `https://github.com/${repo}/pull/${pr}`, "--event", events, "--follow"],
		{ env: { ...process.env, GH_PROMPT_DISABLED: "1" }, stdio: ["ignore", "pipe", "pipe"] },
	);
	const lines = [createInterface({ input: child.stdout }), createInterface({ input: child.stderr })];
	child.on("error", () => {});
	for (const stream of lines) stream.on("line", wake);
	// A signal ends Node without running the watch's `finally`, so the child goes here; the signal then ends the watch.
	const signals = ["SIGHUP", "SIGINT", "SIGTERM"] as const;
	const stopped = (signal: NodeJS.Signals) => {
		child.kill();
		process.kill(process.pid, signal);
	};
	for (const signal of signals) process.once(signal, stopped);
	return () => {
		for (const signal of signals) process.off(signal, stopped);
		for (const stream of lines) stream.close();
		child.kill();
	};
}
