import type { Color, Move } from '../core/board';
import type { Replay } from '../core/game';
import { COLS, type Cell, type Point, toPoint } from '../core/grid';
import { moveShape, pointAt, rollDistance, rollMs, rollTotalMs, startDelays } from '../core/motion';

// 再生中の1コマ: 止まっている玉の盤面、動いている玉の途中の位置、消えかけの玉
export type Frame = {
  cells: (Color | null)[];
  moving: { color: Color; at: Point }[];
  fading: { cells: Cell[]; t: number } | null;
};

const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

// 転がる玉: 下の玉に合わせて動き出し、一定の加速で、角を丸めた道すじを転がる
function rolling(moves: Move[], v0: number, elapsed: number, ms: number): { color: Color; at: Point }[] {
  const raw = rollTotalMs(moves, v0);
  // おじゃまが多いときは段階ごと速めてあるので、同じ割合で時間を伸ばして見る
  const local = ms > 0 ? (elapsed / ms) * raw : raw;
  const delays = startDelays(moves);
  return moves.map((m, i) => {
    const { points, length } = moveShape(m);
    const dur = rollMs(length, v0);
    const t = local - delays[i];
    if (t >= dur) return { color: m.color, at: { ...points[points.length - 1] } };
    return { color: m.color, at: pointAt(points, rollDistance(Math.max(0, t), v0)) };
  });
}

// landFrom: 再生が始まる直前に画面に出ていた操作中の玉の位置。着地の動きをそこから始める
export function frameOf(rp: Replay, landFrom?: Point[] | null): Frame {
  const before = rp.index === 0 ? rp.start : rp.steps[rp.index - 1].after;
  const step = rp.steps[rp.index];
  if (!step) return { cells: before, moving: [], fading: null };
  const t = step.ms > 0 ? clamp01(rp.elapsed / step.ms) : 1;
  switch (step.kind) {
    case 'land':
      // 着地まで、だんだん速く落ちる
      return {
        cells: before,
        moving: step.to.map((to, i) => {
          const start = landFrom?.length === step.to.length ? landFrom[i] : toPoint(step.from[i]);
          return { color: step.colors[i], at: lerp(start, toPoint(to), t * t) };
        }),
        fading: null,
      };
    case 'settle': {
      const cells = [...step.after];
      for (const m of step.moves) {
        const end = m.path[m.path.length - 1];
        cells[end.r * COLS + end.c] = null;
      }
      return { cells, moving: rolling(step.moves, step.v0, rp.elapsed, step.ms), fading: null };
    }
    case 'clear':
      return { cells: before, moving: [], fading: { cells: step.cells, t } };
    case 'chunkFall':
      return {
        cells: before,
        moving: step.balls.map((b) => {
          const p = toPoint(b.cell);
          return { color: b.color, at: { x: p.x, y: p.y - step.rows * t * t } };
        }),
        fading: null,
      };
  }
}

// 操作中の玉の表示位置を、目標の位置へなめらかに近づける（行き過ぎない）
export function approach(from: Point, to: Point, dtMs: number, cellsPerSec = 24): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  const stepLen = (cellsPerSec * dtMs) / 1000;
  if (dist <= stepLen || dist === 0) return { ...to };
  return { x: from.x + (dx / dist) * stepLen, y: from.y + (dy / dist) * stepLen };
}
