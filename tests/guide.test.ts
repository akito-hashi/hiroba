import { Board, type Color } from '../src/core/board';
import { DANGER_ROW } from '../src/core/grid';
import { findGuides } from '../src/core/guide';
import { fillNoMatch } from './helpers';

function put(b: Board, color: Color, cells: [number, number][]) {
  cells.forEach(([c, r]) => b.set({ c, r }, color));
}

// 中心 (3,1) のヘキサゴンの輪のうち4つが赤。残りの (3,2),(4,2) が足りない
function nearHexagon(center: Color | null) {
  const b = new Board();
  put(b, 'red', [[2, 1], [4, 1], [3, 0], [4, 0]]);
  put(b, 'green', [[2, 0], [5, 0]]);
  if (center) b.set({ c: 3, r: 1 }, center);
  return b;
}

describe('findGuides', () => {
  test('あと2個でヘキサゴンになる場所を返す', () => {
    const guides = findGuides(nearHexagon('blue'));
    expect(guides[0]).toEqual({
      role: 'hexagon',
      color: 'red',
      missing: [
        { c: 3, r: 2 },
        { c: 4, r: 2 },
      ],
    });
  });

  test('足りない位置に支えがなければ返さない（ヘキサゴンの中心が空いている）', () => {
    expect(findGuides(nearHexagon(null)).some((g) => g.role === 'hexagon')).toBe(false);
  });

  test('形の中に別の色の玉があれば返さない', () => {
    const b = nearHexagon('blue');
    b.set({ c: 3, r: 2 }, 'blue');
    expect(findGuides(b).some((g) => g.role === 'hexagon' && g.color === 'red')).toBe(false);
  });

  test('危険ライン以上のマスを含む場所は返さない', () => {
    const b = new Board();
    fillNoMatch(b, 0, DANGER_ROW);
    for (let c = 0; c < 4; c++) b.set({ c, r: DANGER_ROW }, 'red');
    expect(findGuides(b).flatMap((g) => g.missing).some((cell) => cell.r >= DANGER_ROW)).toBe(false);
  });

  test('多くても3つ。足りない数が少ない順、同じなら ヘキサゴン・ピラミッド・ストレート の順', () => {
    const b = new Board();
    // 段0: 赤5個と空き1つ（あと1個でストレート）
    put(b, 'red', [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]]);
    // 右側: 中心 (7,1) のヘキサゴンの輪のうち4つが青（あと2個）
    put(b, 'green', [[6, 0], [7, 1]]);
    put(b, 'white', [[9, 0]]);
    put(b, 'blue', [[7, 0], [8, 0], [6, 1], [8, 1]]);
    const guides = findGuides(b);
    expect(guides).toHaveLength(3);
    expect(guides[0]).toMatchObject({ role: 'straight', color: 'red', missing: [{ c: 5, r: 0 }] });
    expect(guides[1]).toMatchObject({ role: 'hexagon', color: 'blue' });
    const counts = guides.map((g) => g.missing.length);
    expect([...counts].sort()).toEqual(counts);
    expect(findGuides(b, 1)).toHaveLength(1);
    // 同じ色・同じ足りない位置の組は1つだけ
    const keys = guides.map((g) => `${g.color}:${JSON.stringify(g.missing)}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
