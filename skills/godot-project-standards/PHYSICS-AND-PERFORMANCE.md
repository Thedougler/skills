# Physics and performance

## Physics

Sources: [physics introduction](https://docs.godotengine.org/en/stable/tutorials/physics/physics_introduction.html), [troubleshooting](https://docs.godotengine.org/en/stable/tutorials/physics/troubleshooting_physics_issues.html).

```bash
# Movement outside the physics step, and scaled bodies or shapes (read each hit)
git grep -nE 'func _process|move_and_slide|move_and_collide' -- '*.gd'
git grep -nE '^\[node .*type="(CollisionShape|StaticBody|RigidBody|CharacterBody|Area)[23]D"|^scale = ' -- '*.tscn'
```

- Move bodies in `_physics_process()`.
- `move_and_slide()` applies `delta` to `velocity` itself. Multiply acceleration and gravity by `delta`, and leave the final velocity alone ([CharacterBody2D](https://docs.godotengine.org/en/stable/tutorials/physics/using_character_body_2d.html)).
- Give each collision layer a name in Project Settings. Set each body's layer (what it is) and mask (what it looks for) on purpose.
- **Never scale a physics body, a `CollisionShape2D` or a `CollisionShape3D`.** Change the size in its `shape` resource, and scale the sprite or mesh separately. Instances share that resource, so make it unique first.
- Move a `RigidBody` with forces or in `_integrate_forces()`, not by setting its position every frame.
- Turn on **Continuous CD** for small, fast bodies, and thicken thin walls.

**Jitter:** keep 60 ticks per second and turn on [physics interpolation](https://docs.godotengine.org/en/stable/tutorials/physics/interpolation/index.html) (2D from 4.3, 3D from 4.4). Call `reset_physics_interpolation()` after a teleport. Interpolation adds a little input lag, which matters in fighting and rhythm games. When the simulation needs more ticks, use a multiple of 60. All of these are the owner's decision, because they change how the game feels ([jitter and stutter](https://docs.godotengine.org/en/stable/tutorials/rendering/jitter_stutter.html)).

Switching between Godot Physics and Jolt changes the feel too. New 3D projects default to Jolt from 4.6, and an existing game keeps its engine.

## Performance

**Measure first, fix the largest cost, measure again** ([general optimization](https://docs.godotengine.org/en/stable/tutorials/performance/general_optimization.html)). Without a measurement, a slow-looking pattern is a Low finding. When you can't run the game on a real device, record performance as "not measured" and give the owner these steps.

1. Set a target with the owner: a frame rate on the weakest supported device.
2. Run the heaviest scene in a build on that device, with V-Sync off.
3. Find whether the CPU or the GPU limits it, with the editor's [profiler](https://docs.godotengine.org/en/stable/tutorials/scripting/debug/the_profiler.html). It doesn't cover C#.
4. Fix one cause, measure, and record both numbers.

| Symptom | Look for |
|---|---|
| Low frame rate, CPU | Work in `_process()` that a signal or timer could start; `find_child()` or `get_nodes_in_group()` every frame; thousands of nodes where [`MultiMesh`](https://docs.godotengine.org/en/stable/tutorials/performance/using_multimesh.html) or [servers](https://docs.godotengine.org/en/stable/tutorials/performance/using_servers.html) fit |
| Low frame rate, GPU | Overdraw, many lights with shadows, full-screen effects ([GPU optimization](https://docs.godotengine.org/en/stable/tutorials/performance/gpu_optimization.html), [3D](https://docs.godotengine.org/en/stable/tutorials/performance/optimizing_3d_performance.html)) |
| A freeze between levels | `load()` of a large scene; use [background loading](https://docs.godotengine.org/en/stable/tutorials/io/background_loading.html) |
| A stutter the first time an effect appears | [Pipeline compilation](https://docs.godotengine.org/en/stable/tutorials/performance/pipeline_compilations.html). Forward+ and Mobile precompile from 4.4. In Compatibility, show each mesh and effect once behind the loading screen |
| Memory or node count that keeps growing | Nodes removed from the tree and never freed; compare **Orphan Nodes** in the debugger's Monitors tab |

**Threads:** the active scene tree isn't thread-safe. Compute in the thread, and hand the result over with `call_deferred()` ([thread-safe APIs](https://docs.godotengine.org/en/stable/tutorials/performance/thread_safe_apis.html)). Web builds have no threads by default.
