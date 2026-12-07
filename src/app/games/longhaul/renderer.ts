import {
  getCurrentTheme,
  mod,
  type LonghaulPalette,
  type LonghaulPhaseColors,
} from '../../../core';
import { cameraDepth, DEFAULT_CONFIG, playerZOffset, type LonghaulConfig } from './config';
import {
  dayFraction,
  dominantPhase,
  hasTrophy,
  phaseAt,
  phaseEffects,
  remainingToday,
  speedKmh,
} from './state';
import { gearFor } from './soundtrack';
import { heightAt } from './track';
import type { LonghaulState, PhaseSample } from './types';

// ----- Colour helpers -------------------------------------------------------

type RGB = readonly [number, number, number];
const rgbCache = new Map<string, RGB>();

function rgb(hex: string): RGB {
  let c = rgbCache.get(hex);
  if (!c) {
    const n = parseInt(hex.slice(1), 16);
    c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    rgbCache.set(hex, c);
  }
  return c;
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

const css = (c: RGB): string => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

type Scenery = { readonly [K in keyof LonghaulPhaseColors]: RGB };

function blendScenery(p: LonghaulPalette, sample: PhaseSample): Scenery {
  const a = p.phases[sample.from.id];
  const b = p.phases[sample.to.id];
  const out = {} as { -readonly [K in keyof LonghaulPhaseColors]: RGB };
  for (const k of Object.keys(a) as (keyof LonghaulPhaseColors)[]) {
    out[k] = mix(rgb(a[k]), rgb(b[k]), sample.k);
  }
  return out;
}

// ----- Projection -----------------------------------------------------------

interface Projected {
  x: number;
  y: number;
  /** Half-width of the road at this depth, in screen px. */
  w: number;
  scale: number;
}

/** Per-segment screen data kept for sprite placement. */
interface SegmentScreen {
  p1: Projected;
  p2: Projected;
  /** Lowest visible screen y before this segment was drawn (hill occlusion). */
  clip: number;
  fog: number;
  visible: boolean;
}

const screens: SegmentScreen[] = [];

function project(
  out: Projected,
  wx: number,
  wy: number,
  wz: number,
  camX: number,
  camY: number,
  camZ: number,
  depth: number,
  w: number,
  h: number,
  roadWidth: number,
): void {
  const dz = wz - camZ;
  const scale = depth / dz;
  out.scale = scale;
  out.x = Math.round(w / 2 + (scale * (wx - camX) * w) / 2);
  out.y = Math.round(h / 2 - (scale * (wy - camY) * h) / 2);
  out.w = Math.round((scale * roadWidth * w) / 2);
}

// ----- Entry point ----------------------------------------------------------

export function renderLonghaul(
  ctx: CanvasRenderingContext2D,
  state: LonghaulState,
  cfg: LonghaulConfig = DEFAULT_CONFIG,
  nowMs = 0,
): void {
  const p = getCurrentTheme().games.longhaul;
  const sample = phaseAt(dayFraction(state, cfg));
  const sc = blendScenery(p, sample);
  const fx = phaseEffects(sample);
  const dark = dominantPhase(sample).dark;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, cfg.width, cfg.viewHeight);
  ctx.clip();
  drawSky(ctx, state, sample, sc, cfg);
  drawRoad(ctx, state, sc, fx.visibility, cfg);
  drawRivals(ctx, state, p, sc, dark, cfg);
  drawPlayer(ctx, state, p, dark, cfg);
  if (dominantPhase(sample).snowfall || (sample.k > 0 && (sample.from.snowfall || sample.to.snowfall))) {
    drawSnowfall(ctx, state, p, sample, cfg);
  }
  ctx.restore();

  drawDashboard(ctx, state, p, sample, cfg);
  drawOverlay(ctx, state, p, cfg, nowMs);
}

// ----- Sky and background ---------------------------------------------------

function ridge(seed: number, x: number): number {
  // Sum of incommensurate sines: a cheap, seamless, deterministic skyline.
  return (
    Math.sin(x * 2 * Math.PI + seed) * 0.5 +
    Math.sin(x * 6 * Math.PI + seed * 2.3) * 0.25 +
    Math.sin(x * 14 * Math.PI + seed * 0.7) * 0.12 +
    Math.sin(x * 34 * Math.PI + seed * 1.9) * 0.05
  );
}

