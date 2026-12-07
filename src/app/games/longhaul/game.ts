import {
  createAudio,
  createKeyboard,
  createLoop,
  createStorage,
  getCurrentTheme,
  mountCanvas,
  registerSounds,
  subscribeTheme,
  type Audio,
  type CanvasMount,
  type Keyboard,
  type Loop,
} from '../../../core';
import { LONGHAUL_SFX } from './audio';
import { DEFAULT_CONFIG, type LonghaulConfig } from './config';
import { renderLonghaul } from './renderer';
import { createSoundtrack, type Soundtrack, type SoundtrackMode } from './soundtrack';
import {
  createInitialState,
  dayFraction,
  phaseAt,
  remainingToday,
  startRun,
  stepLonghaul,
  togglePause,
} from './state';
import type { LonghaulInput, LonghaulState, LonghaulStatus } from './types';

export interface LonghaulGame {
  start(): void;
  pause(): void;
  resume(): void;
  reset(): void;
  destroy(): void;
  toggleMute(): boolean;
  /** Toggle the background theme; returns true when music is on. */
  toggleMusic(): boolean;
  readonly muted: boolean;
  readonly state: LonghaulState;
  onChange(cb: (snapshot: LonghaulSnapshot) => void): () => void;
}

export interface LonghaulSnapshot {
  readonly score: number;
  readonly highScore: number;
  readonly day: number;
  readonly remaining: number;
  readonly quotaMet: boolean;
  readonly status: LonghaulStatus;
}

export interface LonghaulOptions extends Partial<LonghaulConfig> {}

const STORAGE_NS = 'arcade.longhaul';
const PREVENT_DEFAULT_CODES = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Enter'] as const;

