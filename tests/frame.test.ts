import { Board } from '../src/core/board';
import type { Replay } from '../src/core/game';
import { COLS } from '../src/core/grid';
import { CLEAR_MS, type Step } from '../src/core/script';
import { approach, frameOf } from '../src/ui/frame';

const idx = (c: number, r: number) => r * COLS + c;

function replayOf(start: Board, step: Step, elapsed: number): Replay {
  return { start: start.toArray(), steps: [step], index: 0, elapsed };
}

describe('frameOf', () => {
  test('転がる途中の玉は道すじの途中にあり、行き先のマスはまだ空', () => {
    const before = new Board();
    before.set({ c: 2, r: 2 }, 'blue');
    const after = new Board();
    after.set({ c: 2, r: 0 }, 'blue');
    const step: Step = { kind: 'settle', moves: [{ color: 'blue', path: [{ c: 2, r: 2 }, { c: 2, r: 0 }] }], ms: 85, v0: 0, after: after.toArray() };
    const f = frameOf(replayOf(before, step, 42));
    // 終わった時点では、止まるマスにぴったり着いている
    expect(frameOf(replayOf(before, step, 85)).moving[0].at).toEqual({ x: 2, y: 0 });
    expect(f.cells[idx(2, 0)]).toBeNull();
    expect(f.cells[idx(2, 2)]).toBeNull();
    expect(f.moving).toHaveLength(1);
    expect(f.moving[0].at.y).toBeGreaterThan(0);
    expect(f.moving[0].at.y).toBeLessThan(2);
  });

  test('消える途中は、消える玉の進み具合が経過の割合', () => {
    const before = new Board();
    before.set({ c: 0, r: 0 }, 'red');
    const step: Step = { kind: 'clear', cells: [{ c: 0, r: 0 }], roles: [], ms: CLEAR_MS, after: new Board().toArray() };
    const f = frameOf(replayOf(before, step, CLEAR_MS / 2));
    expect(f.cells[idx(0, 0)]).toBe('red');
    expect(f.fading?.t).toBeCloseTo(0.5);
  });

  test('おじゃまの塊は、始めは元の位置、終わりは rows 段下', () => {
    const step: Step = { kind: 'chunkFall', balls: [{ cell: { c: 4, r: 16 }, color: 'red' }], rows: 10, ms: 850, after: new Board().toArray() };
    expect(frameOf(replayOf(new Board(), step, 0)).moving[0].at).toEqual({ x: 4, y: 16 });
    expect(frameOf(replayOf(new Board(), step, 850)).moving[0].at).toEqual({ x: 4, y: 6 });
  });

  test('着地の段階は、玉が from から to へ動く', () => {
    const step: Step = {
      kind: 'land',
      colors: ['red', 'red', 'red'],
      from: [{ c: 3, r: 10 }, { c: 4, r: 10 }, { c: 3, r: 11 }],
      to: [{ c: 3, r: 0 }, { c: 4, r: 0 }, { c: 3, r: 1 }],
      ms: 140,
      after: new Board().toArray(),
    };
    const f = frameOf(replayOf(new Board(), step, 70));
    expect(f.moving).toHaveLength(3);
    expect(f.moving[0].at.y).toBeLessThan(10);
    expect(f.moving[0].at.y).toBeGreaterThan(0);
  });
});

describe('即落としの始まり', () => {
  test('画面に出ていた位置（landFrom）から落ち始める', () => {
    const step: Step = {
      kind: 'land',
      colors: ['red', 'red', 'red'],
      from: [{ c: 3, r: 10 }, { c: 4, r: 10 }, { c: 3, r: 11 }],
      to: [{ c: 3, r: 0 }, { c: 4, r: 0 }, { c: 3, r: 1 }],
      ms: 140,
      after: new Board().toArray(),
    };
    const shown = [{ x: 3, y: 8.5 }, { x: 4, y: 8.5 }, { x: 3.5, y: 9.5 }];
    const f = frameOf(replayOf(new Board(), step, 0), shown);
    expect(f.moving.map((m) => m.at)).toEqual(shown);
  });
});

describe('approach', () => {
  test('行き過ぎず、十分な時間があれば行き先に着く', () => {
    const p = approach({ x: 0, y: 0 }, { x: 1, y: 0 }, 10, 24);
    expect(p.x).toBeCloseTo(0.24);
    expect(approach({ x: 0, y: 0 }, { x: 1, y: 0 }, 1000, 24)).toEqual({ x: 1, y: 0 });
  });
});
