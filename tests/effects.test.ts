import { EFFECT_MS, Effects } from '../src/ui/effects';

const cells = [{ c: 0, r: 0 }];

describe('Effects', () => {
  test('役ができたらテロップを出し、時間が経つと消える', () => {
    const fx = new Effects();
    fx.add(cells, ['hexagon'], 1000);
    const [e] = fx.active(1000);
    expect(e.label).toBe('ヘキサゴン！');
    expect(e.progress).toBe(0);
    expect(fx.active(1000 + EFFECT_MS / 2)[0].progress).toBeCloseTo(0.5);
    expect(fx.active(1000 + EFFECT_MS)).toEqual([]);
  });

  test('役なしは光るだけでテロップなし', () => {
    const fx = new Effects();
    fx.add(cells, [], 0);
    expect(fx.active(0)[0].label).toBeNull();
  });

  test('役が複数なら一番強い役を表示', () => {
    const fx = new Effects();
    fx.add(cells, ['straight', 'hexagon', 'pyramid'], 0);
    expect(fx.active(0)[0].label).toBe('ヘキサゴン！');
  });
});
