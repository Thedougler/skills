---
name: pick-next-issue
description: Reasons out, from the project's goal, which one open GitHub issue or pull request to work on next, and starts it when asked to. Use when the user asks what to work on next, or asks to take or do the next or most important issue or pull request without naming one. When the user names a number, work on that one instead.
---

# Pick the next issue

The result is **one** pick that can start now, and the argument for doing it before the others. Judge the way a good product owner would: start from the project's goal, then compare what each issue would change and what it costs to wait.

If you have access to the scout subagent, you must delegate this task to the scout subagent and complete the issue it chooses.

## 1. Find the goal and list the open work

**The goal** is what the project is trying to make true next. Take it from what the user said in this conversation, the README and any product or roadmap document, the umbrella issues and milestones, and the newest decision records. The last 20 merged pull requests show where the work is really going. When these disagree, follow the maintainer's latest word. Write down two short sentences before you compare any issues: the goal, and what people can't do yet that it needs. Describe the gap, not a fix for it: a sentence that hints at one issue makes that issue score higher. When you had to infer the goal, say so in the answer.

Then read what the repository's agent instructions, `CONTRIBUTING` and issue-tracker docs say about its labels, how to claim work, and which pull requests automation handles. `gh label list` describes labels the docs leave out. List everything:

```sh
gh issue list --limit 200 --json number,title,labels,assignees,milestone,parent,blockedBy,blocking,subIssuesSummary --jq '
  def open: [.nodes[] | select(.state == "OPEN") | .url];
  "issues: \(length)", (.[] | "#\(.number) \(.title) | labels=\([.labels[].name]) assignees=\([.assignees[].login]) milestone=\(.milestone.title) parent=\(.parent.number) blockedBy=\(.blockedBy | open) blocks=\(.blocking | open) subIssues=\(.subIssuesSummary.total)")'
gh pr list --limit 100 --json number,title,isDraft,author,headRefName,labels,assignees,reviewDecision,mergeStateStatus,closingIssuesReferences,updatedAt --jq '
  "pull requests: \(length)", (.[] | "#\(.number) \(.title) | \(.updatedAt[:10]) draft=\(.isDraft) author=\(.author.login) branch=\(.headRefName) labels=\([.labels[].name]) assignees=\([.assignees[].login]) review=\(.reviewDecision) merge=\(.mergeStateStatus) closes=\([.closingIssuesReferences[].number])")'
gh pr list --limit 100 --search "status:failure" --json number --jq '"failing checks: \([.[].number])"'
gh pr list --state merged --limit 20 --json number,title,mergedAt --jq '.[] | "merged: #\(.number) \(.title) | \(.mergedAt[:10])"'
gh run list --branch "$(gh repo view --json defaultBranchRef --jq .defaultBranchRef.name)" --status completed --limit 50 --json workflowName,conclusion,createdAt,url --jq '
  group_by(.workflowName)[] | max_by(.createdAt) | "default branch: \(.workflowName) \(.conclusion) \(.url)"'
```

- A count equal to its limit means the list is cut off: raise the limit, or narrow it with `--label` or `--search`.
- `parent`, `blockedBy` and `blocking` need a recent `gh`. The last two also hold closed issues, which the filter removes.
- `statusCheckRollup` stays out of the list, because GitHub times out on it in a large repository.
- `merge=DIRTY` is a merge conflict.

## 2. Drop what can't start now

Drop an **issue** when any of these is true:

- It has an open blocker.
- It is claimed: it has an assignee, an in-progress label or an open pull request that closes it. That pull request is then the candidate.
- It waits for a person's answer, access or decision.
- It only groups sub-issues, or it is a bot's dashboard.
- The repository is public and a maintainer still has to accept it.

Drop a **pull request** when any of these is true:

- It only waits for a reviewer or running checks.
- It waits for a person's decision. The body of a draft often says so.
- Someone else or automation is working on it. A bot can use a person's login, so read the branch name too. Activity within the repository's claim expiry, or a week when it states none, counts as being worked on.

## 3. Reason out the pick

Judge an issue by what it would change. A priority label or a milestone only points to a reason, often one that another agent had: find that reason in the text and weigh it instead of the label. An explicit wish of the maintainer weighs a lot. How old an issue is, whether it's a bug or an enhancement, and how many issues it blocks say nothing about that.

### Screen every issue

Read the full text of every issue that has no open blocker, including those that wait for a person, because the best one may have a dull title and no label. A judge model does this in seconds, on the text alone, without labels or dates. In omp, run this in `eval` (Python). `judge_batch` uses the model role `judge`, such as TypeSafe's Jev:

