/** Follow one change from its CI to its rollout: what each stage waits for, and when the watch ends. */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  commits,
  FOLLOWERS,
  followers,
  type Kustomization,
  reported,
  rollout,
  type Said,
  type Status,
  said,
} from "./flux.ts";
import {
  type Api,
  HttpError,
  type LinkedIssue,
  optional,
  TimeUp,
  Unavailable,
  type World,
} from "./github.ts";
import {
  rollout as imageRollout,
  releases,
  WORKLOADS,
  type Workload,
} from "./image.ts";
import type { Listener } from "./listen.ts";
import {
  EXIT,
  HELP,
  type Options,
  parse,
  STAGES,
  type Stage,
  UsageError,
  usage,
  type Verdict,
} from "./options.ts";
import { type Merge, named, type Place, Report, short } from "./report.ts";
import { failed, passed, type Run, Runs, SLOW } from "./runs.ts";
import { skipsCi } from "./skip.ts";
import { connect, isAbsent } from "./target.ts";

interface Pull {
  number: number;
  state: string;
  merged: boolean;
  merged_at: string;
  merge_commit_sha: string;
  draft: boolean;
  /** Null while the server works it out. */
  mergeable: boolean | null;
  mergeable_state: string;
  auto_merge: object | null;
  changed_files: number;
  head: { sha: string; ref: string; repo: { full_name: string } | null };
  base: { ref: string; repo: { default_branch: string } };
}
interface Review {
  state: string;
  /** The head it was written for. */
  commit_id: string;
  html_url: string;
  submitted_at: string;
  /** Null once the account is deleted. */
  user: { login: string } | null;
}
/** A closed pull request, or a commit, that can undo a change. */
interface Undoing {
  /** What to call it. */
  name: string;
  /** Its commit on the default branch. */
  sha: string;
  text: string;
}
interface Commit {
  sha: string;
  commit: { message: string };
}
interface Ref {
  object: { sha: string };
}
/** What a project's `.github/ci-events.json` says live means. */
interface Live {
  branch?: string;
  flux?: boolean;
  /** The image that carries the project to a cluster, and the workflow file that builds it on the default branch; none when another repository does. */
  image?: string;
  workflow?: string;
}

/** The target does not exist, or this login can't see it. */
class NotFound extends Error {}

const MINUTE = 60_000;
/** How long a draft whose changes were approved is still the review's own. The factory made it ready 34 to 74 s after the approval on four pull requests. */
const READIED = 5 * MINUTE;
/** How long after a merge its run may not show yet. Both servers make it with the push, so this outlasts only a slow moment. */
const STARTS = 5 * MINUTE;
/** How many commits of the deploy branch are searched for what Flux said last. */
const SEARCHED = 30;
const CONFIG = ".github/ci-events.json";
const EXAMPLE =
  '{"live": {"branch": "deploy", "flux": true}} or {"live": {"image": "ghcr.io/owner/app", "workflow": "image.yml"}}';

class Watch {
  readonly #world: World;
  readonly #options: Options;
  readonly #api: Api;
  readonly #report: Report;
  readonly #runs: Runs;
  readonly #place: Place;
  readonly #contained = new Map<string, boolean>();
  #stages: Stage[] = ["ci"];
  #live: Live = {};
  #pr: string | undefined;
  #pull: Pull | null = null;
  /** The commit the last passed stage was reached with. */
  #reached = "";
  #fresh = false;
  #slow = false;
  #listener: Listener | undefined;
  #clusterFollows = true;

