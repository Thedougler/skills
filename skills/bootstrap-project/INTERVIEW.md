# Interview

How to find the **destination**: what the project is for, before anything about how it is built.

## Running a round

If the "grilling" skill is available, call the Skill tool with it and use its round format. Otherwise run the same discipline here:

- Map the open questions as a tree: each answer unlocks the questions that hang off it. The **frontier** is every question you can ask now without guessing at an answer you have not heard.
- Ask the whole frontier in one round, numbered. Give each question a short title, the context the user needs to answer it, and your recommended answer, worded so "yes" accepts it.
- Wait for the answers, recompute the frontier, ask the next round.
- Look up facts yourself. Ask only for decisions and for what only the user knows.

Keep questions in the user's language and about outcomes. "Who will use this, and on what?" beats "which framework?". Technology questions come later, in step 6, as recommendations backed by research.

## Destination checklist

Each item is a branch of the tree. Every branch gets visited.

**Goal.** What does it do, for whom, and why does it need to exist? What happens today without it?

**Success.** How will the user know it worked, in six months and in two years? What would make it a failure even if it is released?

**Users and context.** Who uses it, how many, where, on what devices or systems, with what skill level? Who else depends on it (other systems, other people, an audience)?

**Quality attributes.** Have the user rank the ones that matter, since they decide most trade-offs. The ISO/IEC 25010 product qualities are a complete list to walk: functional suitability, performance efficiency, compatibility, interaction capability (usability, accessibility), reliability, security, maintainability, flexibility (portability, scalability), safety. Push for a real ranking: "if you could only have two of these, which?"

**Constraints.** Platforms it must run on, systems it must integrate with, licences, budget, legal or privacy rules, deadlines, hardware. For each one ask: is this imposed by the goal or the world, or is it how things happen to be today? Only the first kind is a constraint.

**Non-goals.** What is it explicitly not? What would be tempting to add but is out of scope?

**Horizon.** How long must it live, and how large might it grow (users, data, contributors, features)? Who maintains it, with how much time?

**Agents.** Which coding-agent harnesses will work on this project? Tell the user which one you are running in, and ask which others they and their team use. For each, ask where it runs (their machine, the cloud, CI) and how much it may do unattended. This is the one tool question that belongs here: it is about how they work, and step 10 sets up exactly these.

**Distribution.** How does it reach its users: installed, hosted, published, embedded, sold? Through what channels, with whose rules?

## Digging past the stated solution

Users often arrive with an answer ("I want to build X with Y"). The answer is a hypothesis about the need. Ask why, then why again, until you reach something that is about people or outcomes rather than tools. Then check whether the stated answer is actually the best route to that need. If it is, good; if not, say so.

When the repo already exists, the code shows what someone built, which may differ from what the user wants. Play back the gap: "the code does A, and you have described wanting B. Which is the project?"

## Play-back

When every branch is visited, write the destination back to the user in the format of the foundation doc's first section (see [FOUNDATION-FORMAT.md](FOUNDATION-FORMAT.md)) and ask them to confirm or correct it. Nothing after step 2 starts until they confirm.
