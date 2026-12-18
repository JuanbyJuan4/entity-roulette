import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { easeOutCubic } from '../../shared/roulette';

export interface WheelHandle {
  spinTo(targetRotation: number, durationMs: number, onDone: () => void): void;
  setRotation(rotation: number): void;
}

interface WheelProps {
  killers: string[];
  onClick?: () => void;
}

const PALETTE = ['#c0392b', '#e67e22', '#f1c40f', '#27ae60', '#2980b9', '#8e44ad'];
const FALLBACK_SIZE = 560;

function drawPointer(
  ctx: CanvasRenderingContext2D,
  cx: number,
  radius: number,
  topY: number,
): void {
  const baseY = topY + 18;
  ctx.beginPath();
  ctx.moveTo(cx, topY);
  ctx.lineTo(cx - 10, baseY);
  ctx.lineTo(cx + 10, baseY);
  ctx.closePath();
  ctx.fillStyle = '#f5f5f5';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
  ctx.stroke();

  // Centro de la rueda.
  const cy = topY + 8 + radius;
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(10, radius * 0.08), 0, Math.PI * 2);
  ctx.fillStyle = '#111111';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(245, 245, 245, 0.7)';
  ctx.stroke();
}

export const Wheel = forwardRef<WheelHandle, WheelProps>(function Wheel(
  { killers, onClick },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotationRef = useRef(0);
  const killersRef = useRef(killers);
  const rafRef = useRef<number | null>(null);
  const onDoneRef = useRef<(() => void) | null>(null);

  const draw = useCallback((): void => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const cssWidth = rect.width || canvas.clientWidth || FALLBACK_SIZE;
    const cssHeight = rect.height || rect.width || canvas.clientHeight || FALLBACK_SIZE;
    const size = Math.max(1, Math.round(Math.min(cssWidth, cssHeight)));
    const dpr = window.devicePixelRatio || 1;
    const pixelSize = Math.max(1, Math.round(size * dpr));

    if (canvas.width !== pixelSize || canvas.height !== pixelSize) {
      canvas.width = pixelSize;
      canvas.height = pixelSize;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const padding = Math.max(14, size * 0.03);
    const radius = Math.max(1, size / 2 - padding);
    const topY = cy - radius - 8;
    const list = killersRef.current;
    const n = list.length;

    if (n === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.fillStyle = '#4a4a4a';
      ctx.fill();
      ctx.fillStyle = '#f5f5f5';
      ctx.font = '600 16px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Sin killers', cx, cy);
      drawPointer(ctx, cx, radius, topY);
      return;
    }

    const sector = (Math.PI * 2) / n;
    const fontPx = Math.max(10, Math.min(28, 500 / n));

    for (let i = 0; i < n; i += 1) {
      const start = rotationRef.current + i * sector;
      const end = start + sector;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, start, end);
      ctx.closePath();
      ctx.fillStyle = PALETTE[i % PALETTE.length];
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.stroke();

      const mid = start + sector / 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(mid);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = `600 ${fontPx}px system-ui, sans-serif`;
      ctx.lineWidth = Math.max(2, fontPx / 6);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.strokeText(list[i], radius - 12, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(list[i], radius - 12, 0);
      ctx.restore();
    }

    drawPointer(ctx, cx, radius, topY);
  }, []);

  const cancelAnimation = useCallback((): void => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    onDoneRef.current = null;
  }, []);

  const setRotation = useCallback(
    (rotation: number): void => {
      cancelAnimation();
      rotationRef.current = rotation;
      draw();
    },
    [cancelAnimation, draw],
  );

  const spinTo = useCallback(
    (targetRotation: number, durationMs: number, onDone: () => void): void => {
      cancelAnimation();
      const from = rotationRef.current;

      if (durationMs <= 0) {
        rotationRef.current = targetRotation;
        draw();
        onDone();
        return;
      }

      onDoneRef.current = onDone;
      const startTime = performance.now();

      const step = (now: number): void => {
        const elapsed = now - startTime;
        const t = Math.max(0, Math.min(1, elapsed / durationMs));
        rotationRef.current = from + (targetRotation - from) * easeOutCubic(t);
        draw();

        if (t < 1) {
          rafRef.current = requestAnimationFrame(step);
          return;
        }

        rafRef.current = null;
        const done = onDoneRef.current;
        onDoneRef.current = null;
        done?.();
      };

      rafRef.current = requestAnimationFrame(step);
    },
    [cancelAnimation, draw],
  );

  useImperativeHandle(ref, () => ({ spinTo, setRotation }), [spinTo, setRotation]);

  useEffect(() => {
    killersRef.current = killers;
    draw();
  }, [killers, draw]);

  useEffect(() => {
    const handleResize = (): void => draw();
    window.addEventListener('resize', handleResize);
    draw();
    return () => window.removeEventListener('resize', handleResize);
  }, [draw]);

  useEffect(() => {
    return () => cancelAnimation();
  }, [cancelAnimation]);

  return <canvas ref={canvasRef} onClick={onClick} style={{ cursor: onClick ? 'pointer' : 'default' }} />;
});