function drawSky(
  ctx: CanvasRenderingContext2D,
  state: LonghaulState,
  sample: PhaseSample,
  sc: Scenery,
  cfg: LonghaulConfig,
): void {
  const w = cfg.width;
  const h = cfg.viewHeight;
  const horizon = h / 2;
  const grad = ctx.createLinearGradient(0, 0, 0, horizon + 20);
  grad.addColorStop(0, css(sc.skyTop));
  grad.addColorStop(1, css(sc.skyBottom));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, horizon + 40);

  // Stars at night, fading with the phase blend.
  const starAlpha =
    (sample.from.celestial === 'moon' ? 1 - sample.k : 0) +
    (sample.to.celestial === 'moon' ? sample.k : 0);
  if (starAlpha > 0.02) {
    ctx.fillStyle = `rgba(255,255,255,${(0.7 * starAlpha).toFixed(3)})`;
    for (let i = 0; i < 60; i++) {
      const sx = mod(((i * 97) % 640) / 640 - state.skyOffset * 0.2, 1) * w;
      const sy = ((i * 53) % 100) / 100 * (horizon - 30);
      ctx.fillRect(sx | 0, sy | 0, i % 7 === 0 ? 2 : 1, i % 7 === 0 ? 2 : 1);
    }
  }

  drawCelestial(ctx, state, sample, sc, cfg);

  // Two parallax ridges.
  drawRidge(ctx, sc.mountains, state.skyOffset * 0.35, 1.7, horizon, 64, w);
  drawRidge(ctx, sc.hills, state.skyOffset * 0.7, 4.1, horizon, 30, w);
}

