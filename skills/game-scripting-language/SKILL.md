---
name: game-scripting-language
description: "Designs and implements in-game scripting languages across engines and host languages. Use when creating a gameplay DSL for quests, dialogue, abilities or player automation, embedding a mod scripting runtime, or extending an existing game language's grammar, semantics or host API. For writing individual scripts against an unchanged API, use the game's authoring guide."
---

# Game scripting language

Start with a behavior an author should be able to change without rebuilding the game. Follow it from the author's input to an observable game result. Keep the game responsible for enforcing its rules.

## Find the design constraint

Read a representative content asset, its loader, the game code that applies the behavior and the closest test. For a new project, use the user's gameplay examples. Establish who writes scripts, who runs them, what the author can see and change, and how they try an edit. Distinguish developer content, third-party mods and player input.

Write one ordinary example, one variation an author should be able to express by recombining the same operations, and one mistake. Predict what the player sees in each. Resolve consequential ambiguities with a concrete question such as “If the caster dies during the delay, does the spell still land?” Use the project's vocabulary and state any assumptions.

## Choose the smallest language that fits

Honor the requested language and existing runtime. When the choice is open, try the examples against the game's current tools first. Identify the first behavior they cannot express.

| What the author needs | Candidate | What to check |
|---|---|---|
| Tune values or combine fixed triggers and actions | Validated data or rules | Can a second example reuse the same operations without a new engine branch? |
| Compute a value or condition | Restricted expressions | Which names, types and pure queries are in scope? |
| Write in domain terms or manipulate blocks as part of play | A small domain-specific language (DSL) or graph | Does the notation make common edits and mistakes obvious to the author? |
| Compose general control flow, functions or modules | An existing embedded language with game bindings | Does the runtime support the target platforms, trust model, debugging and execution limits? |

For a new dependency, check current primary documentation against the project's constraints. Explain the choice using the examples and the cost of maintaining the parser, tooling or bindings. Keep content-specific names in game declarations so adding a new item or ability rarely changes the grammar.

## Define what a script means

Specify only the constructs in the examples. For a worked grammar, diagnostic and event trace, read [From a rule to a game event](references/rule.md).

- **Form.** Show valid input and the smallest invalid edit. For custom syntax, give token boundaries and grammar, including grouping, precedence and associativity where needed. For blocks, specify legal connections. For an embedded language, show the bindings and inherit its syntax.
- **Meaning.** Define how names resolve, what values and units are accepted, where state lives and when it expires. Spell out evaluation order, short-circuiting and failure behavior where they affect play. Where operators compete, show the intended grouping and result.
- **Game interface.** List the event inputs, read-only queries and effectful commands the examples require. Give their signatures, permissions and failure results. Say which world state each read sees and when the game applies each effect. Identify what gets checked at load time and what only the running game can know.
- **Execution.** Trace one invocation through completion or failure. For untrusted input, competing effects, waits, save/load, hot reload, multiplayer or replay, read the relevant sections of [Runtime decisions](references/runtime.md). Turn each applicable decision into an observable test.

For design-only work, finish here with the examples, language choice, semantics and expected traces. Flag any decision that still needs the author's input.

## Implement one behavior end to end

Use the project's test harness and the `tdd` skill if available. With no host yet, use a small in-memory model and label its assumptions. Start at the author-facing entry point. Drive the real loader and game boundary, using a controlled world or clock when needed.

1. **Load.** Parse or decode input and retain source spans, asset paths or node IDs. Resolve declarations and check what can be known before activation. Report the offending input, expected form and a correction. Keep invalid definitions out of play.
2. **Run.** Reuse the existing evaluator or implement the smallest checked representation that expresses the examples. For an embedded runtime, register the narrow game bindings. For a custom language, map each grammar production to its value, branch or command. Test how nested forms compose before adding new syntax. Keep repeated parsing out of the game loop. Add a separate compiler or virtual machine only for a demonstrated requirement.
3. **Apply.** Route commands through the game's authoritative operations. Recheck mutable facts such as ownership and target validity at application time. Connect runtime failures back to the author's input.
4. **Play through the edit.** Run the first example, change only the script to produce the variation, then try the mistake. Assert the ordered effects, final state and diagnostic. Check an existing script when extending a language. For an intentional break, demonstrate the migration or explicit rejection.

Finish with a runnable example, the command or in-game steps to try it, the checks run and their observed results. Distinguish any simulated host behavior from what ran inside the game.
