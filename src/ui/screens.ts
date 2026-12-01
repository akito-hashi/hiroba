import { type Action, Game, type Triple } from '../core/game';
import { type Point, toPoint } from '../core/grid';
import { type Guide, findGuides } from '../core/guide';
import { pieceCells } from '../core/piece';
import { DEFAULT_WINS, Score } from '../core/score';
import { CpuController } from '../cpu/controller';
import type { CpuLevel } from '../cpu/cpu';
import type { NetMsg } from '../net/protocol';
import { attachKeyboard } from './input';
import { Effects } from './effects';
import { approach, frameOf } from './frame';
import type { BoardView } from './render';

// 画面に出すメッセージ枠を操作する関数（main.ts から渡す）
export type Ui = {
  showMenu(): void;
  showMessage(text: string, buttons?: { label: string; onClick: () => void }[], copyUrl?: string): void;
  hideOverlay(): void;
};

export interface Session {
  update(dtMs: number): void;
  views(): BoardView[];
  dispose(): void;
}

const ROUND_BREAK_MS = 2000;
// ネット対戦で「同時に負けた」とみなす時間差
const DRAW_WINDOW_MS = 800;
const SNAPSHOT_INTERVAL_MS = 100;

const randomSeed = () => Math.floor(Math.random() * 2 ** 31);

// 操作中の玉がマスを飛ばずに追いかける速さ（マス/秒）
const PIECE_FOLLOW_CELLS_PER_SEC = 40;

// 1つの盤の見せ方。操作中の玉の表示位置と、役のガイドの計算結果を覚えておく
export class Presenter {
  private shown: Point[] | null = null;
  private shownFor: Triple | null = null;
  private last = performance.now();
  private guideKey = '';
  private guides: Guide[] = [];
  // 再生が始まる直前に出ていた操作中の玉の位置（着地の動きをそこから始める）
  private replayFor: Game['replay'] = null;
  private landFrom: Point[] | null = null;

  constructor(private withGuides = false) {}

  // winsTarget: 何本先取か（0 なら勝ち数を出さない。練習用）
  view(game: Game, label: string, wins: number, effects?: Effects, winsTarget = 0): BoardView {
    const now = performance.now();
    const dt = now - this.last;
    this.last = now;
    const base = { next: game.next, pending: game.garbage.pendingTotal(), label, wins, winsTarget, effects: effects?.active(now) ?? [] };
    if (game.replay) {
      // 置いたあとの動きの再生中: 台本の今のコマを描き、操作中の玉とガイドは出さない
      if (this.replayFor !== game.replay) {
        this.replayFor = game.replay;
        this.landFrom = this.shown;
      }
      this.shown = null;
      this.shownFor = null;
      const f = frameOf(game.replay, this.landFrom);
      return { ...base, cells: f.cells, piece: null, moving: f.moving, fading: f.fading };
    }
    const cells = game.board.toArray();
    let piece: BoardView['piece'] = null;
    if (game.status === 'playing') {
      // 次の1段への落下の途中も描く。左右・回転は目標の位置へなめらかに追いかける
      const drop = 2 * game.fallProgress();
      const target = pieceCells(game.current).map((cell) => {
        const p = toPoint(cell);
        return { x: p.x, y: p.y - drop };
      });
      if (!this.shown || this.shownFor !== game.current.colors) this.shown = target;
      else this.shown = this.shown.map((p, i) => approach(p, target[i], dt, PIECE_FOLLOW_CELLS_PER_SEC));
      this.shownFor = game.current.colors;
      piece = { points: this.shown, colors: game.current.colors };
    }
    return { ...base, cells, piece, guides: this.withGuides && game.status === 'playing' ? this.guidesFor(game, cells) : [] };
  }

  // 盤面が変わったときだけ計算し直す
  private guidesFor(game: Game, cells: BoardView['cells']): Guide[] {
    const key = cells.join(',');
    if (key !== this.guideKey) {
      this.guideKey = key;
      this.guides = findGuides(game.board);
    }
    return this.guides;
  }
}

// ---- ひとりで練習 ----
export class SoloSession implements Session {
  private game = new Game(randomSeed());
  private effects = new Effects();
  private presenter = new Presenter(true);
  private detach: () => void;

  constructor(private ui: Ui) {
    this.detach = attachKeyboard((a) => this.game.input(a));
    ui.hideOverlay();
  }

  update(dt: number) {
    this.game.tick(dt);
    const events = this.game.drainEvents();
    for (const e of events) if (e.type === 'cleared') this.effects.add(e.cells, e.roles, performance.now());
    if (events.some((e) => e.type === 'lost')) {
      this.ui.showMessage('ゲームオーバー', [
        { label: 'もう一度', onClick: () => this.restart() },
        { label: 'メニューへ', onClick: () => this.ui.showMenu() },
      ]);
    }
  }

  private restart() {
    this.game = new Game(randomSeed());
    this.effects = new Effects();
    this.presenter = new Presenter(true);
    this.ui.hideOverlay();
  }