  constructor(world: World, options: Options, api: Api, head: string) {
    this.#world = world;
    this.#options = options;
    this.#api = api;
    this.#pr = options.pr;
    this.#place = { stage: "ci", head, merge: null };
    const folder =
      options.logDir ??
      join(
        world.tmp,
        "ci-events",
        [api.forge.host, api.repo.replace("/", "-")].filter(Boolean).join("-"),
      );
    const target = options.pr
      ? `pr-${options.pr}`
      : options.run
        ? `run-${options.run}`
        : `sha-${head}`;
    const name = [target, options.until, ...options.workflow].join("-");
    this.#report = new Report(
      world,
      folder,
      name,
      this.#place,
      options.status ? "status" : options.once ? "once" : "watch",
    );
    this.#runs = new Runs(world, options, api, this.#report);
  }

  async #enter(stage: Stage) {
    this.#place.stage = stage;
    this.#runs.jobsOpen = false;
    await this.#report.remember();
  }

  // --- Where the change is ---

  /** A missing target is not a pending stage. */
  async #visible<T>(what: string, ask: () => Promise<T>): Promise<T> {
    const { host } = this.#api.forge;
    const found = await optional(ask(), [404, 422]);
    if (found === null)
      throw new NotFound(
        `${what} is not in ${this.#api.repo}${host ? ` on ${host}` : ""}, or this login can't see it`,
      );
    return found;
  }

  /** Find the pull request's head: the tip of its branch, since the pull request itself lags behind a push. */
  async #locate(maxAge: number, tipAge: number) {
    if (!this.#pr) return;
    const pull = await this.#visible(`pull request ${this.#pr}`, () =>
      this.#api.get<Pull>(`pulls/${this.#pr}`, maxAge),
    );
    // GitHub asks for minutes between two looks at a branch (x-poll-interval). The pull request says when it moved since.
    const moved = this.#pull !== null && this.#pull.head.sha !== pull.head.sha;
    this.#pull = pull;
    const { sha, ref, repo } = pull.head;
    if (pull.merged) {
      this.#place.head ||= sha;
      if (this.#place.stage === "ci" && this.#stages.includes("merged"))
        await this.#enter("merged");
      return;
    }
    const branch = ref.split("/").map(encodeURIComponent).join("/");
    const was = this.#place.head;
    const tip =
      repo &&
      (await optional(
        this.#api.get<Ref>(
          `/repos/${repo.full_name}/git/ref/heads/${branch}`,
          moved ? 0 : tipAge,
        ),
      ));
    const head = tip ? tip.object.sha : sha;
    if (head === was) return;
    this.#place.head = head;
    await this.#enter("ci");
    await this.#report.tell(`head:${head}`, "head", {
      sha: short(head),
      pr: pull.number,
      ...(was ? { was: short(was) } : {}),
    });
  }

  /** The server has worked out, for this head, that it conflicts with its base. */
  #conflicts() {
    return (
      this.#pull?.mergeable === false &&
      this.#pull.head.sha === this.#place.head
    );
  }

  /** Find a commit's place on the way: its pull request, or the default branch when it is on it already. */
  async #placeCommit() {
    const { until, status, run } = this.#options;
    if (this.#pr || run) return;
    const given = this.#place.head;
    if (given.length < 40)
      this.#place.head = (
        await this.#visible(`commit ${given}`, () =>
          this.#api.get<{ sha: string }>(`commits/${given}`),
        )
      ).sha;
    if (until === "ci" && !status) return;
    const { head } = this.#place;
    const pulls = await this.#visible(`commit ${short(head)}`, () =>
      this.#api.get<Pull[]>(`commits/${head}/pulls`),
    );
    const own = pulls.find(
      (pull) =>
        pull.head.sha === head ||
        (pull.state === "open" && pull.merge_commit_sha !== head),
    );
    if (own) {
      this.#pr = String(own.number);
      this.#place.head = "";
      return;
    }
    const { default_branch: branch } = await this.#api.get<{
      default_branch: string;
    }>(`/repos/${this.#api.repo}`);
    const { commit } = await this.#api.get<{
      commit: { committer: { date: string } };
    }>(`commits/${head}`);
    const tip = await this.#api.get<Ref>(`git/ref/heads/${branch}`);
    this.#place.merge = { sha: head, at: commit.committer.date, branch };
    if (await this.#contains(tip.object.sha)) this.#place.stage = "main";
    else this.#place.merge = null;
  }

  /** Read what the project calls live, and settle which stages this change goes through. */
  async #plan() {
    const { until, status, config, run } = this.#options;
    const last = STAGES.indexOf(status ? "live" : until);
    if (last > STAGES.indexOf("main") && !run)
      this.#live = await this.#readConfig(config);
    if (until === "promoted" && !this.#live.branch)
      throw new UsageError(
        `--until promoted needs the project to name its deploy branch in ${CONFIG}: ${EXAMPLE}`,
      );
    // A commit without a pull request that is not on the default branch goes no further than its own CI.
    const goesOn = this.#pr !== undefined || this.#place.merge !== null;
    const applies: Record<Stage, boolean> = {
      ci: true,
      merged: this.#pr !== undefined,
      main: goesOn,
      promoted: goesOn && this.#live.branch !== undefined,
      live:
        goesOn && (this.#live.flux === true || this.#live.image !== undefined),
    };
    this.#stages = STAGES.filter((stage, i) => i <= last && applies[stage]);
  }

  async #readConfig(file: string | undefined): Promise<Live> {
    const text =
      file === undefined
        ? await optional(
            this.#api.get<{ content: string }>(`contents/${CONFIG}`),
          ).then(
            (found) => found && Buffer.from(found.content, "base64").toString(),
          )
        : await readFile(file, "utf8").catch(() => {
            throw new UsageError(`--config: can't read ${file}`);
          });
    if (text === null) return {};
    let live: Live;
    try {
      ({ live = {} } = JSON.parse(text));
    } catch {
      throw new UsageError(`${file ?? CONFIG} is not JSON like ${EXAMPLE}`);
    }
    const { branch, flux, image, workflow } = live;
    const strings = [branch, image, workflow].every((value) =>
      ["undefined", "string"].includes(typeof value),
    );
    const oneWay =
      image === undefined
        ? workflow === undefined
        : branch === undefined && flux === undefined;
    if (!strings || !["undefined", "boolean"].includes(typeof flux) || !oneWay)
      throw new UsageError(`${file ?? CONFIG} is not like ${EXAMPLE}`);
    return live;
  }

  /** The command line of the server, and what goes before a repository's name in it. */
  get #cli() {
    return this.#api.forge.name === "GitHub" ? "gh" : "fgj";
  }
  get #server() {
    return this.#api.forge.host ? `${this.#api.forge.host}/` : "";
  }

  /** The merged change; every stage after `merged` has one. */
  get #merge(): Merge {
    if (!this.#place.merge)
      throw new Error(
        `the stage ${this.#place.stage} was reached without a merge`,
      );
    return this.#place.merge;
  }

  /** Whether `commit`, which may be abbreviated, contains the merged change. */
  async #contains(commit: string): Promise<boolean> {
    const change = this.#merge.sha;
    if (change.startsWith(commit)) return true;
    const known = this.#contained.get(commit);
    if (known !== undefined) return known;
    // 404: a commit of another repository.
    const compared = await optional(
      this.#api.get<{ status: string }>(`compare/${change}...${commit}`),
      [404],
    );
    const contained =
      compared?.status === "ahead" || compared?.status === "identical";
    this.#contained.set(commit, contained);
    return contained;
  }

  // --- The stages ---

  async #ci(): Promise<Verdict> {
    const { run: only, failFast } = this.#options;
    let listed: Run[];
    if (only) {
      const run = await this.#visible(`run ${only}`, () =>
        this.#api.get<Run>(`actions/runs/${only}`),
      );
      this.#place.head = run.head_sha;
      listed = [run];
    } else listed = await this.#runs.of(this.#place.head);
    const runs = this.#runs.wanted(listed);
    const doing = await this.#runs.follow(runs);
    if (runs.length === 0) return this.#noRun(listed);
    const broken = runs.filter((run) => this.#runs.hasFailedJob(run));
    if (failFast && broken.length > 0)
      return { is: "failed", why: `${this.#runs.failures(broken)} failed` };
    const open = runs.filter((run) => run.status !== "completed");
    if (
      runs.some((run) => run.conclusion === "action_required") ||
      (open.length > 0 && open.every((run) => run.status === "waiting"))
    )
      return {
        is: "blocked",
        why: `a run waits for someone's approval on ${this.#api.forge.name}`,
      };
    if (open.length > 0) return doing;
    if (!only) {
      if (!this.#runs.settled(listed))
        return {
          is: "pending",
          state: "waiting",
          why: "every run ended; waiting for runs they start",
        };
      if (await this.#runs.findUnlisted(this.#place.head, listed))
        return this.#ci();
    }
    const bad = runs.filter((run) => !passed(run.conclusion));
    if (bad.some(failed))
      return {
        is: "failed",
        why: `${this.#runs.failures(bad.filter(failed))} failed`,
      };
    if (bad.length > 0)
      return {
        is: "failed",
        conclusion: "cancelled",
        why: `${named(bad.map((run) => run.name))} was cancelled`,
      };
    return { is: "passed", sha: this.#place.head };
  }

  async #noRun(others: readonly Run[]): Promise<Verdict> {
    const { head } = this.#place;
    const onGitHub = this.#api.forge.name === "GitHub";
    // https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#pull_request
    if (this.#conflicts())
      return {
        is: "blocked",
        why: `the pull request has a merge conflict${onGitHub ? ", so GitHub starts no run" : ""}: merge its base branch into it`,
      };
    if (!this.#pr)
      await this.#visible(`commit ${short(head)}`, () =>
        this.#api.get(`commits/${head}`, Number.POSITIVE_INFINITY),
      );
    if (await this.#runs.findUnlisted(head, others)) return this.#ci();
    const pull = this.#pull;
    if (
      pull?.head.sha === head &&
      (await skipsCi(this.#api, head, {
        pr: pull.number,
        count: pull.changed_files,
      }))
    )
      return {
        is: "passed",
        sha: head,
        runs: 0,
        why: "CI is skipped by its paths-ignore filter",
      };
    if (pull?.state === "closed")
      return { is: "no_run", why: "the pull request closed without a CI run" };
    if (pull?.draft && this.#stages.includes("merged")) {
      const draft = await this.#merged();
      if (draft.is === "blocked") return draft;
    }
    const workflows = await optional(
      this.#api.get<{ total_count: number }>(
        "actions/workflows?per_page=1",
        SLOW,
      ),
    );
    if (workflows?.total_count === 0)
      return this.#stages.length > 1
        ? { is: "passed", sha: head, runs: 0 }
        : { is: "no_run", why: "the repository has no workflow" };
    return {
      is: "pending",
      state: "waiting",
      why: `no workflow run for ${short(head)} yet`,
    };
  }

  /** What the last verdict of each reviewer who requested changes means for the head; null when none holds it back. */
  async #reviewed(pull: Pull): Promise<Verdict | null> {
    const { head } = this.#place;
    const verdicts = new Map<string, Review>();
    const requested = new Set<string>();
    // Oldest first. A reply to a finding is a review too, with the state COMMENTED.
    for (const review of await this.#api.list<Review>(
      `pulls/${pull.number}/reviews?per_page=100`,
    )) {
      if (review.state !== "APPROVED" && review.state !== "CHANGES_REQUESTED")
        continue;
      const who = review.user?.login ?? "a deleted user";
      verdicts.set(who, review);
      if (review.state === "CHANGES_REQUESTED") requested.add(who);
    }
    const last = [...verdicts].filter(([who]) => requested.has(who));
    const open = last.filter(([, { state }]) => state === "CHANGES_REQUESTED");
    const now = open.find(([, { commit_id }]) => commit_id === head);
    if (now) {
      const [who, { html_url: url }] = now;
      return {
        is: "blocked",
        why: `${who} requested changes: answer every finding in one push, then start the watch again`,
        url,
      };
    }
    const waiting = (why: string): Verdict => ({
      is: "pending",
      state: "waiting",
      why,
    });
    if (open.length > 0)
      return waiting(
        `CI passed, not merged yet; waiting for a review of the new commit, since ${named(open.map(([who]) => who))} requested changes on an earlier one`,
      );
    const approved = last.find(
      ([, { commit_id, submitted_at }]) =>
        commit_id === head &&
        this.#world.now() - Date.parse(submitted_at) < READIED,
    );
    if (pull.draft && approved)
      return waiting(
        `${approved[0]} approved the new commit; waiting for the draft to be made ready`,
      );
    return null;
  }

  async #merged(): Promise<Verdict> {
    const pull = this.#pull;
    if (!pull) throw new Error("the pull request was not read");
    const { default_branch } = pull.base.repo;
    const elsewhere = pull.base.ref !== default_branch;
    if (pull.merged) {
      this.#place.merge = {
        sha: pull.merge_commit_sha,
        at: pull.merged_at,
        branch: pull.base.ref,
      };
      if (!elsewhere || this.#stages.at(-1) === "merged")
        return { is: "passed", sha: pull.merge_commit_sha };
      return {
        is: "blocked",
        why: `merged into ${pull.base.ref}, not ${default_branch}: it goes on when that branch is merged`,
      };
    }
    if (pull.state === "closed")
      return {
        is: "blocked",
        why: "the pull request was closed without a merge",
      };
    const conflict: Verdict = {
      is: "blocked",
      why: "the pull request has a merge conflict: merge its base branch into it",
    };
    if (this.#conflicts() && !pull.draft) return conflict;
    const reviewed = await this.#reviewed(pull);
    if (reviewed)
      return reviewed.is === "pending" && this.#conflicts()
        ? conflict
        : reviewed;
    if (pull.draft)
      return {
        is: "blocked",
        why: "the pull request is a draft",
        next: `${this.#cli} pr ready ${pull.number} -R ${this.#server}${this.#api.repo}`,
      };
    const facts = `merge state: ${pull.mergeable_state}${elsewhere ? `, base: ${pull.base.ref}` : ""}`;
    const waiting = (why: string): Verdict => ({
      is: "pending",
      state: "waiting",
      why: `CI passed, not merged yet; ${why}`,
    });
    if (pull.auto_merge) return waiting(`auto-merge is on (${facts})`);
    return waiting(facts);
  }

  /** The default branch's CI, on the merge or on a newer commit: a newer push can replace the merge's own run. */
  async #main(): Promise<Verdict> {
    const { sha, at, branch } = this.#merge;
    const promotes = this.#stages.includes("promoted");
    // An unrelated red run on the default branch doesn't hold back a change that is promoted already.
    const tip = promotes && (await this.#promotedTo());
    if (tip) return { is: "passed", sha: tip };
    const byCommit = new Map<string, Run[]>();
    for (const run of await this.#runs.since(branch, "push", at))
      byCommit.set(run.head_sha, [...(byCommit.get(run.head_sha) ?? []), run]);
    const groups: { commit: string; runs: Run[] }[] = [];
    for (const [commit, all] of byCommit) {
      const runs = this.#runs.wanted(all);
      if (runs.length > 0 && (await this.#contains(commit)))
        groups.push({ commit, runs });
    }
    if (groups.length === 0) {
      if (await this.#runs.findUnlisted(sha, byCommit.get(sha) ?? []))
        return this.#main();
      if (await skipsCi(this.#api, sha, { branch }))
        return {
          is: "passed",
          sha,
          runs: 0,
          skipped: true,
          why: "CI is skipped by its paths-ignore filter; no deploy needed",
        };
      if (this.#world.now() - Date.parse(at) > STARTS)
        return {
          is: "passed",
          sha,
          runs: 0,
          why: `the merge started no run on ${branch}`,
        };
      return {
        is: "pending",
        state: "waiting",
        why: `no run on ${branch} for ${short(sha)} yet`,
      };
    }
    const green = groups.filter(({ runs }) =>
      runs.every((run) => run.status === "completed" && passed(run.conclusion)),
    );
    for (const { commit, runs } of green) {
      if (await this.#runs.findUnlisted(commit, runs)) return this.#main();
      if (this.#runs.settled(runs)) return { is: "passed", sha: commit };
    }
    const open = groups.find(({ runs }) =>
      runs.some((run) => run.status !== "completed"),
    );
    const red = groups.filter(({ runs }) => runs.some(failed));
    const doing = await this.#runs.follow(
      [...red, ...(open ? [open] : [])].flatMap(({ runs }) => runs),
    );
    if (open)
      return {
        ...doing,
        why: `on ${branch} at ${short(open.commit)}: ${doing.why}`,
      };
    const ending = green.at(-1);
    if (ending)
      return {
        is: "pending",
        state: "waiting",
        why: `CI on ${branch} passed at ${short(ending.commit)}; waiting for runs it starts`,
      };
    const last = red.at(-1);
    if (last) {
      if (await this.#runs.findUnlisted(last.commit, last.runs))
        return this.#main();
      // A promotion can depend only on a passing workflow. Its run or branch decides this case.
      if (promotes && last.runs.some((run) => passed(run.conclusion)))
        return { is: "passed", sha: last.commit };
      const why = `CI on ${branch} failed at ${short(last.commit)}: ${this.#runs.failures(last.runs.filter(failed))}`;
      return this.#runs.settled(last.runs)
        ? { is: "failed", why }
        : { is: "pending", state: "waiting", why };
    }
    const why = `no run on ${branch} has passed with the change: the last was cancelled, and none has replaced it`;
    return { is: "pending", state: "waiting", why };
  }

  /** The deploy branch's commit, once it contains the change. */
  async #promotedTo(): Promise<string | null> {
    // `git/ref` has the same commit, but asks for 300 s between two looks (x-poll-interval).
    const path = `branches/${encodeURIComponent(this.#live.branch ?? "")}`;
    const branch = await optional(
      this.#api.get<{ commit: { sha: string } }>(path),
      [404],
    );
    return branch && (await this.#contains(branch.commit.sha))
      ? branch.commit.sha
      : null;
  }

  async #promoted(): Promise<Verdict> {
    const tip = await this.#promotedTo();
    if (tip) return { is: "passed", sha: tip };
    const { at, branch } = this.#merge;
    const runs: Run[] = [];
    for (const run of this.#runs.wanted(
      await this.#runs.since(branch, "workflow_run", at),
    ))
      if (await this.#contains(run.head_sha)) runs.push(run);
    const doing = await this.#runs.follow(runs);
    if (runs.some((run) => run.status !== "completed")) return doing;
    const red = runs.filter(failed);
    if (red.length > 0 && this.#runs.settled(red))
      return {
        is: "failed",
        why: `not promoted to ${this.#live.branch}: ${named(red.map((run) => run.name))} failed`,
      };
    const why = `CI passed on ${branch}, and ${this.#live.branch} does not contain the change yet`;
    return { is: "pending", state: "waiting", why };
  }

  /** The cluster's objects of these kinds; a verdict when they can't be read. */
  async #cluster<T>(kinds: string): Promise<T[] | Verdict> {
    try {
      const args = ["get", kinds, "-A", "-o", "json"];
      const { items } = JSON.parse(await this.#world.exec("kubectl", args));
      return items;
    } catch (error) {
      const absent = isAbsent(error);
      const reason = absent
        ? "kubectl is not installed"
        : `kubectl can't read the cluster: ${lastLine(error)}`;
      return {
        is: "blocked",
        why: `${this.#stages.at(-2)} passed, but the rollout is not observable from here: ${reason}`,
      };
    }
  }

  /** Which of these commits contain the change, for a verdict that asks more than once. */
  async #containing(all: Iterable<string>) {
    const contained = new Set<string>();
    for (const commit of all)
      if (await this.#contains(commit)) contained.add(commit);
    return (commit: string) => contained.has(commit);
  }

  async #fluxRollout(): Promise<Verdict> {
    const items = await this.#cluster<Kustomization>(
      "kustomizations.kustomize.toolkit.fluxcd.io",
    );
    if (!Array.isArray(items)) return items;
    return rollout(
      items,
      this.#live.branch ?? this.#merge.branch,
      await this.#containing(commits(items)),
    );
  }

  /** The rollout, from what Flux wrote on the commits of the deploy branch. */
  async #statusRollout(): Promise<Verdict> {
    const { sha, branch } = this.#merge;
    const deploy = this.#live.branch ?? branch;
    const { commit: tip } = await this.#api.get<{ commit: { sha: string } }>(
      `branches/${encodeURIComponent(deploy)}`,
    );
    const { commits: since } = await this.#api.get<{ commits: Commit[] }>(
      `compare/${sha}...${tip.sha}`,
    );
    const holding = new Set([sha, ...since.map((commit) => commit.sha)]);
    const undone =
      since.length > 0 ? await this.#undoing(since, holding) : undefined;
    if (undone) {
      const own = said(
        await this.#api.list<Status>(
          `commits/${sha}/statuses`,
          undefined,
          SLOW,
        ),
      );
      const broken = [...own].flatMap(([name, { state, why }]) =>
        state === "failed" ? [`${name} (${why})`] : [],
      );
      const failure =
        broken.length > 0
          ? `Flux could not roll out ${named(broken)}, and `
          : "";
      return {
        is: "failed",
        why: `${failure}${undone.name} reverted the change`,
      };
    }
    // Every Kustomization reports on each commit that Flux applies, unless the next one comes first. So the last two
    // commits with a report name them all, also while the tip has only some.
    const last = new Map<
      string,
      Said & { commit: string; contains: boolean }
    >();
    let earlier = 0;
    for (const { sha: commit } of await this.#api.list<Commit>(
      `commits?sha=${tip.sha}&per_page=${SEARCHED}`,
      undefined,
      Number.POSITIVE_INFINITY,
    )) {
      const words = said(
        await this.#api.list<Status>(
          `commits/${commit}/statuses`,
          undefined,
          commit === tip.sha ? 0 : SLOW,
        ),
      );
      for (const [name, word] of words)
        if (!last.has(name))
          last.set(name, { ...word, commit, contains: holding.has(commit) });
      if (words.size > 0 && commit !== tip.sha && ++earlier === 2) break;
    }
    // Asked after the statuses: a Kustomization that the change adds exists once its parent has reported.
    const names = (await this.#followers()) ?? [...last.keys()];
    if (names.length === 0)
      return {
        is: "blocked",
        why: `rollout not observable: Flux set no commit status flux/* on the last commits of ${deploy}`,
      };
    return reported(names, last);
  }

  /** What of the deployed commits `since` the change undid it, unless that was undone too. */
  async #undoing(
    since: readonly Commit[],
    holding: ReadonlySet<string>,
  ): Promise<Undoing | undefined> {
    const pulls = await this.#api.list<Pull & { title: string; body: string }>(
      "pulls?state=closed",
      undefined,
      SLOW,
    );
    const later: Undoing[] = [
      ...pulls
        .filter((pull) => pull.merged && holding.has(pull.merge_commit_sha))
        .map((pull) => ({
          name: `#${pull.number}`,
          sha: pull.merge_commit_sha,
          text: `${pull.title}\n${pull.body}`,
        })),
      ...since.map(({ sha, commit }) => ({
        name: short(sha),
        sha,
        text: commit.message,
      })),
    ];
    const undoing = (sha: string): Undoing | undefined => {
      const start = sha.slice(0, 12);
      // `git revert` names the commit, and a list of reverted changes has it in parentheses.
      const names = new RegExp(
        `reverts commit ${start}|^revert[^]*\\(${start}`,
        "i",
      );
      return later.find(
        (one) => one.sha !== sha && names.test(one.text) && !undoing(one.sha),
      );
    };
    return undoing(this.#merge.sha);
  }

  /** The Kustomizations that apply this repository; null when no cluster that kubectl reaches does. */
  async #followers(): Promise<string[] | null> {
    if (!this.#clusterFollows) return null;
    const items = await this.#cluster<Kustomization>(FOLLOWERS);
    const names = Array.isArray(items)
      ? followers(items, this.#api.repo)
      : null;
    this.#clusterFollows = names !== null;
    return names;
  }

  /** What keeps the image from having the change; null once its workflow passed. */
  async #unbuilt(workflow: string): Promise<Verdict | null> {
    const { at, branch } = this.#merge;
    const builds: Run[] = [];
    for (const run of await this.#runs.since(branch, "push", at))
      if (
        run.path.endsWith(`/${workflow}`) &&
        run.conclusion !== "skipped" &&
        (await this.#contains(run.head_sha))
      )
        builds.push(run);
    // The workflow's path filter left the change out.
    if (builds.length === 0)
      return {
        is: "passed",
        why: `${workflow} built no image for the change, so there is nothing to roll out`,
      };
    if (!builds.some((run) => run.conclusion === "success")) {
      const doing = await this.#runs.follow(builds);
      if (builds.some((run) => run.status !== "completed")) return doing;
      return {
        is: "failed",
        why: `no release has the change: ${workflow} did not pass on ${branch}`,
      };
    }
    return null;
  }

  async #imageRollout(image: string): Promise<Verdict> {
    const unbuilt =
      this.#live.workflow && (await this.#unbuilt(this.#live.workflow));
    if (unbuilt) return unbuilt;
    const items = await this.#cluster<Workload>(WORKLOADS);
    if (!Array.isArray(items)) return items;
    const running = releases(items, image, this.#merge.branch);
    return imageRollout(
      running,
      image,
      await this.#containing(running.map(({ commit }) => commit)),
    );
  }

  async #ask(): Promise<Verdict> {
    const stages: Record<Stage, () => Promise<Verdict>> = {
      ci: () => this.#ci(),
      merged: () => this.#merged(),
      main: () => this.#main(),
      promoted: () => this.#promoted(),
      live: () => {
        if (this.#live.image) return this.#imageRollout(this.#live.image);
        return this.#api.forge.name === "GitHub"
          ? this.#fluxRollout()
          : this.#statusRollout();
      },
    };
    try {
      return await stages[this.#place.stage]();
    } catch (error) {
      // After the merge, a missing permission ends what can be seen, not the change.
      if (error instanceof HttpError && this.#place.merge)
        return {
          is: "blocked",
          why: `${this.#place.stage} is not observable with this login: ${error.message}`,
        };
      throw error;
    }
  }

  // --- The watch ---

  /** The verdict on the first stage that has not passed; the last stage's when all have. */
  async #judge(): Promise<Verdict> {
    for (;;) {
      const { stage, head } = this.#place;
      const fresh = this.#fresh;
      this.#fresh = false;
      if (fresh) this.#runs.jobsOpen = false;
      await this.#locate(
        stage === "merged" || fresh ? 0 : SLOW,
        fresh ? 0 : SLOW,
      );
      if (this.#place.head !== head || this.#place.stage !== stage) continue;
      const verdict = await this.#ask();
      // The end of an old head is not the end: look for a push that the last look missed.
      if (
        (stage === "ci" && verdict.is !== "pending") ||
        (stage === "merged" && verdict.is === "blocked")
      )
        await this.#locate(0, 0);
      if (
        this.#place.head !== head ||
        this.#place.stage !== stage ||
        this.#fresh
      )
        continue;
      if (verdict.is !== "passed") return verdict;
      this.#reached = verdict.sha ?? this.#reached;
      const next = verdict.skipped
        ? undefined
        : this.#stages[this.#stages.indexOf(stage) + 1];
      if (!next) return verdict;
      const { is: _, sha, ...facts } = verdict;
      await this.#report.tell(`passed:${stage}:${sha}`, "passed", {
        stage,
        sha: short(this.#reached),
        ...facts,
      });
      await this.#enter(next);
    }
  }

  /** How long to wait before the next look, when the last one `paid` for an answer or not, and nothing changed for `quiet` ms. */
  #interval(quiet: number, paid: boolean) {
    // An event tells of the merge, so a look is only for one that was missed.
    const told = this.#place.stage === "merged" && this.#listener?.attached();
    const usual = Math.max(
      this.#options.interval,
      told ? MINUTE : quiet > 10 * MINUTE ? SLOW : 0,
    );
    const paced = paid ? this.#api.paced(usual) : usual;
    const slow = paced > usual && paced >= MINUTE;
    if (slow && !this.#slow)
      this.#report.print("waiting", {
        for: "GitHub's hourly limit, which is spent faster than its hour passes: looks are further apart",
        secs: Math.ceil(paced / 1000),
      });
    this.#slow = slow;
    return paced * (0.9 + 0.2 * this.#world.random());
  }

  async start() {
    const { status, once, timeout, interval } = this.#options;
    this.#api.deadline = this.#world.now() + timeout;
    this.#api.reserves = !status && !once;
    this.#api.retryInterval = status || once ? null : interval;
    await this.#placeCommit();
    await this.#plan();
  }

  /** What to add on the linked issues that the merged pull request left open. `next` closes them, once the change has `arrived`. */
  async #openIssues(
    arrived: boolean,
    why?: string,
  ): Promise<{ open_issues?: string[]; next?: string; why?: string }> {
    const { pr } = this.#options;
    // A pull request into another branch closes no issue.
    if (
      !pr ||
      !this.#place.merge ||
      this.#place.merge.branch !== this.#pull?.base.repo.default_branch
    )
      return {};
    const { repo: own } = this.#api;
    // Where the change stands is known, so its answer waits for no rate limit and no outage.
    this.#api.retryInterval = null;
    const unchecked = (what: string) => ({
      why: `${why ? `${why}; ` : ""}could not check the linked issues: ${what}`,
    });
    let linked: LinkedIssue[];
    try {
      linked = await this.#api.linkedIssues(pr);
    } catch (error) {
      if (
        !(
          error instanceof HttpError ||
          error instanceof Unavailable ||
          error instanceof TimeUp
        )
      )
        throw error;
      return unchecked(error.message || "no time was left");
    }
    const names = (issues: LinkedIssue[]) =>
      issues.map(
        ({ repo, number }) =>
          `${repo.toLowerCase() === own.toLowerCase() ? "" : repo}#${number}`,
      );
    const open = linked.filter((issue) => issue.open);
    const unread = linked.filter((issue) => issue.open === null);
    return {
      ...(open.length > 0 ? { open_issues: names(open) } : {}),
      ...(open.length > 0 && arrived
        ? {
            next: open
              .map(
                ({ repo, number }) =>
                  `${this.#cli} issue close ${number} -R ${this.#server}${repo}`,
              )
              .join(" && "),
          }
        : {}),
      ...(unread.length > 0 ? unchecked(named(names(unread))) : {}),
    };
  }

  /** Where a change that passed every stage stands: live only where the project names a rollout, or the change needs none. */
  #arrived(verdict: Verdict): { stage: Stage; why?: string } {
    const until = this.#options.status ? "live" : this.#options.until;
    const why = "why" in verdict ? verdict.why : undefined;
    if (
      until !== "live" ||
      this.#stages.includes("live") ||
      ("skipped" in verdict && verdict.skipped)
    )
      return { stage: until, why };
    return {
      stage: this.#place.stage,
      why: why ?? `no rollout to follow: ${CONFIG} names none`,
    };
  }

  /** Ask once where the change stands. */
  async answer(): Promise<number> {
    const verdict = await this.#judge();
    const { stage, head, merge } = this.#place;
    // A change without a merge ends at its CI.
    const at =
      verdict.is === "passed" && merge
        ? this.#arrived(verdict)
        : { stage, why: "why" in verdict ? verdict.why : undefined };
    const issues = await this.#openIssues(verdict.is === "passed", at.why);
    this.#report.print("status", {
      pr: this.#pr && Number(this.#pr),
      sha: short(merge?.sha ?? head),
      stage: at.stage,
      state: verdict.is === "pending" ? verdict.state : verdict.is,
      ...(at.why ? { why: at.why } : {}),
      ...("next" in verdict ? { next: verdict.next } : {}),
      ...("url" in verdict ? { url: verdict.url } : {}),
      ...issues,
    });
    return EXIT.success;
  }

  async watch(): Promise<number> {
    const { until, once } = this.#options;
    await this.#report.recall(this.#stages);
    if (!this.#pr && this.#place.stage === "ci" && this.#place.head)
      await this.#report.tell(`head:${this.#place.head}`, "head", {
        sha: short(this.#place.head),
      });
    let changes = -1;
    let paid = -1;
    let changed = this.#world.now();
    let why: string | undefined;
    let pause: AbortController | undefined;
    if (!once && this.#pr && this.#api.forge.name === "GitHub")
      this.#listener = this.#world.listen?.(this.#api.repo, this.#pr, () => {
        this.#fresh = true;
        pause?.abort();
      });
    try {
      for (;;) {
        const verdict = await this.#judge();
        if (verdict.is !== "pending") return await this.#end(verdict);
        why = verdict.why;
        const { stage, head } = this.#place;
        if (once) {
          this.#report.print("done", {
            conclusion: "pending",
            stage,
            sha: short(this.#reached || head),
            why,
          });
          return EXIT.timeout;
        }
        if (stage !== "ci" || why.startsWith("no workflow run"))
          await this.#report.tell(
            `waiting:${stage}:${head}:${verdict.progress ? "" : why}`,
            "waiting",
            { stage, for: why },
          );
        if (this.#api.changes !== changes) changed = this.#world.now();
        const interval = this.#interval(
          this.#world.now() - changed,
          this.#api.paid !== paid,
        );
        ({ changes, paid } = this.#api);
        pause = new AbortController();
        await this.#api.pause(this.#fresh ? 0 : interval, pause.signal);
        pause = undefined;
      }
    } catch (error) {
      if (!(error instanceof TimeUp)) throw error;
      await this.#report.remember();
      const { stage, head } = this.#place;
      this.#report.print("done", {
        conclusion: "timeout",
        stage,
        sha: short(this.#reached || head),
        why,
        next: `run the same command again to go on to ${until}`,
      });
      return EXIT.timeout;
    } finally {
      this.#listener?.stop();
    }
  }

  async #end(verdict: Exclude<Verdict, { is: "pending" }>): Promise<number> {
    const { until } = this.#options;
    const {
      is,
      sha: _,
      conclusion: __,
      ...facts
    } = { sha: "", conclusion: undefined, ...verdict };
    const { stage, head, merge } = this.#place;
    const at = { stage, sha: short(this.#reached || merge?.sha || head) };
    const done = async (conclusion: string, exit: number, fields: object) => {
      await this.#report.forget();
      this.#report.print("done", { conclusion, ...at, ...fields });
      return exit;
    };
    if (is === "no_run") return done(is, EXIT.nothing, facts);
    if (is === "blocked") return done(is, EXIT.blocked, facts);
    if (is === "failed")
      return done(
        verdict.is === "failed" ? (verdict.conclusion ?? "failure") : "failure",
        EXIT.failure,
        facts,
      );
    if (until !== "ci" && this.#stages.length === 1)
      return done("blocked", EXIT.blocked, {
        why: `CI passed, but ${at.sha} is in no pull request and not on the default branch, so it goes no further`,
      });
    const arrived = this.#arrived(verdict);
    const issues = await this.#openIssues(true, arrived.why);
    return done("success", EXIT.success, { ...facts, ...arrived, ...issues });
  }
}

/** The last line a failed command said. */
function lastLine(error: unknown): string {
  const said =
    error instanceof Error &&
    "stderr" in error &&
    typeof error.stderr === "string" &&
    error.stderr.trim();
  return (said || String(error)).split("\n").at(-1)?.slice(0, 300) ?? "";
}

export async function main(argv: string[], world: World): Promise<number> {
  const done = (conclusion: string, error: Error, exit: number) => {
    world.print(
      JSON.stringify({ event: "done", conclusion, why: error.message }),
    );
    return exit;
  };
  try {
    const options = parse(argv);
    if (options.help) {
      world.print(HELP);
      return EXIT.success;
    }
    const api = await connect(options, world);
    let head = options.sha ?? "";
    if (!options.pr && !options.run && !options.sha) {
      head = await world.exec("git", ["rev-parse", "HEAD"]).catch(() => {
        throw new UsageError(
          "no commit here to follow: name a target with --pr, --sha or --run",
        );
      });
    }
    const watch = new Watch(world, options, api, head.trim());
    await watch.start();
    return options.status ? await watch.answer() : await watch.watch();
  } catch (error) {
    if (error instanceof UsageError) {
      world.note(usage(error.message));
      return EXIT.usage;
    }
    if (error instanceof NotFound)
      return done("not_found", error, EXIT.nothing);
    if (error instanceof TimeUp)
      return done(
        "timeout",
        new Error(
          "the server did not answer in time, or its limit holds the answer back: ask again later",
        ),
        EXIT.timeout,
      );
    if (error instanceof Unavailable || error instanceof HttpError)
      return done("unavailable", error, EXIT.unavailable);
    throw error;
  }
}
