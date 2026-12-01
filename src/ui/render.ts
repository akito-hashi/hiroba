import type { Color } from '../core/board';
import type { Triple } from '../core/game';
import { COLS, DANGER_ROW, ROWS, type Cell, type Point, rowWidth, toPoint } from '../core/grid';
import type { Guide } from '../core/guide';
import type { ActiveEffect } from './effects';

// 描画に必要な最小限の情報。ローカルの Game からもネット越しの盤面からも作れる。
// piece・moving の位置は連続座標（マスの間も描ける）
export type BoardView = {
  cells: (Color | null)[];
  piece: { points: Point[]; colors: Triple } | null;
  next: Triple;
  pending: number;
  label: string;
  wins: number;
  // 何本先取か。0 なら勝ち数の行を出さない（練習）
  winsTarget: number;
  effects: ActiveEffect[];
  // 置いたあとの動きの再生中に動いている玉と、消えかけの玉
  moving?: { color: Color; at: Point }[];
  fading?: { cells: Cell[]; t: number } | null;
  // 自分の盤にだけ出す、役のガイド
  guides?: Guide[];
};


const R = 15;
const ROW_H = R * Math.sqrt(3);
export const BOARD_W = COLS * R * 2;
export const BOARD_H = (ROWS - 1) * ROW_H + R * 2;
export const PANEL_W = BOARD_W + 96;

// カフェに置いたゲーム機: 暗い画面を、木の筐体と真鍮の縁で囲む
const WOOD = '#5a3416';
const WOOD_DARK = '#3a220e';
const BRASS = '#c9a26b';
const PLAQUE = '#2a2238';
const PAPER_TEXT = '#f3e6c6';
const GOLD = '#ffc94a';
const AMBER = '#f0b43c';
const FONT = '"M PLUS Rounded 1c", "Hiragino Sans", "Yu Gothic", sans-serif';

// 無地の玉。色相と明るさを離した6色（赤・黄・緑・青・紫・白）
const BASE: Record<Color, string> = {
  red: '#ff4a5a',
  blue: '#3a7bff',
  white: '#eef0f6',
  green: '#2fc49a',
  purple: '#c9a0ff',
  yellow: '#ffd93a',
};

// 勝ち数を、先取に必要な数（target）の丸で表す（0勝でも丸を出す）
export function winsMarks(wins: number, target: number): string {
  const n = Math.min(Math.max(0, wins), target);
  return '●'.repeat(n) + '○'.repeat(target - n);
}

// 玉のまわりのうっすらした光の分だけ、絵を大きめに作る
const GLOW = 4;
const spriteCache = new Map<string, HTMLCanvasElement>();

