/** What `forge --help` says, and what the help of each command says before fgj's own. */
export const HELP = `Usage: forge <command> [options]

gh's commands for a repository on Forgejo. Each command is fgj's, which adds the login, and forge adds what fgj lacks:

  issue create    --attach, --parent, --blocked-by, --blocking, --template, --dry-run
  issue edit      --attach, --parent, --add-sub-issue, --add-blocked-by, --add-blocking, each link's --remove-..., --dry-run
  issue comment   --attach, --dry-run
  issue view      parent, sub-issues and blockers, also in --json
  run view        takes both numbers of a run, and --log-failed has the logs
  label list      also the labels of the organization
  api             fills in {owner} and {repo}
  auth status     the account and the scopes of its token

Everything else is fgj's (fgj --help). When origin, -R or an issue's URL is on github.com, forge runs gh instead.

Exits 2 when the command is wrong and nothing was changed, and 1 when something failed. It never asks a question.

Examples:
  forge issue create --title "Sort six jobs" --body-file body.md --label p1 --parent 61 --blocked-by 64
  forge run view 437 --log-failed
  forge issue create --help
`;

const LINKS =
  "Numbers are separated by commas. An issue can also be owner/repo#12 or a URL.";
const ATTACH = `  --attach '<file>#<alt>'   Upload a file, repeatable. It goes at the end of the text, or where the text already refers to it,
                            such as ![alt](./shot.png). Without #<alt>, the file's name is used.`;
const DRY =
  "  --dry-run                 Check everything and print what would change, without changing it.";

export const HELPS: Record<string, string> = {
  "issue create": `Creates an issue with its files and links. All is checked before anything is created, and the labels come last.

${ATTACH}
  --parent <n>              Make it a sub-issue of this issue, which gets the label umbrella.
  --blocked-by <n,n>        It waits for these issues.
  --blocking <n,n>          These issues wait for it.
  -T, --template <name>     Without a body: print the form to fill in, and create nothing. With one: check that each required
                            section has a text. The form's labels apply when no --label is given.
${DRY}

${LINKS} Prints the issue's URL.

Examples:
  forge issue create --title "Sort six jobs" --body "The sorter jams." --label p1 --parent 61 --blocked-by 64
  forge issue create --title "The sorter jams" --body-file body.md --attach './shot.png#The jammed sorter'
  forge issue create --template "Bug report" > body.md
`,
  "issue edit": `Changes an issue, its files and its links. A link that is there already, or one to remove that isn't, is no error.

${ATTACH}
  --parent <n>              Make it a sub-issue of this issue, in place of the parent it has.
  --remove-parent           Make it no sub-issue.
  --add-sub-issue <n,n>     Make these its sub-issues. --remove-sub-issue undoes it.
  --add-blocked-by <n,n>    It waits for these issues. --remove-blocked-by undoes it.
  --add-blocking <n,n>      These issues wait for it. --remove-blocking undoes it.
${DRY}

${LINKS} Prints the issue's URL.

Examples:
  forge issue edit 65 --parent 61 --add-blocked-by 64
  forge issue edit 65 --remove-blocked-by 64 --add-label ready-for-agent
  forge issue edit 65 --attach './shot.png#The jammed sorter' --dry-run
`,
  "issue comment": `Adds a comment, with files.

${ATTACH}
${DRY}

Examples:
  forge issue comment 65 --body "It jams here:" --attach './shot.png#The jammed sorter'
  forge issue comment 65 --body-file comment.md --dry-run
`,
  "issue view": `Shows an issue, with its parent, sub-issues and blockers.

  --json <fields>           Also takes parent, subIssues, blockedBy and blocking. Each issue there has number, title, state and url,
                            and repository when it is in another one.

Examples:
  forge issue view 65
  forge issue view 65 --json title,body,parent,blockedBy
  forge issue view 65 --json blockedBy --jq '.blockedBy[] | select(.state == "OPEN") | .number'
`,
  "run view": `Shows a run, by the number in its page's URL or by the ID that forge run list prints.

  --log-failed              Print the logs of the failed jobs. The command ci-events gets them from Loki, and its skill says how
                            to set that up.
  --log                     Forgejo's API has no logs of other jobs, so this only names the page that has them.

Examples:
  forge run view 437
  forge run view 4089 --log-failed
`,
  "label list": `Lists the labels that an issue can have: the repository's, and those of its organization.

  -L, --limit <n>           At most this many (default 30, 0 for all).
  -S, --search <text>       Only those with this text in the name or the description.
  --json <fields>           color, description, id, name. --jq filters it.

Examples:
  forge label list -L 0 --json name --jq '.[].name'
  forge label list --search ready
`,
  api: `Calls Forgejo's API. {owner} and {repo} in the path stand for the repository of the checkout.

To limit a list, give the page too: limit=3 works only with page=1. The server describes each path at /swagger.v1.json.

Examples:
  forge api 'repos/{owner}/{repo}/actions/runs?limit=3&page=1' --jq '.workflow_runs[].title'
  forge api 'repos/{owner}/{repo}/milestones'
`,
  "auth status": `Names the account of each server, and the scopes of its token. A 403 means that a scope is missing.

Examples:
  forge auth status
  forge auth status --hostname codeberg.org
`,
};
