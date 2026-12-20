// 後半予想(第1セットのあと、AI に乗るか・逆らうか)の締め切りと結果の判定。
// 画面でもサーバーでも使えるよう、ここには AWS や React を入れない。

import { computeScore, type Side } from "@/lib/scoring/beach-tennis";
import type { Match } from "@/types/match";

/**
 * 第2セットでこの数のゲームが終わったら締め切る。
 * (はっきり差がついてから選ぶと、予想の意味がなくなるため)
 */
export const SECOND_HALF_CLOSE_AFTER_GAMES = 3;

/**
 * 後半予想の状態。
 *   none   … AI の予想が試合ページに出ていない(後半予想はない)
 *   open   … 選べる
 *   closed … 締め切った(第2セットが進んだ・試合が終わった・ライブではない)
 */
export function secondHalfStatus(match: Match): "none" | "open" | "closed" {
  if (!match.ai?.published) return "none";
  if (match.status !== "live" || match.winner) return "closed";
  const p = match.points;
  if (!p) return "closed";
  const st = computeScore(p.log, p.format, p.firstServer);
  if (st.finished || st.sets.length === 0) return "closed";
  if (st.sets.length >= 2) return "closed";
  const played = st.games.filter((g) => g.set === 2).length;
  return played < SECOND_HALF_CLOSE_AFTER_GAMES ? "open" : "closed";
}

/** その人の後半予想の結果(試合の勝者が決まったあと) */
export type VersusAi = "beat-ai" | "both-hit" | "both-miss" | "lost-to-ai";

export function versusAi(pick: Side, aiPick: Side, winner: Side): VersusAi {
  const hit = pick === winner;
  const aiHit = aiPick === winner;
  if (hit && !aiHit) return "beat-ai";
  if (hit && aiHit) return "both-hit";
  if (!hit && !aiHit) return "both-miss";
  return "lost-to-ai";
}
