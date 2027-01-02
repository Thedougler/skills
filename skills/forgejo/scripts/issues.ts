/** `forge issue create`, `edit` and `comment`: fgj's own, with files, links, forms and a dry run. */
import { readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, resolve } from "node:path";
import {
  type Args,
  become,
  command,
  Forgejo,
  type Issue,
  isParent,
  listed,
  PARENT,
  Refused,
  Stop,
  Usage,
} from "./fgj.ts";

const text = { type: "string" } as const;
const yes = { type: "boolean" } as const;
const BODY = {
  body: { ...text, short: "b" },
  "body-file": { ...text, short: "F" },
  web: { ...yes, short: "w" },
} as const;
const OURS = { attach: text, "dry-run": yes } as const;
const CREATE_LINKS = {
  parent: text,
  "blocked-by": text,
  blocking: text,
} as const;
const EDIT_LINKS = {
  parent: text,
  "remove-parent": yes,
  "add-sub-issue": text,
  "remove-sub-issue": text,
  "add-blocked-by": text,
  "remove-blocked-by": text,
  "add-blocking": text,
  "remove-blocking": text,
} as const;
const ISSUE = {
  title: { ...text, short: "t" },
  milestone: { ...text, short: "m" },
} as const;

/** One change to an issue. `say` tells it, with a verb that says how far it is. */
interface Step {
  say: (verb: string) => string;
  verbs: { done: string; planned: string; failed: string };
  /** What does this step, and only it, in `forge issue edit`. */
  flags: string[];
  file?: Attachment;
  run: () => Promise<unknown>;
}
const ADDS = {
  done: "is now",
  planned: "would be",
  already: "is already",
  failed: "is not yet",
};
const REMOVES = {
  done: "is no longer",
  planned: "would no longer be",
  already: "is not",
  failed: "is still",
};

const tell = (line: string) => console.error(line);

// --- Files ---

interface Attachment {
  typed: string;
  path: string;
  alt: string;
}
const IMAGE = /^\.(?:png|jpe?g|gif|webp|svg|avif|bmp)$/i;

/** `<file>#<alt>`, as `gh` takes it. */
function attachment(typed: string): Attachment {
  const isFile = (path: string) =>
    statSync(path, { throwIfNoEntry: false })?.isFile();
  const [, file = typed, alt] = isFile(typed)
    ? []
    : (/^([^#]+)#(.*)$/s.exec(typed) ?? []);
  if (!isFile(file))
    throw new Usage(
      `--attach: there is no file ${file}`,
      "forge issue edit 12 --attach './shot.png#What it shows'",
    );
  return { typed, path: resolve(file), alt: alt || basename(file) };
}

/** Sends a file to an issue or a comment, and answers its URL. */
async function upload(
  forgejo: Forgejo,
  to: string,
  { path }: Attachment,
): Promise<string> {
  const form = new FormData();
  form.append("attachment", new Blob([readFileSync(path)]), basename(path));
  const request = new Response(form);
  const type = `Content-Type: ${request.headers.get("content-type")}`;
  const sent = Buffer.from(await request.arrayBuffer());
  return JSON.parse(
    await forgejo.fgj(
      ["api", "-X", "POST", `${to}/assets`, "-H", type, "--input", "-"],
      sent,
    ),
  ).browser_download_url;
}

/** The way on when the server takes no file of this type: null for another error, or for a .zip. */
function zipped(
  error: Refused,
  { path, typed, alt }: Attachment,
): { before: string; attach: string } | null {
  if (error.status !== 422 || extname(path) === ".zip") return null;
  const zip = `${basename(path)}.zip`;
  return {
    before: `${command("zip", "-j", zip, path)} && `,
    attach: typed.endsWith(`#${alt}`) ? `${zip}#${alt}` : zip,
  };
}
const refusal = (error: Refused, zip: object | null) =>
  `${error.message}${zip ? ": attach a picture or a .zip instead" : ""}`;

/** Puts an uploaded file where the text refers to it, and else at its end. A path is relative to `folder` or to the current one. */
function place(
  body: string,
  { path, alt }: Attachment,
  url: string,
  folder: string,
): string {
  let referred = false;
  const placed = body.replace(
    /\]\((<[^<>\n]+>|[^()\s]+)(?=\s+"[^"\n]*"\)|\))/g,
    (typed, target: string) => {
      const file = target.replace(/^<(.*)>$/, "$1");
      if (
        ![file, file.replaceAll("%20", " ")].some(
          (one) => resolve(folder, one) === path || resolve(one) === path,
        )
      )
        return typed;
      referred = true;
      return `](${url}`;
    },
  );
  if (referred) return placed;
  const link = `[${alt.replace(/[[\]]/g, "\\$&")}](${url})`;
  return `${body.trimEnd()}\n\n${IMAGE.test(extname(path)) ? "!" : ""}${link}`.trimStart();
}

/** The text that the flags give, and the folder that its paths start from. */
function bodyOf(args: Args): { body: string | undefined; folder: string } {
  const file = args.last("body-file");
  const body = args.last("body");
  if (file === undefined) return { body, folder: "." };
  if (body !== undefined)
    throw new Usage(
      "give one of --body and --body-file",
      "forge issue create --title '...' --body-file body.md",
    );
  try {
    return {
      body: readFileSync(file === "-" ? 0 : file, "utf8"),
      folder: file === "-" ? "." : dirname(file),
    };
  } catch {
    throw new Usage(
      `--body-file: ${file} can't be read`,
      "forge issue create --title '...' --body-file body.md",
    );
  }
}

// --- Labels ---

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, one] of [...a].entries()) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++)
      next.push(
        Math.min(
          (row[j] as number) + (one === b[j] ? 0 : 1),
          (row[j + 1] as number) + 1,
          (next[j] as number) + 1,
        ),
      );
    row = next;
  }
  return row[b.length] as number;
}

