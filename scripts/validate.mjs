#!/usr/bin/env node
// Checks every skills/<name>/SKILL.md against what `npx skills add` needs:
// YAML frontmatter with `name` (lowercase letters, digits, hyphens) and
// `description`, a name that matches its folder, and no duplicate names.
import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const skillsDir = join(root, "skills");
const errors = [];
const seen = new Map();
let count = 0;

// statSync follows symlinks, so a linked skill folder is checked like a real one.
const dirs = [];
for (const d of existsSync(skillsDir) ? readdirSync(skillsDir) : []) {
  if (d.startsWith(".")) continue;
  const stat = statSync(join(skillsDir, d), { throwIfNoEntry: false });
  if (!stat) errors.push(`skills/${d}: broken symlink`);
  else if (stat.isDirectory()) dirs.push(d);
}

for (const dir of dirs) {
  const file = join(skillsDir, dir, "SKILL.md");
  if (!existsSync(file)) {
    errors.push(`skills/${dir}: no SKILL.md`);
    continue;
  }
  count++;
  const text = readFileSync(file, "utf8");
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!m) {
    errors.push(`skills/${dir}/SKILL.md: missing YAML frontmatter (--- ... ---) at the top`);
    continue;
  }
  const field = (key) => {
    const line = m[1].match(new RegExp(`^${key}:\\s*(.*)$`, "m"));
    if (!line) return "";
    let v = line[1].trim();
    if (/^[|>][-+]?$/.test(v)) return "block"; // multi-line YAML value
    return v.replace(/^["']|["']$/g, "");
  };
  const name = field("name");
  const description = field("description");
  if (!name) errors.push(`skills/${dir}/SKILL.md: frontmatter has no name`);
  else if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name))
    errors.push(`skills/${dir}/SKILL.md: name "${name}" must be lowercase letters, digits and hyphens`);
  else if (name !== dir) errors.push(`skills/${dir}/SKILL.md: name "${name}" does not match its folder "${dir}"`);
  if (!description) errors.push(`skills/${dir}/SKILL.md: frontmatter has no description`);
  if (name) {
    if (seen.has(name)) errors.push(`duplicate skill name "${name}" in skills/${seen.get(name)} and skills/${dir}`);
    seen.set(name, dir);
  }
}

if (errors.length) {
  console.error(errors.map((e) => `✗ ${e}`).join("\n"));
  process.exit(1);
}
console.log(`✓ ${count} skill(s) valid`);
