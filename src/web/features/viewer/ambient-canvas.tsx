import { useEffect, useRef } from "react";

const PARTICLE_COUNT = 34;
const MAX_PIXEL_RATIO = 2;

type Particle = { x: number; y: number; radius: number; speed: number; drift: number; phase: number; alpha: number };

function createParticle(width: number, height: number, anywhere: boolean): Particle {
  return {
    x: Math.random() * width,
    y: anywhere ? Math.random() * height : height + 20,
    radius: 1.2 + Math.random() * 5.5,
    speed: 4 + Math.random() * 10,
    drift: (Math.random() - 0.5) * 6,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.12 + Math.random() * 0.4,
  };
}

/** やわらかい光の点を1つ描いた画像。毎フレームのぼかし計算を避けるために使い回す。 */
function createGlowSprite(color: string): HTMLCanvasElement {
  const size = 64;
  const sprite = document.createElement("canvas");
  sprite.width = size;
  sprite.height = size;
  const context = sprite.getContext("2d");
  if (context) {
    const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, color);
    gradient.addColorStop(0.35, color);
    gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
    context.globalAlpha = 0.9;
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  }
  return sprite;
}

/** 背景でゆっくり立ちのぼる灯りの粒。操作は受けず、動きを減らす設定のときは静止画にする。 */
export function AmbientCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const gold = getComputedStyle(document.documentElement).getPropertyValue("--gold").trim() || "#e6c58a";
    const sprite = createGlowSprite(gold);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0;
    let height = 0;
    let particles: Particle[] = [];
    let frame = 0;
    let last = performance.now();

    const resize = () => {
      const ratio = Math.min(devicePixelRatio || 1, MAX_PIXEL_RATIO);
      width = innerWidth;
      height = innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      particles = Array.from({ length: PARTICLE_COUNT }, () => createParticle(width, height, true));
      draw(0);
    };

    const draw = (elapsedSec: number) => {
      context.clearRect(0, 0, width, height);
      for (const particle of particles) {
        particle.y -= particle.speed * elapsedSec;
        particle.x += particle.drift * elapsedSec;
        particle.phase += elapsedSec * 0.9;
        if (particle.y < -20) Object.assign(particle, createParticle(width, height, false));
        const size = particle.radius * 6;
        context.globalAlpha = particle.alpha * (0.6 + 0.4 * Math.sin(particle.phase));
        context.drawImage(sprite, particle.x - size / 2, particle.y - size / 2, size, size);
      }
      context.globalAlpha = 1;
    };

    const tick = (now: number) => {
      // タブが隠れていた間の分を一気に進めない
      const elapsedSec = Math.min(0.05, (now - last) / 1000);
      last = now;
      draw(elapsedSec);
      frame = requestAnimationFrame(tick);
    };

    resize();
    addEventListener("resize", resize);
    if (!still) frame = requestAnimationFrame(tick);
    return () => {
      removeEventListener("resize", resize);
      cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={canvasRef} className="ambient" aria-hidden="true" />;
}
