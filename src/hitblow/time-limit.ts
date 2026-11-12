// 1ターンの持ち時間（秒）。null は制限なし
export const TURN_LIMIT_MIN = 10;
export const TURN_LIMIT_MAX = 600;

export function isTurnLimit(v: unknown): v is number | null {
  return v === null || (typeof v === 'number' && Number.isInteger(v) && v >= TURN_LIMIT_MIN && v <= TURN_LIMIT_MAX);
}

// 分と秒の入力を秒に直し、範囲に収める。数でない欄は0として扱う
export function clampTurnLimit(min: number, sec: number): number {
  const n = (v: number) => (Number.isFinite(v) ? Math.floor(v) : 0);
  const total = n(min) * 60 + n(sec);
  return Math.min(TURN_LIMIT_MAX, Math.max(TURN_LIMIT_MIN, total));
}

export function formatTurnLimit(sec: number | null): string {
  if (sec === null) return '制限なし';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m === 0) return `${s}秒`;
  return s === 0 ? `${m}分` : `${m}分${s}秒`;
}

// 残り時間を「1:05」の形で。秒は切り上げ
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
