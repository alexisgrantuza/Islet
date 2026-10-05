import type { MascotStage, Mood } from '@islet/core';

export const MOOD_LABEL: Record<Mood, string> = {
  idle: 'relaxed',
  thinking: 'thinking',
  celebrating: 'celebrating',
  alert: 'alert',
  sleeping: 'sleeping',
  chatty: 'talking',
};

/** Shared gradients and shapes; render once near the app root. */
export function MascotDefs() {
  return (
    <svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="im-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#bbf7d0" />
          <stop offset="0.45" stop-color="#4ade80" />
          <stop offset="1" stop-color="#0d9488" />
        </linearGradient>
        <linearGradient id="im-arm" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#4ade80" />
          <stop offset="1" stop-color="#14b8a6" />
        </linearGradient>
        <radialGradient id="im-belly" cx="0.5" cy="0.45" r="0.6">
          <stop offset="0" stop-color="#f0fdf4" stop-opacity="0.95" />
          <stop offset="1" stop-color="#f0fdf4" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="im-cape" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#8b5cf6" />
          <stop offset="1" stop-color="#4c1d95" />
        </linearGradient>
        <linearGradient id="im-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#fde68a" />
          <stop offset="1" stop-color="#f59e0b" />
        </linearGradient>
        <path id="im-star" d="M0 -7 L2 -2 L7 0 L2 2 L0 7 L-2 2 L-7 0 L-2 -2 Z" />
      </defs>
    </svg>
  );
}

const SPARKLES: Array<[number, number, string]> = [
  [100, 14, '#fbbf24'],
  [14, 22, '#f472b6'],
  [108, 62, '#ffffff'],
  [8, 64, '#fbbf24'],
  [82, -6, '#a78bfa'],
  [34, -4, '#38bdf8'],
];

function Eye({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g class="m-eye">
        <ellipse rx="7.4" ry="9.4" fill="#0f172a" />
        <circle cx="-2.4" cy="-3.4" r="2.7" fill="#fff" />
        <circle cx="2.4" cy="3.2" r="1.2" fill="#fff" opacity="0.75" />
      </g>
    </g>
  );
}

interface MascotProps {
  mood: Mood;
  stage: MascotStage;
  /** Professional mode: calmer motion and no sparkles. */
  calm?: boolean;
  size?: number;
  label?: string;
}

