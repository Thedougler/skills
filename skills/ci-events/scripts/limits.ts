// GitHub docs this follows, on docs.github.com: /rest/using-the-rest-api/rate-limits-for-the-rest-api (both kinds of limit,
// the headers, and what a refused caller does) and /rest/using-the-rest-api/best-practices-for-using-the-rest-api.
/** GitHub's rate limits, which every watch of a login shares: within a machine through files, between machines through the headers. */
import type { Shared } from "./shared.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/**
 * All watches of a login on one machine send one request in this time. GitHub's secondary limits allow a login 90 s of CPU
 * time a minute, which it says to estimate by the response time: about 0.35 s for these requests (measured 2026-12-24).
 * 60 requests a minute then use 21 s, and leave the rest to other machines and tools.
 */
const PLACE = SECOND;
/** How long a place that nobody took can still be used, so that one look on a quiet machine need not wait. */
const CREDIT = 20 * SECOND;
/** The share of the hourly limit that watches leave to the login's other tools, such as `gh`. */
const RESERVE = 0.1;
/** The most time between two looks for the hourly limit to last. A look every 5 minutes costs a watch under 60 requests an hour. */
const LONGEST = 5 * MINUTE;
/** GitHub asks for an end after a number of tries, and for waits that double from a minute. */
const TRIES = 5;

interface Refusal {
  until: number;
  /** How many requests found the refusal still in force, after its time was over. */
  tries: number;
}
/** What is left of an hour that GitHub counts. */
interface Window {
  reset: number;
  limit: number;
  remaining: number;
}

/** How long GitHub asks a refused caller to wait; null when the refusal is not about a limit. */
function limitWait(
  { status, headers }: Response,
  message: string,
  tries: number,
  now: number,
): number | null {
  if (status !== 403 && status !== 429) return null;
  const after = headers.get("retry-after");
  if (after !== null && Number(after) >= 0) return Number(after) * SECOND;
  if (headers.get("x-ratelimit-remaining") === "0")
    return (
      Math.max(Number(headers.get("x-ratelimit-reset")) * SECOND - now, 0) +
      SECOND
    );
  return status === 429 || /rate limit/i.test(message)
    ? MINUTE * 2 ** tries
    : null;
}

export class Limits {
  readonly #files: Shared;
  readonly #now: () => number;

  constructor(files: Shared, now: () => number) {
    this.#files = files;
    this.#now = now;
  }

  #refusal(): Refusal | null {
    return JSON.parse(this.#files.read("refusal") ?? "null");
  }

  /** GitHub counts a login's requests in several regions, each with an hour of its own, and any of them can answer next. */
  #windows(names: readonly string[]): Window[] {
    const windows: Window[] = [];
    for (const name of names) {
      if (!name.startsWith("window-")) continue;
      const reset = Number(name.slice("window-".length)) * SECOND;
      const left = reset > this.#now() ? this.#files.read(name) : null;
      if (left === null) this.#files.remove(name);
      else windows.push({ reset, ...JSON.parse(left) });
    }
    return windows;
  }

  /** The limit that holds every request back, and for how long. `reserves` leaves `RESERVE` to others. */
  held(reserves: boolean): { ms: number; why: string } | null {
    const now = this.#now();
    const refusal = this.#refusal();
    if (refusal && refusal.until > now)
      return { ms: refusal.until - now, why: "GitHub's rate limit" };
    const spent = this.#windows(this.#files.names()).filter(
      ({ limit, remaining }) => remaining <= (reserves ? limit * RESERVE : 0),
    );
    if (spent.length === 0) return null;
    return {
      ms: Math.max(...spent.map(({ reset }) => reset)) - now + SECOND,
      why: "GitHub's hourly limit is nearly spent",
    };
  }

  /** Take the next free place in the queue of this machine's requests, and say how long it is until then. */
  place(): number {
    const now = this.#now();
    const names = this.#files.names();
    // After a refusal there is no credit, so the first request finds out whether it is over before the second goes.
    const from = Math.max(now - CREDIT, this.#refusal()?.until ?? 0);
    for (const name of names)
      if (
        name.startsWith("place-") &&
        Number(name.slice("place-".length)) * PLACE < now - CREDIT
      )
        this.#files.remove(name);
    const taken = new Set(names);
    for (let place = Math.ceil(from / PLACE); ; place++) {
      const name = `place-${place}`;
      if (!taken.has(name) && this.#files.claim(name))
        return Math.max(place * PLACE - now, 0);
    }
  }

  /** Keep what an answer says of the hourly limit. */
  saw(headers: Headers) {
    const limit = Number(headers.get("x-ratelimit-limit"));
    // GraphQL has an hourly limit of its own, and a watch asks it once.
    if (!(limit > 0) || headers.get("x-ratelimit-resource") === "graphql")
      return;
    const remaining = Number(headers.get("x-ratelimit-remaining"));
    const name = `window-${headers.get("x-ratelimit-reset")}`;
    const known = this.#files.read(name);
    if (known === null || remaining < JSON.parse(known).remaining)
      this.#files.write(
        name,
        JSON.stringify({ limit, remaining }),
        this.#now(),
      );
  }

  /** An answer to a request sent at `asked` came: a refusal from before that is over. */
  accepted(asked: number) {
    const refusal = this.#refusal();
    if (refusal && asked >= refusal.until) this.#files.remove("refusal");
  }

  /**
   * Keep a refusal for every watch. `"wait"` when `held` then says how long, `"stop"` after too many tries, and null when
   * the answer is not about a limit.
   */
  refused(
    response: Response,
    message: string,
    asked: number,
  ): "wait" | "stop" | null {
    const now = this.#now();
    const before = this.#refusal();
    // A request that was under way when another one was refused is no new try.
    const same = before !== null && asked < before.until;
    const tries =
      before === null || asked - before.until > HOUR
        ? 0
        : before.tries + (same ? 0 : 1);
    const wait = limitWait(response, message, tries, now);
    if (wait === null) return null;
    const until = Math.max(now + wait, same ? before.until : 0);
    this.#files.write(
      "refusal",
      JSON.stringify({ until, tries } satisfies Refusal),
      now,
    );
    return tries >= TRIES ? "stop" : "wait";
  }

  /**
   * `interval`, longer when the hourly limit is spent faster than its hour passes. Used evenly, a window has as much of its
   * limit left as of its hour. Watches slow down below that, to `LONGEST` at half of it, which leaves the other half to the
   * login's other tools. Every machine reads the same headers, so this holds however many watches there are.
   */
  paced(interval: number): number {
    const now = this.#now();
    const paces = this.#windows(this.#files.names()).map(
      ({ reset, limit, remaining }) => {
        const left = (remaining / limit - RESERVE) / (1 - RESERVE);
        const speed = Math.max((left * HOUR) / (reset - now) - 0.5, 0) / 0.5;
        return Math.min(interval / speed, LONGEST);
      },
    );
    return Math.max(interval, ...paces);
  }
}