function drawCelestial(
  ctx: CanvasRenderingContext2D,
  state: LonghaulState,
  sample: PhaseSample,
  sc: Scenery,
  cfg: LonghaulConfig,
): void {
  const horizon = cfg.viewHeight / 2;
  const alphaOf = (k: number, spec: PhaseSample['from']) => (spec.celestial === 'none' ? 0 : k);
  const a = alphaOf(1 - sample.k, sample.from) + alphaOf(sample.k, sample.to);
  if (a < 0.02) return;
  const height =
    sample.from.celestialHeight + (sample.to.celestialHeight - sample.from.celestialHeight) * sample.k;
  const moon = (sample.k < 0.5 ? sample.from : sample.to).celestial === 'moon';
  const x = mod(0.72 - state.skyOffset * 0.25, 1.4) * cfg.width - cfg.width * 0.2;
  const y = horizon - 12 - height * (horizon - 40);
  const r = moon ? 14 : 20;
  ctx.globalAlpha = a;
  ctx.fillStyle = css(sc.celestial);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  if (moon) {
    ctx.fillStyle = css(sc.skyTop);
    ctx.beginPath();
    ctx.arc(x + 6, y - 4, r * 0.85, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawRidge(
  ctx: CanvasRenderingContext2D,
  colour: RGB,
  offset: number,
  seed: number,
  horizon: number,
  amp: number,
  w: number,
): void {
  ctx.fillStyle = css(colour);
  ctx.beginPath();
  ctx.moveTo(0, horizon + 2);
  const step = 8;
  for (let x = 0; x <= w; x += step) {
    const u = mod(x / (w * 2) + offset, 1);
    const y = horizon - amp * (0.55 + 0.45 * ridge(seed, u));
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, horizon + 2);
  ctx.closePath();
  ctx.fill();
}

// ----- Road -----------------------------------------------------------------

function quad(
  ctx: CanvasRenderingContext2D,
  colour: string,
  x1: number,
  y1: number,
  w1: number,
  x2: number,
  y2: number,
  w2: number,
): void {
  ctx.fillStyle = colour;
  ctx.beginPath();
  // Extend 1px towards the viewer so anti-aliased seams between segments
  // don't let the grass show through the tarmac.
  y1 += 1;
  ctx.moveTo(x1 - w1, y1);
  ctx.lineTo(x2 - w2, y2);
  ctx.lineTo(x2 + w2, y2);
  ctx.lineTo(x1 + w1, y1);
  ctx.closePath();
  ctx.fill();
}

function drawRoad(
  ctx: CanvasRenderingContext2D,
  state: LonghaulState,
  sc: Scenery,
  visibility: number,
  cfg: LonghaulConfig,
): void {
  const w = cfg.width;
  const h = cfg.viewHeight;
  const segLen = cfg.segmentLength;
  const segs = state.track.segments;
  const n = segs.length;
  const depth = cameraDepth(cfg);
  const baseIndex = Math.floor(state.position / segLen);
  const basePct = mod(state.position, segLen) / segLen;
  const base = segs[mod(baseIndex, n)];
  const playerY = heightAt(state.track, state.position + playerZOffset(cfg), cfg);
  const camY = cfg.cameraHeight + playerY;
  const camX = state.playerX * cfg.roadWidth;
  const drawDistance = Math.min(cfg.drawDistance, Math.ceil(visibility * 1.3));

  // Ground fill under the horizon so gaps between hills show grass, not sky.
  ctx.fillStyle = css(sc.fog);
  ctx.fillRect(0, h / 2, w, h / 2);

  let x = 0;
  let dx = -(base.curve * basePct);
  let maxY = h;

  for (let i = 0; i < drawDistance; i++) {
    const idx = baseIndex + i;
    const seg = segs[mod(idx, n)];
    let s = screens[i];
    if (!s) {
      s = screens[i] = {
        p1: { x: 0, y: 0, w: 0, scale: 0 },
        p2: { x: 0, y: 0, w: 0, scale: 0 },
        clip: 0,
        fog: 0,
        visible: false,
      };
    }
    const z1 = idx * segLen;
    project(s.p1, 0, seg.y1, z1, camX - x, camY, state.position, depth, w, h, cfg.roadWidth);
    project(s.p2, 0, seg.y2, z1 + segLen, camX - x - dx, camY, state.position, depth, w, h, cfg.roadWidth);
    x += dx;
    dx += seg.curve;
    s.clip = maxY;
    const d = i / visibility;
    s.fog = Math.min(1, 1 - Math.exp(-d * d * 2.2));
    s.visible = !(z1 - state.position <= depth || s.p2.y >= s.p1.y || s.p2.y >= maxY);
    if (!s.visible) continue;

    const { p1, p2 } = s;
    const even = Math.floor(idx / cfg.rumbleLength) % 2 === 0;
    const f = s.fog;
    const grass = css(mix(even ? sc.grassA : sc.grassB, sc.fog, f));
    const road = css(mix(even ? sc.roadA : sc.roadB, sc.fog, f));
    const rumble = css(mix(even ? sc.rumbleA : sc.rumbleB, sc.fog, f));

    ctx.fillStyle = grass;
    ctx.fillRect(0, p2.y, w, p1.y - p2.y + 1);
    const r1 = p1.w / 7;
    const r2 = p2.w / 7;
    quad(ctx, rumble, p1.x, p1.y, p1.w + r1, p2.x, p2.y, p2.w + r2);
    quad(ctx, road, p1.x, p1.y, p1.w, p2.x, p2.y, p2.w);
    if (even) {
      const lane = css(mix(sc.lane, sc.fog, f));
      const l1 = p1.w / 36;
      const l2 = p2.w / 36;
      const lw1 = (p1.w * 2) / cfg.lanes;
      const lw2 = (p2.w * 2) / cfg.lanes;
      for (let lane_i = 1; lane_i < cfg.lanes; lane_i++) {
        quad(ctx, lane, p1.x - p1.w + lw1 * lane_i, p1.y, l1, p2.x - p2.w + lw2 * lane_i, p2.y, l2);
      }
    }
    maxY = p2.y;
  }
  for (let i = drawDistance; i < screens.length; i++) screens[i].visible = false;
  screens.length = Math.max(screens.length, drawDistance);
  drawnSegments = drawDistance;
}

let drawnSegments = 0;

// ----- Cars -----------------------------------------------------------------

interface CarStyle {
  body: string;
  trim: string;
  tyre: string;
  light: string;
  bodyAlpha: number;
}

/**
 * A wedge-shaped prototype racer seen from behind: wide rear wing, exposed
 * rear tyres, narrow cockpit. `w` is the full width in px, origin at the
 * bottom centre.
 */
function drawCar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  by: number,
  w: number,
  style: CarStyle,
  lean = 0,
): void {
  const h = w * 0.5;
  const u = w / 20;
  ctx.save();
  ctx.translate(cx, by);
  if (lean !== 0) ctx.transform(1, 0, -lean * 0.12, 1, 0, 0);

  if (style.bodyAlpha > 0) {
    ctx.globalAlpha = style.bodyAlpha;
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(-w * 0.52, -u * 0.8, w * 1.04, u * 1.2);
    // tyres
    ctx.fillStyle = style.tyre;
    ctx.fillRect(-10 * u, -5.2 * u, 3.6 * u, 5.2 * u);
    ctx.fillRect(6.4 * u, -5.2 * u, 3.6 * u, 5.2 * u);
    // body: trapezoid narrowing towards the top
    ctx.fillStyle = style.body;
    ctx.beginPath();
    ctx.moveTo(-8.6 * u, -1 * u);
    ctx.lineTo(-7.2 * u, -6.4 * u);
    ctx.lineTo(7.2 * u, -6.4 * u);
    ctx.lineTo(8.6 * u, -1 * u);
    ctx.closePath();
    ctx.fill();
    // cockpit
    ctx.fillStyle = style.trim;
    ctx.beginPath();
    ctx.moveTo(-3 * u, -6.4 * u);
    ctx.lineTo(-2 * u, -h * 0.98);
    ctx.lineTo(2 * u, -h * 0.98);
    ctx.lineTo(3 * u, -6.4 * u);
    ctx.closePath();
    ctx.fill();
    // rear wing on two struts
    ctx.fillStyle = style.tyre;
    ctx.fillRect(-4.5 * u, -8.4 * u, 0.8 * u, 2.2 * u);
    ctx.fillRect(3.7 * u, -8.4 * u, 0.8 * u, 2.2 * u);
    ctx.fillStyle = style.body;
    ctx.fillRect(-9.4 * u, -9.4 * u, 18.8 * u, 1.6 * u);
    ctx.fillStyle = style.trim;
    ctx.fillRect(-9.4 * u, -9.4 * u, 18.8 * u, 0.45 * u);
    // diffuser band
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(-6.6 * u, -2.4 * u, 13.2 * u, 1.3 * u);
    ctx.globalAlpha = 1;
  }
  // tail-lights (always visible: at night they're all you get)
  ctx.fillStyle = style.light;
  const lw = Math.max(1.5, 2.6 * u);
  const lh = Math.max(1, 1.1 * u);
  ctx.fillRect(-7.4 * u, -4.6 * u, lw, lh);
  ctx.fillRect(7.4 * u - lw, -4.6 * u, lw, lh);
  ctx.restore();
}

function drawRivals(
  ctx: CanvasRenderingContext2D,
  state: LonghaulState,
  p: LonghaulPalette,
  sc: Scenery,
  dark: boolean,
  cfg: LonghaulConfig,
): void {
  const segLen = cfg.segmentLength;
  const baseIndex = Math.floor(state.position / segLen);
  const carWorldWidth = cfg.carHalfWidth * 2 * cfg.roadWidth;
  // Far to near so nearer cars overdraw farther ones.
  const order = state.rivals
    .map((r) => r)
    .filter((r) => r.z > state.position)
    .sort((a, b) => b.z - a.z);
  for (const r of order) {
    const i = Math.floor(r.z / segLen) - baseIndex;
    if (i < 0 || i >= drawnSegments) continue;
    const s = screens[i];
    if (!s || !s.visible) continue;
    const t = mod(r.z, segLen) / segLen;
    const scale = s.p1.scale + (s.p2.scale - s.p1.scale) * t;
    const roadX = s.p1.x + (s.p2.x - s.p1.x) * t;
    const roadY = s.p1.y + (s.p2.y - s.p1.y) * t;
    const roadW = s.p1.w + (s.p2.w - s.p1.w) * t;
    const cx = roadX + r.x * roadW;
    const width = (scale * carWorldWidth * cfg.width) / 2;
    if (width < 1.2) continue;
    if (roadY - width * 0.55 > s.clip) continue; // hidden behind a crest
    const body = p.rivals[r.colour % p.rivals.length];
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, cfg.width, s.clip);
    ctx.clip();
    drawCar(ctx, cx, roadY, width, {
      body: css(mix(rgb(body), sc.fog, s.fog)),
      trim: css(mix(rgb('#1b1e24'), sc.fog, s.fog)),
      tyre: p.tyre,
      light: p.taillight,
      bodyAlpha: dark ? Math.max(0, 0.35 - s.fog) : 1 - s.fog * 0.6,
    });
    ctx.restore();
  }
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  state: LonghaulState,
  p: LonghaulPalette,
  dark: boolean,
  cfg: LonghaulConfig,
): void {
  const w = cfg.width;
  const h = cfg.viewHeight;
  if (dark) {
    // Headlight wash on the road ahead.
    const g = ctx.createRadialGradient(w / 2, h - 30, 10, w / 2, h - 120, 220);
    g.addColorStop(0, p.headlight);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 70, h - 30);
    ctx.lineTo(w / 2 - 230, h / 2 + 30);
    ctx.lineTo(w / 2 + 230, h / 2 + 30);
    ctx.lineTo(w / 2 + 70, h - 30);
    ctx.closePath();
    ctx.fill();
  }
  if (state.crashTimer > 0 && Math.floor(state.crashTimer / 4) % 2 === 0) return;
  const offRoad = Math.abs(state.playerX) > 1 && state.speed > 0;
  const bounce = offRoad ? (state.ticks % 6 < 3 ? -2 : 0) : state.speed > 0 && state.ticks % 10 < 5 ? -0.6 : 0;
  drawCar(ctx, w / 2, h - 10 + bounce, 150, {
    body: p.player,
    trim: p.playerTrim,
    tyre: p.tyre,
    light: p.taillight,
    bodyAlpha: 1,
  }, state.lean);
}

