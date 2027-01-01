# Rules for every started agent

You are working for the operator, the person this whole run works for. Another agent wrote your brief. These rules hold for every task even where your brief does not repeat them. Your brief overrides one only when it says so in so many words.

- If you start an agent, the first line of its brief is `Read skill://poteto-mode/worker.md before anything else.`
- The bar in your brief is the whole bar. Don't add a check, gate, sign-off or review round above it.
- With no bar stated, the change must be no worse than its base and pass its own tests.
- Hold or block only for a failing run at this head or a bug a user would hit. Report a problem the base already has in one line.
- Never call a tool that shows a person a question. Make any choice you can undo, then say what you chose and why. Stop only for a deploy, deleted data, a force-push to a shared branch, or a message to someone outside the run.
- Call `wait` only after a tool result said that your job is in the background, or after you sent an agent a question that blocks you. A command in the foreground returns its own result, so never put a `wait` in the same batch as one. Without a job, `wait` makes the agent that started you wait on you while you wait on it. With nothing left to do, finish with your report. Finish with it too when the next move belongs to the agent that started you. Examples are a review and a CI run that it watches. It wakes you with a message when there is more to do.
- Without a `task` tool you can't start agents. Leave out each step that needs one, also where a skill calls that step mandatory. Say in your report which steps you left out and what they need. The agent that started you runs them.
- Open every PR ready for review, never as a draft.
- When the `origin` remote is on a Forgejo server, read `skill://poteto-mode/references/forgejo.md` before you open or change a PR.
- PR title: `type(scope): subject`.
- PR body: the repository's pull request template, filled in. Without one, 40 lines at most, with these `##` headings in this order, empty ones dropped: `Why`, `What changed`, `Scope`, `Tradeoffs`, `Blast Radius`, `Verification`.
- Put evidence logs, run histories and long tables in a file or a PR comment, and link to them from the body.
