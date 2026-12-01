import { BALL_COLORS, Board } from '../src/core/board';
import { CHUNK_SIZE, GARBAGE_BUDGET_MS, GarbageQueue, chunkCells } from '../src/core/garbage';
import { neighbors } from '../src/core/grid';
import { detectRole } from '../src/core/match';
import { createRng } from '../src/core/rng';
import { CHUNK_MS_PER_2ROWS, type Step } from '../src/core/script';
import { fillNoMatch } from './helpers';

const rng = () => createRng(1);

describe('chunkCells', () => {
  test('塊の形は役と同じ形', () => {
    const anchor = { c: 4, r: 8 };
    expect(detectRole(chunkCells('hexagon', anchor))).toBe('hexagon');
    expect(detectRole(chunkCells('pyramid', anchor))).toBe('pyramid');
    expect(detectRole(chunkCells('straight', anchor))).toBe('straight');
    expect(chunkCells('single', anchor)).toEqual([anchor]);
  });

  test('ヘキサゴンの塊は輪6個と中心1個', () => {
    const cells = chunkCells('hexagon', { c: 4, r: 8 });
    expect(cells).toHaveLength(CHUNK_SIZE.hexagon);
    expect(cells).toEqual(expect.arrayContaining([{ c: 4, r: 8 }, ...neighbors({ c: 4, r: 8 })]));
  });
});

describe('GarbageQueue', () => {
  test('予告は2手目で、色付きの塊として降る', () => {
    const b = new Board();
    const q = new GarbageQueue();
    q.add(['hexagon', 'hexagon']);
    q.onPiecePlaced(b, rng());
    expect(b.count()).toBe(0);
    expect(q.pendingTotal()).toBe(2);
    q.onPiecePlaced(b, rng());
    expect(b.count()).toBe(14);
    expect(q.pendingTotal()).toBe(0);
    expect([...b.filled()].every((c) => BALL_COLORS.includes(b.get(c)!))).toBe(true);
  });

  test('自分の塊1つで予告の塊を1つ打ち消し、余りを返す', () => {
    const q = new GarbageQueue();
    q.add(['pyramid', 'pyramid', 'pyramid']);
    expect(q.offset(['single', 'single'])).toEqual([]);
    expect(q.pendingTotal()).toBe(1);
    expect(q.offset(['straight', 'straight'])).toEqual(['straight']);
    expect(q.pendingTotal()).toBe(0);
  });

  test('盤面が満杯なら、大量のおじゃまでもすぐ終わる', () => {
    const b = new Board();
    fillNoMatch(b, 0, 18);
    const q = new GarbageQueue();
    q.add(new Array(100_000).fill('hexagon'));
    q.onPiecePlaced(b, rng());
    const t = performance.now();
    q.onPiecePlaced(b, rng());
    expect(performance.now() - t).toBeLessThan(100);
  });

  test('満杯近くに降れば負けの状態になる', () => {
    const b = new Board();
    fillNoMatch(b, 0, 15);
    const q = new GarbageQueue();
    q.add(['straight']);
    q.onPiecePlaced(b, rng());
    q.onPiecePlaced(b, rng());
    expect(b.isOverLine()).toBe(true);
  });
});

describe('おじゃまは形のまま落ちてから崩れる', () => {
  function dropOnce(b: Board, chunks: Parameters<GarbageQueue['add']>[0]) {
    const q = new GarbageQueue();
    q.add(chunks);
    q.onPiecePlaced(b, rng());
    const steps: Step[] = [];
    q.onPiecePlaced(b, rng(), steps);
    return steps;
  }

  test('空の盤のヘキサゴンは、形を保ったまま14段落ちてから崩れる', () => {
    const b = new Board();
    const steps = dropOnce(b, ['hexagon']);
    const fall = steps[0];
    expect(fall.kind).toBe('chunkFall');
    if (fall.kind !== 'chunkFall') return;
    expect(fall.rows).toBe(14);
    expect(fall.balls).toHaveLength(7);
    expect(detectRole(fall.balls.map((x) => x.cell))).toBe('hexagon');
    expect(fall.ms).toBe(7 * CHUNK_MS_PER_2ROWS);
    expect(steps[1].kind).toBe('settle');
    expect(b.count()).toBe(7);
    expect(steps.at(-1)!.after).toEqual(b.toArray());
  });

  test('空の盤のストレートは、最後に段0へ横一列に並ぶ', () => {
    const b = new Board();
    dropOnce(b, ['straight']);
    const row0 = [...b.filled()].filter((c) => c.r === 0);
    expect(row0).toHaveLength(6);
    expect(b.count()).toBe(6);
  });

  test('積まれた玉に当たる高さで止まる', () => {
    const b = new Board();
    fillNoMatch(b, 0, 4);
    const steps = dropOnce(b, ['pyramid']);
    const fall = steps.find((s) => s.kind === 'chunkFall');
    expect(fall?.kind === 'chunkFall' && fall.rows).toBe(10);
  });

  test('塊が2つなら順に落ち、1つあたりの時間は 1/1.25 になる', () => {
    const b = new Board();
    const steps = dropOnce(b, ['hexagon', 'hexagon']);
    const falls = steps.filter((s) => s.kind === 'chunkFall');
    expect(falls).toHaveLength(2);
    expect(steps[0].kind).toBe('chunkFall');
    expect(steps.indexOf(falls[1])).toBeGreaterThan(1);
    expect(falls[0].ms).toBeCloseTo((7 * CHUNK_MS_PER_2ROWS) / 1.25);
  });

  test('単体ボールは形がないので、まとめて1つの段階で転がり落ちる', () => {
    const b = new Board();
    const steps = dropOnce(b, new Array(8).fill('single'));
    expect(steps.map((s) => s.kind)).toEqual(['settle']);
    expect(b.count()).toBe(8);
  });

  test('単体ボールが最上段に収まらない数でも、全部降る', () => {
    const b = new Board();
    dropOnce(b, new Array(20).fill('single'));
    expect(b.count()).toBe(20);
  });

  test('大量のおじゃまでも、おじゃまの動きは合わせて4秒以内', () => {
    const b = new Board();
    const steps = dropOnce(b, [...new Array(12).fill('pyramid'), ...new Array(20).fill('single')]);
    expect(steps.reduce((sum, s) => sum + s.ms, 0)).toBeLessThanOrEqual(GARBAGE_BUDGET_MS + 1e-6);
  });

  test('塊が当たった直後の崩れは、塊の最後の速さのまま転がり始める', () => {
    const b = new Board();
    const steps = dropOnce(b, ['hexagon']);
    const fall = steps[0];
    const crumble = steps[1];
    if (fall.kind !== 'chunkFall' || crumble.kind !== 'settle') throw new Error('段階の並びが違う');
    expect(crumble.v0).toBeCloseTo((2 * fall.rows * Math.sqrt(3)) / (7 * CHUNK_MS_PER_2ROWS));
  });
});
