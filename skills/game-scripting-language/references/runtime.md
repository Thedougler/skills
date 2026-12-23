# Runtime decisions

Use only the sections that affect this feature. For each decision, find the host code that enforces it and a test that would catch a different outcome.

## Players or mods supply code

Trace one script from import through every reachable host call. Include the editor's preview and saved content. Check the exact runtime version's isolation guarantees and defaults.

- Give each script an explicit set of operations and a host-supplied identity. Limit reads as well as writes. A query that reveals unseen enemies changes gameplay.
- Keep file, network, process, native module, reflection and dynamic loading facilities outside the script's reach unless deliberately granted. Check returned objects, imports, callbacks and shared mutable globals for indirect access. Keep trusted and untrusted state isolated.
- Load only input formats the runtime validates for that trust level. If it trusts compiled artifacts, compile player source through the trusted toolchain under resource limits. Treat incoming caches and saves as input too.
- Bound input size and nesting, memory, execution steps, pending work and output. Charge host operations by the work they can cause. One pathfinding call or a chain of triggered events can exhaust a tick even when the script contains no loops.
- Define who pays for deferred work and what happens on exhaustion. Test a denied read, a forbidden action and a costly allowed call. Observe the next script and the next tick. If isolation or interruption cannot be enforced, keep untrusted execution disabled and name the missing guarantee.

## Multiple actions share a tick

Trace two scripts claiming the last item. Decide what each reads, when a claim becomes visible, which one wins and what the loser observes. Use the simulation's existing ordering and conflict rules. Specify whether a triggered event runs immediately or enters a queue. Bound re-entry and event chains.

Force a failure after the first of two actions. For atomic semantics, stage effects and validate the batch before committing it. Include script state and queued work in the decision. For incremental semantics, assert which changes survive and how a retry avoids repeating them.

## A script can wait

Choose the clock and define pause, zero delay and simultaneous wake-ups. Record what gets captured now and what gets looked up on resume. Keep stable references and check liveness and current permission again. Identify the owner that cancels outstanding work on despawn or scene exit.

Test completion racing cancellation, including a late callback. Require one terminal outcome and release subscriptions and timers. For an existing callback API, check whether scripts may yield across that particular host call.

## Saves or live edits cross versions

Separate language syntax, host API and saved state compatibility. Identify the stable script and content IDs. Decide whether pending work finishes under its original version, migrates, or cancels. Prefer a named checkpoint with explicit data when a runtime cannot serialize its execution stack.

Load an older fixture mid-wait. Compare the resumed trace with uninterrupted play, including timers and random state. Reject incompatible saves before mutating the world. For hot reload, validate a replacement before swapping handlers at a safe point. Try a bad edit followed by a good one and check for duplicate subscriptions.

## Multiplayer or replay needs agreement

Locate the authority for each effect. In a server-authoritative game, validate requests against current server state and replicate accepted results. Test conflicting client requests. Only require identical simulation where peers, rollback or replays actually depend on it.

For deterministic execution, pin content and runtime versions, event order, collection traversal, numeric rules, simulation time and random streams. Record external inputs. Keep wall-clock watchdogs separate from deterministic work limits. Replay identical inputs from the same state twice, vary insertion order where it should be irrelevant, and compare ordered effects and state at each tick. Report the first divergence.
