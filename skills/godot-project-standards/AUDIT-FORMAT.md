# Audit record

Start with the facts from step 1, then one table. Give each finding its own row, and each area without findings one row too.

```markdown
| ID | Area | Severity | Finding | Evidence | Fix | State |
|---|---|---|---|---|---|---|
| S1 | Saves | Critical | A swapped save file can run code | `save.gd:41` loads a `.tres` from `user://` | JSON, with a migration for old files | guarded: 3f2a1c9, `test_loads_version_1` |
| P1 | Physics | | Conforms | Read all 9 moving bodies | | |
| N1 | Multiplayer | | Single-player game | No `@rpc` or peer in the code | | not applicable |
```

## Severity

- **Critical:** lost work or saves, or a leaked secret. Also untrusted data that can run code, and a game or export that doesn't start.
- **High:** a bug that players meet, or a missing safety net such as version control.
- **Medium:** a risk to the next change, such as a hidden dependency or untyped code.
- **Low:** style and tidiness.

## State

A finding starts as `open` and ends in one of these states, with the evidence beside it:

- **fixed:** the commit, and the test or run that shows it.
- **guarded:** the commit, and what catches the problem next time, such as a test or a lint rule.
- **declined:** the owner's answer.
- **not applicable:** what you searched for and didn't find.
