import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "validate.mjs");

// Builds <tmp>/scripts/validate.mjs and <tmp>/skills/, so the script resolves its root to <tmp>.
function makeTree() {
  const root = mkdtempSync(join(tmpdir(), "validate-test-"));
  mkdirSync(join(root, "scripts"));
  mkdirSync(join(root, "skills"));
  copyFileSync(script, join(root, "scripts", "validate.mjs"));
  return root;
}

function runValidate(root) {
  return spawnSync(process.execPath, [join(root, "scripts", "validate.mjs")], { encoding: "utf8" });
}

// A real skill folder outside skills/, symlinked in as skills/<name>.
function writeLinkedSkill(root, name, frontmatter) {
  const real = join(root, "tmp", "linked", name);
  mkdirSync(real, { recursive: true });
  writeFileSync(join(real, "SKILL.md"), `---\n${frontmatter}\n---\n\nBody.\n`);
  symlinkSync(real, join(root, "skills", name), "dir");
}

test("a symlinked skill whose frontmatter has no description fails validation", () => {
  const root = makeTree();
  try {
    writeLinkedSkill(root, "no-desc", "name: no-desc");
    const result = runValidate(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /frontmatter has no description/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a symlinked valid skill passes validation", () => {
  const root = makeTree();
  try {
    writeLinkedSkill(root, "good-skill", "name: good-skill\ndescription: A valid skill.");
    const result = runValidate(root);
    assert.equal(result.status, 0);
    assert.match(result.stdout, /✓ 1 skill\(s\) valid/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a dangling symlink in skills/ is reported as a broken symlink", () => {
  const root = makeTree();
  try {
    symlinkSync(join(root, "tmp", "missing", "gone"), join(root, "skills", "gone"), "dir");
    const result = runValidate(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /skills\/gone: broken symlink/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
