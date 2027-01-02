/** Small files that every ci-events process of one login shares. */
import { randomUUID } from "node:crypto";
import {
  closeSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

/** How long a file that no process writes is kept. */
const KEPT = 24 * 60 * 60_000;

/** The result, or null when it fails with this code: the file is absent (ENOENT), or another process has it (EEXIST). */
function unless<T>(code: string, work: () => T): T | null {
  try {
    return work();
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === code)
      return null;
    throw error;
  }
}

/** Remove what no process has written for `KEPT`. */
function prune(folder: string, now: number) {
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    const written = unless("ENOENT", () => statSync(path).mtimeMs);
    if (written !== null && now - written > KEPT)
      rmSync(path, { recursive: true, force: true });
  }
}

/**
 * A folder of files that are created or replaced whole, so that no process needs a lock, and one that is killed leaves
 * nothing for the others to clear. Where the folder can't be written, this process goes on alone, in memory.
 */
export class Shared {
  #folder: string | null;
  readonly #memory = new Map<string, { text: string; at: number }>();

  constructor(folder: string, now: number) {
    this.#folder = folder;
    this.#in(
      () => {
        // The answers of private repositories are in here.
        mkdirSync(folder, { recursive: true, mode: 0o700 });
        prune(dirname(folder), now);
        prune(folder, now);
      },
      () => {},
    );
  }

  #in<T>(work: (folder: string) => T, alone: () => T): T {
    if (this.#folder !== null) {
      try {
        return work(this.#folder);
      } catch {
        this.#folder = null;
      }
    }
    return alone();
  }

  names(): string[] {
    return this.#in(
      (folder) => readdirSync(folder),
      () => [...this.#memory.keys()],
    );
  }

  read(name: string): string | null {
    return this.#in(
      (folder) =>
        unless("ENOENT", () => readFileSync(join(folder, name), "utf8")),
      () => this.#memory.get(name)?.text ?? null,
    );
  }

  /** When the file was written or last confirmed. */
  at(name: string): number | null {
    return this.#in(
      (folder) =>
        unless("ENOENT", () =>
          Math.round(statSync(join(folder, name)).mtimeMs),
        ),
      () => this.#memory.get(name)?.at ?? null,
    );
  }

  write(name: string, text: string, at: number) {
    this.#in(
      (folder) => {
        const draft = join(folder, `draft-${randomUUID()}`);
        writeFileSync(draft, text, { mode: 0o600 });
        utimesSync(draft, at / 1000, at / 1000);
        renameSync(draft, join(folder, name));
      },
      () => void this.#memory.set(name, { text, at }),
    );
  }

  /** Say that the file still holds. */
  confirm(name: string, at: number) {
    this.#in(
      (folder) =>
        void unless("ENOENT", () =>
          utimesSync(join(folder, name), at / 1000, at / 1000),
        ),
      () => {
        const known = this.#memory.get(name);
        if (known) known.at = at;
      },
    );
  }

  /** Create an empty file; false when another process has created it already. */
  claim(name: string): boolean {
    return this.#in(
      (folder) =>
        unless("EEXIST", () =>
          closeSync(openSync(join(folder, name), "wx", 0o600)),
        ) !== null,
      () => {
        if (this.#memory.has(name)) return false;
        this.#memory.set(name, { text: "", at: 0 });
        return true;
      },
    );
  }

  remove(name: string) {
    this.#in(
      (folder) => rmSync(join(folder, name), { force: true }),
      () => void this.#memory.delete(name),
    );
  }
}
