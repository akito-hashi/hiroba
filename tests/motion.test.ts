import { GRAVITY, ROLL_STAGGER_MS, pathLength, pointAt, rollDistance, rollMs, rollTotalMs, smoothPath, startDelays } from '../src/core/motion';
import type { Move } from '../src/core/board';

const path = [
  { c: 2, r: 6 },
  { c: 2, r: 4 },
  { c: 2, r: 3 },
  { c: 2, r: 2 },
  { c: 2, r: 0 },
];

describe('motion', () => {
  test('角を丸めても、始めと終わりは元のマスの位置のまま', () => {
    const pts = smoothPath(path);
    expect(pts[0]).toEqual({ x: 2, y: 6 });
    expect(pts.at(-1)).toEqual({ x: 2, y: 0 });
    expect(pts.length).toBeGreaterThan(path.length);
  });

  test('長さは、横1マス=2、縦1段=√3（玉の半径を1として）', () => {
    expect(pathLength([{ x: 0, y: 0 }, { x: 1, y: 0 }])).toBeCloseTo(2);
    expect(pathLength([{ x: 0, y: 2 }, { x: 0, y: 0 }])).toBeCloseTo(2 * Math.sqrt(3));
  });

  test('rollMs だけ進むと、ちょうどその長さを進む', () => {
    for (const v0 of [0, 0.03]) expect(rollDistance(rollMs(7, v0), v0)).toBeCloseTo(7);
    // 斜めに1段（長さ2）を止まった状態から転がると約110ms
    expect(rollMs(2, 0)).toBeGreaterThan(100);
    expect(rollMs(2, 0)).toBeLessThan(120);
    expect(GRAVITY).toBe(3.3e-4);
  });

  test('同じ時間ずつ進めると、進む長さがだんだん増える（加速）', () => {
    const d = [10, 20, 30].map((t) => rollDistance(t, 0));
    expect(d[2] - d[1]).toBeGreaterThan(d[1] - d[0]);
  });

  test('始めの速さがあれば、動き始めた直後から進んでいる', () => {
    expect(rollDistance(10, 0.03)).toBeGreaterThan(0.25);
  });

  test('pointAt は長さの位置の点。長さを超えたら最後の点', () => {
    const pts = [{ x: 0, y: 0 }, { x: 1, y: 0 }];
    expect(pointAt(pts, 1).x).toBeCloseTo(0.5);
    expect(pointAt(pts, 99)).toEqual({ x: 1, y: 0 });
  });
});

describe('startDelays', () => {
  test('縦に重なった玉は、上の玉が下の玉より30ms遅れて動き出す', () => {
    const moves: Move[] = [
      { color: 'red', path: [{ c: 3, r: 2 }, { c: 3, r: 0 }] },
      { color: 'blue', path: [{ c: 3, r: 4 }, { c: 3, r: 2 }] },
    ];
    expect(startDelays(moves)).toEqual([0, ROLL_STAGGER_MS]);
  });

  test('離れた玉は、どちらもすぐ動き出す', () => {
    const moves: Move[] = [
      { color: 'red', path: [{ c: 1, r: 2 }, { c: 1, r: 0 }] },
      { color: 'blue', path: [{ c: 7, r: 2 }, { c: 7, r: 0 }] },
    ];
    expect(startDelays(moves)).toEqual([0, 0]);
  });

  test('3段に重なれば待ちも重なる。段階の時間は待ちを含めた一番遅いもの', () => {
    const moves: Move[] = [
      { color: 'red', path: [{ c: 3, r: 2 }, { c: 3, r: 0 }] },
      { color: 'blue', path: [{ c: 3, r: 4 }, { c: 3, r: 2 }] },
      { color: 'green', path: [{ c: 3, r: 6 }, { c: 3, r: 4 }] },
    ];
    expect(startDelays(moves)).toEqual([0, 30, 60]);
    expect(rollTotalMs(moves, 0)).toBeCloseTo(60 + rollMs(2 * Math.sqrt(3), 0));
  });

  test('同じマスを通る玉は、先の玉より30ms遅れて動き出す（途中で重ならない）', () => {
    const moves: Move[] = [
      { color: 'red', path: [{ c: 0, r: 2 }, { c: 0, r: 1 }, { c: 1, r: 0 }] },
      { color: 'blue', path: [{ c: 1, r: 2 }, { c: 0, r: 1 }] },
    ];
    expect(startDelays(moves)).toEqual([0, ROLL_STAGGER_MS]);
  });
});
