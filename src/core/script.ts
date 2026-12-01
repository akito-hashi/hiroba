import type { Board, Color, Move } from './board';
import type { Cell } from './grid';
import type { Role } from './match';
import { rollTotalMs } from './motion';

// 置いたあとの盤の動きを、画面で順に再生するための「台本」。
// 結果はロジックが一瞬で確定させ、台本はその記録にすぎない（別の計算はしない）。
// after は、その段階が終わった時点の盤面の写し。
export type Step =
  // 操作中の玉が、着地する位置まで落ちる
  | { kind: 'land'; colors: [Color, Color, Color]; from: Cell[]; to: Cell[]; ms: number; after: (Color | null)[] }
  // 支えのない玉が、道すじに沿って転がり落ちる。v0 は転がり始めの速さ（おじゃまの塊が当たった直後など）
  | { kind: 'settle'; moves: Move[]; v0: number; ms: number; after: (Color | null)[] }
  // 6つ以上つながった玉が光って消える
  | { kind: 'clear'; cells: Cell[]; roles: Role[]; ms: number; after: (Color | null)[] }
  // おじゃまの塊が形のまま rows 段落ちる
  | { kind: 'chunkFall'; balls: { cell: Cell; color: Color }[]; rows: number; ms: number; after: (Color | null)[] };

// 動きの速さ（見本 six-motion.html と同じ）
export const CLEAR_MS = 650;
export const CHUNK_MS_PER_2ROWS = 170;
export const CHUNK_MIN_MS = 300;
export const LAND_MS_PER_ROW = 14;
// 着地の段階の最短時間。画面の玉が論理の位置より遅れていても、飛ばずに着地まで動かす
export const LAND_MIN_MS = 60;

// 転がる段階。動いた玉がなければ null。speed で割って速める（おじゃまが多いとき）
export function settleStep(moves: Move[], board: Board, speed = 1, v0 = 0): Step | null {
  if (moves.length === 0) return null;
  return { kind: 'settle', moves, v0, ms: rollTotalMs(moves, v0) / speed, after: board.toArray() };
}

export function pushSettle(steps: Step[] | undefined, moves: Move[], board: Board, speed = 1, v0 = 0): void {
  const step = steps && settleStep(moves, board, speed, v0);
  if (step) steps.push(step);
}
