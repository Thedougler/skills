/** Which repository to follow, on which server, and the login to it. */
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Forgejo } from "./forgejo.ts";
import { Api, github, Unavailable, type World } from "./github.ts";
import { type Options, UsageError } from "./options.ts";

/** Null for a server that nothing names, which is GitHub. */
interface Place {
  host: string | null;
  repo: string;
}

/** The command does not exist on this machine. */
export const isAbsent = (error: unknown) =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

/** Where Forgejo's address and token are kept for every client of this user. */
const SETTINGS = ".config/homelab/forgejo.env";
type Settings = Partial<
  Record<"FORGEJO_URL" | "FORGEJO_TOKEN" | "LOKI_URL", string>
>;

async function readSettings({ env }: World): Promise<Settings> {
  const text = await readFile(
    join(env.HOME ?? homedir(), SETTINGS),
    "utf8",
  ).catch(() => "");
  const kept = Object.fromEntries(
    [...text.matchAll(/^(?:export )?(\w+)=(["']?)(.*)\2$/gm)].map(
      ([, key, , value]) => [key, value],
    ),
  );
  const of = (key: keyof Settings) => env[key] || kept[key];
  return {
    FORGEJO_URL: of("FORGEJO_URL"),
    FORGEJO_TOKEN: of("FORGEJO_TOKEN"),
    LOKI_URL: of("LOKI_URL"),
  };
}

/** `[HOST/]OWNER/REPO`, as `gh` takes it. */
function place(text: string): Place {
  const parts = text.split("/");
  return {
    host: parts.length > 2 ? (parts.at(-3) as string) : null,
    repo: parts.slice(-2).join("/"),
  };
}

/** A remote's server and repository: `https://host/o/r.git`, `ssh://git@host:22/o/r` or `git@host:o/r`. */
function remotePlace(url: string): Place | null {
  const [, web, short, repo = ""] =
    /^(?:\w+:\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/|(?:[^@/]*@)?([^/:]+):\/?)(?:.*\/)?([^/:]+\/[^/]+?)(?:\.git)?\/?$/.exec(
      url,
    ) ?? [];
  return repo ? { host: web ?? short ?? null, repo } : null;
}

const isGitHub = (host: string) =>
  /(?:^|\.)(?:github\.com|ghe\.com)$/.test(host);

/** Forgejo's address names its server. Where only a token is given, it is the server that is not GitHub. */
function onForgejo(
  host: string | null,
  { FORGEJO_URL, FORGEJO_TOKEN }: Settings,
): host is string {
  if (host === null) return false;
  if (FORGEJO_URL) return new URL(FORGEJO_URL).hostname === host;
  return !!FORGEJO_TOKEN && host.includes(".") && !isGitHub(host);
}

/** The repository of the checkout: `origin` when it is on Forgejo, and otherwise the one that `gh` takes. */
async function checkout(
  world: World,
  settings: Settings,
): Promise<Place | null> {
  const remotes = await world
    .exec("git", [
      "config",
      "--get-regexp",
      String.raw`^remote\..*\.(url|gh-resolved)$`,
    ])
    .catch(() => "");
  const urls = new Map<string, string>();
  let chosen = "";
  for (const line of remotes.split("\n")) {
    const [, name = "", key, value = ""] =
      /^remote\.(.+)\.(url|gh-resolved) (.+)$/.exec(line) ?? [];
    if (key === "url") urls.set(name, value);
    // What `gh repo set-default` chose: this remote, or another repository by its name.
    if (key === "gh-resolved") chosen = value === "base" ? name : value;
  }
  const origin = remotePlace(urls.get("origin") ?? "");
  if (origin && onForgejo(origin.host, settings)) return origin;
  if (chosen && !urls.has(chosen)) return place(chosen);
  return remotePlace(
    urls.get(chosen) ?? urls.get("upstream") ?? urls.get("origin") ?? "",
  );
}

async function find(
  options: Options,
  world: World,
  settings: Settings,
): Promise<Place> {
  const { env } = world;
  if (!options.repo && env.GH_REPO) return place(env.GH_REPO);
  // GitHub's name for a job's repository, which Forgejo's runner uses too, with its own server.
  if (!options.repo && env.GITHUB_REPOSITORY)
    return {
      host: env.GITHUB_SERVER_URL
        ? new URL(env.GITHUB_SERVER_URL).hostname
        : null,
      repo: env.GITHUB_REPOSITORY,
    };
  const given = options.repo ? place(options.repo) : null;
  if (given?.host) return given;
  const here = await checkout(world, settings);
  if (given) return { ...given, host: here?.host ?? null };
  if (!here)
    throw new UsageError("no repository here: name it with -R owner/repo");
  return here;
}

async function gitHubToken(world: World): Promise<string> {
  const given = world.env.GH_TOKEN || world.env.GITHUB_TOKEN;
  if (given) return given;
  const token = await world
    .exec("gh", ["auth", "token"])
    .catch((error: unknown) => {
      const problem = isAbsent(error)
        ? "gh is not installed"
        : "gh is not logged in";
      throw new Unavailable(
        `${problem}, and GH_TOKEN is not set: run \`gh auth login\`, or set GH_TOKEN`,
      );
    });
  return token.trim();
}

/** The API of the repository to follow, on the server that holds it. */
export async function connect(options: Options, world: World): Promise<Api> {
  const settings = await readSettings(world);
  const { host, repo } = await find(options, world, settings);
  if (!onForgejo(host, settings))
    return new Api(repo, await gitHubToken(world), world, github(world.env));
  const { FORGEJO_URL, FORGEJO_TOKEN, LOKI_URL } = settings;
  const login = `set FORGEJO_TOKEN to a token of ${host}, or put it in ~/${SETTINGS}`;
  if (!FORGEJO_TOKEN)
    throw new Unavailable(`there is no login to Forgejo: ${login}`);
  const api = `${(FORGEJO_URL ?? `https://${host}`).replace(/\/$/, "")}/api/v1`;
  return new Forgejo(
    repo,
    FORGEJO_TOKEN,
    world,
    { name: "Forgejo", api, host, login },
    LOKI_URL,
  );
}
