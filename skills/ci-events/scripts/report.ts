/** What the watch tells its reader, and what it remembers having told. */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { World } from "./github.ts";
import type { Stage } from "./options.ts";

/** The change on the default branch, once merged. */
export interface Merge {
  sha: string;
  at: string;
  branch: string;
}

/** Where the watch stands: what a call that continues this one needs. */
export interface Place {
  stage: Stage;
  head: string;
  merge: Merge | null;
}

interface Memory extends Place {
  at: number;
  told: Record<string, string>;
}

/** How long a call that was cut short can be continued. */
const REMEMBERED = 60 * 60_000;

export const short = (sha: string) => sha.slice(0, 10);

const LONGEST_NAME = 60;
/** A job's name, which has every value of its matrix in it. */
export const clip = (name: string) =>
  name.length > LONGEST_NAME ? `${name.slice(0, LONGEST_NAME - 1)}…` : name;

/** The bytes that omp passes on of one line. */
const LINE = 768;
/** The same event with only the lines of its cause that fit on one line, the last ones of a `tail`, and how many `more` there are. */
export function fit<Fields extends { cause: string[] }>(
  event: string,
  fields: Fields,
  tail = false,
): Fields & { more?: number } {
  const { cause } = fields;
  const over = (shown: object) =>
    Buffer.byteLength(JSON.stringify({ event, ...shown })) - LINE;
  if (over(fields) <= 0) return fields;
  for (let kept = cause.length - 1; kept > 0; kept--) {
    const shown = {
      ...fields,
      cause: tail ? cause.slice(-kept) : cause.slice(0, kept),
      more: cause.length - kept,
    };
    if (over(shown) <= 0) return shown;
  }
  const first = cause.at(tail ? -1 : 0) ?? "";
  const alone = {
    ...fields,
    cause: [`${first}…`],
    ...(cause.length > 1 ? { more: cause.length - 1 } : {}),
  };
  return {
    ...alone,
    cause: [`${first.slice(0, Math.max(first.length - over(alone), 0))}…`],
  };
}

const NAMED = 5;
/** The first few of these, and how many more there are. */
export function named(names: readonly string[], separator = ", ") {
  const more = names.length - NAMED;
  return (
    names.slice(0, NAMED).join(separator) +
    (more > 0 ? `${separator}${more} more` : "")
  );
}

export class Report {
  readonly #world: World;
  readonly #file: string;
  readonly #place: Place;
  readonly #mode: "watch" | "status" | "once";
  /** What was told, by key; the value sums a failure up for a later call. */
  #told: Record<string, string> = {};
  readonly folder: string;

  constructor(
    world: World,
    folder: string,
    name: string,
    place: Place,
    mode: "watch" | "status" | "once",
  ) {
    this.#world = world;
    this.folder = folder;
    this.#file = join(folder, `${name.replace(/[^\w.-]/g, "_")}.state.json`);
    this.#place = place;
    this.#mode = mode;
  }

  print(event: string, fields: object) {
    this.#world.print(JSON.stringify({ event, ...fields }));
  }

  told(key: string) {
    return key in this.#told;
  }

  /** Tell something once, in this call and in one that continues it; several keys are told in one line. */
  async tell(
    keys: string | string[],
    event: string,
    fields: object,
    summary = "",
  ) {
    const fresh = [keys].flat().filter((key) => !this.told(key));
    if (fresh.length === 0) return;
    if (this.#mode !== "status" || event === "job_failed")
      this.print(event, fields);
    for (const key of fresh) this.#told[key] = summary;
    await this.remember();
  }

  /** Save a file for the reader; null when the folder can't be written. */
  async save(name: string, text: string): Promise<string | null> {
    const file = join(this.folder, name);
    try {
      await mkdir(this.folder, { recursive: true });
      await writeFile(file, text);
      return file;
    } catch (error) {
      this.#world.note(
        `ci-events: ${name} is not saved: ${error instanceof Error ? error.message : error}`,
      );
      return null;
    }
  }

  async remember() {
    if (this.#mode !== "watch") return;
    const memory: Memory = {
      ...this.#place,
      at: this.#world.now(),
      told: this.#told,
    };
    try {
      await mkdir(this.folder, { recursive: true });
      await writeFile(this.#file, JSON.stringify(memory));
    } catch {
      // Without a writable folder, a call that continues this one repeats what was told.
    }
  }

  /** Continue where a call that was cut short stopped, when its stage is still one of `stages`. */
  async recall(stages: readonly Stage[]) {
    if (this.#mode !== "watch") return;
    let memory: Memory;
    try {
      memory = JSON.parse(await readFile(this.#file, "utf8"));
    } catch {
      return;
    }
    const { at, told, ...place } = memory;
    if (this.#world.now() - at > REMEMBERED || !stages.includes(place.stage))
      return;
    Object.assign(this.#place, place);
    this.#told = told;
    const reported = Object.values(told).filter(Boolean);
    if (reported.length > 0)
      this.print("resumed", { stage: place.stage, reported });
  }

  async forget() {
    if (this.#mode === "watch")
      await rm(this.#file, { force: true }).catch(() => {});
  }
}
