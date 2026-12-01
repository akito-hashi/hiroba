import type { Board, Color } from './board';
import { type Cell, DANGER_ROW, ROWS, inBounds, rowWidth, supports } from './grid';
import { type Role, shapesFrom } from './match';

// 役のガイド: 同じ色があと少し（1〜3個）で役の形になる場所と、足りない位置
export type Guide = { role: Role; color: Color; missing: Cell[] };

const ROLE_ORDER: Role[] = ['hexagon', 'pyramid', 'straight'];
const MAX_MISSING = 3;
const key = ({ c, r }: Cell) => `${c},${r}`;

// 足りない位置に玉を置いても転がらないか。支えが、玉・壁・同じ候補のほかの足りない位置ならよい
function holdable(board: Board, missing: Cell[]): boolean {
  const set = new Set(missing.map(key));
  return missing.every((m) => supports(m).every((s) => s === 'wall' || board.get(s) !== null || set.has(key(s))));
}

// 足りない数が少ない順に、多くても max 個。危険ライン以上のマスを含む場所は出さない
export function findGuides(board: Board, max = 3): Guide[] {
  const found: Guide[] = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < rowWidth(r); c++) {
      const shapes = shapesFrom({ c, r });
      for (const role of ROLE_ORDER) {
        for (const cells of shapes[role]) {
          if (!cells.every((cell) => inBounds(cell) && cell.r < DANGER_ROW)) continue;
          let color: Color | null = null;
          let mixed = false;
          const missing: Cell[] = [];
          for (const cell of cells) {
            const v = board.get(cell);
            if (v === null) missing.push(cell);
            else if (color === null) color = v;
            else if (v !== color) mixed = true;
          }
          if (mixed || color === null || missing.length < 1 || missing.length > MAX_MISSING) continue;
          if (!holdable(board, missing)) continue;
          missing.sort((a, b) => a.r - b.r || a.c - b.c);
          found.push({ role, color, missing });
        }
      }
    }
  }
  found.sort((a, b) => a.missing.length - b.missing.length || ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  // 同じ色・同じ足りない位置の組は、強い役の1つにまとめる
  const seen = new Set<string>();
  const out: Guide[] = [];
  for (const g of found) {
    const k = `${g.color}:${g.missing.map(key).join('|')}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(g);
    if (out.length >= max) break;
  }
  return out;
}
