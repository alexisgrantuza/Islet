/**
 * Builds the displacement map behind the glass lens. Each pixel stores, in its red and green channels, how far to pull the
 * picture behind it toward the centre of the lens. Nothing moves in the middle, the pull grows toward the rim, and outside
 * the rim the map is neutral. That is what makes the rim bend the picture like the edge of a thick piece of glass.
 */
export function lensMapUrl(size = 176): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const image = ctx.createImageData(size, size);
  const half = size / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5 - half) / half;
      const v = (y + 0.5 - half) / half;
      const r = Math.hypot(u, v);
      let dx = 0;
      let dy = 0;
      if (r > 0 && r < 1) {
        // Strongest just inside the rim, then eased to zero at the rim itself so the lens has no hard seam.
        const pull = Math.pow(r, 2.4) * (1 - Math.pow(r, 14) * 0.55);
        dx = (-u / r) * pull;
        dy = (-v / r) * pull;
      }
      const i = (y * size + x) * 4;
      image.data[i] = Math.round(128 + dx * 127);
      image.data[i + 1] = Math.round(128 + dy * 127);
      image.data[i + 2] = 128;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}
