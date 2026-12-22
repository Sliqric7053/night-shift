# Night Shift — Berlin 2096 (v3)

[**Play Night Shift**](https://sliqric7053.github.io/night-shift/)

An original 960 m browser courier time trial through a futuristic Berlin. A/D or arrows steer, Space triggers a pulse at the next aligned gate, Down brakes; P pauses. Touch controls and optional, separately enabled sound/haptics are included. Direct gates reward a steady line; express gates reward precise boosts and crossovers. Completed runs record a validated local ghost; the updated presentation retains `night-shift-v2-best`, leaving existing records intact. No cloud model, remote audio, leaderboard or external runtime assets.

## Art and architecture
- Original Blender scene `source/night-shift.blend` plus export workflow `source/export-assets.py` (Blender 4.3.2). Three GLBs for modular original Berlin-inspired city, animated courier and distant skyline. Three.js 0.180.0 vendored under MIT license; Space Grotesk and Barlow Condensed fonts include their OFL licenses.
- Browser-local WebGL2 scene with dynamic asset loading, failure/context-loss fallback and explicitly labeled Canvas 2D route rendering. Keyboard and touch use the same fixed-step race model.
- `dist/race-core.mjs` owns race state, input, ghost validation and route decisions; `dist/contact.mjs` translates measured clearance and rider loading into presentation; `dist/route-cues.mjs` renders choice and actual 54m split and cumulative gate-gap feedback; `dist/berlin*.mjs` and `dist/route.mjs` render geometry and route; `dist/experience*.mjs` own display; `dist/race-audio.mjs` synthesizes optional sound and haptics, off by default.
- Serve `dist/` locally or open the GitHub Pages deployment. Pure logic/geometry/display tests: `node --test *.test.mjs checks/*.test.mjs`. The route-cues pixel checks use optional `@napi-rs/canvas` in the QA environment. The isolated `tests/fixtures/` contain synthetic race records and baseline code only; they are not included in the deployed artifact.

## Verification
The second Gauntlet round adds independent rider motion, measured clear/graze/hit feedback, and clearer compact HUD/ghost comparisons without changing course scoring. The game was verified in software WebGL2 and 2D compatibility, not qualified on a physical GPU/phone. Independent blind comparisons are scoped to component evidence, not a claim that the external downhill reference quality bar has been reached.
