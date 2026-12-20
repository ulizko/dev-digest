import { describe, it, expect } from 'vitest';
import { formatRunDuration } from '../src/platform/duration.js';

describe('formatRunDuration', () => {
  it('formats milliseconds as a short human duration', () => {
    expect(formatRunDuration(1500)).toBe('1.5s');
    expect(formatRunDuration(63_000)).toBe('1m 3s');
  });
});
