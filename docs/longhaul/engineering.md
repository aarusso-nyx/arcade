# Long Haul Engineering

## Module Shape

Same split as the other canvas games:

- `config.ts`: all tuning, the phase table (`PHASES`) and derived helpers
  (`cameraDepth`, `playerZOffset`, `metersPerUnit`, `quotaForDay`).
- `track.ts`: seeded procedural track (`buildTrack`) and loop-aware lookups
  (`segmentAt`, `heightAt`).
- `state.ts`: pure simulation. `stepLonghaul(state, input, cfg)` advances one
  60 Hz tick and returns a `LonghaulStepEvents` record for audio/UI.
- `renderer.ts`: canvas-only drawing: sky and parallax ridges, road
  projection, rivals, the player car, snowfall, dashboard and overlays.
- `game.ts`: browser integration (keyboard, audio, mount, storage, loop).
- `longhaul.component.ts`: route host, help/credits, HUD signals, shortcuts.

## World and Projection

The road is a closed loop of `trackSegments` segments of `segmentLength`
world units. Each segment stores a `curve` (lateral change per segment) and
heights `y1`/`y2`. Rendering uses the classic segment projection:

- Camera at `(playerX * roadWidth, cameraHeight + roadHeight, position)`;
  `cameraDepth = 1 / tan(fov / 2)`.
- Segments are walked front to back. Curves are faked by accumulating
  `x += dx; dx += curve` per segment and shifting the camera by `-x`.
- A running `maxY` clips segments hidden behind crests; each segment's clip
  line is kept so rival sprites are clipped by the hill in front of them.
- Fog is `1 - exp(-2.2 (i / visibility)^2)` blended towards the phase's fog
  colour; the draw distance shrinks with the phase's visibility.

`position` and all rival `z` values are **unwrapped** (never taken modulo the
track length). Only segment lookup wraps. This keeps passing/overtaking a
simple sign change of `rival.z - playerZ`.

## Traffic Model

`rivalCount` rivals live in a window around the player. A rival that falls
more than ~40 segments behind respawns ahead beyond the draw distance; one
that gets more than ~210 segments ahead respawns behind with a speed above
the player's, so it will come through. Respawns never count as passes: each
rival remembers which side of the player it was on (`side`) and only a
change of side inside a tick counts.

Collisions use the previous tick's `side`, not the current one, because at top
speed the player moves 200 units per tick against a 320-unit car length and
would otherwise tunnel through.

## Day Cycle and Theme

`phaseAt(t)` returns `{from, to, k}` for a day fraction `t`. Numeric effects
(visibility, grip) are blended linearly; colours are blended in RGB. Colours
come from the active theme (`theme.games.longhaul.phases`), so every phase
colour must be `#rrggbb`. The CRT theme derives its phases from NYX by
luminance (`phosphor()` in `themes/crt.ts`).

## Tuning Still Marked as Guesses

`firstDayQuota` (100), `quotaStep` (30), `dayLengthTicks` (150 s), the phase
proportions, `accel`, and the 2 ms perf budget (vs 1 ms for Bricks: the road
is ~220 polygons per frame). A greedy lane-picking bot with perfect vision
nets 107–191 passes per day on three seeds, so the day-1 quota sits near the
bottom of that range.

## Not Yet Done

- No continuous engine sound (the shared audio module only plays one-shot
  SFX); passes, crashes and countdown have sounds.
- No replay support or gamepad.
- Roadside scenery sprites (posts, trees, signs) are not drawn yet.

## Verification

- `track.spec.ts`: determinism, seamless loop, curve/hill presence, wrapping.
- `state.spec.ts`: countdown, speed cap, steering at standstill, off-road
  slowdown, centrifugal drift and snow grip, pass/overtake counting, rear-end
  crash without a phantom pass, day clear and game over, pause, determinism,
  phase coverage and blending.
- `perf.spec.ts`: tick + render under 2 ms mean.