/** Every label exists: an unknown one is told with the nearest that do. */
async function checkLabels(
  forgejo: Forgejo,
  names: readonly string[],
  repo: string,
) {
  if (names.length === 0) return;
  const labels = await forgejo.labels(repo);
  const known = labels.map(({ name }) => name);
  for (const name of names) {
    const lower = name.toLowerCase();
    if (known.some((one) => one.toLowerCase() === lower)) continue;
    const nearest = known
      .map((one) => ({ one, far: distance(lower, one.toLowerCase()) }))
      .sort((a, b) => a.far - b.far)
      .slice(0, 3);
    const exist = nearest.length
      ? `the nearest are ${nearest.map(({ one }) => one).join(", ")}`
      : "it has no labels";
    throw new Usage(
      `there is no label "${name}" in ${repo}: ${exist}`,
      command("forge", "label", "list", ...forgejo.at(repo), "-L", "0"),
    );
  }
}

// --- Links ---

const PART_OF = /^Part of ((?:[\w.-]+\/[\w.-]+)?#\d+)\.?[ \t]*(?:(?:\r?\n)+|$)/;
/** The start of a child's text names its parent. */
function partOf(body: string, parent: string | null): string {
  if (parent !== null && PART_OF.exec(body)?.[1] === parent) return body;
  const own = body.replace(PART_OF, "");
  return parent === null ? own : `Part of ${parent}\n\n${own}`.trimEnd();
}
const same = (a: Issue, b: Issue) => a.repo === b.repo && a.number === b.number;

/** The changes to issues that a command asks for, planned with reads alone. What is so already is no step but a note. */
class Plan {
  readonly forgejo: Forgejo;
  readonly here: string;
  readonly steps: Step[] = [];
  readonly notes: string[] = [];
  /** Who will wait for whom once the steps have run. */
  readonly #waits: [Issue, Issue][] = [];
  /** And who no longer will, so that one command can turn a link around. */
  readonly #frees: [Issue, Issue][] = [];
  /** Each parent, with the sub-issues that this command gives it. */
  readonly #children: Map<Issue, Issue[]>;

  constructor(
    forgejo: Forgejo,
    here: string,
    children: [Issue, Issue[]][] = [],
  ) {
    this.#children = new Map(children);
    this.forgejo = forgejo;
    this.here = here;
  }

  name({ repo, number }: Issue, from = this.here): string {
    return number ? `${repo === from ? "" : repo}#${number}` : "the new issue";
  }

  /** An issue as a command takes it that works on the repository `from`. */
  #ref(issue: Issue, from: string) {
    return issue.repo === from ? String(issue.number) : issue.url;
  }

  /** A change, or the note that there is none to make. */
  #add(needed: boolean, verbs: typeof ADDS, step: Omit<Step, "verbs">) {
    if (needed) this.steps.push({ ...step, verbs });
    else this.notes.push(step.say(verbs.already));
  }

  #depend(waiter: Issue, on: Issue, method: "POST" | "DELETE") {
    const [owner, repo] = on.repo.split("/");
    return this.forgejo.api(
      `repos/${waiter.repo}/issues/${waiter.number}/dependencies`,
      method,
      { owner, repo, index: on.number },
    );
  }

  async #waitsFor(waiter: Issue, on: Issue) {
    return (await this.forgejo.linked(waiter, "dependencies")).some((one) =>
      same(one, on),
    );
  }

  /** Forgejo answers a circle with an empty error, so it is found here. */
  async #noCircle(waiter: Issue, on: Issue) {
    if (same(waiter, on))
      throw new Usage(
        `${this.name(on)} can't be linked to itself`,
        "forge issue edit 65 --add-blocked-by 64",
      );
    const reversed = ([a, b]: [Issue, Issue]) => same(a, on) && same(b, waiter);
    if (
      this.#waits.some(reversed) ||
      (!this.#frees.some(reversed) && (await this.#waitsFor(on, waiter)))
    )
      throw new Usage(
        `${this.name(waiter)} can't wait for ${this.name(on)}, which waits for it: a parent already waits for its sub-issues`,
        command(
          "forge",
          "issue",
          "view",
          this.#ref(on.number ? on : waiter, this.here),
          ...this.forgejo.at(this.here),
        ),
      );
    this.#waits.push([waiter, on]);
  }

  async block(
    waiter: Issue,
    on: Issue,
    adds: boolean,
    flag: string,
    value: string,
  ) {
    if (isParent(waiter) || this.#children.has(waiter))
      throw new Usage(
        `${this.name(on)} can't block ${this.name(waiter)}, which is a parent (label ${PARENT}): what that waits for is its sub-issue`,
        command(
          "forge",
          "issue",
          "edit",
          String(waiter.number),
          ...this.forgejo.at(waiter.repo),
          `--${adds ? "add" : "remove"}-sub-issue`,
          this.#ref(on, waiter.repo),
        ),
      );
    const waits = await this.#waitsFor(waiter, on);
    if (!adds) this.#frees.push([waiter, on]);
    else if (!waits) await this.#noCircle(waiter, on);
    this.#add(waits !== adds, adds ? ADDS : REMOVES, {
      say: (verb) => `${this.name(waiter)} ${verb} blocked by ${this.name(on)}`,
      flags: [flag, value],
      run: () => this.#depend(waiter, on, adds ? "POST" : "DELETE"),
    });
  }

  #setText(issue: Issue, body: string) {
    return this.forgejo.fgj(
      [
        "issue",
        "edit",
        String(issue.number),
        "-R",
        issue.repo,
        "--body-file",
        "-",
      ],
      body,
    );
  }

  /** What an issue waits for counts as its sub-issues once it is a parent, so that is only done when asked for. */
  async #noBlockers(parent: Issue, child: Issue, needs: readonly Issue[]) {
    if (isParent(parent)) return;
    const children = [child, ...(this.#children.get(parent) ?? [])];
    const freed = this.#frees
      .filter(([waiter]) => same(waiter, parent))
      .map(([, on]) => on);
    const blockers = needs.filter(
      (one) => ![...children, ...freed].some((other) => same(one, other)),
    );
    if (blockers.length === 0) return;
    const all = [...new Set([...blockers, ...children])].filter(
      ({ number }) => number,
    );
    throw new Usage(
      `${this.name(parent)} waits for ${blockers.map((one) => this.name(one)).join(", ")}, which would become sub-issues of it too: remove them with --remove-blocked-by, or make them sub-issues`,
      command(
        "forge",
        "issue",
        "edit",
        this.#ref(parent, this.here),
        ...this.forgejo.at(this.here),
        "--add-sub-issue",
        all.map((one) => this.#ref(one, this.here)).join(","),
      ),
    );
  }

  /** An issue has one parent, as on GitHub: a new one takes the place of the old. */
  async setParent(child: Issue, parent: Issue, flag: string, value: string) {
    const old = (await this.forgejo.linked(child, "blocks")).filter(isParent);
    const needs = await this.forgejo.linked(parent, "dependencies");
    const waits = needs.some((one) => same(one, child));
    await this.#noBlockers(parent, child, needs);
    if (!waits) await this.#noCircle(parent, child);
    if (!isParent(parent))
      await checkLabels(this.forgejo, [PARENT], parent.repo);
    const others = old.filter((one) => !same(one, parent));
    const line = this.name(parent, child.repo);
    const labelled = isParent(parent)
      ? ""
      : `, and that one labelled ${PARENT}`;
    this.#add(
      !waits ||
        !isParent(parent) ||
        others.length > 0 ||
        partOf(child.body, line) !== child.body,
      ADDS,
      {
        say: (verb) =>
          `${this.name(child)} ${verb} part of ${this.name(parent)}${labelled}`,
        flags: [flag, value],
        run: async () => {
          if (!isParent(parent)) {
            await this.forgejo.fgj([
              "issue",
              "edit",
              String(parent.number),
              "-R",
              parent.repo,
              "--add-label",
              PARENT,
            ]);
            parent.labels.push(PARENT);
          }
          for (const other of others)
            await this.#depend(other, child, "DELETE");
          if (!waits) await this.#depend(parent, child, "POST");
          const body = await this.forgejo.text(child);
          if (partOf(body, line) !== body)
            await this.#setText(child, partOf(body, line));
        },
      },
    );
  }

  /** Without `parent`: whichever it has. */
  async removeParent(child: Issue, parent: Issue | null, flags: string[]) {
    const parents = (await this.forgejo.linked(child, "blocks")).filter(
      (one) => isParent(one) && (!parent || same(one, parent)),
    );
    this.#frees.push(...parents.map((one): [Issue, Issue] => [one, child]));
    const line = PART_OF.exec(child.body)?.[1];
    const named =
      line !== undefined && (!parent || line === this.name(parent, child.repo));
    const of = parent
      ? this.name(parent)
      : parents.map((one) => this.name(one)).join(", ") || line || "a parent";
    this.#add(parents.length > 0 || named, REMOVES, {
      say: (verb) => `${this.name(child)} ${verb} part of ${of}`,
      flags,
      run: async () => {
        for (const one of parents) await this.#depend(one, child, "DELETE");
        if (named)
          await this.#setText(
            child,
            partOf(await this.forgejo.text(child), null),
          );
      },
    });
  }

  attach(issue: Issue, file: Attachment, folder: string) {
    this.#add(true, ADDS, {
      say: (verb) =>
        `${basename(file.path)} ${verb} attached to ${this.name(issue)}`,
      flags: ["--attach", file.typed],
      file,
      run: async () => {
        const url = await upload(
          this.forgejo,
          `repos/${issue.repo}/issues/${issue.number}`,
          file,
        );
        await this.#setText(
          issue,
          place(await this.forgejo.text(issue), file, url, folder),
        );
      },
    });
  }

  label(issue: Issue, names: readonly string[], adds: boolean) {
    if (names.length === 0) return;
    const flags = [adds ? "--add-label" : "--remove-label", listed(names)];
    this.#add(true, adds ? ADDS : REMOVES, {
      say: (verb) => `${this.name(issue)} ${verb} labelled ${names.join(", ")}`,
      flags,
      run: () =>
        this.forgejo.fgj([
          "issue",
          "edit",
          String(issue.number),
          "-R",
          issue.repo,
          ...flags,
        ]),
    });
  }

  show() {
    for (const { say, verbs } of this.steps) console.log(say(verbs.planned));
    for (const note of this.notes) console.log(note);
  }

  /** Runs the steps in order. When one fails, the error has the command for it and those after it. */
  async run(issues: readonly Issue[], start = "") {
    for (const note of this.notes) tell(note);
    for (const [index, { say, verbs, file, run }] of this.steps.entries()) {
      try {
        await run();
      } catch (error) {
        if (!(error instanceof Refused)) throw error;
        const flags = new Map(
          this.steps
            .slice(index)
            .map((step) => [step.flags.join("\0"), step.flags]),
        );
        const numbers = issues.map((issue) => this.#ref(issue, this.here));
        const zip = file ? zipped(error, file) : null;
        if (zip)
          flags.set(["--attach", file?.typed].join("\0"), [
            "--attach",
            zip.attach,
          ]);
        const rest = command(
          "forge",
          "issue",
          "edit",
          ...numbers,
          ...this.forgejo.at(this.here),
          ...[...flags.values()].flat(),
        );
        throw new Stop(
          `${start}${say(verbs.failed)}: ${refusal(error, zip)}`,
          `${zip?.before ?? ""}${rest}`,
        );
      }
      tell(say(verbs.done));
    }
  }
}

