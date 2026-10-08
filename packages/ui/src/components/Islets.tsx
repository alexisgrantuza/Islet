import { ISLET_COUNT } from '../islets';

/**
 * The islets that play round the island while a note is being read. This is only the markup: `useIslets` moves them and
 * decides what their bubbles say, by writing attributes and styles straight to these elements, and the page never reacts
 * to them with the mouse.
 */
export function Islets() {
  return (
    <div class="islets" data-state="off" aria-hidden="true">
      {Array.from({ length: ISLET_COUNT }, (_, i) => (
        <div class="islet" data-i={i} key={i}>
          <div class="islet-bubble">
            <span class="b-dots">
              <i />
              <i />
              <i />
            </span>
            <span class="b-bars">
              <i />
              <i />
            </span>
            <svg class="b-glyph" viewBox="0 0 16 16" focusable="false">
              <g class="g-ask">
                <path d="M5.9 6.2c.1-1.4 1-2.3 2.2-2.3 1.3 0 2.1.8 2.1 1.9 0 .9-.5 1.4-1.2 1.9-.6.4-.9.8-.9 1.5" />
                <circle class="dot" cx="8.1" cy="12" r=".95" />
              </g>
              <g class="g-wow">
                <path d="M8 3.8v5.2" />
                <circle class="dot" cx="8" cy="11.9" r=".95" />
              </g>
              <g class="g-ok">
                <path d="M4.3 8.5l2.6 2.6 4.8-5.3" />
              </g>
              <g class="g-note">
                <path d="M5.9 11.6V4.7l5.4-1.2v6.9" />
                <ellipse class="dot" cx="4.7" cy="11.9" rx="1.5" ry="1.25" />
                <ellipse class="dot" cx="10.1" cy="10.5" rx="1.5" ry="1.25" />
              </g>
            </svg>
          </div>
          <div class="islet-body">
            <i class="islet-eye" />
            <i class="islet-eye" />
          </div>
        </div>
      ))}
    </div>
  );
}
