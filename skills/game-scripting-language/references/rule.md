# From a rule to a game event

Use this example to check a proposed language against a timeline. Substitute the game's own events and clock. Here a level designer attaches one rule to a pressure plate and wires a lamp to it. Designers want to vary the condition, action and delay independently.

```text
on step if carrying(ember) do light(lamp) after 2 ticks
```

**Ask the designer** what happens if the player drops the ember before the lamp lights. Here the step triggers a fuse. Dropping the ember leaves it burning. A design that needs continuous contact would require a different rule.

## Specify what authors can write

Use this grammar for one rule per asset. Brackets mark optional parts. Require the whole input to match. Separate words and numbers from one another with whitespace and ignore whitespace around parentheses. Read each whole name, then classify exact keyword matches as reserved.

```text
rule   = "on" name [ "if" call ] "do" call [ "after" count "ticks" ] EOF
call   = name "(" name ")"
name   = [a-z][a-z0-9_]*
count  = [1-9][0-9]*
```

Treat the last two lines as token patterns. Check the delay against the level's maximum before converting it to a tick deadline. An omitted delay means the current tick's action phase.

Bind names using the host's declarations. The event supplies an actor and the plate's wiring. Resolve the item in the item catalogue and the lamp in the plate's target slots.

| Declaration | Meaning |
|---|---|
| `step(actor, plate)` | One event when an actor steps onto the plate |
| `carrying(Item) -> Bool` | Read the triggering actor's inventory at the step |
| `light(Lamp) -> Action` | Ask the game to set a lamp to lit |
| `ring(Bell) -> Action` | Ask the game to ring a bell once |

Parse the rule, then resolve each call by role and argument type. Keep its source range. A checked rule might contain event ID, optional predicate with item ID, action with target slot, and delay. Reject the entire asset before registering a handler if any part fails.

```text
on step if light(lamp) do ring(bell)
           ^^^^^^^^^^^
Expected a condition here. light is an action. Try carrying(ember).
```

For this grammar a parser can consume the required tokens in order and use one token of lookahead for each optional clause. Reuse the same call parser in both positions. A new command changes the declaration list and its handler. A new construct such as choosing between two actions would change the grammar and evaluator.

## Trace a single invocation

1. At tick 40 the host delivers a step with an actor carrying an ember. Evaluate the predicate once. On false, finish with an empty command list.
2. On true, capture the lamp's identity and generation from the slot. Queue one light request for tick 42, retaining the original caller's identity and the source location. A queued request grants no permission of its own.
3. At tick 42 resolve the same lamp and recheck permission. Apply the action through the game's existing command handler. A removed or replaced lamp cancels the request. Report the reason against the action's source range.

## Turn the decisions into tests

Drive the normal content loader and event loop with a controllable clock. Observe command counts as well as state. Two light requests can leave a lamp looking exactly like one.

| Vary one thing | Expected observation |
|---|---|
| Drop the ember at 41 | No early action, one light at 42, none at 43 |
| Pick up the ember only at 41 | No request was queued at 40 |
| Replace the lamp at 41 using the same slot | No lamp changes, one stale-target cancellation |
| Write `after 0 ticks` or append another action | Diagnostic at the offending token, no handler |
| Write `light(ember)` | Binding fails at `ember`, expected a lamp slot |
| Change the action to `ring(bell)` on a plate wired to a bell | One ring at 42 using the same grammar and scheduling code |

For a game that already embeds a language, run the same timeline through a registered event callback, inventory query and scheduled command. Reuse its parser and diagnostics. The design question about the ember survives a change of syntax.
