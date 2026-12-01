// 何本先取で勝ちか。1〜5本から選べ、最初は2本
export const MIN_WINS = 1;
export const MAX_WINS = 5;
export const DEFAULT_WINS = 2;

export function isWinsTarget(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= MIN_WINS && v <= MAX_WINS;
}

// target 本先取の勝敗。record にはそのラウンドの勝者（0/1）か 'draw' を渡す。
export class Score {
  wins: [number, number] = [0, 0];

  constructor(readonly target = DEFAULT_WINS) {}

  record(roundWinner: 0 | 1 | 'draw'): void {
    if (roundWinner !== 'draw') this.wins[roundWinner]++;
  }

  winner(): 0 | 1 | null {
    if (this.wins[0] >= this.target) return 0;
    if (this.wins[1] >= this.target) return 1;
    return null;
  }
}
