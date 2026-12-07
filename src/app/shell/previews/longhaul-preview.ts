import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
} from '@angular/core';
import { PREVIEW_COLORS, startPreview } from './preview-shell';

/** Dusk road scrolling towards the horizon, a rival ahead, our car below. */
@Component({
  selector: 'app-longhaul-preview',
  template: `<canvas #cv aria-hidden="true"></canvas>`,
  styles: `:host { display: block; }
    canvas { width: 100%; height: 100%; display: block; image-rendering: pixelated; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LonghaulPreviewComponent implements AfterViewInit, OnDestroy {
  @ViewChild('cv', { static: true }) private readonly cv!: ElementRef<HTMLCanvasElement>;
  private teardown: (() => void) | null = null;

  ngAfterViewInit(): void {
    this.teardown = startPreview(this.cv.nativeElement, {
      logicalSize: 96,
      draw: (ctx, t, size) => this.drawFrame(ctx, t / 1000, size),
      drawStatic: (ctx, size) => this.drawFrame(ctx, 0.3, size),
    });
  }

  ngOnDestroy(): void {
    this.teardown?.();
  }

  private drawFrame(ctx: CanvasRenderingContext2D, seconds: number, size: number): void {
    const horizon = 40;
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#3b1e5a');
    sky.addColorStop(1, '#e85d4a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, size, horizon);
    ctx.fillStyle = '#ff8a4c';
    ctx.beginPath();
    ctx.arc(70, horizon - 6, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2e1f3d';
    ctx.beginPath();
    ctx.moveTo(0, horizon);
    for (let x = 0; x <= size; x += 4) {
      ctx.lineTo(x, horizon - 6 - 5 * Math.sin(x / 9) - 3 * Math.sin(x / 4 + 1));
    }
    ctx.lineTo(size, horizon);
    ctx.fill();

    const bend = Math.sin(seconds * 0.6) * 10;
    const scroll = (seconds * 3) % 1;
    for (let y = horizon; y < size; y++) {
      const d = (y - horizon) / (size - horizon); // 0 at horizon, 1 at bottom
      const z = 1 / Math.max(0.02, d);
      const stripe = Math.floor(z * 0.9 + scroll * 2) % 2 === 0;
      const cx = size / 2 + bend * (1 - d) * (1 - d);
      const half = 4 + d * 46;
      ctx.fillStyle = stripe ? '#3a4f2e' : '#33472a';
      ctx.fillRect(0, y, size, 1);
      ctx.fillStyle = stripe ? '#d8c7b8' : '#8e5fb0';
      ctx.fillRect(cx - half - half / 7, y, (half + half / 7) * 2, 1);
      ctx.fillStyle = stripe ? '#4a4652' : '#46424e';
      ctx.fillRect(cx - half, y, half * 2, 1);
      if (stripe) {
        ctx.fillStyle = '#e0d2c4';
        ctx.fillRect(cx - half / 3 - 0.5, y, Math.max(0.6, half / 30), 1);
        ctx.fillRect(cx + half / 3 - 0.5, y, Math.max(0.6, half / 30), 1);
      }
    }

    // rival
    const rd = 0.28 + 0.05 * Math.sin(seconds * 0.9);
    const ry = horizon + rd * (size - horizon);
    const rcx = size / 2 + bend * (1 - rd) * (1 - rd) + 6;
    car(ctx, rcx, ry, 4 + rd * 20, PREVIEW_COLORS.yellow);
    // player
    car(ctx, size / 2, size - 3, 30, PREVIEW_COLORS.brandHi);

    ctx.strokeStyle = PREVIEW_COLORS.border;
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, size - 2, size - 2);
  }
}

function car(ctx: CanvasRenderingContext2D, cx: number, by: number, w: number, body: string): void {
  const u = w / 20;
  ctx.fillStyle = '#111317';
  ctx.fillRect(cx - 10 * u, by - 5 * u, 3.6 * u, 5 * u);
  ctx.fillRect(cx + 6.4 * u, by - 5 * u, 3.6 * u, 5 * u);
  ctx.fillStyle = body;
  ctx.fillRect(cx - 8 * u, by - 6.4 * u, 16 * u, 5.4 * u);
  ctx.fillRect(cx - 9.4 * u, by - 9.4 * u, 18.8 * u, 1.6 * u);
  ctx.fillStyle = '#ff4040';
  ctx.fillRect(cx - 7.4 * u, by - 4.6 * u, 2.6 * u, 1.1 * u);
  ctx.fillRect(cx + 4.8 * u, by - 4.6 * u, 2.6 * u, 1.1 * u);
}
