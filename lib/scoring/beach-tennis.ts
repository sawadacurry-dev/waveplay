// ビーチテニスの点の数え方(1ポイントずつの記録から、ゲーム・セット・サーブを計算する)。
// 画面でもサーバーでも使えるよう、ここには AWS や React を入れない。
//
// ルール(ITF のビーチテニス)
// - ゲーム: 0 → 15 → 30 → 40。40-40 になったら「次の1点で決まる」(ノーアドバンテージ)。つまり先に4点
// - セット: 先に6ゲーム、2ゲーム差。6-6 になったらタイブレーク(先に7点、2点差)で 7-6
// - 試合: 1セットマッチ か 3セットマッチ。3セットのとき、1-1 になった最後は
//         「マッチタイブレーク」(先に10点、2点差)にできる
// - サーブ: ゲームごとに交代。タイブレークは最初の1点のあと、2点ごとに交代
//           タイブレークのあとの次のセットは、タイブレークで最初に受けたチームからサーブ

export type Side = "home" | "away";

/** 試合の形式 */
export interface PointFormat {
  /** 何セットマッチか */
  sets: 1 | 3;
  /** 3セットのとき、最後のセットをマッチタイブレーク(10点)にするか */
  finalMatchTiebreak: boolean;
}

export const DEFAULT_POINT_FORMAT: PointFormat = { sets: 3, finalMatchTiebreak: true };

/** 記録の保存形。1文字が1ポイント("h"=home が取った、"a"=away が取った) */
export type PointLog = string;

export const MAX_POINTS = 600; // 💰 1試合でこれより多いことはない。DB の1行を大きくしすぎない

export interface SetResult {
  home: number; // ゲーム数(マッチタイブレークのときは点数)
  away: number;
  winner: Side;
  /** タイブレークの点(7-6 のとき)。マッチタイブレークのセットは home/away が点数 */
  tiebreak?: { home: number; away: number };
  matchTiebreak?: boolean;
}

/** 1ゲームの結果(AI の要約に使う) */
export interface GameResult {
  set: number; // 1から
  server: Side;
  winner: Side;
  /** サーブ側が落としたゲーム(ブレーク) */
  break: boolean;
  /** 40-40 からの1点勝負になったか */
  decidingPoint: boolean;
  /** 何ポイント目で終わったか(1から) */
  endedAtPoint: number;
}

export interface ScoreState {
  format: PointFormat;
  firstServer: Side;
  totalPoints: number;
  /** 終わったセット */
  sets: SetResult[];
  setsWon: { home: number; away: number };
  /** 今のセット(試合が終わっていれば最後のセット) */
  current: {
    set: number; // 1から
    games: { home: number; away: number };
    points: { home: number; away: number };
    kind: "game" | "tiebreak" | "matchTiebreak";
  };
  server: Side;
  games: GameResult[];
  finished: boolean;
  winner?: Side;
}

const other = (s: Side): Side => (s === "home" ? "away" : "home");

export function isValidPointLog(log: unknown): log is PointLog {
  return typeof log === "string" && log.length <= MAX_POINTS && /^[ha]*$/.test(log);
}

export function isValidPointFormat(f: unknown): f is PointFormat {
  if (!f || typeof f !== "object") return false;
  const { sets, finalMatchTiebreak } = f as PointFormat;
  return (sets === 1 || sets === 3) && typeof finalMatchTiebreak === "boolean";
}

/**
 * 記録から今のスコアを計算する。
 * 試合が終わったあとにまだ点があるときは、その点を無視する(finished のまま)。
 */
