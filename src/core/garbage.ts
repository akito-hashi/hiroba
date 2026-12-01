import { BALL_COLORS, type Board } from './board';
import { COLS, ROWS, type Cell, inBounds, step } from './grid';
import type { ChunkShape } from './resolve';
import { CHUNK_MIN_MS, CHUNK_MS_PER_2ROWS, type Step, pushSettle } from './script';

// 予告から何手後に降るか
export const GARBAGE_DELAY = 2;
// 1手で降るおじゃまの動きの合計時間の上限。超えるときは全体を同じ割合で速める
export const GARBAGE_BUDGET_MS = 4000;

export const CHUNK_SIZE: Record<ChunkShape, number> = { hexagon: 7, pyramid: 6, straight: 6, single: 1 };

function walk(start: Cell, dirs: number[]): Cell {
  return dirs.reduce((cell, d) => step(cell, d), start);
}

// 塊のボール位置。anchor はヘキサゴンなら中心、それ以外は左下。
export function chunkCells(shape: ChunkShape, anchor: Cell): Cell[] {
  switch (shape) {
    case 'hexagon':
      return [anchor, ...[0, 1, 2, 3, 4, 5].map((d) => step(anchor, d))];
    case 'pyramid':
      return [[], [0], [0, 0], [1], [1, 0], [1, 1]].map((dirs) => walk(anchor, dirs));
    case 'straight':
      return [0, 1, 2, 3, 4, 5].map((i) => ({ c: anchor.c + i, r: anchor.r }));
    case 'single':
      return [anchor];
  }
}

// 塊が盤面の一番上に収まるよう、anchor を置く段
const ANCHOR_ROW: Record<ChunkShape, number> = {
  hexagon: ROWS - 2,
  pyramid: ROWS - 3,
  straight: ROWS - 1,
  single: ROWS - 1,
};

type Pending = { chunks: ChunkShape[]; turnsLeft: number };

export class GarbageQueue {
  private pending: Pending[] = [];

  add(chunks: ChunkShape[]): void {
    if (chunks.length > 0) this.pending.push({ chunks: [...chunks], turnsLeft: GARBAGE_DELAY });
  }

  // 予告中の塊の数
  pendingTotal(): number {
    return this.pending.reduce((sum, p) => sum + p.chunks.length, 0);
  }

  // 自分の塊1つで、古い予告の塊を1つ打ち消す。打ち消しきれなかった分を返す。
  offset(attack: ChunkShape[]): ChunkShape[] {
    const rest = [...attack];
    while (rest.length > 0 && this.pending.length > 0) {
      rest.shift();
      const head = this.pending[0];
      head.chunks.shift();
      if (head.chunks.length === 0) this.pending.shift();
    }
    return rest;
  }

  // ピースを1つ置くたびに呼ぶ。時間切れの予告を盤面に降らせる。
  // steps を渡されたら、塊ごとに「形のまま落ちる」「崩れる」段階を積む。
  onPiecePlaced(board: Board, rng: () => number, steps?: Step[]): void {
    const from = steps?.length ?? 0;
    this.dropDue(board, rng, steps);
    if (!steps) return;
    const total = steps.slice(from).reduce((sum, s) => sum + s.ms, 0);
    if (total > GARBAGE_BUDGET_MS) for (const s of steps.slice(from)) s.ms *= GARBAGE_BUDGET_MS / total;
  }

  private dropDue(board: Board, rng: () => number, steps?: Step[]): void {
    const drop: ChunkShape[] = [];
    for (const p of this.pending) {
      p.turnsLeft--;
      if (p.turnsLeft <= 0) drop.push(...p.chunks);
    }
    this.pending = this.pending.filter((p) => p.turnsLeft > 0);
    // 塊が多いときは1つあたりの動きを速めて、全体が長くなりすぎないようにする
    const speed = Math.min(3, 1 + (drop.length - 1) * 0.25);
    // 形のある塊は1つずつ順に落とす。置ける場所がなくなったら、それ以上は置けない（どのみち負け）
    for (const shape of drop) {
      if (shape !== 'single' && !dropChunk(board, shape, rng, steps, speed)) return;
    }
    // 単体ボールは形がないので、まとめて上に置き、1つの段階でそれぞれ転がり落とす
    // 最上段に入りきらないときは、入る分ずつ何回かに分けて降らせる
    let singles = drop.filter((s) => s === 'single').length;
    while (singles > 0) {
      let placed = 0;
      while (singles > 0) {
        const tops = [...Array(COLS).keys()].map((c) => ({ c, r: ANCHOR_ROW.single })).filter((cell) => board.isEmpty(cell));
        if (tops.length === 0) break;
        board.set(tops[Math.floor(rng() * tops.length)], BALL_COLORS[Math.floor(rng() * BALL_COLORS.length)]);
        singles--;
        placed++;
      }
      if (placed === 0) return; // 置ける場所がない（どのみち負け）
      pushSettle(steps, board.settle(), board, speed);
    }
  }
}

// 一番上の空いている場所にランダムな列で塊を置き、形のまま真下へ落とす。
// 2段下（同じ列の真下）に全部置ける限り下げ、置けなくなったらそこから支えのない玉が崩れる。置けなければ false。
function dropChunk(board: Board, shape: ChunkShape, rng: () => number, steps: Step[] | undefined, speed: number): boolean {
  const r = ANCHOR_ROW[shape];
  const spots: Cell[][] = [];
  for (let c = 0; c < COLS; c++) {
    const cells = chunkCells(shape, { c, r });
    if (cells.every((cell) => inBounds(cell) && board.isEmpty(cell))) spots.push(cells);
  }
  if (spots.length === 0) return false;
  const cells = spots[Math.floor(rng() * spots.length)];
  const colors = cells.map(() => BALL_COLORS[Math.floor(rng() * BALL_COLORS.length)]);
  let rows = 0;
  const below = (n: number) => cells.map(({ c, r: cr }) => ({ c, r: cr - n }));
  while (below(rows + 2).every((cell) => inBounds(cell) && board.isEmpty(cell))) rows += 2;
  below(rows).forEach((cell, i) => board.set(cell, colors[i]));
  const fallMs = Math.max(CHUNK_MIN_MS, (rows / 2) * CHUNK_MS_PER_2ROWS);
  steps?.push({
    kind: 'chunkFall',
    balls: cells.map((cell, i) => ({ cell, color: colors[i] })),
    rows,
    ms: fallMs / speed,
    after: board.toArray(),
  });
  // 塊はだんだん速く落ちてくる（距離 ∝ t²）。当たった瞬間の速さのまま崩れ始める
  const endSpeed = (2 * rows * Math.sqrt(3)) / fallMs;
  pushSettle(steps, board.settle(), board, speed, endSpeed);
  return true;
}
