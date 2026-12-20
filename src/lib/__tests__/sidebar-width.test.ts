import { describe, it, expect } from 'vitest';
import {
  clampSidebarWidth, SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH,
} from '../sidebar-width';

describe('clampSidebarWidth', () => {
  it('keeps a normal width untouched', () => {
    expect(clampSidebarWidth(283, 1440)).toBe(283);
  });

  it('clamps below minimum', () => {
    expect(clampSidebarWidth(10, 1440)).toBe(SIDEBAR_MIN_WIDTH);
  });

  it('clamps above maximum on wide screens', () => {
    expect(clampSidebarWidth(9999, 1440)).toBe(SIDEBAR_MAX_WIDTH);
  });

  it('leaves content room on narrow phones', () => {
    // 375px viewport → max 215px, keeping 160px for the list
    expect(clampSidebarWidth(400, 375)).toBe(215);
  });

  it('never drops below minimum on ultra-narrow viewports', () => {
    expect(clampSidebarWidth(200, 200)).toBe(SIDEBAR_MIN_WIDTH);
  });
});