function sprite(color: Color, dpr: number): HTMLCanvasElement {
  const key = `${color}@${dpr}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;
  const size = R * 2 + GLOW * 2;
  const cv = document.createElement('canvas');
  cv.width = cv.height = Math.ceil(size * dpr);
  const g = cv.getContext('2d')!;
  g.scale(dpr, dpr);
  g.translate(size / 2, size / 2);
  // うっすらした光（絵を作るときに1回だけ描くので、毎フレームの負担にならない）
  g.save();
  g.shadowColor = 'rgba(255,255,255,0.28)';
  g.shadowBlur = GLOW * 2;
  g.fillStyle = BASE[color];
  g.beginPath();
  g.arc(0, 0, R - 1, 0, Math.PI * 2);
  g.fill();
  g.restore();
  // 立体感: 左上にツヤ、縁を暗く
  const shade = g.createRadialGradient(-R * 0.35, -R * 0.4, R * 0.1, 0, 0, R);
  shade.addColorStop(0, 'rgba(255,255,255,0.6)');
  shade.addColorStop(0.35, 'rgba(255,255,255,0)');
  shade.addColorStop(1, 'rgba(0,0,0,0.42)');
  g.fillStyle = shade;
  g.beginPath();
  g.arc(0, 0, R - 1, 0, Math.PI * 2);
  g.fill();
  // 隣の玉との境目が分かるよう、暗い縁取り
  g.strokeStyle = 'rgba(0,0,0,0.55)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.arc(0, 0, R - 1.5, 0, Math.PI * 2);
  g.stroke();
  spriteCache.set(key, cv);
  return cv;
}

function pointPx(p: Point, ox: number, oy: number): [number, number] {
  return [ox + R + p.x * R * 2, oy + BOARD_H - R - p.y * ROW_H];
}

function center(cell: Cell, ox: number, oy: number): [number, number] {
  return pointPx(toPoint(cell), ox, oy);
}

function ball(ctx: CanvasRenderingContext2D, x: number, y: number, color: Color, alpha = 1) {
  const dpr = ctx.getTransform().a;
  const half = R + GLOW;
  if (alpha < 1) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
  }
  ctx.drawImage(sprite(color, dpr), x - half, y - half, half * 2, half * 2);
  if (alpha < 1) ctx.restore();
}

// 役のガイド: 足りない位置をその色の点線の丸で示す（文字は出さない）
function drawGuides(ctx: CanvasRenderingContext2D, guides: Guide[], ox: number, oy: number, now: number) {
  const drawn = new Set<string>();
  for (const g of guides) {
    ctx.save();
    ctx.strokeStyle = BASE[g.color];
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.globalAlpha = 0.55 + 0.45 * Math.abs(Math.sin(now / 450));
    for (const cell of g.missing) {
      const k = `${cell.c},${cell.r}`;
      if (drawn.has(k)) continue; // 重なる点線は1つにまとめる
      drawn.add(k);
      const [x, y] = center(cell, ox, oy);
      ctx.beginPath();
      ctx.arc(x, y, R - 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  // 角丸が使えない古いブラウザ（Safari 15 など）では四角で描く
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function drawBackground(ctx: CanvasRenderingContext2D, ox: number, oy: number, now: number) {
  const bg = ctx.createLinearGradient(0, oy, 0, oy + BOARD_H);
  bg.addColorStop(0, '#1d1b2e');
  bg.addColorStop(1, '#121020');
  ctx.fillStyle = bg;
  ctx.fillRect(ox, oy, BOARD_W, BOARD_H);
  // 控えめな星（位置は固定、明るさだけ時間で変える）
  for (let i = 0; i < 14; i++) {
    const x = ox + ((i * 97) % BOARD_W);
    const y = oy + ((i * 53 + 17) % BOARD_H);
    ctx.globalAlpha = 0.1 + 0.18 * Math.abs(Math.sin(now / 900 + i));
    ctx.fillStyle = '#fff6dc';
    ctx.fillRect(x, y, 1.5, 1.5);
  }
  ctx.globalAlpha = 1;
}

// 盤を囲む木の枠と、その内側の真鍮の細い縁
function drawFrame(ctx: CanvasRenderingContext2D, ox: number, oy: number) {
  ctx.save();
  ctx.strokeStyle = WOOD;
  ctx.lineWidth = 8;
  roundRect(ctx, ox - 6, oy - 6, BOARD_W + 12, BOARD_H + 12, 10);
  ctx.stroke();
  ctx.strokeStyle = WOOD_DARK;
  ctx.lineWidth = 1;
  roundRect(ctx, ox - 10, oy - 10, BOARD_W + 20, BOARD_H + 20, 13);
  ctx.stroke();
  ctx.strokeStyle = BRASS;
  ctx.lineWidth = 2;
  roundRect(ctx, ox - 1, oy - 1, BOARD_W + 2, BOARD_H + 2, 4);
  ctx.stroke();
  ctx.restore();
}

function drawEffects(ctx: CanvasRenderingContext2D, effects: ActiveEffect[], ox: number, oy: number) {
  for (const e of effects) {
    const fade = 1 - e.progress;
    ctx.save();
    ctx.shadowColor = GOLD;
    ctx.shadowBlur = 16;
    ctx.strokeStyle = `rgba(255,236,190,${fade})`;
    ctx.fillStyle = `rgba(255,200,80,${fade * 0.4})`;
    ctx.lineWidth = 3;
    for (const cell of e.cells) {
      const [x, y] = center(cell, ox, oy);
      ctx.beginPath();
      ctx.arc(x, y, R * (0.8 + e.progress * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    if (e.label) {
      // ポンと出てから少し縮む大きな文字
      const scale = e.progress < 0.15 ? 0.6 + (e.progress / 0.15) * 0.6 : 1.2 - Math.min(0.2, (e.progress - 0.15) * 0.4);
      ctx.save();
      ctx.globalAlpha = Math.min(1, fade * 2);
      ctx.translate(ox + BOARD_W / 2, oy + BOARD_H * 0.55);
      ctx.scale(scale, scale);
      ctx.font = `900 36px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#2a1a08';
      ctx.strokeText(e.label, 0, 0);
      ctx.shadowColor = GOLD;
      ctx.shadowBlur = 18;
      ctx.fillStyle = '#fff6dc';
      ctx.fillText(e.label, 0, 0);
      ctx.restore();
    }
  }
}

