import { BALL_COLORS, Board, type Color } from './board';
import { GarbageQueue } from './garbage';
import { type Piece, canPlace, moveDown, moveH, pieceCells, rotate, spawnPiece } from './piece';
import type { Cell } from './grid';
import type { Role } from './match';
import { type ChunkShape, type ResolveResult, resolve } from './resolve';
import { createRng } from './rng';
import { LAND_MIN_MS, LAND_MS_PER_ROW, type Step } from './script';

export const FALL_INTERVAL_MS = 800;
const SOFT_DROP_FACTOR = 20;
// タブが裏に回って戻ったときなどに、一気に何段も落ちないよう上限を設ける
const MAX_DT_MS = FALL_INTERVAL_MS;

export type Action = 'left' | 'right' | 'rotateL' | 'rotateR' | 'hardDrop' | 'softDropOn' | 'softDropOff';
export type GameEvent =
  | { type: 'locked' }
  // 消える段階の再生が始まったとき（演出用）
  | { type: 'cleared'; cells: Cell[]; roles: Role[] }
  | { type: 'attack'; chunks: ChunkShape[] }
  | { type: 'lost' };
export type Triple = [Color, Color, Color];

// 置いたあとの動きの再生。start は置く前の盤面、index は再生中の段階、elapsed はその段階の経過時間
export type Replay = { start: (Color | null)[]; steps: Step[]; index: number; elapsed: number };

function dropToBottom(piece: Piece, board: Board): Piece {
  let p = piece;
  let moved = moveDown(p, board);
  while (moved) {
    p = moved;
    moved = moveDown(p, board);
  }
  return p;
}

function placeAndResolve(board: Board, piece: Piece): ResolveResult {
  pieceCells(piece).forEach((cell, i) => board.set(cell, piece.colors[i]));
  return resolve(board);
}

// 盤面を変えずに「その位置から即落としした結果」を試す（CPU の読み用）
export function simulatePlacement(board: Board, piece: Piece): { board: Board; result: ResolveResult } {
  const copy = board.clone();
  const result = placeAndResolve(copy, dropToBottom(piece, copy));
  return { board: copy, result };
}

// プレイヤー1人分の盤面と進行
export class Game {
  board = new Board();
  garbage = new GarbageQueue();
  current: Piece;
  next: Triple;
  status: 'playing' | 'lost' = 'playing';
  private rng: () => number;
  // おじゃまの色はピース列と別の乱数にする（受けた攻撃で相手とピース列がずれないように）
  private garbageRng: () => number;
  // 再生中は操作を受け付けず、終わってから次の玉を出す
  replay: Replay | null = null;
  private fallTimer = 0;
  private softDrop = false;
  private events: GameEvent[] = [];
  // 段階の再生が始まったときに出す知らせ（段階の番号ごと）
  private stepEvents = new Map<number, GameEvent[]>();

  constructor(seed: number) {
    this.rng = createRng(seed);
    this.garbageRng = createRng(seed ^ 0x9a7b);
    this.current = spawnPiece(this.randomTriple());
    this.next = this.randomTriple();
  }

  private randomTriple(): Triple {
    const pick = () => BALL_COLORS[Math.floor(this.rng() * BALL_COLORS.length)];
    return [pick(), pick(), pick()];
  }

  isReplaying(): boolean {
    return this.replay !== null;
  }

  // 画面に出す盤面。再生中は直前に終わった段階の盤面（相手に送る盤面にも使う）
  displayCells(): (Color | null)[] {
    const rp = this.replay;
    if (!rp) return this.board.toArray();
    return rp.index === 0 ? rp.start : rp.steps[rp.index - 1].after;
  }

  // 次の1段落下までの進み具合（0〜1）。真下に落ちられないときは 0
  fallProgress(): number {
    if (this.status !== 'playing' || this.replay || !moveDown(this.current, this.board)) return 0;
    return Math.min(1, this.fallTimer / this.fallInterval());
  }

  private fallInterval(): number {
    return this.softDrop ? FALL_INTERVAL_MS / SOFT_DROP_FACTOR : FALL_INTERVAL_MS;
  }

