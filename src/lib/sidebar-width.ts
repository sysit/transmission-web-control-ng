// Sidebar width clamping shared by drag-resize and initial restore.
export const SIDEBAR_MIN_WIDTH = 120;
export const SIDEBAR_MAX_WIDTH = 600;
export const SIDEBAR_DEFAULT_WIDTH = 283;
// Keep at least this much room for the torrent list on narrow screens.
const CONTENT_MIN_WIDTH = 160;

export function clampSidebarWidth(width: number, viewportWidth: number): number {
  const max = Math.max(
    SIDEBAR_MIN_WIDTH,
    Math.min(SIDEBAR_MAX_WIDTH, viewportWidth - CONTENT_MIN_WIDTH),
  );
  return Math.round(Math.min(Math.max(width, SIDEBAR_MIN_WIDTH), max));
}
