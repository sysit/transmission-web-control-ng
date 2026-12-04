/** Readable text color for a label background: black on light, white on dark. */
export function labelTextColor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#000';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  // Luma is on a 0–255 scale, so the threshold is half of it (the legacy
  // getGrayLevel() returned 0–1 and compared against 0.5).
  return 0.299 * r + 0.587 * g + 0.114 * b > 127.5 ? '#000' : '#fff';
}
