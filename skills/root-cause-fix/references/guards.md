# Guards that stop a class of problem coming back

A guard is automatic and fails loudly. Pick the strongest one the project can support; stronger guards catch the problem earlier and need no one to remember them.

## Strength, strongest first

1. **Unrepresentable**: the bad state cannot be written down. A type, an enum, a schema, a constraint, one generated source instead of copies.
2. **Rejected at build or startup**: the program refuses to build or start with the bad state. Compile errors, config validation at boot, required settings with no silent default.
3. **Caught in CI**: a lint rule, a static check, a script that compares sources, a policy check on rendered config.
4. **Caught by a test**: a regression test at the seam that exercises the real pattern.
5. **Detected in production**: an alert or assertion that fires when the state appears. Useful in addition, never alone.

Documentation and code review comments are not guards.

## Guards by kind of problem

| Problem | Strong guard options |
|---|---|
| Wrong value type or unit (money as float, mixed units) | A dedicated type (integer cents, a decimal or money type, branded types); a lint rule banning the raw operation on that type |
| Same rule computed in several places | One function or module that owns the rule; a test on that function; delete the copies |
| Missing or renamed config key | A config schema validated at startup with no silent defaults; a CI check that every environment defines every required key |
| Drift between environments or hosts | One source of truth with per-environment overrides only where needed; generated files; a CI diff or plan step that fails on drift |
| Hidden dependency on time, randomness or environment | Inject a clock, seed or settings object; a lint or grep check in CI banning direct calls outside the one module that wraps them |
| Shared state between tests | Fresh fixtures per test; reset hooks; run tests in random order in CI so order dependence fails fast |
| Unvalidated input at a boundary | Parse into a validated type at the boundary (schema validation); reject invalid input with a clear error |
| Swallowed errors | A lint rule against empty catch blocks; typed errors that callers must handle |
| Dependency behaviour change | A contract test at the boundary pinning the behaviour you rely on; a lockfile with reviewed updates |
| Bad data written to storage | A database constraint (not null, check, foreign key, unique); validation in the writer |
| Manual step people forget | Automate it in the pipeline or the code; a check that fails if it was skipped |
| Performance regression | A benchmark or budget check in CI with a threshold |

## Proving a guard

A guard counts only once you have seen it fail. Reintroduce the bug, or plant a fresh instance of the class somewhere else, and run the guard: it must go red with a message that points at the fix. Then restore the code.

## Keep guards honest

- Give each guard a failure message that says what is wrong and how to fix it.
- Scope lint rules and checks narrowly enough that they have no false positives; a noisy guard gets disabled, and then guards nothing.
- When a guard needs an exception, make the exception explicit in code with a reason, never a silent skip.