// --- Forms ---

interface Form {
  name: string;
  file_name: string;
  labels: string[] | null;
  /** A template in Markdown has this, and no fields. */
  content: string;
  body:
    | {
        type: string;
        attributes: {
          label?: string;
          description?: string;
          value?: string;
          options?: (string | { label: string })[];
        };
        validations: { required?: boolean } | null;
      }[]
    | null;
}

async function formOf(
  forgejo: Forgejo,
  repo: string,
  name: string,
): Promise<Form> {
  const forms =
    (await forgejo.api<Form[] | null>(`repos/${repo}/issue_templates`)) ?? [];
  if (forms.length === 0)
    throw new Usage(
      `${repo} has no issue forms`,
      command(
        "forge",
        "issue",
        "create",
        ...forgejo.at(repo),
        "--title",
        "...",
        "--body-file",
        "body.md",
      ),
    );
  const file = (form: Form) => basename(form.file_name).toLowerCase();
  const wanted = name.toLowerCase();
  const found = forms.find((form) =>
    [
      form.name.toLowerCase(),
      file(form),
      file(form).replace(/\.\w+$/, ""),
    ].includes(wanted),
  );
  if (found) return found;
  const names = forms.map((form) => form.name);
  throw new Usage(
    `there is no template "${name}" in ${repo}: it has ${names.join(", ")}`,
    command(
      "forge",
      "issue",
      "create",
      ...forgejo.at(repo),
      "--template",
      names[0] as string,
      "--title",
      "...",
      "--body-file",
      "body.md",
    ),
  );
}