export function createLonghaulGame(host: HTMLElement, opts: LonghaulOptions = {}): LonghaulGame {
  const cfg: LonghaulConfig = { ...DEFAULT_CONFIG, ...opts };
  const storage = createStorage(STORAGE_NS);
  const audio: Audio = createAudio();
  registerSounds(audio, LONGHAUL_SFX);
  const soundtrack: Soundtrack = createSoundtrack(audio.muted);
  // Browsers only allow audio after a gesture: unlock on the first key press.
  const unlock = (): void => soundtrack.unlock();
  const onVisibility = (): void => {
    if (document.hidden) soundtrack.suspend();
    else soundtrack.unlock();
  };

  const mountHost = document.createElement('div');
  mountHost.style.width = `${cfg.width}px`;
  mountHost.style.height = `${cfg.height}px`;
  mountHost.style.maxWidth = '100%';
  mountHost.style.maxHeight = '100%';
  mountHost.style.aspectRatio = `${cfg.width} / ${cfg.height}`;
  host.appendChild(mountHost);

  const canvas: CanvasMount = mountCanvas(mountHost, {
    logicalWidth: cfg.width,
    logicalHeight: cfg.height,
    scaling: 'fit',
    background: getCurrentTheme().games.longhaul.bg,
  });
  const keyboard: Keyboard = createKeyboard({ preventDefault: PREVENT_DEFAULT_CODES });
  const state = createInitialState(cfg, storage.get<number>(cfg.storageKey, 0), Date.now() >>> 0);
  let lastSnapshotKey = '';
  const subscribers = new Set<(snapshot: LonghaulSnapshot) => void>();

  const snapshot = (): LonghaulSnapshot => ({
    score: state.score,
    highScore: state.highScore,
    day: state.day,
    remaining: remainingToday(state),
    quotaMet: state.quotaMet,
    status: state.status,
  });

  /** Only push to Angular when something visible in the header changed. */
  const notify = (force = false): void => {
    const s = snapshot();
    const key = `${s.score}|${s.highScore}|${s.day}|${s.remaining}|${s.quotaMet}|${s.status}`;
    if (!force && key === lastSnapshotKey) return;
    lastSnapshotKey = key;
    for (const cb of subscribers) cb(s);
  };

  const reset = (): void => {
    startRun(state, cfg, Date.now() >>> 0);
    notify(true);
  };

  const readInput = (): LonghaulInput => {
    const left = keyboard.isDown('ArrowLeft') || keyboard.isDown('KeyA');
    const right = keyboard.isDown('ArrowRight') || keyboard.isDown('KeyD');
    return {
      steer: left === right ? 0 : left ? -1 : 1,
      throttle: keyboard.isDown('ArrowUp') || keyboard.isDown('KeyW') || keyboard.isDown('KeyX'),
      brake: keyboard.isDown('ArrowDown') || keyboard.isDown('KeyS') || keyboard.isDown('KeyZ'),
    };
  };

  let offRoadCooldown = 0;
  const tick = (): void => {
    handleInput();
    const before = state.status;
    const events = stepLonghaul(state, readInput(), cfg);
    if (events.countdown === 1) audio.play('beep');
    if (events.countdown === 2) audio.play('go');
    if (events.passed > 0) audio.play('pass');
    if (events.overtaken > 0) audio.play('overtaken');
    if (events.crash) audio.play('crash');
    if (events.quotaMet) audio.play('quota');
    if (events.dayCleared) audio.play('day');
    if (events.gameOver) audio.play('gameover');
    if (events.timeWarning) audio.play('warning');
    if (events.offRoad && --offRoadCooldown <= 0) {
      audio.play('offroad');
      offRoadCooldown = 8;
    }
    if (events.gameOver || (before === 'playing' && state.status !== 'playing')) {
      storage.set(cfg.storageKey, state.highScore);
    }
    updateSoundtrack(events.offRoad);
    notify();
  };

  const updateSoundtrack = (offRoad: boolean): void => {
    const sample = phaseAt(dayFraction(state, cfg));
    const mode: SoundtrackMode =
      state.status === 'paused'
        ? 'paused'
        : state.status === 'playing'
          ? 'race'
          : state.status === 'gameover'
            ? 'over'
            : 'title';
    soundtrack.update({
      mode,
      speedPct: state.speed / cfg.maxSpeed,
      offRoad,
      phase: sample.from.id,
      nextPhase: sample.to.id,
      blend: sample.k,
    });
  };

  const handleInput = (): void => {
    const startKeys = keyboard.consumePress('Enter') || keyboard.consumePress('Space');
    if (startKeys) {
      if (state.status === 'idle' || state.status === 'gameover') reset();
      else togglePause(state);
    }
    if (keyboard.consumePress('KeyP')) togglePause(state);
  };

  const render = (): void => {
    canvas.beginFrame(getCurrentTheme().games.longhaul.bg);
    renderLonghaul(canvas.ctx, state, cfg, performance.now());
  };

  const unsubTheme = subscribeTheme(() => render());

  const loop: Loop = createLoop({
    tickIntervalMs: cfg.tickIntervalMs,
    tick,
    render,
    pauseOnHidden: true,
  });

  const persist = (): void => storage.set(cfg.storageKey, state.highScore);

  return {
    start(): void {
      keyboard.attach();
      window.addEventListener('keydown', unlock);
      window.addEventListener('pointerdown', unlock);
      document.addEventListener('visibilitychange', onVisibility);
      loop.start();
      render();
      notify(true);
    },
    pause(): void {
      if (state.status === 'playing' || state.status === 'countdown') {
        togglePause(state);
        persist();
        updateSoundtrack(false);
        notify();
      }
    },
    resume(): void {
      if (state.status === 'paused') {
        togglePause(state);
        notify();
      }
    },
    reset,
    destroy(): void {
      persist();
      loop.stop();
      keyboard.detach();
      canvas.destroy();
      mountHost.remove();
      audio.destroy();
      window.removeEventListener('keydown', unlock);
      window.removeEventListener('pointerdown', unlock);
      document.removeEventListener('visibilitychange', onVisibility);
      soundtrack.destroy();
      unsubTheme();
      subscribers.clear();
    },
    toggleMute(): boolean {
      const muted = audio.toggleMute();
      soundtrack.setMuted(muted);
      return muted;
    },
    toggleMusic(): boolean {
      return soundtrack.toggleMusic();
    },
    get muted(): boolean {
      return audio.muted;
    },
    get state(): LonghaulState {
      return state;
    },
    onChange(cb): () => void {
      subscribers.add(cb);
      cb(snapshot());
      return () => subscribers.delete(cb);
    },
  };
}