export function computeScore(log: PointLog, format: PointFormat, firstServer: Side): ScoreState {
  const setsToWin = format.sets === 1 ? 1 : 2;
  const sets: SetResult[] = [];
  const setsWon = { home: 0, away: 0 };
  const games: GameResult[] = [];

  let setNo = 1;
  let gamesInSet = { home: 0, away: 0 };
  let pts = { home: 0, away: 0 };
  let gameServer: Side = firstServer; // 普通のゲームのサーブ
  let kind: ScoreState["current"]["kind"] = "game";
  let tbFirstServer: Side = firstServer; // タイブレークで最初にサーブしたチーム
  let finished = false;
  let winner: Side | undefined;
  let counted = 0;

  const tbServer = (): Side => {
    // 1点目は tbFirstServer、そのあと2点ごとに交代
    const n = pts.home + pts.away;
    const turns = Math.floor((n + 1) / 2);
    return turns % 2 === 0 ? tbFirstServer : other(tbFirstServer);
  };

  const finishSet = (w: Side, result: Omit<SetResult, "winner">) => {
    sets.push({ ...result, winner: w });
    setsWon[w] += 1;
    if (setsWon[w] >= setsToWin) {
      finished = true;
      winner = w;
      return;
    }
    setNo += 1;
    gamesInSet = { home: 0, away: 0 };
    pts = { home: 0, away: 0 };
    // 3セットで1-1、最後をマッチタイブレークにする
    if (format.sets === 3 && format.finalMatchTiebreak && setsWon.home === 1 && setsWon.away === 1) {
      kind = "matchTiebreak";
      tbFirstServer = gameServer;
    } else {
      kind = "game";
    }
  };

  for (let i = 0; i < log.length && !finished; i++) {
    const side: Side = log[i] === "h" ? "home" : "away";
    counted = i + 1;
    pts[side] += 1;

    if (kind === "game") {
      if (pts[side] >= 4) {
        // ゲームが決まった(ノーアド:先に4点)
        const decidingPoint = pts[other(side)] === 3;
        games.push({
          set: setNo,
          server: gameServer,
          winner: side,
          break: side !== gameServer,
          decidingPoint,
          endedAtPoint: i + 1,
        });
        gamesInSet[side] += 1;
        pts = { home: 0, away: 0 };
        gameServer = other(gameServer);

        const g = gamesInSet;
        if (g[side] >= 6 && g[side] - g[other(side)] >= 2) {
          finishSet(side, { home: g.home, away: g.away });
        } else if (g.home === 6 && g.away === 6) {
          kind = "tiebreak";
          tbFirstServer = gameServer;
        }
      }
    } else {
      const target = kind === "tiebreak" ? 7 : 10;
      if (pts[side] >= target && pts[side] - pts[other(side)] >= 2) {
        if (kind === "tiebreak") {
          gamesInSet[side] += 1;
          // 次のセットは、タイブレークで最初に受けたチームからサーブ
          gameServer = other(tbFirstServer);
          finishSet(side, {
            home: gamesInSet.home,
            away: gamesInSet.away,
            tiebreak: { ...pts },
          });
        } else {
          finishSet(side, { home: pts.home, away: pts.away, matchTiebreak: true });
        }
      }
    }
  }

  // 終わったあとは、最後のセットの形を「今のセット」として見せる
  const last = sets[sets.length - 1];
  const current: ScoreState["current"] = finished
    ? {
        set: sets.length,
        games: last.matchTiebreak ? { home: 0, away: 0 } : { home: last.home, away: last.away },
        points: last.matchTiebreak
          ? { home: last.home, away: last.away }
          : last.tiebreak
            ? { ...last.tiebreak }
            : { home: 0, away: 0 },
        kind: last.matchTiebreak ? "matchTiebreak" : last.tiebreak ? "tiebreak" : "game",
      }
    : { set: setNo, games: { ...gamesInSet }, points: { ...pts }, kind };

  return {
    format,
    firstServer,
    totalPoints: counted,
    sets,
    setsWon,
    current,
    server: finished ? gameServer : kind === "game" ? gameServer : tbServer(),
    games,
    finished,
    winner,
  };
}

const GAME_POINT_LABELS = ["0", "15", "30", "40"];

/** 今のゲームの点の言い方(例: "30-15"、"40-40"、タイブレークは "5-3") */
export function pointLabel(state: ScoreState): string {
  const { points, kind } = state.current;
  if (kind !== "game") return `${points.home}-${points.away}`;
  return `${GAME_POINT_LABELS[points.home] ?? "40"}-${GAME_POINT_LABELS[points.away] ?? "40"}`;
}

/** セットの名前(例: "第1セット"、"マッチタイブレーク") */
export function setLabel(state: ScoreState): string {
  const { set, kind } = state.current;
  if (kind === "matchTiebreak") return "マッチタイブレーク";
  return `第${set}セット${kind === "tiebreak" ? " タイブレーク" : ""}`;
}

/**
 * 今までの画面(ScoreBoard など)に出すための Score。
 * 大きな数字は今のセットのゲーム数(マッチタイブレーク中はその点数)、
 * periodLabel に「第2セット 30-15」のように入れる(20文字まで)。
 */
export function toDisplayScore(state: ScoreState): { home: number; away: number; periodLabel: string } {
  if (state.finished && state.winner) {
    return { home: state.setsWon.home, away: state.setsWon.away, periodLabel: "試合終了(セット数)" };
  }
  const { kind, games, points } = state.current;
  if (kind === "matchTiebreak") {
    return { home: points.home, away: points.away, periodLabel: "マッチタイブレーク" };
  }
  return {
    home: games.home,
    away: games.away,
    periodLabel: `${setLabel(state)} ${pointLabel(state)}`.slice(0, 20),
  };
}

/** 第1セットが終わったときまでの記録(AI の前半要約に使う)。まだなら undefined */
export function firstSetPoints(log: PointLog, format: PointFormat, firstServer: Side): PointLog | undefined {
  for (let n = 1; n <= log.length; n++) {
    if (computeScore(log.slice(0, n), format, firstServer).sets.length >= 1) return log.slice(0, n);
  }
  return undefined;
}
