import { formatVnTime, parseServerInstant } from '@core/utils/datetime';

describe('chat timestamp utilities', () => {
  it('interprets timezone-less server timestamps as Vietnam time', () => {
    expect(parseServerInstant('2026-12-02T03:00:00').toISOString()).toBe(
      '2026-12-01T20:00:00.000Z',
    );
  });

  it('preserves an explicit offset and formats the result in Vietnam time', () => {
    expect(formatVnTime('2026-12-02T10:00:00+07:00')).toBe('10:00');
    expect(formatVnTime('2026-12-02T03:00:00')).toBe('03:00');
  });
});