export function Mascot({ mood, stage, calm = false, size = 48, label }: MascotProps) {
  return (
    <span
      class="mascot"
      data-mood={mood}
      data-stage={stage}
      data-calm={calm ? 'true' : undefined}
      style={{ '--size': `${size}px` }}
      role="img"
      aria-label={label ?? `Islet is ${MOOD_LABEL[mood]}`}
    >
      <svg viewBox="0 0 120 138" aria-hidden="true">
        <g transform="translate(0 18)">
          <ellipse class="m-shadow" cx="60" cy="112" rx="30" ry="5" fill="#000" opacity="0.3" />

          {stage >= 3 && (
            <g class="m-cape">
              <path d="M24 56 C6 84 8 108 14 118 C40 109 80 109 106 118 C112 108 114 84 96 56 Z" fill="url(#im-cape)" />
              <path d="M30 70 C22 90 22 104 24 112 C44 106 76 106 96 112 C98 104 98 90 90 70 Z" fill="#000" opacity="0.14" />
            </g>
          )}

          <g class="m-body">
            <ellipse cx="42" cy="108" rx="11" ry="6" fill="#0f766e" />
            <ellipse cx="78" cy="108" rx="11" ry="6" fill="#0f766e" />
            <path
              class="m-torso"
              d="M60 12 C82 12 100 32 102 58 C104 84 92 106 60 106 C28 106 16 84 18 58 C20 32 38 12 60 12 Z"
              fill="url(#im-body)"
            />
            <ellipse cx="60" cy="82" rx="30" ry="22" fill="url(#im-belly)" />
            <ellipse cx="41" cy="30" rx="13" ry="7" fill="#fff" opacity="0.38" transform="rotate(-28 41 30)" />

            <ellipse class="m-arm m-arm-l" cx="19" cy="70" rx="6.4" ry="11" fill="url(#im-arm)" />
            <ellipse class="m-arm m-arm-r" cx="101" cy="70" rx="6.4" ry="11" fill="url(#im-arm)" />

            {stage >= 2 && (
              <g class="m-scarf">
                <path d="M23 85 Q60 101 97 85 L96 96 Q60 113 24 96 Z" fill="#fb7185" />
                <path d="M23 85 Q60 101 97 85" stroke="#f43f5e" stroke-width="2" fill="none" />
                <path d="M80 99 L88 113 L78 116 L72 101 Z" fill="#f43f5e" />
              </g>
            )}

            <g class="m-face">
              <ellipse cx="33" cy="70" rx="7" ry="4.4" fill="#fda4af" opacity="0.6" />
              <ellipse cx="87" cy="70" rx="7" ry="4.4" fill="#fda4af" opacity="0.6" />

              <g class="m-eyes eyes-open">
                <Eye x={44} y={56} />
                <Eye x={76} y={56} />
              </g>
              <g class="m-eyes eyes-happy" fill="none" stroke="#0f172a" stroke-width="3.6" stroke-linecap="round">
                <path d="M36 58 Q44 46 52 58" />
                <path d="M68 58 Q76 46 84 58" />
              </g>
              <g class="m-eyes eyes-closed" fill="none" stroke="#0f172a" stroke-width="3.4" stroke-linecap="round">
                <path d="M36 56 Q44 63 52 56" />
                <path d="M68 56 Q76 63 84 56" />
              </g>
              <g class="m-eyes eyes-wide">
                <circle cx="44" cy="56" r="10.5" fill="#fff" />
                <circle cx="76" cy="56" r="10.5" fill="#fff" />
                <circle class="m-pupil" cx="44" cy="57" r="4.4" fill="#0f172a" />
                <circle class="m-pupil" cx="76" cy="57" r="4.4" fill="#0f172a" />
                <path d="M34 46 L52 41" stroke="#0f172a" stroke-width="3" stroke-linecap="round" />
                <path d="M86 46 L68 41" stroke="#0f172a" stroke-width="3" stroke-linecap="round" />
              </g>

              <path class="m-mouth mouth-smile" d="M51 74 Q60 84 69 74" fill="none" stroke="#0f172a" stroke-width="3.2" stroke-linecap="round" />
              <g class="m-mouth mouth-grin">
                <path d="M47 71 Q60 69 73 71 Q71 92 60 92 Q49 92 47 71 Z" fill="#0f172a" />
                <ellipse cx="60" cy="86.5" rx="6.4" ry="3.8" fill="#fb7185" />
              </g>
              <ellipse class="m-mouth mouth-o" cx="60" cy="79" rx="3.8" ry="4.6" fill="#0f172a" />
              <path class="m-mouth mouth-worry" d="M50 83 Q55 76 60 80 Q65 84 70 77" fill="none" stroke="#0f172a" stroke-width="3.2" stroke-linecap="round" />
              <path class="m-mouth mouth-sleep" d="M54 78 Q60 82 66 78" fill="none" stroke="#0f172a" stroke-width="3" stroke-linecap="round" />
              <g class="m-mouth mouth-talk">
                <ellipse class="m-talk" cx="60" cy="79" rx="5.8" ry="5" fill="#0f172a" />
              </g>
            </g>

            {stage < 4 ? (
              <g class="m-sprout">
                <path d="M60 14 C60 6 58 0 62 -6" stroke="#15803d" stroke-width="3.2" fill="none" stroke-linecap="round" />
                <path d="M62 -4 C70 -12 82 -8 82 -2 C74 2 66 0 62 -4 Z" fill="#4ade80" />
                <path d="M60 3 C52 -5 42 -1 42 5 C50 9 58 7 60 3 Z" fill="#22c55e" />
              </g>
            ) : (
              <g class="m-crown">
                <path
                  d="M38 16 L40 -4 L51 7 L60 -8 L69 7 L80 -4 L82 16 Z"
                  fill="url(#im-gold)"
                  stroke="#d97706"
                  stroke-width="1.6"
                  stroke-linejoin="round"
                />
                <rect x="38" y="12" width="44" height="6" rx="3" fill="#fbbf24" stroke="#d97706" stroke-width="1.4" />
                <circle cx="60" cy="-8" r="3" fill="#f43f5e" />
                <circle cx="40" cy="-4" r="2.4" fill="#38bdf8" />
                <circle cx="80" cy="-4" r="2.4" fill="#38bdf8" />
              </g>
            )}
          </g>

          <g class="fx fx-thinking">
            <circle cx="86" cy="14" r="2" fill="#fff" opacity="0.9" />
            <circle cx="83" cy="19" r="1.3" fill="#fff" opacity="0.8" />
            <rect x="86" y="-10" width="34" height="19" rx="9.5" fill="#fff" opacity="0.96" />
            <circle class="t-dot t-dot-1" cx="95" cy="-0.5" r="2.5" fill="#6d28d9" />
            <circle class="t-dot t-dot-2" cx="103" cy="-0.5" r="2.5" fill="#6d28d9" />
            <circle class="t-dot t-dot-3" cx="111" cy="-0.5" r="2.5" fill="#6d28d9" />
          </g>

          <g class="fx fx-celebrate">
            {SPARKLES.map(([x, y, color], i) => (
              <g key={i} transform={`translate(${x} ${y})`}>
                <use class={`sp sp-${i + 1}`} href="#im-star" fill={color} />
              </g>
            ))}
          </g>

          <g class="fx fx-alert">
            <g class="a-badge">
              <circle cx="98" cy="6" r="12" fill="#ef4444" stroke="#fff" stroke-width="2.4" />
              <rect x="96.5" y="-1" width="3" height="9" rx="1.5" fill="#fff" />
              <circle cx="98" cy="12" r="1.9" fill="#fff" />
            </g>
            <path class="a-sweat" d="M16 38 Q20 29 24 38 A4.4 4.4 0 1 1 16 38 Z" fill="#7dd3fc" />
          </g>

          <g class="fx fx-sleep" fill="#c7d2fe" font-weight="800" font-family="system-ui, sans-serif">
            <text class="zz zz-1" x="88" y="14" font-size="16">z</text>
            <text class="zz zz-2" x="96" y="2" font-size="12">z</text>
            <text class="zz zz-3" x="102" y="-8" font-size="9">z</text>
          </g>

          {stage >= 4 && (
            <g class="fx-legend" aria-hidden="true">
              <g transform="translate(14 8)">
                <use class="tw tw-1" href="#im-star" fill="#fde68a" />
              </g>
              <g transform="translate(108 40)">
                <use class="tw tw-2" href="#im-star" fill="#fde68a" />
              </g>
            </g>
          )}
        </g>
      </svg>
    </span>
  );
}
