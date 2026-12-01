import { DANGER_ROW } from '../src/core/grid';
import { findGroups } from '../src/core/match';
import { fillNoMatch } from './helpers';
import { FALL_INTERVAL_MS, Game } from '../src/core/game';
import { pieceCells } from '../src/core/piece';
import { LAND_MIN_MS, type Step } from '../src/core/script';

// 置いたあとの動きの再生を最後まで進める
const finish = (g: Game) => g.tick(60_000);

describe('Game', () => {
  test('0.8秒で1段（2段分）落ちる', () => {
    const g = new Game(1);
    const r0 = g.current.pivot.r;
    g.tick(FALL_INTERVAL_MS - 1);
    expect(g.current.pivot.r).toBe(r0);
    g.tick(1);
    expect(g.current.pivot.r).toBe(r0 - 2);
  });

  test('dt が大きくても1回でまとめて飛ばさない', () => {
    const g = new Game(1);
    const r0 = g.current.pivot.r;
    g.tick(10_000);
    expect(g.current.pivot.r).toBe(r0 - 2);
  });

  test('即落としで着地して次のピースが出る', () => {
    const g = new Game(1);
    const next = g.next;
    g.input('hardDrop');
    expect(g.board.count()).toBe(3);
    finish(g);
    expect(g.current.colors).toEqual(next);
    expect(g.status).toBe('playing');
  });

  test('左右移動と回転', () => {
    const g = new Game(1);
    const c0 = g.current.pivot.c;
    g.input('left');
    expect(g.current.pivot.c).toBe(c0 - 1);
    const rot0 = g.current.rot;
    g.input('rotateR');
    expect(g.current.rot).toBe((rot0 + 5) % 6);
  });

  test('消すと攻撃イベントが出る', () => {
    const g = new Game(1);
    [0, 1, 2].forEach((c) => g.board.set({ c, r: 0 }, 'red'));
    g.current = { colors: ['red', 'red', 'red'], pivot: { c: 3, r: 2 }, rot: 0 };
    g.input('hardDrop');
    finish(g);
    expect(g.drainEvents()).toContainEqual({ type: 'attack', chunks: ['single', 'single', 'single'] });
    expect(g.drainEvents()).toEqual([]);
  });

  test('消すと演出用に役と消えた位置が出る', () => {
    const g = new Game(1);
    [0, 1, 2].forEach((c) => g.board.set({ c, r: 0 }, 'red'));
    g.current = { colors: ['red', 'red', 'red'], pivot: { c: 3, r: 2 }, rot: 0 };
    g.input('hardDrop');
    finish(g);
    const cleared = g.drainEvents().find((e) => e.type === 'cleared');
    expect(cleared?.type === 'cleared' && cleared.cells).toHaveLength(6);
  });

  test('受けた攻撃は2手後に塊で降る', () => {
    const g = new Game(1);
    g.receiveAttack(['hexagon']);
    g.input('hardDrop');
    finish(g);
    expect(g.board.count()).toBe(3);
    g.input('hardDrop');
    expect(g.board.count()).toBe(3 + 3 + 7);
  });

  test('おじゃまで6つ繋がったら、その場で消えて受けた側の攻撃になる', () => {
    let counterAttacks = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const g = new Game(seed);
      g.receiveAttack([...new Array(3).fill('hexagon'), ...new Array(4).fill('pyramid')]);
      g.input('hardDrop');
      finish(g);
      g.drainEvents();
      g.input('hardDrop');
      finish(g);
      // 次の手を待たずに消えている
      expect(findGroups(g.board)).toEqual([]);
      if (g.drainEvents().some((e) => e.type === 'attack')) counterAttacks++;
    }
    expect(counterAttacks).toBeGreaterThan(0);
  });

  test('危険段まで積み上がったら負け', () => {
    const g = new Game(1);
    fillNoMatch(g.board, 0, DANGER_ROW);
    g.input('hardDrop');
    finish(g);
    expect(g.status).toBe('lost');
    expect(g.drainEvents()).toContainEqual({ type: 'lost' });
    // 負けた後は入力を受け付けない
    const before = pieceCells(g.current);
    g.input('left');
    expect(pieceCells(g.current)).toEqual(before);
  });

  test('同じシードなら同じピース列', () => {
    const a = new Game(7);
    const b = new Game(7);
    expect([a.current.colors, a.next]).toEqual([b.current.colors, b.next]);
  });

describe('置いたあとの動きの再生', () => {
  const redLine = (g: Game) => {
    [0, 1, 2].forEach((c) => g.board.set({ c, r: 0 }, 'red'));
    g.current = { colors: ['red', 'red', 'red'], pivot: { c: 3, r: 2 }, rot: 0 };
  };
  const total = (steps: Step[]) => steps.reduce((sum, s) => sum + s.ms, 0);

  test('即落としすると再生中になり、再生中の入力では盤も玉も変わらない', () => {
    const g = new Game(1);
    g.input('hardDrop');
    expect(g.isReplaying()).toBe(true);
    const board = g.board.toArray();
    const cur = pieceCells(g.current);
    g.input('left');
    g.input('rotateL');
    g.input('hardDrop');
    expect(g.board.toArray()).toEqual(board);
    expect(pieceCells(g.current)).toEqual(cur);
  });

  test('消える段階に来るまで、攻撃も消える知らせも出ない', () => {
    const g = new Game(1);
    redLine(g);
    g.input('hardDrop');
    expect(g.drainEvents().map((e) => e.type)).toEqual(['locked']);
    const steps = g.replay!.steps;
    const clearAt = steps.findIndex((s) => s.kind === 'clear');
    const before = steps.slice(0, clearAt).reduce((sum, s) => sum + s.ms, 0);
    if (before > 0) {
      g.tick(before - 1);
      expect(g.drainEvents()).toEqual([]);
    }
    g.tick(1);
    expect(g.drainEvents().map((e) => e.type)).toEqual(['cleared', 'attack']);
  });

  test('再生が終わると次の玉が出る', () => {
    const g = new Game(1);
    const next = g.next;
    g.input('hardDrop');
    g.tick(total(g.replay!.steps));
    expect(g.isReplaying()).toBe(false);
    expect(g.current.colors).toEqual(next);
  });

  test('負けは再生が終わるまで出ない', () => {
    const g = new Game(1);
    fillNoMatch(g.board, 0, DANGER_ROW);
    g.input('hardDrop');
    expect(g.status).toBe('playing');
    expect(g.drainEvents().some((e) => e.type === 'lost')).toBe(false);
    finish(g);
    expect(g.drainEvents()).toContainEqual({ type: 'lost' });
  });

  test('大きな dt を1回渡しても、最後まで進んで知らせが順に出る', () => {
    const g = new Game(1);
    redLine(g);
    g.input('hardDrop');
    g.tick(1_000_000);
    expect(g.isReplaying()).toBe(false);
    expect(g.drainEvents().map((e) => e.type)).toEqual(['locked', 'cleared', 'attack']);
  });

  test('ピラミッド4つと単体ボール8個を受けても、1手の再生は6秒以内', () => {
    const g = new Game(1);
    g.receiveAttack([...new Array(4).fill('pyramid'), ...new Array(8).fill('single')]);
    g.input('hardDrop');
    finish(g);
    g.input('hardDrop');
    expect(total(g.replay!.steps)).toBeLessThanOrEqual(6000);
  });

  test('おじゃまで偶然6つ繋がったとき、その消える段階はおじゃまの段階より後ろ', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const g = new Game(seed);
      g.receiveAttack([...new Array(3).fill('hexagon'), ...new Array(4).fill('pyramid')]);
      g.input('hardDrop');
      finish(g);
      g.input('hardDrop');
      const steps = g.replay!.steps;
      const lastFall = steps.map((s) => s.kind).lastIndexOf('chunkFall');
      const clears = steps.map((s, i) => (s.kind === 'clear' ? i : -1)).filter((i) => i > 0);
      if (clears.some((i) => i > lastFall)) return;
    }
    throw new Error('おじゃまのあとに消える段階が1度も出なかった');
  });

  test('着地している玉の落下の進み具合は 0', () => {
    const g = new Game(1);
    g.tick(FALL_INTERVAL_MS / 2);
    expect(g.fallProgress()).toBeCloseTo(0.5);
    g.current = { ...g.current, pivot: { c: g.current.pivot.c, r: 1 } };
    expect(g.fallProgress()).toBe(0);
  });

  test('再生中に見せる盤面は、直前に終わった段階の盤面', () => {
    const g = new Game(1);
    redLine(g);
    const start = g.board.toArray();
    g.input('hardDrop');
    expect(g.displayCells()).toEqual(start);
    finish(g);
    expect(g.displayCells()).toEqual(g.board.toArray());
  });
});

  test('自然に着地しても、着地の段階には短い時間がある（画面の玉が飛ばない）', () => {
    const g = new Game(1);
    for (let i = 0; i < 40 && !g.isReplaying(); i++) g.tick(FALL_INTERVAL_MS);
    expect(g.replay!.steps[0].kind).toBe('land');
    expect(g.replay!.steps[0].ms).toBeGreaterThanOrEqual(LAND_MIN_MS);
  });
});