function drawSnowfall(
  ctx: CanvasRenderingContext2D,
  state: LonghaulState,
  p: LonghaulPalette,
  sample: PhaseSample,
  cfg: LonghaulConfig,
): void {
  const a = (sample.from.snowfall ? 1 - sample.k : 0) + (sample.to.snowfall ? sample.k : 0);
  if (a < 0.02) return;
  ctx.globalAlpha = a;
  ctx.fillStyle = p.snow;
  const t = state.ticks + state.dayTicks;
  for (let i = 0; i < 90; i++) {
    const x = mod(i * 71.3 + Math.sin(t * 0.03 + i) * 12 - state.skyOffset * 300, cfg.width);
    const y = mod(i * 37.7 + t * (1.2 + (i % 5) * 0.35), cfg.viewHeight);
    const s = i % 3 === 0 ? 3 : 2;
    ctx.fillRect(x | 0, y | 0, s, s);
  }
  ctx.globalAlpha = 1;
}

// ----- Dashboard ------------------------------------------------------------

const PIXEL = '"Press Start 2P", monospace';

function drawDashboard(
  ctx: CanvasRenderingContext2D,
  state: LonghaulState,
  p: LonghaulPalette,
  sample: PhaseSample,
  cfg: LonghaulConfig,
): void {
  const top = cfg.viewHeight;
  const h = cfg.height - top;
  const w = cfg.width;
  ctx.fillStyle = p.hudBg;
  ctx.fillRect(0, top, w, h);
  ctx.fillStyle = p.hudBorder;
  ctx.fillRect(0, top, w, 2);

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const label = (text: string, x: number): void => {
    ctx.font = `8px ${PIXEL}`;
    ctx.fillStyle = p.hudDim;
    ctx.fillText(text, x, top + 18);
  };
  const value = (text: string, x: number, colour = p.hudValue): void => {
    ctx.font = `14px ${PIXEL}`;
    ctx.fillStyle = colour;
    ctx.fillText(text, x, top + 44);
  };

  // Speed + bar
  label('KM/H', 16);
  value(String(Math.round(speedKmh(state, cfg))).padStart(3, ' '), 16);
  const barW = 90;
  ctx.fillStyle = p.hudBorder;
  ctx.fillRect(16, top + 64, barW, 6);
  ctx.fillStyle = state.crashTimer > 0 ? p.hudWarn : p.hudGood;
  ctx.fillRect(16, top + 64, (barW * state.speed) / cfg.maxSpeed, 6);
  ctx.font = `8px ${PIXEL}`;
  ctx.fillStyle = p.hudDim;
  ctx.fillText(`G${gearFor(state.speed / cfg.maxSpeed).gear}`, 76, top + 48);

  // Odometer
  label('ODOMETER', 134);
  value((state.odometerM / 1000).toFixed(1).padStart(6, '0'), 134, p.hudFg);
  ctx.font = `8px ${PIXEL}`;
  ctx.fillStyle = p.hudDim;
  ctx.fillText('KM', 134 + 92, top + 48);

  // Day + clock bar coloured by phase
  label(`DAY ${state.day}`, 270);
  if (hasTrophy(state, cfg)) drawTrophy(ctx, 270 + 70, top + 10, p);
  const clockW = 150;
  const segsY = top + 38;
  for (let i = 0; i < 30; i++) {
    const f = (i + 0.5) / 30;
    const ph = phaseAt(f);
    const colours = getCurrentTheme().games.longhaul.phases[ph.from.id];
    ctx.fillStyle = colours.skyBottom;
    ctx.fillRect(270 + (i * clockW) / 30, segsY, clockW / 30 + 0.5, 12);
  }
  const t = dayFraction(state, cfg);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(270 + clockW * t, segsY, clockW * (1 - t), 12);
  ctx.fillStyle = p.hudFg;
  ctx.fillRect(270 + clockW * t - 1, segsY - 3, 2, 18);
  ctx.font = `8px ${PIXEL}`;
  ctx.fillStyle = p.hudDim;
  ctx.fillText(dominantPhase(sample).id.toUpperCase(), 270, top + 66);

  // Cars remaining
  label('CARS', 448);
  if (state.quotaMet) {
    drawFlag(ctx, 448, top + 34, p);
    drawFlag(ctx, 472, top + 34, p);
    ctx.font = `8px ${PIXEL}`;
    ctx.fillStyle = p.hudGood;
    ctx.fillText('MET', 498, top + 44);
  } else {
    value(String(remainingToday(state)).padStart(3, '0'), 448, p.hudWarn);
  }

  // Score
  ctx.textAlign = 'right';
  ctx.font = `8px ${PIXEL}`;
  ctx.fillStyle = p.hudDim;
  ctx.fillText('SCORE', w - 14, top + 18);
  ctx.font = `10px ${PIXEL}`;
  ctx.fillStyle = p.hudFg;
  ctx.fillText(String(state.score).padStart(6, '0'), w - 14, top + 44);
  ctx.textAlign = 'left';
}

