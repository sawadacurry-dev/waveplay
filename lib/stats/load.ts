// 検証の数字を出すために、試合と1人ずつの記録を読む(管理画面だけで使う)。

import "server-only";

import { getMatchEngagementRows } from "@/lib/api/engagement";
import { loadMatches } from "@/lib/api/store";
import { computeMatchStats } from "./match-stats";

/** 試合(予定とアーカイブの両方から探す)と、その検証の数字。試合がなければ undefined */
export async function loadMatchStats(matchId: string) {
  const { schedule, archives } = await loadMatches();
  const match = [...schedule, ...archives].find((m) => m.id === matchId);
  if (!match) return undefined;
  const rows = await getMatchEngagementRows(matchId);
  return { match, stats: computeMatchStats(match, rows) };
}
