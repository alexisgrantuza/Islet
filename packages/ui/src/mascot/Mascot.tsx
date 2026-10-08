import type { MascotStage, Mood } from '@islet/core';

export const MOOD_LABEL: Record<Mood, string> = {
  idle: 'relaxed',
  thinking: 'thinking',
  celebrating: 'celebrating',
  alert: 'alert',
  sleeping: 'sleeping',
  chatty: 'talking',
};

/** Shared shapes; render once near the app root. Colours come from the CSS custom properties in mascot.css. */
export function MascotDefs() {
  return (
    <svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
      <defs>
        <path id="im-star" d="M0 -6 L1.6 -1.6 L6 0 L1.6 1.6 L0 6 L-1.6 1.6 L-6 0 L-1.6 -1.6 Z" />
      </defs>
    </svg>
  );
}

/** Where the celebration sparkles sit, around the body. */
const SPARKLES: Array<[number, number]> = [
  [100, 18],
  [14, 26],
  [106, 64],
  [10, 66],
  [84, -4],
  [34, -2],
];

function Eye({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g class="m-eye">
        <ellipse class="mi" rx="5" ry="7" />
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

/**
 * A flat, single-colour character: a squircle body, two ink eyes and a small mouth. Moods change the face and the motion;
 * levels add one flat accessory each (scarf, cape, crown). There are no gradients, glints or glows.
 */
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
          <ellipse class="m-shadow" cx="60" cy="112" rx="28" ry="4.5" />

          {stage >= 3 && (
            <g class="m-cape">
              <path class="mc" d="M26 58 C10 84 10 106 16 116 C42 108 78 108 104 116 C110 106 110 84 94 58 Z" />
            </g>
          )}

          <g class="m-body">
            <ellipse class="ms" cx="42" cy="108" rx="10" ry="5.5" />
            <ellipse class="ms" cx="78" cy="108" rx="10" ry="5.5" />
            <path
              class="mb m-torso"
              d="M60 22 C90 22 106 38 106 64 C106 90 92 106 60 106 C28 106 14 90 14 64 C14 38 30 22 60 22 Z"
            />
            <path class="ms under" d="M17 80 C24 98 40 106 60 106 C80 106 96 98 103 80 C92 92 76 97 60 97 C44 97 28 92 17 80 Z" />

            <ellipse class="mb m-arm m-arm-l" cx="14" cy="72" rx="6" ry="10" />
            <ellipse class="mb m-arm m-arm-r" cx="106" cy="72" rx="6" ry="10" />

            {stage >= 2 && (
              <g class="m-scarf">
                <path class="mk" d="M20 88 Q60 104 100 88 L99 99 Q60 116 21 99 Z" />
                <path class="mk" d="M82 102 L90 115 L79 118 L74 104 Z" />
              </g>
            )}

            <g class="m-face" transform="translate(0 6)">
              <g class="m-eyes eyes-open">
                <Eye x={46} y={58} />
                <Eye x={74} y={58} />
              </g>
              <g class="m-eyes eyes-happy mi-stroke">
                <path d="M38 60 Q46 49 54 60" />
                <path d="M66 60 Q74 49 82 60" />
              </g>
              <g class="m-eyes eyes-closed mi-stroke">
                <path d="M38 58 Q46 64 54 58" />
                <path d="M66 58 Q74 64 82 58" />
              </g>
              <g class="m-eyes eyes-wide">
                <circle cx="46" cy="58" r="9" fill="#fff" />
                <circle cx="74" cy="58" r="9" fill="#fff" />
                <circle class="mi m-pupil" cx="46" cy="59" r="4" />
                <circle class="mi m-pupil" cx="74" cy="59" r="4" />
              </g>

              <path class="m-mouth mouth-smile mi-stroke" d="M53 75 Q60 82 67 75" />
              <g class="m-mouth mouth-grin">
                <path class="mi" d="M49 72 Q60 70 71 72 Q69 90 60 90 Q51 90 49 72 Z" />
              </g>
              <ellipse class="m-mouth mouth-o mi" cx="60" cy="78" rx="3.4" ry="4.2" />
              <path class="m-mouth mouth-worry mi-stroke" d="M52 82 Q56 76 60 79 Q64 82 68 76" />
              <path class="m-mouth mouth-sleep mi-stroke" d="M55 78 Q60 81 65 78" />
              <g class="m-mouth mouth-talk">
                <ellipse class="m-talk mi" cx="60" cy="78" rx="5.2" ry="4.6" />
              </g>
              {/* Only used while a file is being fed to it: the opening follows the --gape variable, set from the page. */}
              <g class="m-mouth mouth-gape">
                <g class="gape-shape">
                  <ellipse class="mi" cx="60" cy="80" rx="13" ry="14" />
                  <ellipse class="mt" cx="60" cy="89" rx="7.5" ry="4.6" />
                </g>
              </g>
            </g>

            {stage >= 4 && (
              <g class="m-crown">
                <path class="mg" d="M40 24 L42 6 L52 16 L60 2 L68 16 L78 6 L80 24 Z" />
                <rect class="mg" x="40" y="20" width="40" height="6" rx="3" />
              </g>
            )}
          </g>

          <g class="fx fx-thinking">
            <circle cx="86" cy="16" r="2" class="mw" />
            <circle cx="83" cy="21" r="1.3" class="mw" />
            <rect x="86" y="-10" width="34" height="19" rx="9.5" class="mw" />
            <circle class="t-dot t-dot-1 mi" cx="95" cy="-0.5" r="2.4" />
            <circle class="t-dot t-dot-2 mi" cx="103" cy="-0.5" r="2.4" />
            <circle class="t-dot t-dot-3 mi" cx="111" cy="-0.5" r="2.4" />
          </g>

          <g class="fx fx-celebrate">
            {SPARKLES.map(([x, y], i) => (
              <g key={i} transform={`translate(${x} ${y})`}>
                <use class={`sp sp-${i + 1} mw`} href="#im-star" />
              </g>
            ))}
          </g>

          <g class="fx fx-alert">
            <g class="a-badge">
              <circle class="ma" cx="98" cy="8" r="11" />
              <rect x="96.6" y="1.5" width="2.8" height="8" rx="1.4" fill="#fff" />
              <circle cx="98" cy="13.4" r="1.7" fill="#fff" />
            </g>
          </g>

          <g class="fx fx-sleep" font-weight="700" font-family="system-ui, sans-serif">
            <text class="zz zz-1" x="88" y="14" font-size="16">z</text>
            <text class="zz zz-2" x="96" y="2" font-size="12">z</text>
            <text class="zz zz-3" x="102" y="-8" font-size="9">z</text>
          </g>

          {stage >= 4 && (
            <g class="fx-legend" aria-hidden="true">
              <g transform="translate(14 8)">
                <use class="tw tw-1 mg" href="#im-star" />
              </g>
              <g transform="translate(108 40)">
                <use class="tw tw-2 mg" href="#im-star" />
              </g>
            </g>
          )}
        </g>
      </svg>
    </span>
  );
}
