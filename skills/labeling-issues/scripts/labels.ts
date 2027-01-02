// What the labels of an issue should be, as the judge decides it. `label-issues` and the software factory share this file. It
// isn't executable, so no command is made of it.
import type { Judge } from "./judge.ts";

export const STATES = [
  "needs-triage",
  "needs-info",
  "ready-for-agent",
  "ready-for-human",
  "in-progress",
  "umbrella",
  "wontfix",
];
// Renovate's own issue, which it keeps open and nobody works on.
export const DASHBOARD = "Dependency Dashboard";
const STALE_DAYS = 14;
// Characters sent for each issue. TypeSafe's Jev reads 32K tokens (`omp models --kind judge`), at about 3 characters each.
const BODY_BUDGET = 48_000;
const COMMENTS_BUDGET = 16_000;

const LEVEL = {
  type: "choice",
  instructions:
    "How much reasoning does the work in `issue` need from the agent that does it? Judge the difficulty of the decisions, not the urgency, the importance or the amount of work. Most complex issues are p1. Most well-specified issues are p2.",
  criteria: {
    p0: "Extra high effort: foundational work such as architecture, planning or a design that other work builds on, with many subtle judgement calls and trade-offs left open",
    p1: "High effort: complex work that needs judgement, because the approach or the cause is partly open, but that is not foundational",
    p2: "Medium effort: challenging work that is well specified and scoped, so the issue already settles what to do and where",
    p3: "Low effort: a mechanical, easy and unambiguous change, such as a rename, a version bump, a text fix or a setting",
  },
};
const TOO_BIG = {
  type: "noul",
  // The size of a ticket in the skill `to-tickets`. Without the first sentence, the judge finds nearly every issue too big.
  instructions:
    "A coding agent finishes a whole feature with its tests, across many files, in a single fresh context window. Does `issue` ask for clearly more than that, so that it has to be split into tickets that are each completed and verified on their own?",
  criteria: {
    true: "It is a program of work: several features or phases that would each fill a context window of their own",
    false:
      "It is one feature, fix, model, investigation or change, however difficult or detailed",
  },
};
// Above this, 23 of 27 umbrella issues count as too big, and 1 of 42 issues that a single pull request closed (2027-01-01).
const TOO_BIG_FROM = 0.6;
const DOCS_ONLY = {
  type: "noul",
  instructions:
    "Does the work in `issue` change only documentation or instructions for agents?",
  criteria: {
    true: "Every change is to documents, READMEs, skills or agent instruction files",
    false:
      "It changes code, configuration, tests, infrastructure or assets, or might have to",
  },
};
const TYPE = {
  type: "choice",
  instructions: "What kind of issue is `issue`?",
  criteria: {
    bug: "Something that exists is broken, wrong or fails",
    enhancement:
      "A new feature, an improvement, a cleanup, documentation or other new work",
  },
};
const STATE = {
  type: "choice",
  instructions:
    "What does `issue` need next? Its comments can answer a question that its text leaves open.",
  criteria: {
    "ready-for-agent":
      "An agent can finish it from this text alone: it says what should happen, where, and how to tell that it is done",
    "needs-info":
      "It waits on an answer that only the owner can give, about intent, product behavior, taste or priority",
    "ready-for-human":
      "It needs a person's hands or accounts, such as physical access, a purchase or a login",
    "needs-triage":
      "An agent has to investigate first: the cause, the place or the expected result is unclear",
  },
};

export type Issue = {
  title: string;
  body: string;
  createdAt: string;
  labels: string[];
};
/** An entry of an issue's timeline, as Forgejo's API has it. */
export type TimelineEvent = {
  type: string;
  created_at: string;
  body: string | null;
};

function questionsFor(
  names: Set<string>,
  relabel: boolean,
  restate: boolean,
): Record<string, object> {
  const judged = Object.keys(LEVEL.criteria).some((level) => names.has(level));
  const state = STATES.find((name) => names.has(name));
  return {
    ...((!judged || relabel) && { level: LEVEL, tooBig: TOO_BIG }),
    ...(!judged && !names.has("docs-only") && { docsOnly: DOCS_ONLY }),
    ...(!Object.keys(TYPE.criteria).some((type) => names.has(type)) && {
      type: TYPE,
    }),
    ...((!state || state === "needs-triage" || restate) && { state: STATE }),
  };
}

/**
 * The labels that the issue should have. It asks the judge only for what is missing: `relabel` also replaces the level and
 * `too-big`, and `restate` the state.
 */
export async function labelsFor(
  issue: Issue,
  events: TimelineEvent[],
  judge: () => Judge,
  { relabel = false, restate = false } = {},
): Promise<Set<string>> {
  const names = new Set(issue.labels);
  const comments = events.filter(({ type }) => type === "comment");
  const active = Math.max(
    Date.parse(issue.createdAt),
    ...events
      .filter(({ type }) => type === "comment" || type === "reopen")
      .map(({ created_at }) => Date.parse(created_at)),
  );

  const wanted = new Set(names);
  const set = (name: string, on: boolean) =>
    on ? wanted.add(name) : wanted.delete(name);
  const choose = (among: string[], name: string) => {
    for (const other of among) set(other, other === name);
  };

  const questions = questionsFor(names, relabel, restate);
  if (Object.keys(questions).length > 0) {
    const text = {
      title: issue.title,
      text: issue.body.slice(0, BODY_BUDGET),
      comments: comments
        .map(({ body }) => body ?? "")
        .join("\n\n---\n\n")
        .slice(-COMMENTS_BUDGET),
    };
    const answers = await judge().ask({ issue: text }, questions);
    if (answers.level)
      choose(Object.keys(LEVEL.criteria), answers.level.choice);
    if (answers.tooBig) set("too-big", answers.tooBig.noul > TOO_BIG_FROM);
    if (answers.docsOnly) set("docs-only", answers.docsOnly.noul > 0.5);
    if (answers.type) set(answers.type.choice, true);
    if (answers.state) choose(STATES, answers.state.choice);
  }
  set(
    "stale",
    Date.now() - active > STALE_DAYS * 24 * 60 * 60 * 1000 &&
      !names.has("in-progress"),
  );

  return wanted;
}
