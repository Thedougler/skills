---
name: 3d-router
description: "Picks the Blender skills for a 3D task: modelling, materials, UVs, lighting, cameras, animation, rendering, export and reconstruction from references."
disable-model-invocation: true
---

# 3D router

Pick the closest one to three skills for the current step, and open each before you change the scene: `skill://<name>` in
omp, `<name>/SKILL.md` in the skills folder elsewhere. Come back when the step changes. If a skill isn't installed, work from
Blender's official documentation and say so.

## Find the running Blender

| MCP server | Which Blender | Use it |
|---|---|---|
| `blender` | A headless one in a Linux workspace with a GPU. Its scene ends with the session, so save the file. | By default, where it exists |
| `mifblender` | The one open on the user's Mac. File paths are the Mac's. | When the user wants to see or share the scene, or it is the only one |

Stay on one server for the whole task. The Blender skills are written for other servers, with tools such as
`execute_blender_code`. On MifBlender, that one is `run_python`. For any other, search with `find_tools` and call the result
with `mif_call`. `bl_status` says which Blender answered. If the server does have `execute_blender_code`, follow the skills as
written.

## A scene or one step

- **A whole scene from a description:** `text-to-blender`. It picks and orders the specialists itself.
- **The order of a long production:** `blender-pro-workflow`.
- **One step, or a change to an existing scene:** go straight to its specialist below.

| Step | Skill |
|---|---|
| Shape, mesh edits, modifiers | `blender-modeling` |
| Surface look, PBR values, procedural textures | `blender-materials` |
| Unwrapping, texture packs, decals, baking | `blender-uv-texturing` |
| Atlas regions onto separate parts | `atlas-uv-fitting` |
| Bare backs or sides on a textured model | `closed-surface-uv-coverage` |
| Lights and environment | `blender-lighting` |
| Framing, lens, depth of field, camera moves | `blender-cameras` |
| Keyframes, shape keys, drivers | `blender-animation` |
| Change from one texture to another over time | `texture-state-animation` |
| Rings, halos and orbiting HUD parts | `orbital-hud-motion` |
| Check of a rendered animation | `animation-quality-gate` |
| Final image or frames | `blender-rendering` |
| glTF, FBX, OBJ, USD or STL file | `blender-export` |

## Match a reference

Start here when the model has to match a supplied image, drawing or texture:

- **Reference sheet, character sheet or texture pack:** `reference-to-3d`
- **Orthographic line drawings:** `wireframe-to-3d`
- **Mascot, logo or flat brand character, matched exactly:** `mascot-logo-reconstruction`
- **Several kinds of source, or skills that disagree:** `blender-skill-harmonizer` first

Each of them leads to these, which you can also open for that step alone:

| Step | Skill |
|---|---|
| Measure the sources, count parts, validate a render | `reference-analysis-validator` |
| Line up front, side, back and top views | `orthographic-registration` |
| Views that contradict each other | `multiview-constraint-solver` |
| Separate parts that touch or overlap | `source-part-segmentation` |
| Outline to mesh | `contour-to-mesh` |
| Mesh boundary to a texture's outline | `texture-driven-mesh-fitting` |
| Compare with every view and adjust | `multiview-fit-loop` |
| Named points that are off | `landmark-fit-repair` |
| Order the repairs after a failed check | `fit-repair-optimizer` |
| Match the light and color of the source | `reference-look-calibration` |

## Other requests

- **A result that was rejected, or the same fault again:** `quality-refinement-autoloop`, for its diagnosis. Repair the model,
  and report a gap in a skill instead of editing it.
- **Sprites, tiles, icons, textures or generated art:** `create-game-assets`
- **Import into a game engine, or game code:** the `router` skill for game development