```python
import json
goal = "<your two sentences from step 1>"
issues = json.loads(sh("gh issue list --limit 200 --json number,title,body,comments,blockedBy"))
states = {
    i["number"]: {"goal": goal, "title": i["title"], "body": i["body"], "comments": [c["body"] for c in i["comments"]]}
    for i in issues
    if not any(b["state"] == "OPEN" for b in i["blockedBy"]["nodes"])
}
questions = {
    "goal": {"type": "score", "instructions": "How much does finishing this issue move the project toward `goal`?", "criteria": [
        "Unrelated to the goal", "Helps the goal only indirectly, such as tooling, research or cleanup",
        "Delivers or improves a part of the goal", "The goal can't be met or tested without it"]},
    "hurts": {"type": "bool", "instructions": "Does the issue describe something that is broken, failing or costing people time today?", "criteria": {
        "true": "It reports present harm", "false": "It asks for something new, or for research or cleanup"}},
    "settles": {"type": "bool", "instructions": "Would the result of this issue decide an open question that could change other planned work?"},
    "person": {"type": "bool", "instructions": "Can the issue only be finished with a particular person's decision, taste, access or hands?"},
    "waits": {"type": "bool", "instructions": "Does the text say that this issue must wait for other work that isn't finished?"},
}
batch = judge_batch(states, questions, intent="Screening the backlog")
async for _ in batch.drain_iter(60):
    pass
titles = {str(i["number"]): i["title"] for i in issues}
for n, a in sorted(batch.results().items(), key=lambda r: -r[1]["goal"]["score"]):
    print(f"#{n} goal={a['goal']['score']:.1f}", *(f"{q}={a[q]['bool']:.2f}" for q in list(questions)[1:]), titles[str(n)])
print("not judged, read these yourself:", batch.failed())
```

When you were given the issues as files, build `states` from those. Without a judge model, read the texts yourself.

The judge reports what a text says. It doesn't reason, and it can't see the code or the dependencies. Use its numbers to choose what you read next, and make the pick yourself.

**Shortlist** about five that can start: the highest on `goal`, `hurts` and `settles`, those that lead to an issue the goal needs, and the pull requests left from step 2. When `waits` or `person` is 0.7 or more, find the sentence behind it. If that sentence points to a real blocker that the lists missed, the issue can't start.

### Compare the shortlist

Read each one whole, with its parent, the issues it unblocks and the code it changes. Before you choose, write out a table with a row for each candidate and a column for each of these:

- **Outcome:** what someone can do once it's merged that they can't do today, and how much of the gap to the goal that closes.
- **Cost of delay:** the harm that grows and the work that can't happen until it's done.
- **Unlocks:** follow what it blocks to the end. One issue on the way to the goal counts for more than three that lead nowhere yet.
- **Learning:** what the result would teach, and which planned work that could change. Test a risky assumption before building on it.
- **Effort and risk:** judged from the code, not from the length of the text.
- **Timing:** whether it collides with an open pull request, or another open issue would make you redo it.

These usually come first, for a reason you can check:

- **A failing check on the default branch that merging needs** stops everyone. A failure without an issue is itself the pick.
- **An open pull request that needs work** (failing checks, requested changes, a merge conflict, an unfinished draft) has most of its cost behind it, so finishing it is cheap. That doesn't hold when its direction was dropped or little of it is done.

Choose the one that brings the goal closest for its effort. Then make the strongest case you can for the runner-up, and switch if that case is better.

You are done when your reason names an outcome and would still hold with every label removed. "It's labeled `p0`, the others `p1` to `p3`", "it blocks two issues" and "it's the oldest" describe a sort, so go back to the comparison.

## 4. Check the winner

Read its whole body and comments and, for a pull request, its reviews and failing checks. When either of these fails, note why and check the next candidate:

- **Still real:** neither the default branch nor a merged pull request has already done or replaced it.
- **Finishable:** the text says how to tell it's done, and doesn't mention a blocker that the lists missed.

## 5. Answer

Give the pick's number, title and link, the goal it serves, why it comes before the others right now, and what done looks like. Add at most two runners-up, each with the best case for it and why it lost, and what step 4 rejected. Add a line for a decision that only the user can make, and one for a step that the goal needs and no issue covers, and put it first when it matters more than the pick. Leave closing a finished or replaced one to the user.

If the user asked for the work, claim the pick the way the repository says and do it under the repository's rules. If they only asked what's next, stop here.

When nothing can start, say so and give the one action that frees the most work, such as the question to answer and who has to answer it.
