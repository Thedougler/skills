# Band-aids and the root question behind each

Each row is a common band-aid, why it fails, and the question that leads to the root. When you catch yourself writing the left column, ask the right one.

| Band-aid | Why it comes back | Ask instead |
|---|---|---|
| Retry the call, rerun the test, add `--reruns` | The failure still happens; it is only hidden until the odds turn | What makes it fail some of the time? Shared state, ordering, time, network, resource limits? |
| `sleep`, wait, raise the timeout | It encodes a guess about timing that the next slower machine breaks | What event should the code wait *for*, and why is it not waiting for it? |
| `try`/`catch` and ignore, default on error | The bad state flows on and fails later, further from its cause | Why is this error possible, and who should handle it? |
| Special-case the one bad input (`if id == 42`) | The next bad input takes the same path | What property of that input breaks the code, and which other inputs share it? |
| Round, clamp or trim at the end (`toFixed`, `Math.max(0, x)`) | The wrong value is still computed everywhere else that uses it | Where does the value first go wrong, and what representation would keep it right? |
| Fudge factor (`+ 0.0001`, `- 1` "just because") | It is correct for one case and wrong for the rest | What is the exact rule, and which unit or boundary is off? |
| Fix the data by hand (edit the row, the file, the live config) | Whatever wrote the bad data writes it again | What wrote it, and why did nothing reject it? |
| Edit config on the server, restart the service | The next deploy restores the old state, or the hosts drift apart | Where is the source of truth, and why does the running state differ from it? |
| Skip, `xfail` or delete the failing test | The bug ships, and the test that caught it is gone | Is the test right? If so, the code is wrong; if not, fix the test's hidden assumption. |
| Pin or downgrade a dependency to dodge a bug | The pin rots, blocks security updates, and the code still relies on the broken behaviour | What changed in the dependency, and which assumption of ours did it break? |
| Clear the cache, reinstall, "works after restart" | The state that went bad goes bad again | What put the cache or state into a bad shape? |
| Add a comment or runbook step ("remember to…") | People forget; that is why it broke | How can the system enforce this so nobody has to remember? |
| Widen a type (`any`, `Optional`, `string`) to stop a compile error | The type was telling you something | What value is actually possible here, and why? |
| Accept both the old and new name, keep a compatibility alias or shim | The split stays forever, and the old path keeps the original mistake alive | Who still uses the old path? Migrate them in the same change, then reject the old name with a message that names the new one. |
| Suppress the warning or lint rule | The rule found a real instance of a class | Is the rule right here? If so, fix the code; if not, fix or scope the rule, with a reason. |

## When a band-aid is the right first move

Only as a labelled mitigation while harm is happening now, followed by the root fix. See "Temporary mitigations" in `SKILL.md`.