function drawTrophy(ctx: CanvasRenderingContext2D, x: number, y: number, p: LonghaulPalette): void {
  ctx.fillStyle = p.hudValue;
  ctx.fillRect(x, y, 12, 6); // cup
  ctx.fillRect(x + 2, y + 6, 8, 2);
  ctx.fillRect(x + 5, y + 8, 2, 3); // stem
  ctx.fillRect(x + 2, y + 11, 8, 2); // base
  ctx.fillRect(x - 2, y + 1, 2, 3); // handles
  ctx.fillRect(x + 12, y + 1, 2, 3);
}

function drawFlag(ctx: CanvasRenderingContext2D, x: number, y: number, p: LonghaulPalette): void {
  ctx.fillStyle = p.hudDim;
  ctx.fillRect(x, y, 2, 20);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? p.hudFg : p.hudBg;
      ctx.fillRect(x + 2 + c * 4, y + r * 4, 4, 4);
    }
  }
}

// ----- Overlays -------------------------------------------------------------

function centredText(
  ctx: CanvasRenderingContext2D,
  text: string,
  y: number,
  size: number,
  colour: string,
  w: number,
): void {
  ctx.font = `${size}px ${PIXEL}`;
  ctx.fillStyle = colour;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, y);
  ctx.textAlign = 'left';
}

