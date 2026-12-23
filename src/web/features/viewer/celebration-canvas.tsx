import { useEffect, useRef } from "react";

const PIECE_COUNT = 90;
const DURATION_MS = 9000;
const MAX_PIXEL_RATIO = 2;
const COLORS = ["#e6c58a", "#f6e7c4", "#f4b8b0", "#fff7e8", "#d9a441"];

type Piece = {
  x: number;
  y: number;
  width: number;
  height: number;
  fall: number;
  sway: number;
  swaySpeed: number;
  phase: number;
  spin: number;
  angle: number;
  color: string;
};

function createPiece(width: number, height: number): Piece {
  return {
    x: Math.random() * width,
    y: -Math.random() * height * 0.9 - 20,
    width: 5 + Math.random() * 7,
    height: 8 + Math.random() * 10,
    fall: 70 + Math.random() * 110,
    sway: 14 + Math.random() * 26,
    swaySpeed: 0.8 + Math.random() * 1.6,
    phase: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 5,
    angle: Math.random() * Math.PI * 2,
    color: COLORS[Math.floor(Math.random() * COLORS.length)] ?? "#e6c58a",
  };
}

/** 答えた直後に一度だけ降る、花びらのような紙吹雪。動きを減らす設定のときは出さない。 */
export function CelebrationCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const ratio = Math.min(devicePixelRatio || 1, MAX_PIXEL_RATIO);
    const width = innerWidth;
    const height = innerHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    const pieces = Array.from({ length: PIECE_COUNT }, () => createPiece(width, height));
    const startedAt = performance.now();
    let last = startedAt;
    let frame = 0;

    const tick = (now: number) => {
      const elapsedSec = Math.min(0.05, (now - last) / 1000);
      last = now;
      const age = now - startedAt;
      // 終わりぎわは全体を薄くして、ふっと消える
      const fade = Math.max(0, Math.min(1, (DURATION_MS - age) / 1500));
      context.clearRect(0, 0, width, height);
      for (const piece of pieces) {
        piece.y += piece.fall * elapsedSec;
        piece.phase += piece.swaySpeed * elapsedSec;
        piece.angle += piece.spin * elapsedSec;
        context.save();
        context.translate(piece.x + Math.sin(piece.phase) * piece.sway, piece.y);
        context.rotate(piece.angle);
        context.globalAlpha = fade * 0.9;
        context.fillStyle = piece.color;
        context.beginPath();
        context.ellipse(0, 0, piece.width / 2, piece.height / 2, 0, 0, Math.PI * 2);
        context.fill();
        context.restore();
      }
      if (age < DURATION_MS) frame = requestAnimationFrame(tick);
      else context.clearRect(0, 0, width, height);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return <canvas ref={canvasRef} className="celebration" aria-hidden="true" />;
}
