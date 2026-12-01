import { DEFAULT_WINS, MAX_WINS, MIN_WINS, Score, isWinsTarget } from '../src/core/score';

describe('Score', () => {
  test('最初は2本先取', () => {
    expect(DEFAULT_WINS).toBe(2);
    const s = new Score();
    s.record(0);
    expect(s.winner()).toBeNull();
    s.record(0);
    expect(s.winner()).toBe(0);
  });

  test('1本先取なら1勝で決着', () => {
    const s = new Score(1);
    s.record('draw');
    expect(s.winner()).toBeNull();
    s.record(1);
    expect(s.winner()).toBe(1);
  });

  test('勝利数は1〜5の整数', () => {
    expect([MIN_WINS, MAX_WINS]).toEqual([1, 5]);
    for (const v of [1, 3, 5]) expect(isWinsTarget(v)).toBe(true);
    for (const v of [0, 6, 2.5, '3', undefined]) expect(isWinsTarget(v)).toBe(false);
  });
});
