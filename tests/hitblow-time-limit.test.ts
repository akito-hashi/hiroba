import { TURN_LIMIT_MAX, TURN_LIMIT_MIN, clampTurnLimit, formatRemaining, formatTurnLimit, isTurnLimit } from '../src/hitblow/time-limit';

describe('持ち時間の値', () => {
  test('範囲は10秒〜10分', () => {
    expect(TURN_LIMIT_MIN).toBe(10);
    expect(TURN_LIMIT_MAX).toBe(600);
  });

  test.each([
    [null, '制限なし'],
    [90, '1分30秒'],
    [45, '45秒'],
    [120, '2分'],
  ])('formatTurnLimit(%s) は %s', (sec, text) => {
    expect(formatTurnLimit(sec)).toBe(text);
  });

  test.each([
    [0, 5, 10],
    [20, 0, 600],
    [1, 30, 90],
    [Number.NaN, 30, 30],
  ])('clampTurnLimit(%s分, %s秒) は %s秒', (min, sec, out) => {
    expect(clampTurnLimit(min, sec)).toBe(out);
  });

  test('isTurnLimit は null と 10〜600 の整数だけを受け入れる', () => {
    for (const v of [null, 10, 600, 90]) expect(isTurnLimit(v)).toBe(true);
    for (const v of [9, 601, 30.5, '60', undefined]) expect(isTurnLimit(v)).toBe(false);
  });

  test('残り時間は m:ss で、秒は切り上げ', () => {
    expect(formatRemaining(42_300)).toBe('0:43');
    expect(formatRemaining(0)).toBe('0:00');
    expect(formatRemaining(-500)).toBe('0:00');
    expect(formatRemaining(90_000)).toBe('1:30');
  });
});
