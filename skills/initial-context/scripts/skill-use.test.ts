import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

const command = join(import.meta.dirname, "skill-use.ts");
const home = realpathSync(mkdtempSync(join(tmpdir(), "skill-use-")));
after(() => rmSync(home, { recursive: true }));

const repo = join(home, "shop");
const sessions = join(home, "agent", "sessions");
mkdirSync(join(home, "bin"), { recursive: true });
mkdirSync(sessions, { recursive: true });
execFileSync("git", ["init", "-q", repo]);

const skill = (name: string, hide = false) => ({
  name,
  description: "x".repeat(10),
  source: "agents:user",
  hide,
});
const skills = ["read", "called", "named", "unused"].map((name) => skill(name));
writeFileSync(
  join(home, "bin", "omp"),
  `#!/bin/sh\necho '${JSON.stringify({ skills: [...skills, skill("hidden", true)] })}'\n`,
  { mode: 0o755 },
);

const url = (path: string) => `skill://${path}`;
const at = "2027-01-02T03:04:05.000Z";
const read = (path: string) => ({
  type: "message",
  timestamp: at,
  message: {
    role: "assistant",
    content: [{ type: "toolCall", name: "read", arguments: { path } }],
  },
});
const session = (file: string, cwd: string, ...entries: object[]) =>
  writeFileSync(
    join(sessions, `${file}.jsonl`),
    [{ type: "title" }, { type: "session", cwd }, ...entries]
      .map((entry) => `${JSON.stringify(entry)}\n`)
      .join(""),
  );
session(
  "main",
  repo,
  read(url("read")),
  read(url("read/references/more.md")),
  {
    type: "custom_message",
    customType: "skill-prompt",
    timestamp: at,
    details: { name: "called" },
  },
  // Output that mentions a skill is no use of it.
  {
    type: "message",
    timestamp: at,
    message: { role: "toolResult", content: url("named") },
  },
);
session(
  "gone-worktree",
  "/w/worktrees/shop/fix",
  read("/h/skills/read/SKILL.md"),
);
session("another-repository", join(home, "shop-two"), read(url("unused")));

const use = (...args: string[]) =>
  spawnSync(process.execPath, [command, ...args], {
    cwd: repo,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${join(home, "bin")}:${process.env.PATH}`,
      PI_CODING_AGENT_DIR: join(home, "agent"),
    },
  });

test("counts each skill once for each session of the repository, the least used first", () => {
  const { stdout, stderr } = use("--json");
  assert.equal(stderr, "");
  const found = JSON.parse(stdout);
  assert.equal(found.sessions, 2);
  assert.deepEqual(
    found.skills.map(({ name, uses, last }) => [name, uses, last]),
    [
      ["unused", 0, null],
      ["named", 0, null],
      ["called", 1, "2027-01-02"],
      ["read", 2, "2027-01-02"],
    ],
  );
});

test("a wrong option ends with exit 2 and a correct example", () => {
  const { status, stderr } = use("--days", "soon");
  assert.equal(status, 2);
  assert.match(stderr, /--days 30/);
});
