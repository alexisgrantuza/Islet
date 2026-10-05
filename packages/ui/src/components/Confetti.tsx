import { useEffect, useRef } from 'preact/hooks';
import type { Burst } from '../controller';

const COLORS = ['#fbbf24', '#f472b6', '#34d399', '#38bdf8', '#a78bfa', '#fb7185', '#ffffff'];

function fire(layer: HTMLElement, count: number): void {
  const gravity = 1500;
  for (let i = 0; i < count; i++) {
    const piece = document.createElement('i');
    const size = 5 + Math.random() * 6;
    const round = Math.random() < 0.35;
    Object.assign(piece.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      width: `${size}px`,
      height: `${round ? size : size * 0.55}px`,
      borderRadius: round ? '50%' : '1.5px',
      background: COLORS[i % COLORS.length],
      willChange: 'transform, opacity',
    });
    layer.appendChild(piece);

    const angle = (-90 + (Math.random() - 0.5) * 150) * (Math.PI / 180);
    const speed = 320 + Math.random() * 520;
    const vx = Math.cos(angle) * speed;
    const vy = Math.sin(angle) * speed;
    const duration = 1100 + Math.random() * 800;
    const spin = (Math.random() - 0.5) * 900;
    const frames: Keyframe[] = [];
    for (let step = 0; step <= 12; step++) {
      const t = step / 12;
      const s = (t * duration) / 1000;
      frames.push({
        transform: `translate(${vx * s}px, ${vy * s + 0.5 * gravity * s * s}px) rotate(${spin * t}deg)`,
        opacity: t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3,
      });
    }
    piece.animate(frames, { duration, easing: 'linear', fill: 'forwards', delay: Math.random() * 90 }).onfinish = () => piece.remove();
  }
}

/** A burst of confetti from just under the island; the controller only triggers it when motion is welcome. */
export function Confetti({ burst }: { burst: Burst | null }) {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (burst && layer.current) fire(layer.current, burst.big ? 96 : 52);
  }, [burst?.id]);
  return <div class="confetti" ref={layer} aria-hidden="true" />;
}