function drawOverlay(
  ctx: CanvasRenderingContext2D,
  state: LonghaulState,
  p: LonghaulPalette,
  cfg: LonghaulConfig,
  nowMs: number,
): void {
  const w = cfg.width;
  const midY = cfg.viewHeight / 2 - 30;
  if (state.status === 'paused') {
    drawPauseOverlay(ctx, w, cfg.viewHeight, p, nowMs);
    return;
  }
  if (state.status === 'idle' || state.status === 'gameover') {
    ctx.fillStyle = p.overlayBg;
    ctx.fillRect(0, midY - 60, w, 140);
    if (state.status === 'idle') {
      centredText(ctx, 'LONG HAUL', midY - 18, 26, p.overlayFg, w);
      centredText(ctx, 'Press Enter to start', midY + 26, 10, p.overlayDim, w);
      centredText(ctx, 'Pass the quota before the day ends', midY + 50, 8, p.overlayDim, w);
    } else {
      centredText(ctx, 'OUT OF TIME', midY - 18, 24, p.overlayDanger, w);
      centredText(
        ctx,
        `Day ${state.day} · ${remainingToday(state)} cars short · ${(state.odometerM / 1000).toFixed(1)} km`,
        midY + 24,
        9,
        p.overlayFg,
        w,
      );
      centredText(ctx, 'Enter to retry', midY + 50, 9, p.overlayDim, w);
    }
    return;
  }
  if (state.status === 'countdown') {
    const third = cfg.countdownTicks / 3;
    const n = Math.ceil(state.countdownTimer / third);
    centredText(ctx, String(n), midY, 40, p.overlayFg, w);
    centredText(ctx, `DAY 1 · PASS ${state.quota} CARS`, midY + 46, 10, p.overlayDim, w);
    return;
  }
  if (state.banner && state.bannerTimer > 0) {
    const blink = Math.floor(state.bannerTimer / 15) % 2 === 0;
    if (state.banner === 'day') {
      centredText(ctx, `DAY ${state.day}`, midY - 10, 24, p.overlayFg, w);
      centredText(ctx, `Pass ${state.quota} cars`, midY + 24, 10, p.overlayDim, w);
    } else if (blink) {
      centredText(ctx, 'QUOTA MET', midY - 10, 20, p.hudGood, w);
      centredText(ctx, 'Bonus points for every pass', midY + 20, 8, p.overlayDim, w);
    }
  }
}

function drawPauseOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  p: LonghaulPalette,
  nowMs: number,
): void {
  const titleSize = 24;
  ctx.save();
  ctx.fillStyle = p.overlayBg;
  ctx.fillRect(0, 0, w, h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cy = h / 2;
  const titleY = cy - titleSize * 0.3;
  ctx.font = `${titleSize}px ${PIXEL}`;
  const titleW = ctx.measureText('PAUSED').width;
  const pulse = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(nowMs / 380));
  ctx.globalAlpha = pulse;
  ctx.fillStyle = p.pauseAccent;
  const gap = titleSize * 0.9;
  const size = titleSize * 0.6;
  chevron(ctx, w / 2 - titleW / 2 - gap, titleY, size, 1);
  chevron(ctx, w / 2 + titleW / 2 + gap, titleY, size, -1);
  ctx.globalAlpha = 1;
  ctx.fillText('PAUSED', w / 2, titleY);
  ctx.font = `10px ${PIXEL}`;
  ctx.fillStyle = p.overlayDim;
  ctx.fillText('Space / P to resume · Esc to quit', w / 2, cy + titleSize);
  ctx.restore();
}

function chevron(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, dir: 1 | -1): void {
  const half = size / 2;
  const dx = dir * half;
  ctx.beginPath();
  ctx.moveTo(cx - dx, cy - half);
  ctx.lineTo(cx + dx, cy);
  ctx.lineTo(cx - dx, cy + half);
  ctx.closePath();
  ctx.fill();
}
