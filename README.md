# Night Shift — Berlin 2096 (v2)

Original 960 m browser courier time trial. A/D or arrows steer, Space triggers a pulse at the next aligned gate, Down brakes; P pauses. Touch controls and optional, separately enabled sound/haptics are included. Direct gates reward a steady line; express gates reward precise boosts and crossovers. Completed runs record a validated local ghost; the updated course uses `night-shift-v2-best`, leaving the original record untouched. No cloud model, remote audio, leaderboard, or external runtime assets.

## Art and architecture
- Original Blender scene `source/night-shift.blend` plus export workflow `source/export-assets.py` (Blender 4.3.2). Three GLBs for modular original Berlin-inspired city, animated courier and distant skyline. Three.js 0.180.0 vendored under MIT license; local Space Grotesk and Barlow Condensed fonts include their OFL licenses.
- Browser-local WebGL2 scene with dynamic asset loading, failure/context-loss fallback and explicitly labeled Canvas 2D route rendering. Keyboard and touch use the same fixed-step race model.
- `dist/race-core.mjs` owns race state, input, ghost validation and route decisions; `dist/route-cues.mjs` renders choice and actual 54m split feedback; `dist/berlin*.mjs` and `dist/route.mjs` render geometry and route; `dist/experience*.mjs` own display; `dist/race-audio.mjs` synthesizes optional sound and haptics, off by default.
- Serve `dist/` locally or open the GitHub Pages deployment. Pure logic/geometry/display tests: `node --test race-core.test.mjs ride.test.mjs route-cues.test.mjs adapter.test.mjs tests/experience.test.mjs tests/world.test.mjs`. The route-cues pixel checks use optional `@napi-rs/canvas` in the QA environment. The isolated `tests/fixtures/` contain synthetic race records only; they are not included in the deployed artifact.

The first Gauntlet round was tested in software WebGL2 and 2D compatibility, not qualified on a physical GPU/phone. Independent blind component comparisons favored this build over v1, not the external reference quality bar.