const fieldsOf = (form: Form) =>
  (form.body ?? []).filter(
    ({ type, attributes }) => type !== "markdown" && attributes.label,
  );

function skeleton(form: Form): string {
  if (!form.body?.length) return `${form.content.trim()}\n`;
  return fieldsOf(form)
    .map(
      ({
        type,
        attributes: { label, description, value, options },
        validations,
      }) => {
        const names = (options ?? []).map((option) =>
          typeof option === "string" ? option : option.label,
        );
        const boxes =
          type === "checkboxes"
            ? names.map((name) => `- [ ] ${name}`).join("\n")
            : "";
        const hints = [
          validations?.required ? "Required." : "Optional.",
          description?.trim(),
          !boxes && names.length > 0 && `One of: ${names.join(", ")}.`,
        ];
        return `### ${label}\n\n<!-- ${hints.filter(Boolean).join(" ")} -->\n${[
          boxes,
          value,
        ]
          .filter(Boolean)
          .map((prefilled) => `\n${prefilled}\n`)
          .join("")}`;
      },
    )
    .join("\n");
}

/** The required fields of a form that a text leaves out, empty or as the form prefilled them. */
function missing(form: Form, body: string): string[] {
  const nameOf = (label = "") => label.trim().toLowerCase();
  const fields = fieldsOf(form);
  const names = new Set(
    fields.map(({ attributes }) => nameOf(attributes.label)),
  );
  const texts = new Map<string, string>();
  const written = (text: string) =>
    text
      .replace(/<!--[\s\S]*?-->/g, "")
      .replaceAll("\r", "")
      .trim();
  let current = "";
  for (const line of written(body).split("\n")) {
    const title = nameOf(/^#{1,6} +(.+)$/.exec(line)?.[1]);
    if (names.has(title)) current = title;
    else texts.set(current, `${texts.get(current) ?? ""}${line}\n`);
  }
  return fields
    .filter(({ attributes, validations }) => {
      const text = written(texts.get(nameOf(attributes.label)) ?? "");
      return (
        validations?.required &&
        ["", "_No response_", written(attributes.value ?? "")].includes(text)
      );
    })
    .map(({ attributes }) => attributes.label as string);
}

// --- The commands ---

/** What a dry run says that fgj would be asked. */
function showCall(args: readonly string[], body: string | undefined) {
  console.log(`would run: ${command("fgj", ...args)}`);
  if (body !== undefined) console.log(`with this text:\n\n${body.trimEnd()}\n`);
}

function noBrowser(args: Args, ours: object) {
  const flag = Object.keys(ours).find((name) => args.names.includes(name));
  if (flag)
    throw new Usage(
      `--web opens the browser, so it takes no --${flag}`,
      "forge issue create --title '...' --body-file body.md --attach shot.png",
    );
}

export const CREATE = {
  ...BODY,
  ...ISSUE,
  ...OURS,
  ...CREATE_LINKS,
  label: { ...text, short: "l" },
  assignee: { ...text, short: "a" },
  template: { ...text, short: "T" },
} as const;

export async function create(args: Args): Promise<number> {
  if (args.on("web")) {
    noBrowser(args, { ...OURS, ...CREATE_LINKS, template: text });
    return become("fgj", args.typed);
  }
  const forgejo = new Forgejo(args);
  const repo = await forgejo.repo();
  const given = bodyOf(args);
  let labels = args.list("label");

  const template = args.last("template");
  if (template !== undefined) {
    const form = await formOf(forgejo, repo, template);
    const again = [
      "issue",
      "create",
      ...forgejo.at(repo),
      "--template",
      form.name,
      "--title",
      args.last("title") ?? "...",
      "--body-file",
      "body.md",
    ];
    if (given.body === undefined) {
      process.stdout.write(skeleton(form));
      throw new Usage(
        "nothing was created: this is the form. Fill it in, save it as body.md and pass it on",
        command("forge", ...again),
      );
    }
    const empty = missing(form, given.body);
    if (empty.length > 0)
      throw new Usage(
        `the form "${form.name}" needs a text under ${empty.map((label) => `"### ${label}"`).join(" and ")}`,
        command(
          "forge",
          "issue",
          "create",
          ...forgejo.at(repo),
          "--template",
          form.name,
        ),
      );
    if (labels.length === 0 && form.labels?.length) {
      const known = new Set(
        (await forgejo.labels(repo)).map(({ name }) => name),
      );
      labels = form.labels.filter((name) => known.has(name)); // As on GitHub, a form can name one that is gone.
    }
  }
  const title = args.last("title");
  if (!title)
    throw new Usage(
      "an issue needs a title",
      "forge issue create --title 'Sort six jobs' --body-file body.md",
    );

  const files = args.all("attach").map(attachment);
  await checkLabels(forgejo, labels, repo);
  const plan = new Plan(forgejo, repo);
  const blockers = await forgejo.issues(
    args.list("blocked-by"),
    "--blocked-by",
  );
  if (
    blockers.length > 0 &&
    labels.some((name) => name.toLowerCase() === PARENT)
  )
    throw new Usage(
      `what an issue with the label ${PARENT} waits for (${blockers.map(([on]) => plan.name(on)).join(", ")}) is its sub-issue: create it without --blocked-by, then give each of those its number with --parent`,
      command("forge", ...args.without(["blocked-by"])),
    );
  const issue: Issue = {
    repo,
    number: 0,
    title,
    state: "open",
    body: given.body ?? "",
    url: "",
    labels: [],
  };
  if (args.list("parent").length > 1)
    throw new Usage(
      "an issue has one parent",
      "forge issue create --title '...' --parent 61",
    );
  for (const number of args.list("parent")) {
    const parent = await forgejo.issue(number, "--parent");
    issue.body = partOf(issue.body, plan.name(parent));
    await plan.setParent(issue, parent, "--parent", number);
  }
  for (const [on, number] of blockers)
    await plan.block(issue, on, true, "--add-blocked-by", number);
  for (const [waiter, number] of await forgejo.issues(
    args.list("blocking"),
    "--blocking",
  ))
    await plan.block(waiter, issue, true, "--add-blocking", number);
  for (const file of files) plan.attach(issue, file, given.folder);

  const own = args
    .without([
      ...Object.keys({ ...OURS, ...CREATE_LINKS }),
      "template",
      "body",
      "body-file",
      "label",
    ])
    .slice(2);
  const body = given.body === undefined && !issue.body ? undefined : issue.body;
  // An automated run takes an issue as soon as its label says so. So with more to come, the labels come last.
  const now = plan.steps.length > 0 ? [] : labels;
  if (plan.steps.length > 0) plan.label(issue, labels, true);
  const call = [
    "issue",
    "create",
    ...(now.length ? ["--label", listed(now)] : []),
    ...(body === undefined ? [] : ["--body-file", "-"]),
    ...own,
  ];
  if (args.on("dry-run")) {
    showCall(call, body);
    plan.show();
    return 0;
  }
  issue.url = (await forgejo.fgj(call, body)).trim();
  issue.number = Number(/\/(\d+)$/.exec(issue.url)?.[1]);
  console.log(issue.url);
  tell(`Created #${issue.number}`);
  await plan.run([issue], `#${issue.number} was created (${issue.url}), but `);
  return 0;
}

export const EDIT = {
  ...BODY,
  ...ISSUE,
  ...OURS,
  ...EDIT_LINKS,
  state: { ...text, short: "s" },
  "add-label": text,
  "remove-label": text,
  "add-assignee": text,
  "remove-assignee": text,
} as const;
const EDIT_EXAMPLE =
  "forge issue edit 65 --add-blocked-by 64 --attach shot.png";

export async function edit(args: Args): Promise<number> {
  const numbers = args.positionals.slice(2).map(({ value }) => value);
  if (numbers.length === 0)
    throw new Usage("name the issue to edit", EDIT_EXAMPLE);
  const ours = [
    ...Object.keys({ ...OURS, ...EDIT_LINKS }),
    "add-label",
    "remove-label",
  ];
  const places = ["repo", "hostname", "config", "api-protocol"];
  const fgjEdits = args.names.some(
    (name) => ![...ours, ...places].includes(name),
  );
  if (
    !fgjEdits &&
    !args.names.some((name) => ours.includes(name) && name !== "dry-run")
  )
    throw new Usage("say what to change", EDIT_EXAMPLE);
  if (
    args.list("parent").length > 1 ||
    (args.list("parent").length > 0 && args.on("remove-parent"))
  )
    throw new Usage(
      "an issue has one parent: give one --parent, which also replaces the old one, or --remove-parent",
      "forge issue edit 65 --parent 61",
    );
  if (args.all("attach").length > 0 && numbers.length > 1)
    throw new Usage("--attach takes one issue", EDIT_EXAMPLE);

  const forgejo = new Forgejo(args, numbers[0]);
  const repo = await forgejo.repo();
  const { body, folder } = bodyOf(args);
  const files = args.all("attach").map(attachment);
  const [add, remove] = [args.list("add-label"), args.list("remove-label")];
  await checkLabels(forgejo, [...add, ...remove], repo);
  const issues = (await forgejo.issues(numbers)).map(([issue]) => issue);
  // The links are planned on the new text, which fgj sets first.
  if (body !== undefined) for (const issue of issues) issue.body = body;
  const others = (flag: string) => forgejo.issues(args.list(flag), `--${flag}`);
  const [parents, children] = [
    await others("parent"),
    await others("add-sub-issue"),
  ];
  const plan = new Plan(forgejo, repo, [
    ...parents.map(([parent]): [Issue, Issue[]] => [parent, issues]),
    ...(children.length > 0
      ? issues.map((issue): [Issue, Issue[]] => [
          issue,
          children.map(([child]) => child),
        ])
      : []),
  ]);
  for (const issue of issues) {
    if (args.on("remove-parent"))
      await plan.removeParent(issue, null, ["--remove-parent"]);
    for (const [child, number] of await others("remove-sub-issue"))
      await plan.removeParent(child, issue, ["--remove-sub-issue", number]);
    for (const [on, number] of await others("remove-blocked-by"))
      await plan.block(issue, on, false, "--remove-blocked-by", number);
    for (const [waiter, number] of await others("remove-blocking"))
      await plan.block(waiter, issue, false, "--remove-blocking", number);
    for (const [parent, number] of parents)
      await plan.setParent(issue, parent, "--parent", number);
    for (const [child, number] of children)
      await plan.setParent(child, issue, "--add-sub-issue", number);
    for (const [on, number] of await others("add-blocked-by"))
      await plan.block(issue, on, true, "--add-blocked-by", number);
    for (const [waiter, number] of await others("add-blocking"))
      await plan.block(waiter, issue, true, "--add-blocking", number);
    for (const file of files) plan.attach(issue, file, folder);
    // Last, as in `create`.
    plan.label(issue, remove, false);
    plan.label(issue, add, true);
  }

  // One call for each issue: after the URL of an issue in another repository, fgj looks for the next number there too.
  const own = [
    ...(body === undefined ? [] : ["--body-file", "-"]),
    ...args.flagsWithout([...ours, ...places, "body", "body-file"]),
  ];
  const calls = fgjEdits
    ? issues.map((issue) => [
        "issue",
        "edit",
        String(issue.number),
        "-R",
        issue.repo,
        ...own,
      ])
    : [];
  if (args.on("dry-run")) {
    for (const call of calls) showCall(call, body);
    plan.show();
    return 0;
  }
  for (const call of calls) await forgejo.fgj(call, body);
  await plan.run(issues);
  for (const issue of issues) {
    tell(`Edited ${plan.name(issue)}`);
    console.log(issue.url);
  }
  return 0;
}

export const COMMENT = {
  ...BODY,
  ...OURS,
  "edit-last": yes,
  "create-if-none": yes,
  "delete-last": yes,
  yes,
} as const;

export async function comment(args: Args): Promise<number> {
  const files = args.all("attach").map(attachment);
  const dry = args.on("dry-run");
  if (!dry && files.length === 0)
    return become("fgj", args.without(Object.keys(OURS)));
  const example =
    "forge issue comment 65 --body 'It jams here.' --attach shot.png";
  const number = args.positionals[2]?.value;
  if (!number) throw new Usage("name the issue to comment on", example);
  if (args.on("web") || args.on("delete-last"))
    throw new Usage(
      "--attach and --dry-run are for a comment that you write or edit",
      example,
    );
  const { body, folder } = bodyOf(args);
  if (!body && (files.length === 0 || args.on("edit-last")))
    throw new Usage("give the text of the comment", example);

  const forgejo = new Forgejo(args, number);
  const issue = await forgejo.issue(number);
  const own = args
    .without([...Object.keys(OURS), "body", "body-file"])
    .slice(2);
  const call = ["issue", "comment", "--body-file", "-", ...own];
  // Forgejo takes files for a comment that exists, and no comment without a text.
  const first = body || files.map(({ alt }) => alt).join("\n");
  const name = `#${issue.number}`;
  if (dry) {
    showCall(call, first);
    for (const { path } of files)
      console.log(
        `${basename(path)} would be attached to the comment on ${name}`,
      );
    return 0;
  }
  const url = (await forgejo.fgj(call, first)).trim();
  console.log(url);
  const at = `repos/${issue.repo}/issues/comments/${/(\d+)$/.exec(url)?.[1]}`;
  let text = body ?? "";
  let sending: Attachment | undefined;
  try {
    for (const file of files) {
      sending = file;
      text = place(text, file, await upload(forgejo, at, file), folder);
    }
    sending = undefined;
    await forgejo.api(at, "PATCH", { body: text });
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    // Standard input is read already, so the command has its text.
    const kept =
      body && args.last("body-file") !== "-"
        ? args.without(["edit-last", "attach"])
        : [
            ...args.without(["edit-last", "attach", "body", "body-file"]),
            "--body",
            first,
          ];
    const zip = sending ? zipped(error, sending) : null;
    const typed = [
      ...kept,
      ...files.flatMap((file) => [
        "--attach",
        zip && file === sending ? zip.attach : file.typed,
      ]),
    ];
    throw new Stop(
      `the comment on ${name} is there (${url}), but not yet its files: ${refusal(error, zip)}`,
      `${zip?.before ?? ""}${command("forge", ...typed, "--edit-last")}`,
    );
  }
  tell(`Commented on ${name}`);
  return 0;
}