  input(action: Action): void {
    if (this.status !== 'playing') return;
    // 再生中は、押しっぱなしの速く落とすの状態だけ受け付ける
    if (this.replay && action !== 'softDropOn' && action !== 'softDropOff') return;
    switch (action) {
      case 'left':
      case 'right':
        this.current = moveH(this.current, action === 'left' ? -1 : 1, this.board) ?? this.current;
        break;
      case 'rotateL':
        this.current = rotate(this.current, 1, this.board);
        break;
      case 'rotateR':
        this.current = rotate(this.current, -1, this.board);
        break;
      case 'hardDrop':
        this.lock(dropToBottom(this.current, this.board));
        break;
      case 'softDropOn':
      case 'softDropOff':
        this.softDrop = action === 'softDropOn';
        break;
    }
  }

  tick(dtMs: number): void {
    if (this.status !== 'playing') return;
    // 再生は経過時間をそのまま使う（裏のタブから戻ったときは、段階を飛ばして最後まで進める）
    if (this.replay) return this.advanceReplay(dtMs);
    this.fallTimer += Math.min(dtMs, MAX_DT_MS);
    if (this.fallTimer < this.fallInterval()) return;
    this.fallTimer = 0;
    const moved = moveDown(this.current, this.board);
    if (moved) this.current = moved;
    else this.lock(this.current);
  }

  private advanceReplay(dtMs: number): void {
    const rp = this.replay!;
    rp.elapsed += dtMs;
    while (rp.index < rp.steps.length && rp.elapsed >= rp.steps[rp.index].ms) {
      rp.elapsed -= rp.steps[rp.index].ms;
      rp.index++;
      this.enterStep(rp.index);
    }
    if (rp.index >= rp.steps.length) this.finishReplay();
  }

  private enterStep(index: number): void {
    this.events.push(...(this.stepEvents.get(index) ?? []));
    this.stepEvents.delete(index);
  }

  receiveAttack(chunks: ChunkShape[]): void {
    this.garbage.add(chunks);
  }

  drainEvents(): GameEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  // 消える処理の結果を、その消える段階の再生が始まったときに出す知らせとして登録する
  private reportClear(result: ResolveResult, steps: Step[], from: number): void {
    if (result.chains === 0) return;
    const clears = steps.map((s, i) => (i >= from && s.kind === 'clear' ? i : -1)).filter((i) => i >= 0);
    for (const i of clears) {
      const s = steps[i];
      if (s.kind === 'clear') this.addStepEvent(i, { type: 'cleared', cells: s.cells, roles: s.roles });
    }
    // 予告の打ち消しは置いた時点で決める。相手への攻撃は最初に消える段階で届ける
    const attack = this.garbage.offset(result.chunks);
    if (attack.length > 0) this.addStepEvent(clears[0], { type: 'attack', chunks: attack });
  }

  private addStepEvent(index: number, e: GameEvent): void {
    const list = this.stepEvents.get(index) ?? [];
    list.push(e);
    this.stepEvents.set(index, list);
  }

  // landed: 着地した位置の玉。結果はここで確定させ、動きは台本として再生する
  private lock(landed: Piece): void {
    this.events.push({ type: 'locked' });
    const start = this.board.toArray();
    const steps: Step[] = [];
    pieceCells(landed).forEach((cell, i) => this.board.set(cell, landed.colors[i]));
    const rows = this.current.pivot.r - landed.pivot.r;
    steps.push({
      kind: 'land',
      colors: landed.colors,
      from: pieceCells(this.current),
      to: pieceCells(landed),
      ms: Math.max(LAND_MIN_MS, rows * LAND_MS_PER_ROW),
      after: this.board.toArray(),
    });
    this.current = landed;
    let from = steps.length;
    this.reportClear(resolve(this.board, steps), steps, from);
    this.garbage.onPiecePlaced(this.board, this.garbageRng, steps);
    // おじゃまが崩れて偶然6つ繋がったら、その場で消して受けた側の攻撃にする
    from = steps.length;
    this.reportClear(resolve(this.board, steps), steps, from);
    this.fallTimer = 0;
    this.replay = { start, steps, index: 0, elapsed: 0 };
    this.enterStep(0);
  }

  // 再生が終わったら、負けを判定して次の玉を出す
  private finishReplay(): void {
    this.replay = null;
    this.stepEvents.clear();
    this.fallTimer = 0;
    this.current = spawnPiece(this.next);
    this.next = this.randomTriple();
    if (this.board.isOverLine() || !canPlace(this.current, this.board)) {
      this.status = 'lost';
      this.events.push({ type: 'lost' });
    }
  }
}
