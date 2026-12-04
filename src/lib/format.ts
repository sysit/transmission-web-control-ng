// Format utilities — the legacy public.js formats (formatSize / getTotalTime /
// formatLongTime), so numbers read exactly like the old EasyUI UI.

const SIZE_UNITS = ['KB', 'MB', 'GB', 'TB', 'PB'];

/**
 * Legacy formatSize: always two decimals with thousands separators, and the
 * unit only steps up at 1000× (999.99 MB is still MB, never shown in bytes).
 * Zero is "0.00" (no unit), as before.
 */
export function formatSize(bytes: number): string {
  if (bytes === 0) return '0.00';
  const abs = Math.abs(bytes);
  let i = 0;
  while (i < SIZE_UNITS.length - 1 && abs >= 1000 * 1024 ** (i + 1)) i++;
  const value = (bytes / 1024 ** (i + 1)).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${value} ${SIZE_UNITS[i]}`;
}

export function formatSpeed(bytesPerSecond: number): string {
  // legacy zero speed is "0.00 KB/s" (sizes are "0.00" without a unit)
  if (bytesPerSecond === 0) return '0.00 KB/s';
  return `${formatSize(bytesPerSecond)}/s`;
}

/** Legacy getTotalTime: "%dd %hh %mm %ss" with the zero parts dropped (all zero → ""). */
export function formatRemainingTime(etaMs: number): string {
  if (!etaMs || etaMs <= 0) return '';
  const s = Math.floor(etaMs / 1000);
  const parts: string[] = [];
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  if (d > 0) parts.push(d + 'd');
  if (h > 0) parts.push(h + 'h');
  if (m > 0) parts.push(m + 'm');
  if (sec > 0) parts.push(sec + 's');
  return parts.join(' ');
}

/** Legacy ratio cell: up to four decimals without trailing zeros; -1 (no data) is ∞. */
export function formatRatio(ratio: number): string {
  if (ratio < 0) return '∞';
  return String(parseFloat(ratio.toFixed(4)));
}

/** Legacy formatLongTime: fixed "yyyy-MM-dd HH:mm:ss", independent of the browser locale. */
export function formatDate(timestamp: number): string {
  if (!timestamp) return '';
  const d = new Date(timestamp * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} `
    + `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