  views() {
    return [this.presenter.view(this.game, 'あなた', 0, this.effects)];
  }

  dispose() {
    this.detach();
  }
}

// ---- CPU 対戦 ----
export class CpuSession implements Session {
  private score: Score;
  private player!: Game;
  private cpu!: Game;
  private controller!: CpuController;
  private playerFx = new Effects();
  private cpuFx = new Effects();
  private playerView = new Presenter(true);
  private cpuView = new Presenter();
  private roundActive = false;
  private detach: () => void;
  private timeouts: number[] = [];

  constructor(
    private ui: Ui,
    private level: CpuLevel,
    private winsTarget = DEFAULT_WINS,
  ) {
    this.score = new Score(winsTarget);
    this.detach = attachKeyboard((a) => this.roundActive && this.player.input(a));
    this.startRound();
  }

  private startRound() {
    const seed = randomSeed();
    // 同じシードで同じピース列にして公平にする
    this.player = new Game(seed);
    this.cpu = new Game(seed);
    this.controller = new CpuController(this.cpu, this.level, seed);
    // 前のラウンドの演出が新しい盤面に重ならないようにする
    this.playerFx = new Effects();
    this.cpuFx = new Effects();
    this.playerView = new Presenter(true);
    this.cpuView = new Presenter();
    this.roundActive = true;
    this.ui.hideOverlay();
  }

  update(dt: number) {
    if (!this.roundActive) return;
    this.player.tick(dt);
    this.controller.tick(dt);
    this.cpu.tick(dt);
    const now = performance.now();
    for (const e of this.player.drainEvents()) {
      if (e.type === 'attack') this.cpu.receiveAttack(e.chunks);
      if (e.type === 'cleared') this.playerFx.add(e.cells, e.roles, now);
    }
    for (const e of this.cpu.drainEvents()) {
      if (e.type === 'attack') this.player.receiveAttack(e.chunks);
      if (e.type === 'cleared') this.cpuFx.add(e.cells, e.roles, now);
    }

    const pLost = this.player.status === 'lost';
    const cLost = this.cpu.status === 'lost';
    if (!pLost && !cLost) return;
    this.roundActive = false;
    this.score.record(pLost && cLost ? 'draw' : pLost ? 1 : 0);
    endRound(this.ui, this.score, pLost && cLost ? 'draw' : pLost ? 1 : 0, 0, {
      next: () => this.timeouts.push(window.setTimeout(() => this.startRound(), ROUND_BREAK_MS)),
      rematch: () => {
        this.score = new Score(this.winsTarget);
        this.startRound();
      },
    });
  }

  views() {
    return [
      this.playerView.view(this.player, 'あなた', this.score.wins[0], this.playerFx, this.winsTarget),
      this.cpuView.view(this.cpu, 'CPU', this.score.wins[1], this.cpuFx, this.winsTarget),
    ];
  }

  dispose() {
    this.detach();
    this.timeouts.forEach(clearTimeout);
  }
}

// ラウンド終了時の表示。me はこちら側のプレイヤー番号。
function endRound(
  ui: Ui,
  score: Score,
  roundWinner: 0 | 1 | 'draw',
  me: 0 | 1,
  on: { next: () => void; rematch: () => void },
) {
  const matchWinner = score.winner();
  if (matchWinner !== null) {
    ui.showMessage(matchWinner === me ? '🎉 あなたの勝ち！' : '負けてしまった…', [
      { label: '再戦', onClick: on.rematch },
      { label: 'メニューへ', onClick: () => ui.showMenu() },
    ]);
    return;
  }
  const text = roundWinner === 'draw' ? '引き分け（やり直し）' : roundWinner === me ? 'このラウンドの勝ち！' : 'このラウンドは負け';
  ui.showMessage(`${text}\n${score.wins[me]} - ${score.wins[me === 0 ? 1 : 0]}`);
  on.next();
}

// ---- ネット対戦 ----
// ホスト(0)がラウンドの開始と勝敗を決め、ゲスト(1)はそれに従う。
export class OnlineSession implements Session {
  private score: Score;
  private game: Game | null = null;
  private remote: BoardView | null = null;
  private effects = new Effects();
  private presenter = new Presenter(true);
  private roundActive = false;
  private snapshotTimer = 0;
  private lostAt: [number | null, number | null] = [null, null];
  private rematchReady: [boolean, boolean] = [false, false];
  private detachKeys: () => void;
  private timeouts: number[] = [];
  private disposed = false;
  private closed = false;

  // 通信は広場の卓が持つ。ここでは送る関数だけ受け取り、届いたものは onMessage に渡してもらう。
  constructor(
    private ui: Ui,
    private me: 0 | 1,
    private send: (m: NetMsg) => void,
    private winsTarget = DEFAULT_WINS,
  ) {
    this.score = new Score(winsTarget);
    this.detachKeys = attachKeyboard((a: Action) => this.roundActive && this.game?.input(a));
    if (me === 0) this.startRoundAsHost();
    else ui.showMessage('開始を待っています…');
  }

