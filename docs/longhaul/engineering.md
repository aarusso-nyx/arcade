# Long Haul Engineering

## Module Shape

Same split as the other canvas games:

- `config.ts`: all tuning, the phase table (`PHASES`) and derived helpers
  (`cameraDepth`, `playerZOffset`, `metersPerUnit`, `quotaForDay`).
- `track.ts`: seeded procedural track (`buildTrack`) and loop-aware lookups
  (`segmentAt`, `heightAt`).
- `soundtrack.ts`: engine, ambience and music (Web Audio).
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

## Original Timings and Counts

Long Haul follows the counts and timings documented for Activision's *Enduro*
(1983). Its mechanics follow the original; its name, art, cars, palette and
music are its own.

| Rule | Value used | Source |
| --- | --- | --- |
| Cars to pass, day 1 | 200 | Instruction booklet ([AtariOnline scan][manual]; [Wikipedia][wiki], citing the booklet) |
| Cars to pass, every later day | 300 | Same |
| Game over | Quota unmet when the day ends | Instruction booklet |
| Quota met | Flags on the dashboard; further passes still count | Instruction booklet; four waving flags per [ActivisionPatches][patches] |
| Being passed | Puts a car back on the counter | Instruction booklet ("each car passed reduces the counter") with the symmetric rule |
| Night | Only tail-lights of cars ahead are visible | Instruction booklet; [Wikipedia][wiki] |
| Ice / fog | Ice reduces steering response; fog reduces reaction time | Instruction booklet |
| Later days | Faster cars, spread more widely across the road | Instruction booklet |
| Trophy | After lasting 5 days | Instruction booklet; [Memória BIT][memoriabit] |
| Phase order | Sunny morning, snow, dusk, night, fog, dawn | [ActivisionPatches strategy guide][patches] |
| Day length | ~3.5 minutes (210 s) | [Grokipedia][grok] (secondary, no primary source found) |
| End-of-day warning | A tone near the end of the day | [ActivisionPatches][patches] |

[manual]: https://atarionline.org/wp-content/uploads/2021/11/enduro-1983-activision-atari-2600-game-instrcutions-manual.pdf
[wiki]: https://en.wikipedia.org/wiki/Enduro_(video_game)
[patches]: https://www.activisionpatches.com/enduro-by-activision-tips-tricks-hints-and-strategies/
[memoriabit]: https://www.memoriabit.com.br/en/enduro-atari-2600/
[grok]: https://grokipedia.com/page/Enduro_(video_game)

**Estimates, not sourced.** No source found gives the length of each phase,
so `PHASES` splits the 210 s day as: day 24% (50 s), snow 16% (34 s), dusk 12%
(25 s), night 22% (46 s), fog 14% (29 s), dawn 12% (25 s). The warning tone
starts 10 s before the end (one beep per second). Acceleration (~3.8 s to top
speed), rival speeds and traffic density were tuned so the original quotas
are reachable, see below. A measurement against the original in an emulator
would replace these estimates.

## Balance

`balance.spec.ts` drives a full day with a lane-picking bot that has perfect
vision. With 21 rivals cruising at 14–34% of top speed (+2.5 points per day,
up to day 7) it nets ~300 on day 1 (quota 200) and 269–340 on later days
(quota 300) across seeds 1–3: hard but beatable. The first tuning pass (50+
rivals) walled off the road and the bot crashed every 3–5 s; also, steering
authority at low speed was raised so a car slowed by a crash can pull out from
behind the car it hit.

## Sound

`soundtrack.ts` owns a second AudioContext (the shared `core/audio` plays only
one-shot SFX), unlocked on the first key press or pointer press and
suspended while the tab is hidden. It follows the arcade mute (`M`); `N`
toggles the music alone (persisted as `arcade.longhaul.music`).

- **Engine**: sawtooth + square sub-octave through a resonant lowpass. Five
  automatic gears (`GEAR_TOPS`); rpm drops at each shift and the level dips
  briefly. Off-road adds a rough modulation.
- **Ambience**: looped noise through a bandpass (wind/road, rises with speed,
  louder off-road), a highpass "crunch" weighted by the snow phase, cricket
  chirps weighted by night, and a shared lowpass that closes in fog.
- **Music**: "Overnight", an original 4-bar A-minor loop (i–VI–III–VII) in
  eighth notes at 132 bpm, square lead over a triangle bass, scheduled with a
  150 ms lookahead. Louder on title and game-over screens, quieter while
  racing; night and fog thin it to bass plus a sparse lead.
- **SFX** (core audio): countdown, pass, overtaken, crash, off-road, quota,
  day, warning, game over.

## Not Yet Done

- Roadside scenery sprites (posts, trees, signs).
- Replay support and gamepad.
- Odometer in km (the original shows miles).

## Verification

- `track.spec.ts`: determinism, seamless loop, curve/hill presence, wrapping.
- `state.spec.ts`: countdown, speed cap, steering at standstill, off-road
  slowdown, centrifugal drift and snow grip, pass/overtake counting, rear-end
  crash without a phantom pass, day clear and game over, pause, determinism,
  phase coverage and blending.
- `perf.spec.ts`: tick + render under 2 ms mean.
- `balance.spec.ts`: the original quotas stay reachable for the bot.
- `soundtrack.spec.ts`: gear/rpm mapping, note frequencies, theme shape.
