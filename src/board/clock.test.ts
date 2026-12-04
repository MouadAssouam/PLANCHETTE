// Examples for clock.ts (task 10.1). Each expected value is worked out by hand from the calendar, not from the code.

import { describe, expect, it } from 'vitest';
import { clockText, timeText } from './clock.ts';

describe('clockText', () => {
  it('shows the weekday, day, month and HH:MM at UTC', () => {
    // 1 January 1970 was a Thursday.
    expect(clockText(0, 0)).toBe('Thursday 1 January 00:00');
  });

  it('shifts the wall clock by the offset in minutes', () => {
    expect(clockText(0, 60)).toBe('Thursday 1 January 01:00');
    // UTC-5 on the evening before: Wednesday 31 December 1969, 19:00.
    expect(clockText(0, -300)).toBe('Wednesday 31 December 19:00');
  });

  it('drops the seconds and keeps the day and month names in English', () => {
    // Friday 27 November 2026 at 14:05:33 UTC.
    expect(clockText(Date.UTC(2026, 10, 27, 14, 5, 33), 0)).toBe('Friday 27 November 14:05');
  });

  it('has no leading zero on the day of the month', () => {
    // Monday 5 January 2026 at midnight.
    expect(clockText(Date.UTC(2026, 0, 5, 0, 0, 0), 0)).toBe('Monday 5 January 00:00');
  });
});

describe('timeText', () => {
  it('gives HH:MM with the seconds dropped', () => {
    expect(timeText(Date.UTC(2026, 10, 27, 3, 22, 0), 0)).toBe('03:22');
    expect(timeText(Date.UTC(2026, 10, 27, 3, 22, 59, 999), 0)).toBe('03:22');
  });

  it('applies the offset, so the resume time matches the local clock', () => {
    expect(timeText(Date.UTC(2026, 10, 27, 23, 30, 0), 90)).toBe('01:00');
  });

  it('wraps a negative local time into the same day', () => {
    // 00:10 UTC at offset -60 is 23:10 the day before.
    expect(timeText(Date.UTC(2026, 10, 27, 0, 10, 0), -60)).toBe('23:10');
  });
});
