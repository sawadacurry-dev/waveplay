// 第1セットの記録から、AI に渡す「事実」を作る(数えるのはコード。AI には数えさせない)。
// 画面でもサーバーでも使えるよう、ここには AWS や React を入れない。

import {
  computeScore,
  firstSetPoints,
  type PointFormat,
  type Side,
} from "@/lib/scoring/beach-tennis";

export interface FirstSetFacts {
  /** 第1セットが終わったときまでのポイント数(記録が変わったかを見分けるのに使う) */
  pointCount: number;
  /** AI に渡す文(日本語) */
  text: string;
}

const other = (s: Side): Side => (s === "home" ? "away" : "home");

/**
 * 第1セットの事実をまとめる。第1セットがまだ終わっていなければ undefined。
 * names はチーム名(AI の文にそのまま出る)。
 */
export function buildFirstSetFacts(
  log: string,
  format: PointFormat,
  firstServer: Side,
  names: Record<Side, string>,
): FirstSetFacts | undefined {
  const setLog = firstSetPoints(log, format, firstServer);
  if (!setLog) return undefined;

  const st = computeScore(setLog, format, firstServer);
  const set = st.sets[0];
  const games = st.games.filter((g) => g.set === 1);
  const n = (s: Side) => names[s];

  // ポイントごとに、何ゲーム目か(タイブレークは games の次の番号)
  const gameOfPoint = (i: number) => {
    const idx = games.findIndex((g) => i < g.endedAtPoint);
    return idx === -1 ? games.length + 1 : idx + 1;
  };

  const gameName = (g: number) => (g > games.length ? "タイブレーク" : `第${g}ゲーム`);

  // 取ったポイントの数
  const won = { home: 0, away: 0 };
  for (const c of setLog) won[c === "h" ? "home" : "away"] += 1;

  // いちばん長い連続ポイント(チームごと)
  const run = {
    home: { len: 0, fromGame: 0, toGame: 0 },
    away: { len: 0, fromGame: 0, toGame: 0 },
  };
  let i = 0;
  while (i < setLog.length) {
    let j = i;
    while (j < setLog.length && setLog[j] === setLog[i]) j++;
    const side: Side = setLog[i] === "h" ? "home" : "away";
    if (j - i > run[side].len) {
      run[side] = { len: j - i, fromGame: gameOfPoint(i), toGame: gameOfPoint(j - 1) };
    }
    i = j;
  }

  // ゲームを続けて取った数(いちばん長いもの)
  const gameRun = { home: 0, away: 0 };
  let cur = 0;
  games.forEach((g, k) => {
    cur = k > 0 && games[k - 1].winner === g.winner ? cur + 1 : 1;
    gameRun[g.winner] = Math.max(gameRun[g.winner], cur);
  });

  const breaks = { home: 0, away: 0 }; // そのチームが相手のサーブを破った数
  const deciding = { home: 0, away: 0 }; // 40-40 の1点勝負で取った数
  const serveHeld = { home: 0, away: 0 }; // 自分のサーブで取ったゲーム
  const serveGames = { home: 0, away: 0 };
  for (const g of games) {
    serveGames[g.server] += 1;
    if (g.break) breaks[g.winner] += 1;
    else serveHeld[g.server] += 1;
    if (g.decidingPoint) deciding[g.winner] += 1;
  }

  // ゲームごとの流れ(例: "1: A(サーブ)→A")
  const gameLines = games.map((g, k) => {
    const marks = [g.break ? "ブレーク" : "", g.decidingPoint ? "40-40からの1点勝負" : ""]
      .filter(Boolean)
      .join("・");
    return `第${k + 1}ゲーム: サーブ ${n(g.server)} → 取ったのは ${n(g.winner)}${marks ? `(${marks})` : ""}`;
  });

  const setScore = `${n("home")} ${set.home} - ${set.away} ${n("away")}`;
  const lines = [
    `第1セットの結果: ${setScore}。${n(set.winner)} が第1セットを取った。`,
    ...(set.tiebreak
      ? [`6-6 からタイブレーク(${set.tiebreak.home}-${set.tiebreak.away})で決まった。`]
      : []),
    `取ったポイントの数: ${n("home")} ${won.home}、${n("away")} ${won.away}(合計 ${setLog.length})。`,
    `サーブを守ったゲーム: ${n("home")} ${serveHeld.home}/${serveGames.home}、${n("away")} ${serveHeld.away}/${serveGames.away}。`,
    `相手のサーブを破った(ブレーク)数: ${n("home")} ${breaks.home}、${n("away")} ${breaks.away}。`,
    `40-40 からの1点勝負で取った数: ${n("home")} ${deciding.home}、${n("away")} ${deciding.away}。`,
    ...(["home", "away"] as const).map((s) =>
      run[s].len > 0
        ? `${n(s)} のいちばん長い連続ポイント: ${run[s].len}点(${run[s].fromGame === run[s].toGame ? gameName(run[s].fromGame) : `${gameName(run[s].fromGame)}〜${gameName(run[s].toGame)}`})。`
        : `${n(s)} は第1セットでポイントを取れなかった。`,
    ),
    `続けて取ったゲームのいちばん長い数: ${n("home")} ${gameRun.home}、${n("away")} ${gameRun.away}。`,
    `第2セットの最初のサーブ: ${n(st.server)}(第1セットで負けた ${n(other(set.winner))} は${st.server === set.winner ? "受けから始まる" : "サーブから始まる"})。`,
    `試合の形式: ${format.sets === 1 ? "1セットマッチ(この試合は第1セットで終わり)" : format.finalMatchTiebreak ? "3セットマッチ(1-1 なら最後はマッチタイブレーク10点)" : "3セットマッチ"}。`,
    "",
    "ゲームごとの流れ:",
    ...gameLines,
  ];

  return { pointCount: setLog.length, text: lines.join("\n") };
}
