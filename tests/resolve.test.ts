import { Board, type Color } from '../src/core/board';
import { resolve } from '../src/core/resolve';
import { pathLength, rollMs, smoothPath } from '../src/core/motion';
import { CLEAR_MS, type Step, settleStep } from '../src/core/script';

function put(b: Board, color: Color, cells: [number, number][]) {
  cells.forEach(([c, r]) => b.set({ c, r }, color));
}

const times = <T>(x: T, n: number) => new Array<T>(n).fill(x);

describe('resolve', () => {
  test('役ができるとその色が盤上から全部消え、役の塊を送る', () => {
    const b = new Board();
    put(b, 'red', [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [9, 0]]);
    const result = resolve(b);
    expect(result.roles).toEqual(['straight']);
    expect(result.chunks).toEqual(times('straight', 2));
    expect(result.clearedCells).toHaveLength(7);
    expect(b.count()).toBe(0);
  });

  test('役なし7個なら単体ボール4個', () => {
    const b = new Board();
    put(b, 'red', [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [0, 1], [1, 1]]);
    const result = resolve(b);
    expect(result.roles).toEqual([]);
    expect(result.chunks).toEqual(times('single', 4));
    expect(result.chains).toBe(1);
  });

  test('連鎖の攻撃をまとめる', () => {
    const b = new Board();
    put(b, 'blue', [[1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [0, 4]]);
    put(b, 'red', [[0, 0], [0, 1], [1, 1], [0, 2], [1, 2], [0, 3]]);
    const result = resolve(b);
    // 1連鎖目: 赤6（役なし）=単体3、2連鎖目: 落ちた青で横一列 = ストレート
    expect(result.chains).toBe(2);
    expect(result.roles).toEqual(['straight']);
    expect(result.chunks).toEqual([...times('single', 3), ...times('straight', 2)]);
    expect(b.count()).toBe(0);
  });

  test('何も消えなければ攻撃なし', () => {
    const b = new Board();
    put(b, 'red', [[0, 0]]);
    expect(resolve(b)).toEqual({ chunks: [], chains: 0, roles: [], clearedCells: [] });
  });
});

describe('resolve の台本', () => {
  test('消える段階のあとに、落ちる段階が積まれ、最後の盤面は実際の盤面と同じ', () => {
    const b = new Board();
    put(b, 'red', [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [0, 2]]);
    put(b, 'blue', [[1, 2]]);
    const steps: Step[] = [];
    resolve(b, steps);
    expect(steps.map((s) => s.kind)).toEqual(['clear', 'settle']);
    const clear = steps[0];
    expect(clear.kind === 'clear' && clear.cells).toHaveLength(6);
    expect(clear.ms).toBe(CLEAR_MS);
    expect(steps.at(-1)!.after).toEqual(b.toArray());
  });

  test('連鎖が2回なら消える段階も2回', () => {
    const b = new Board();
    put(b, 'blue', [[1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [0, 4]]);
    put(b, 'red', [[0, 0], [0, 1], [1, 1], [0, 2], [1, 2], [0, 3]]);
    const steps: Step[] = [];
    resolve(b, steps);
    expect(steps.filter((s) => s.kind === 'clear')).toHaveLength(2);
    const second = steps.filter((s) => s.kind === 'clear')[1];
    expect(second.kind === 'clear' && second.roles).toEqual(['straight']);
  });

  test('転がる時間は、玉ごとの（動き出すまでの待ち ＋ 道すじを転がる時間）の一番遅いもの', () => {
    const b = new Board();
    const moves = [
      { color: 'red' as const, path: [{ c: 0, r: 4 }, { c: 0, r: 2 }, { c: 0, r: 0 }] },
      { color: 'blue' as const, path: [{ c: 3, r: 2 }, { c: 3, r: 0 }] },
    ];
    const expected = Math.max(
      0 + rollMs(pathLength(smoothPath(moves[0].path)), 0),
      30 + rollMs(pathLength(smoothPath(moves[1].path)), 0),
    );
    expect(settleStep(moves, b)?.ms).toBeCloseTo(expected);
    expect(settleStep(moves, b, 2)?.ms).toBeCloseTo(expected / 2);
    expect(settleStep([], b)).toBeNull();
  });
});
