import { describe, it, expect } from 'vitest';
import {
  formatSize,
  formatSpeed,
  formatRemainingTime,
  formatRatio,
  formatDate,
} from '../format';

// The formats are the legacy UI's (public.js formatSize / getTotalTime /
// formatLongTime / ratio formatter) — the new UI must read the same.
describe('formatSize', () => {
  it('renders zero without a unit, like the legacy UI', () => {
    expect(formatSize(0)).toBe('0.00');
  });

  it('always uses two decimals and never goes below KB', () => {
    expect(formatSize(512)).toBe('0.50 KB');
    expect(formatSize(1024)).toBe('1.00 KB');
    expect(formatSize(1536)).toBe('1.50 KB');
    expect(formatSize(1048576)).toBe('1.00 MB');
    expect(formatSize(1073741824)).toBe('1.00 GB');
  });

  it('groups thousands and keeps the unit up to 1000×', () => {
    expect(formatSize(2 * 1048576 + 500 * 1024)).toBe('2.49 MB');
    expect(formatSize(999.99 * 1024 * 1024)).toBe('999.99 MB');
    expect(formatSize(1024 ** 3)).toBe('1.00 GB');
    expect(formatSize(1099511627776)).toBe('1.00 TB');
  });
});

describe('formatSpeed', () => {
  it('appends /s', () => {
    expect(formatSpeed(1024)).toBe('1.00 KB/s');
    expect(formatSpeed(0)).toBe('0.00 KB/s');
  });
});

describe('formatRemainingTime', () => {
  it('is empty for zero (completed torrents show a blank ETA, like the legacy UI)', () => {
    expect(formatRemainingTime(0)).toBe('');
    expect(formatRemainingTime(-100)).toBe('');
  });

  it('drops the zero parts', () => {
    expect(formatRemainingTime(30000)).toBe('30s');
    expect(formatRemainingTime(125000)).toBe('2m 5s');
    expect(formatRemainingTime(7200000)).toBe('2h');
    expect(formatRemainingTime(172800000)).toBe('2d');
  });

  it('formats full duration', () => {
    const ms = (1 * 86400 + 2 * 3600 + 3 * 60 + 4) * 1000;
    expect(formatRemainingTime(ms)).toBe('1d 2h 3m 4s');
  });
});

describe('formatRatio', () => {
  it('renders ∞ for -1 (no transfer data yet)', () => {
    expect(formatRatio(-1)).toBe('∞');
  });

  it('keeps up to four decimals without trailing zeros', () => {
    expect(formatRatio(0)).toBe('0');
    expect(formatRatio(1)).toBe('1');
    expect(formatRatio(0.651)).toBe('0.651');
    expect(formatRatio(1.30563)).toBe('1.3056');
    expect(formatRatio(2.345678)).toBe('2.3457');
  });
});

describe('formatDate', () => {
  it('returns empty string for 0 timestamp', () => {
    expect(formatDate(0)).toBe('');
  });

  it('always renders yyyy-MM-dd HH:mm:ss in local time', () => {
    const local = new Date(2021, 0, 5, 7, 8, 9); // 2021-01-05 07:08:09 local
    expect(formatDate(local.getTime() / 1000)).toBe('2021-01-05 07:08:09');
  });
});
