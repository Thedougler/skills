/** Numbers over samples, and how they are written. */
export const MINUTE = 60;
export const HOUR = 3600;
export const DAY = 86400;

/** Something that ended at a time and took some seconds. */
export interface Sample {
  at: number;
  value: number;
}

/** Between the two nearest values, as `percentile_cont` in SQL and the factory's delivery-time check do it. */
export function quantile(values: readonly number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  const place = (sorted.length - 1) * share;
  const low = sorted[Math.floor(place)] as number;
  return low + ((sorted[Math.ceil(place)] as number) - low) * (place % 1);
}
export const median = (values: readonly number[]) => quantile(values, 0.5);
export const sum = (values: readonly number[]) =>
  values.reduce((total, value) => total + value, 0);
export const mean = (values: readonly number[]) => sum(values) / values.length;

export function groups<T, K>(
  items: Iterable<T>,
  key: (item: T) => K,
): Map<K, T[]> {
  const found = new Map<K, T[]>();
  for (const item of items) {
    const at = key(item);
    const group = found.get(at);
    if (group) group.push(item);
    else found.set(at, [item]);
  }
  return found;
}

/** The fewest samples on each side of a step. */
const SIDE = 10;

/**
 * Where a series changes its level: the index of the first sample of each new level, by Pettitt's test (A. N. Pettitt,
 * "A Non-Parametric Approach to the Change-Point Problem", 1979) at p < 0.01, applied again to both sides.
 */
export function steps(values: readonly number[], from = 0): number[] {
  const n = values.length;
  if (n < 2 * SIDE) return [];
  const order = values
    .map((_, i) => i)
    .sort((a, b) => (values[a] as number) - (values[b] as number));
  const rank = new Array<number>(n);
  for (let i = 0; i < n; ) {
    let end = i;
    while (
      end < n &&
      values[order[end] as number] === values[order[i] as number]
    )
      end++;
    for (let k = i; k < end; k++) rank[order[k] as number] = (i + 1 + end) / 2;
    i = end;
  }
  let [ranks, most, at] = [0, 0, 0];
  for (let t = 1; t < n; t++) {
    ranks += rank[t - 1] as number;
    const u = Math.abs(2 * ranks - t * (n + 1));
    if (t >= SIDE && n - t >= SIDE && u > most) [most, at] = [u, t];
  }
  if (2 * Math.exp((-6 * most ** 2) / (n ** 3 + n ** 2)) >= 0.01) return [];
  return [
    ...steps(values.slice(0, at), from),
    from + at,
    ...steps(values.slice(at), from + at),
  ];
}

/** 0.4s, 9.5s, 42s, 5m10s, 2h05m or 3d4h. */
export function duration(seconds: number): string {
  if (seconds < 9.95) return `${seconds.toFixed(1)}s`;
  const s = Math.round(seconds);
  if (s < MINUTE) return `${s}s`;
  const two = (n: number) => String(n).padStart(2, "0");
  if (s < HOUR) return `${Math.floor(s / MINUTE)}m${two(s % MINUTE)}s`;
  const m = Math.round(s / MINUTE);
  if (m < 24 * 60) return `${Math.floor(m / 60)}h${two(m % 60)}m`;
  const h = Math.round(s / HOUR);
  return `${Math.floor(h / 24)}d${h % 24}h`;
}

/** Times as the server writes them, whatever the zone of the machine that asks. */
export class Clock {
  readonly #zone: string;
  readonly #ahead: number;

  /** From a time of the server, such as 2026-12-28T17:58:15-07:00. */
  constructor(time: string) {
    const [, zone = "Z", sign, hours, minutes] =
      /(Z|([+-])(\d\d):(\d\d))$/.exec(time) ?? [];
    this.#zone = zone;
    this.#ahead =
      zone === "Z"
        ? 0
        : (Number(hours) * HOUR + Number(minutes) * MINUTE) *
          (sign === "-" ? -1 : 1);
  }

  iso(at: number): string {
    return (
      new Date((Math.round(at) + this.#ahead) * 1000)
        .toISOString()
        .slice(0, 19) + this.#zone
    );
  }
  minute(at: number): string {
    return this.iso(at).slice(0, 16).replace("T", " ");
  }
  /** The Monday that the week of a time starts with. */
  week(at: number): string {
    const day = Math.floor((at + this.#ahead) / DAY);
    return new Date((day - ((day + 3) % 7)) * DAY * 1000)
      .toISOString()
      .slice(0, 10);
  }
}
