# Night Shift — Berlin 2096 (v4)

Ride a 960 m courier time trial through a futuristic Berlin. The bike pedals automatically. Steer into a lit gate and pulse when **NOW** appears. A well-timed pulse near the center of the opening earns the strongest boost.

## Play locally

Serve the static game from the repository root with Python 3.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory dist
```

Open [the local game](http://127.0.0.1:8000/). There is no build step. WebGL2 renders the 3D course. A labeled Canvas 2D view keeps the time trial playable when WebGL2 is unavailable.

| Action | Keyboard |
| --- | --- |
| Start or race again | Enter |
| Steer | A / D or left / right arrow |
| Brake | S or down arrow |
| Pulse | Space |
| Pause or resume | P or Escape |

Touch controls are also available. Sound and supported haptics start off and can be enabled separately.

## Playing on a phone

Turn the phone sideways for a wider view. Both rendering modes adjust to changes in the game area, including the browser bars opening and closing. On wide screens the chase camera narrows the angle to reduce distortion at the edges.

Tap the speaker to enable sound. A short confirmation plays if you enable it in the menu. If playback stops after an interruption, tap the speaker to retry. Start or Resume can also recover sound you enabled earlier. A deliberate mute stays off. If the speaker indicator is active but you hear nothing, check media volume, connected headphones and Silent Mode. The game cannot measure physical speaker output.

## Reading the road

The arrow marks a direct line. The bolt gives a longer boost and requires a later transfer. At the second fork, hold left through the central barrier before crossing right on the express route. The direct route stays right.

Version 4 adds road markings for projected conflicts. A stripe marks a line to hold. Hatching marks the blocked strip. A lateral chevron points toward a tested correction, and paired brake marks suggest braking while steering. The forecast changes with steering, braking, speed and bank. When the current line leads to a block and no correction has been established, **Caution** and **Watch block** replace the earlier route direction. Only the actual passage determines clearance, contact and speed loss.

The comparison at a gate uses elapsed time from the start. **Last 54 m** compares the local fork interval against the recorded ghost. The course and scoring stay compatible with prior best runs under the local storage key `night-shift-v2-best`. Records are local to the current browser and origin.

## Tests and replay

Run from the repository root with Node.js 24. All race inputs and comparison files live in `tests/fixtures/`. The core tests run offline with Node alone. Two drawing checks use the optional `@napi-rs/canvas` package (tested with 0.1.100). Eight browser checks use Playwright (tested with 1.62.1) and Chromium. Node reports these optional checks as skipped when their dependencies are absent. To run the browser checks, install Playwright and its Chromium build, or set `TEST_CHROMIUM` to the path of your Chromium executable with Playwright installed.

```sh
node --test *.test.mjs checks/*.test.mjs
node analyze.mjs
node bend-trials.mjs
```

Two browser checks resize the game area without a window resize and verify equal horizontal and vertical projection scales. Six more replay the same three synthetic rides in software WebGL2 and in the 2D fallback. Each compares 30 steps around the 520 m block with a previous entry point. A controlled clock drives the actual keyboard event handlers. The test reads the game state through an observer added in memory and serves only local files. It checks both visible and announced guidance, the timing of each warning and the eventual collision feedback.

The audio tests use a simulated clock and Web Audio API to cover opt-in, interruptions, retries, mute and audio session restoration. The mobile regression check pins the four intentional changes against the previous 29-file runtime manifest.

The replay commands write synthetic results to the ignored `test-results/` directory. The tests compare held-input forecasts, corrections, pavement geometry, collision outcomes, scores, audio events and saved samples. A release check validates every file in `dist/` against `RUNTIME-SHA256SUMS`. Scripted replay cannot measure human reaction time or certify performance on a phone or GPU.

## Source and licenses

Only `dist/` is needed to serve the game. `race-core.mjs` advances the simulation at 120 Hz. `projected-cue.mjs` forecasts a crossing using that same simulation. `road-cue.mjs` supplies pavement geometry to both views. `route-cues.mjs` handles route choices and the split comparison. The renderer can use single-sample edges on detected SwiftShader contexts.

The editable Blender scene is `source/night-shift.blend`. The Blender 4.3.2 export script `source/export-assets.py` rebuilds the scene and three GLB assets, overwriting the existing files. The runtime includes [Three.js under MIT](dist/vendor/three/LICENSE) and the OFL licenses for [Space Grotesk](dist/fonts/SpaceGrotesk-OFL.txt) and [Barlow Condensed](dist/fonts/BarlowCondensed-OFL.txt).