// 幅に収まるまで文字を小さくし、それでも入らなければ末尾を「…」にする
function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number, weight: string, sizes: number[]): string {
  for (const size of sizes) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    if (ctx.measureText(text).width <= maxW) return text;
  }
  const chars = [...text];
  while (chars.length > 1 && ctx.measureText(`${chars.join('')}…`).width > maxW) chars.pop();
  return `${chars.join('')}…`;
}

// 盤の右の情報欄: 真鍮の縁の暗い札に、名前・つぎ・勝ち数・おじゃま
function drawPanel(ctx: CanvasRenderingContext2D, view: BoardView, ox: number, oy: number) {
  const x = ox + BOARD_W + 14;
  const w = PANEL_W - BOARD_W - 14;
  const pad = 9;
  const h = view.pending > 0 ? 222 : 172;
  ctx.save();
  ctx.fillStyle = PLAQUE;
  roundRect(ctx, x, oy, w, h, 7);
  ctx.fill();
  ctx.strokeStyle = BRASS;
  ctx.lineWidth = 1;
  roundRect(ctx, x + 0.5, oy + 0.5, w - 1, h - 1, 7);
  ctx.stroke();

  const tx = x + pad;
  const maxW = w - pad * 2;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = PAPER_TEXT;
  ctx.fillText(fitText(ctx, view.label, maxW, 'bold', [15, 13, 11]), tx, oy + 24);

  ctx.font = `bold 12px ${FONT}`;
  ctx.fillStyle = BRASS;
  ctx.fillText('つぎ', tx, oy + 50);
  const bx = x + w / 2 - R * 2;
  ball(ctx, bx + R, oy + 70 + ROW_H, view.next[0]);
  ball(ctx, bx + R * 3, oy + 70 + ROW_H, view.next[1]);
  ball(ctx, bx + R * 2, oy + 70, view.next[2]);

  if (view.winsTarget > 0) {
    ctx.fillStyle = BRASS;
    ctx.fillText('勝ち', tx, oy + 136);
    // 丸が多い（4〜5本先取）ときは小さくして札に収める
    ctx.fillStyle = GOLD;
    ctx.fillText(fitText(ctx, winsMarks(view.wins, view.winsTarget), maxW, 'bold', [16, 14, 12, 10]), tx, oy + 158);
  }

  if (view.pending > 0) {
    // 数が2桁・3桁でも欠けないよう、見出しと数を分けて2行にする
    ctx.font = `bold 12px ${FONT}`;
    ctx.fillStyle = AMBER;
    ctx.fillText('おじゃま', tx, oy + 184);
    ctx.fillText(fitText(ctx, `${view.pending}塊`, maxW, 'bold', [18, 16, 14, 12]), tx, oy + 208);
  }
  ctx.restore();
}

export function drawBoard(ctx: CanvasRenderingContext2D, view: BoardView, ox: number, oy: number) {
  const now = performance.now();
  drawBackground(ctx, ox, oy, now);

  // 危険ライン（琥珀色の点線）
  const [, lineY] = center({ c: 0, r: DANGER_ROW }, ox, oy);
  ctx.save();
  ctx.strokeStyle = 'rgba(240,180,60,0.6)';
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(ox, lineY + ROW_H / 2);
  ctx.lineTo(ox + BOARD_W, lineY + ROW_H / 2);
  ctx.stroke();
  ctx.restore();

  if (view.guides?.length) drawGuides(ctx, view.guides, ox, oy, now);

  const fading = new Set((view.fading?.cells ?? []).map(({ c, r }) => r * COLS + c));
  const fadeAlpha = 1 - (view.fading?.t ?? 0);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < rowWidth(r); c++) {
      const color = view.cells[r * COLS + c];
      if (color) ball(ctx, ...center({ c, r }, ox, oy), color, fading.has(r * COLS + c) ? fadeAlpha : 1);
    }
  }
  for (const m of view.moving ?? []) ball(ctx, ...pointPx(m.at, ox, oy), m.color);
  view.piece?.points.forEach((p, i) => ball(ctx, ...pointPx(p, ox, oy), view.piece!.colors[i]));
  drawEffects(ctx, view.effects, ox, oy);
  drawFrame(ctx, ox, oy);
  drawPanel(ctx, view, ox, oy);
}