  private startRoundAsHost() {
    const seed = randomSeed();
    this.send({ t: 'start', seed });
    this.beginRound(seed);
  }

  private beginRound(seed: number) {
    if (this.closed) return;
    this.game = new Game(seed);
    this.effects = new Effects();
    this.presenter = new Presenter(true);
    this.remote = null;
    this.lostAt = [null, null];
    this.roundActive = true;
    this.ui.hideOverlay();
  }

  onMessage(m: NetMsg) {
    switch (m.t) {
      case 'start':
        if (this.me === 1) {
          if (this.score.winner() !== null) this.score = new Score(this.winsTarget);
          this.rematchReady = [false, false];
          this.beginRound(m.seed);
        }
        break;
      case 'snapshot':
        this.remote = {
          cells: m.cells,
          piece: m.piece && { points: m.piece.cells.map(toPoint), colors: m.piece.colors },
          next: m.next,
          pending: m.pending,
          label: '相手',
          wins: 0,
          winsTarget: this.winsTarget,
          effects: [],
        };
        break;
      case 'attack':
        if (this.roundActive) this.game?.receiveAttack(m.chunks);
        break;
      case 'lost':
        if (this.me === 0) this.onLoss(1);
        break;
      case 'roundEnd':
        if (this.me === 1) this.finishRound(m.winner);
        break;
      case 'rematch':
        this.rematchReady[this.me === 0 ? 1 : 0] = true;
        this.maybeRematch();
        break;
    }
  }

  // ホストだけが呼ぶ。最初の負けから少し待って、同時負けなら引き分け。
  private onLoss(who: 0 | 1) {
    if (this.lostAt[who] !== null) return;
    this.lostAt[who] = performance.now();
    const other = who === 0 ? 1 : 0;
    if (this.lostAt[other] !== null) return; // 先に負けた側のタイマーで判定する
    this.timeouts.push(
      window.setTimeout(() => {
        const both = this.lostAt[0] !== null && this.lostAt[1] !== null;
        const winner = both ? 'draw' : other;
        this.send({ t: 'roundEnd', winner });
        this.finishRound(winner);
      }, DRAW_WINDOW_MS),
    );
  }

  private finishRound(winner: 0 | 1 | 'draw') {
    if (this.closed) return;
    this.roundActive = false;
    this.score.record(winner);
    endRound(this.ui, this.score, winner, this.me, {
      next: () => {
        if (this.me === 0) this.timeouts.push(window.setTimeout(() => this.startRoundAsHost(), ROUND_BREAK_MS));
      },
      rematch: () => {
        this.rematchReady[this.me] = true;
        this.send({ t: 'rematch' });
        this.ui.showMessage('相手の再戦を待っています…', [{ label: 'メニューへ', onClick: () => this.ui.showMenu() }]);
        this.maybeRematch();
      },
    });
  }

  private maybeRematch() {
    if (this.me !== 0 || !this.rematchReady[0] || !this.rematchReady[1]) return;
    this.rematchReady = [false, false];
    this.score = new Score(this.winsTarget);
    this.startRoundAsHost();
  }

  opponentLeft() {
    if (this.disposed) return;
    // 次ラウンド開始や勝敗判定のタイマーが、切断メッセージを上書きしないよう止める
    this.closed = true;
    this.timeouts.forEach(clearTimeout);
    this.timeouts = [];
    this.roundActive = false;
    this.ui.showMessage('相手が抜けました', [{ label: '戻る', onClick: () => this.ui.showMenu() }]);
  }

  update(dt: number) {
    const g = this.game;
    if (!g || !this.roundActive) return;
    g.tick(dt);
    for (const e of g.drainEvents()) {
      if (e.type === 'attack') this.send({ t: 'attack', chunks: e.chunks });
      if (e.type === 'cleared') this.effects.add(e.cells, e.roles, performance.now());
      if (e.type === 'lost') {
        if (this.me === 0) this.onLoss(0);
        else this.send({ t: 'lost' });
      }
    }
    this.snapshotTimer += dt;
    if (this.snapshotTimer >= SNAPSHOT_INTERVAL_MS) {
      this.snapshotTimer = 0;
      // 再生中は、直前に終わった段階の盤面を送る（相手の盤は段階ごとに変わって見える）
      const piece = g.status === 'playing' && !g.isReplaying() ? { cells: pieceCells(g.current), colors: g.current.colors } : null;
      this.send({ t: 'snapshot', cells: g.displayCells(), piece, next: g.next, pending: g.garbage.pendingTotal() });
    }
  }

  views() {
    const other = this.me === 0 ? 1 : 0;
    const mine = this.game ? [this.presenter.view(this.game, 'あなた', this.score.wins[this.me], this.effects, this.winsTarget)] : [];
    return this.remote ? [...mine, { ...this.remote, wins: this.score.wins[other] }] : mine;
  }

  dispose() {
    this.disposed = true;
    this.detachKeys();
    this.timeouts.forEach(clearTimeout);
  }
}
