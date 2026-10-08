import type { Slot } from './choreography';
import type { IslandMode } from './controller';

export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RegionInput {
  viewportWidth: number;
  /** Gap above the island (a few pixels on Windows, none elsewhere). */
  top: number;
  mode: IslandMode;
  slot: Slot;
  /** The island's size for the mode it is in. */
  width: number;
  height: number;
  /** Slid up behind the top edge, so only a small tab is left. */
  away: boolean;
}

/** How far outside the drawn island the window starts catching the mouse, so it is ready before the cursor arrives. */
export const REGION_MARGIN = 22;
const TAB_HEIGHT = 22;
const TAB_HALF_WIDTH = 110;

/**
 * The areas of the window that belong to the island, in window coordinates. Everything else lets clicks through to the
 * apps underneath, and a file being dragged is only offered to the window while the cursor is inside one of these.
 */
export function regionsFor(input: RegionInput): Region[] {
  const centre = input.viewportWidth / 2;
  if (input.away) return [{ x: centre - TAB_HALF_WIDTH, y: 0, w: TAB_HALF_WIDTH * 2, h: TAB_HEIGHT }];

  const top = Math.max(0, input.top - REGION_MARGIN);
  const regions: Region[] = [
    {
      x: centre - input.width / 2 - REGION_MARGIN,
      y: top,
      w: input.width + REGION_MARGIN * 2,
      h: input.top + input.height + REGION_MARGIN - top,
    },
  ];
  // The mascot waits beside the island while a message is up, and just outside the pill as it comes home.
  if (input.slot === 'side') {
    const x = centre - input.width / 2 - 48;
    regions.push({ x: x - 44, y: input.top + input.height / 2 - 54, w: 88, h: 108 });
  } else if (input.slot === 'near' || input.slot === 'strike') {
    regions.push({ x: centre - 188, y: input.top, w: 90, h: 72 });
  }
  return regions;
}
