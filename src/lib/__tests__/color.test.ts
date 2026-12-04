import { describe, it, expect } from 'vitest';
import { labelTextColor } from '../color';

describe('labelTextColor', () => {
  it('uses white text on dark backgrounds', () => {
    expect(labelTextColor('#000000')).toBe('#fff');
    expect(labelTextColor('#000080')).toBe('#fff'); // navy
  });

  it('uses black text on light backgrounds', () => {
    expect(labelTextColor('#ffffff')).toBe('#000');
    expect(labelTextColor('#ffc107')).toBe('#000'); // amber, a default palette color
    expect(labelTextColor('#4caf50')).toBe('#000'); // green, a default palette color
  });

  // Regression: luma (0–255) was compared against 0.5, so everything but pure
  // black — indigo #3f51b5 (luma ≈ 87) included — got black-on-dark text.
  it('keeps dark default-palette colors readable', () => {
    expect(labelTextColor('#3f51b5')).toBe('#fff');
    expect(labelTextColor('#795548')).toBe('#fff');
    expect(labelTextColor('#f44336')).toBe('#fff'); // red (luma ≈ 118)
  });

  it('accepts a missing hash and falls back to black for anything unparsable', () => {
    expect(labelTextColor('3f51b5')).toBe('#fff');
    expect(labelTextColor('not-a-color')).toBe('#000');
  });
});
