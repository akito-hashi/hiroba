import type { Move } from './board';
import { type Cell, type Point, toPoint } from './grid';

// 玉が転がり落ちる動き。長さは玉の半径を1とした単位（横1マス = 2、縦1段 = √3）。
// 台本の時間（script.ts）と画面のコマ（frame.ts）は、どちらもこの計算を使う。

// 重力のような一定の加速（半径/ms²）。斜めに1段（長さ2）を止まった状態から転がると約110ms
export const GRAVITY = 3.3e-4;
// 下の玉が動き出してから、その上の玉が動き出すまでの間
export const ROLL_STAGGER_MS = 30;

const SQ3 = Math.sqrt(3);
const dist = (a: Point, b: Point) => Math.hypot((b.x - a.x) * 2, (b.y - a.y) * SQ3);

// 道すじの角を丸めた細かい点の列（角を少しずつ削る）。始めと終わりの点は元のマスの位置のまま
export function smoothPath(path: Cell[]): Point[] {
  let pts = path.map(toPoint);
  for (let k = 0; k < 2; k++) {
    if (pts.length < 3) break;
    const out: Point[] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      out.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

export function pathLength(points: Point[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += dist(points[i - 1], points[i]);
  return sum;
}

// 始めの速さ v0 から一定の加速で length を進むのにかかる時間
export function rollMs(length: number, v0: number): number {
  if (length <= 0) return 0;
  return (-v0 + Math.sqrt(v0 * v0 + 2 * GRAVITY * length)) / GRAVITY;
}

export function rollDistance(ms: number, v0: number): number {
  return v0 * ms + 0.5 * GRAVITY * ms * ms;
}

// 点の列の上で、始めから d だけ進んだ位置。長さを超えたら最後の点
export function pointAt(points: Point[], d: number): Point {
  let left = d;
  for (let i = 1; i < points.length; i++) {
    const seg = dist(points[i - 1], points[i]);
    if (left <= seg && seg > 0) {
      const t = left / seg;
      const a = points[i - 1];
      const b = points[i];
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    }
    left -= seg;
  }
  return { ...points[points.length - 1] };
}

// 各玉が動き出すまでの待ち時間。moves は下の段から順に並んでいる。
// 自分の道すじが、先に動いた玉の道すじ（元の位置を含む）と同じマスを通るなら、
// その玉が動き出してから少し待つ（追い越したり、途中で重なったりしない）
export function startDelays(moves: Move[]): number[] {
  const cellsOf = moves.map((m) => new Set(m.path.map(({ c, r }) => `${c},${r}`)));
  const delays: number[] = [];
  moves.forEach((_, i) => {
    let d = 0;
    for (let j = 0; j < i; j++) {
      for (const k of cellsOf[i]) {
        if (cellsOf[j].has(k)) {
          d = Math.max(d, delays[j] + ROLL_STAGGER_MS);
          break;
        }
      }
    }
    delays.push(d);
  });
  return delays;
}

// 道すじを丸めた点の列と長さ（同じ道すじの計算を毎コマくり返さない）
const shapeCache = new WeakMap<Move, { points: Point[]; length: number }>();
export function moveShape(m: Move): { points: Point[]; length: number } {
  let s = shapeCache.get(m);
  if (!s) {
    const points = smoothPath(m.path);
    s = { points, length: pathLength(points) };
    shapeCache.set(m, s);
  }
  return s;
}

// 転がる段階の、加速の計算での長さ（速める前の時間）
export function rollTotalMs(moves: Move[], v0: number): number {
  const delays = startDelays(moves);
  return Math.max(0, ...moves.map((m, i) => delays[i] + rollMs(moveShape(m).length, v0)));
}
