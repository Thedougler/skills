---
name: pick-next-issue
description: Picks the one open GitHub issue or pull request to work on next in a repository, and starts it when asked to. Use when the user asks what to work on next, or asks to take or do the next or most important issue or pull request without naming one. When the user names a number, work on that one instead.
---

# Pick the next issue

The result is **one** pick that can start now and the reason that decided it. The user asked you to choose, so don't hand back a list.

## 1. Read the rules and list the open work

Read what the repository's agent instructions, `CONTRIBUTING` and issue-tracker docs say about its labels, how to claim work, and which pull requests automation handles. `gh label list` describes labels the docs leave out. Then list everything:

```sh
gh issue list --limit 200 --json number,title,labels,assignees,milestone,blockedBy,blocking,subIssuesSummary,createdAt --jq '
  def open: [.nodes[] | select(.state == "OPEN") | .url];
  "issues: \(length)", (.[] | "#\(.number) \(.title) | \(.createdAt[:10]) labels=\([.labels[].name]) assignees=\([.assignees[].login]) milestone=\(.milestone.title) blockedBy=\(.blockedBy | open) blocks=\(.blocking | open | length) subIssues=\(.subIssuesSummary.total)")'
gh pr list --limit 100 --json number,title,isDraft,author,headRefName,labels,assignees,reviewDecision,mergeStateStatus,closingIssuesReferences,updatedAt --jq '
  "pull requests: \(length)", (.[] | "#\(.number) \(.title) | \(.updatedAt[:10]) draft=\(.isDraft) author=\(.author.login) branch=\(.headRefName) labels=\([.labels[].name]) assignees=\([.assignees[].login]) review=\(.reviewDecision) merge=\(.mergeStateStatus) closes=\([.closingIssuesReferences[].number])")'
gh pr list --limit 100 --search "status:failure" --json number --jq '"failing checks: \([.[].number])"'
gh run list --branch "$(gh repo view --json defaultBranchRef --jq .defaultBranchRef.name)" --status completed --limit 50 --json workflowName,conclusion,createdAt,url --jq '
  group_by(.workflowName)[] | max_by(.createdAt) | "default branch: \(.workflowName) \(.conclusion) \(.url)"'
```

- A count equal to its limit means the list is cut off: raise the limit, or narrow it with `--label` or `--search`.
- `blockedBy` and `blocking` need a recent `gh`, and also hold closed issues, so the filter keeps only open ones.
- `statusCheckRollup` stays out of the list, because GitHub times out on it in a large repository.
- `merge=DIRTY` is a merge conflict.

## 2. Drop what can't start now

- **Issues:** has an open blocker; is claimed (an assignee, an in-progress label, or an open pull request that closes it, which is then the candidate); waits for a person's answer, access or decision; only groups sub-issues; is a bot's dashboard; or, on a public repository, no maintainer has accepted it.
- **Pull requests:** only waits for a reviewer or running checks; waits for a person's decision, which the body of a draft often states; or someone else or automation is working on it. A bot can use a person's login, so read the branch name too. Activity within the repository's claim expiry, or a week when it states none, counts as being worked on.

## 3. Rank the rest

The first rule that separates two candidates decides. A goal the user stated in this conversation comes right after rule 1.

1. It stops everyone: the default branch fails a check that merging needs, or a label says so. A failure without an issue is itself the pick.
2. An open pull request that needs work to merge (failing checks, requested changes, a merge conflict or an unfinished draft), nearest to merging first. Finishing beats starting.
3. The repository's own priority: a priority label, then the order of its project or milestones.
4. It blocks the most open issues.
5. A bug before an enhancement.
6. The oldest.

## 4. Check the winner

Read its whole body and comments and, for a pull request, its reviews and failing checks. When either of these fails, note why and check the next candidate:

- **Still real:** neither the default branch nor a merged pull request has already done or replaced it.
- **Finishable:** the text says how to tell it's done, and names no blocker that the lists missed.

## 5. Answer

Give the pick's number, title and link, the one-sentence reason it won, and what done looks like. Add at most two runners-up, each with why it came second, and what step 4 rejected. Leave closing a finished or replaced one to the user.

If the user asked for the work, claim the pick the way the repository says and implement it under the repository's rules. If they only asked what's next, stop here.

When nothing can start, say so and name the one action that frees the most work, such as the question to answer and who has to answer it.
