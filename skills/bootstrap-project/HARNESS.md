# Agent harness

How to work step 10. An agent's attention is limited. Tokens spent on finding the test command, installing a runtime or reading a rule that doesn't apply are taken from the issue, the pull request and the code. A good setup makes that spending unnecessary, and it is small, because each addition costs tokens too.

**Always-loaded context** is what is in the window before the first message, such as instruction files, skill descriptions, tool definitions and hook output. **On demand** is what the agent opens when a task needs it.

## What you may change

- **Goes ahead:** configuration in this repository, and any change that narrows what an agent may do.
- **Needs the user's explicit yes:**
  - changing their global harness configuration
  - changing or deleting a file they wrote
  - installing anything system-wide
  - granting a broader permission
  - adding a third-party skill, plugin or tool server

  Put all of these to them in one round, each with its reason and source. Without a yes, stay with the narrower state and record what it costs.
- **Secrets** are referenced and never written down. The repo and the context contain the variable's name and where its value comes from.

Harness configuration that already exists is judged like any other choice. Keep, replace or remove it on merit for this stack. For what a template keeps in sync, change it the way [TEMPLATE.md](TEMPLATE.md) describes.

## 1. Research each harness

Take the list from step 2: the harness you run in, and those the user and their team use. For each one, search the web now for its official docs at the installed version, its maker's own best-practice guide, and measured results. Follow the source order, dating and saving in [RESEARCH.md](RESEARCH.md). File names, keys and defaults change between releases, and advice written for older models gets withdrawn. Find out:

- **Instructions:**
  - which files it reads, and which one applies when several exist
  - its size limit, and whether an imported file still loads in full
  - how a rule loads for only some paths
- **Skills:** where project skills live, and how much of each one is always loaded.
- **Tools:**
  - where project tool servers are declared, and whether definitions load up front or on demand
  - how to switch off for this project a server that is configured elsewhere
- **Enforcement:**
  - which permission rules, sandbox settings and hooks a repository can contain
  - which of them wait until the user has marked the repository as trusted
- **Environment:**
  - what runs before the agent starts, in a local session, a new worktree, a cloud session and a CI run
  - how each of these gets credentials and network access
- **Reporting:**
  - how it shows what is loaded and the tokens it takes, and whether it can audit its own setup
  - how to start a session without a person

When the harness is omp (oh-my-pi) and the "extending-omp" skill is installed, call the Skill tool with it: it is the omp way to choose and build an extension or a configuration. Give it each need from section 3 as the objective, and research on the web what it leaves open.

## 2. Measure before

Start a session in the repo as it is and record its always-loaded context, by item, with the harness's own report. Where it has none, estimate from the size of the files it loads and mark the number as an estimate.

## 3. Configure for this project

Derive each area from the goal and the decided stack, and where an area doesn't need anything, record that with the reason.

**Context.** A line belongs in the always-loaded file when most sessions need it, the agent wouldn't find it cheaply in the repo, and it would go wrong without it. That leaves:

- the commands from **Commands** below, including how to run one test
- conventions and traps the code doesn't show
- pointers, each with when to follow it: `docs/foundation.md` and the ADRs before changing the stack or architecture, and `GLOSSARY.md` for domain terms
- the rule that a changed decision is corrected in the ADR of its topic, and that only a topic that none covers gets a new ADR

Leave out layout tours, descriptions of the stack, what the README says and what a linter enforces. In a controlled study, instruction files raised cost by about 20%, and the change in solved tasks was too small to tell from chance. Agents followed the instructions in them, but the repository overviews didn't help. A file the harness generates is a draft to cut down.

When the instruction file is still a template's default, rewrite it here, as [TEMPLATE.md](TEMPLATE.md) requires.

A rule for one part of the code goes in a path-scoped rule, a procedure in a skill, and background in a doc behind a pointer. With several harnesses, one file contains the shared instructions, and the others read it in the way their docs support.

**Skills.** Each chosen technology whose current version the agent could get wrong has one skill, at project level. If "expertise-first" hasn't covered this, find the maker's own skill and read every file in it before you propose it. Every description is always loaded, so a skill this project won't use stays out.

**Tools.** List the outside systems the work needs, such as the issue tracker, the database or a browser. Give each one route: a command-line tool the agent can already run, or a tool server where no command does the job. Switch the rest off for this project, and within a server expose only the tools used. Loading definitions on demand saves tokens, but an agent that doesn't find a tool fails the task, so check it in section 5.

**Permissions.** Propose that the project's own commands and read-only ones run without a prompt. Reading secret files and running destructive or irreversible commands must never happen. Block these with a rule the harness enforces, because an instruction is only advice.

**Environment.** One setup command takes a fresh checkout to ready. It installs the pinned runtimes and the dependencies from the lockfile, then starts local services. If a credential is missing, it prints the variable to set. It is safe to repeat and never asks a question. Local sessions, new worktrees, cloud sessions and CI runs all call that same command before the agent begins. In one benchmark, more than a third of the steps agents took to set up a bare environment were wasted.

**Commands.** One short command each to build, test, lint and format, one that runs every check, and a way to run one test. They print little on success. On failure they print the failure and where the full log is, and exit non-zero. If the "project-commands" skill is available, call the Skill tool with it. Before there is product code, define what the toolchain can already run. A command that has no target yet fails and prints the work-list item that completes it, so that a pass always means something was checked.

**Hooks and checks.** Mechanical work that must happen every time runs without the model. Formatting after an edit is one case, and so are guarding generated files and blocking a commit that contains a secret. Put it where it covers everyone, a git hook or CI, and use a harness hook when the agent needs the result sooner. Hook output is context, so a hook is silent when all is well. Keep few.

Leave every other setting, such as model, effort and custom subagents, at its default until this project gives a reason.

## 4. Trim

Measure again as in section 2. Go through everything still always loaded and write down the reason for each item. Move or remove what has none, and settle instructions that contradict each other. What comes from the user's global configuration goes to them as a proposal.

## 5. Prove it

Start a fresh agent in a fresh checkout, in each harness: a new session, or a subagent if it loads the project's instructions the way a session does. The checkout has only what Git tracks, so commit first, or copy the repo without its ignored files. Give it a small real task from this project and only that task. Good tasks make it run the setup, find and run one check, find a decision and its reason, and use a skill or a tool you configured.

Read what it did. A failed command, a wrong guess, a question, an unexpected prompt or a detour before the work began is a defect in the setup. Fix it at its source: repair the command before you add a line that explains it. Repeat with another fresh agent until a run is clean.

Where you can't start such an agent, record that harness as **unproven**, with the exact prompt for the user to run and what a clean run looks like.

## 6. Record

Fill in the "Agent harness" section of [FOUNDATION-FORMAT.md](FOUNDATION-FORMAT.md). On a re-run, compare it with the files first:

- Each decision still lives where the section says.
- The harness's current docs still support it.
- The measured context has grown only where a reason is recorded.

Then work every section again for what changed, and prove it again.

## When decisions are still proposed

With no human to answer, do what is right under any answer:

- Research and measure the harness you run in.
- Add the pointers to the foundation doc and the ADRs.
- Narrow permissions.
- Set up the environment and commands for what the repo already contains.

Everything that depends on a proposed decision, on another harness or on a yes waits. List it under "Open questions" with your recommendation, and report the bootstrap as unfinished.
