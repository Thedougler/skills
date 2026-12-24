import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createReadStream, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test } from "node:test";

for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
	test(`a watch stopped by ${signal} leaves no gh event listen process`, { timeout: 30_000 }, async (t) => {
		const dir = mkdtempSync(join(tmpdir(), "ci-events-listen-"));
		t.after(() => rmSync(dir, { recursive: true, force: true }));
		const alive = join(dir, "alive");
		execFileSync("mkfifo", [alive]);
		// Holds the FIFO open for as long as it runs: the reader's end of file is its exit.
		writeFileSync(join(dir, "gh"), '#!/bin/sh\nexec 3>"$ALIVE"\necho "$$" >&3\necho event\nexec sleep 600\n', { mode: 0o755 });
		const watch = spawn(
			process.execPath,
			["--input-type=module", "-e", `import { listen } from ${JSON.stringify(new URL("./listen.ts", import.meta.url).href)};
listen("o/r", 1, () => console.log("woken"));`],
			{ env: { PATH: `${dir}${delimiter}${process.env.PATH}`, ALIVE: alive }, stdio: ["ignore", "pipe", "inherit"] },
		);
		let listener = "";
		const gone = new Promise<void>((resolve) => {
			createReadStream(alive, "utf8").on("data", (data) => { listener += data; }).on("end", resolve);
		});
		t.after(() => {
			watch.kill("SIGKILL");
			try { process.kill(Number(listener), "SIGKILL"); } catch {}
		});
		await once(watch.stdout, "data");
		const exited = once(watch, "exit");
		watch.kill(signal);
		assert.deepEqual(await exited, [null, signal]);
		await gone;
	});
}
