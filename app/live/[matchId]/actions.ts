"use server";

// 勝敗予想・後半予想を入れる(Server Action)。
// ⚠️ 画面を通さずに直接呼ばれることもあるので、ログイン・試合の状態・値をすべてサーバーで確かめる。

import { refresh } from "next/cache";
import { getCurrentUser } from "@/lib/auth/current-user";
import { getMatchById } from "@/lib/api/matches";
import { addPrediction } from "@/lib/api/engagement";
import { secondHalfStatus } from "@/lib/predict/second-half";

export type PredictState = { ok: boolean; message: string } | null;

export async function predictAction(_prev: PredictState, formData: FormData): Promise<PredictState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "予想するにはログインしてください。" };

  const matchId = formData.get("matchId");
  const side = formData.get("side");
  if (typeof matchId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(matchId)) {
    return { ok: false, message: "試合が指定されていません。" };
  }
  if (side !== "home" && side !== "away") return { ok: false, message: "チームを選んでください。" };

  const match = await getMatchById(matchId);
  if (!match) return { ok: false, message: "試合が見つかりませんでした。" };
  // 予想できるのは、始まる前(配信予定)の試合だけ
  if (match.status !== "upcoming") return { ok: false, message: "この試合の予想は締め切りました。" };

  try {
    const result = await addPrediction(matchId, user.userId, side);
    if (result === "already") return { ok: false, message: "この試合はもう予想しています。" };
  } catch (err) {
    console.error("[predict] 予想を保存できませんでした", err);
    return { ok: false, message: "保存できませんでした。時間をおいて、もう一度試してください。" };
  }
  refresh();
  const name = side === "home" ? match.home.name : match.away.name;
  return { ok: true, message: `「${name}」の勝ちを予想しました。` };
}

/**
 * 後半予想(第1セットのあと、AI に乗るか・逆らうか)を入れる。
 * 選べるのは、AI の予想が試合ページに出ていて、第2セットの最初のほうまで(secondHalfStatus)
 */
export async function secondHalfPredictAction(
  _prev: PredictState,
  formData: FormData,
): Promise<PredictState> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "予想するにはログインしてください。" };

  const matchId = formData.get("matchId");
  const side = formData.get("side");
  if (typeof matchId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(matchId)) {
    return { ok: false, message: "試合が指定されていません。" };
  }
  if (side !== "home" && side !== "away") return { ok: false, message: "チームを選んでください。" };

  const match = await getMatchById(matchId);
  if (!match) return { ok: false, message: "試合が見つかりませんでした。" };
  if (secondHalfStatus(match) !== "open") {
    return { ok: false, message: "後半の予想は締め切りました。" };
  }

  try {
    const result = await addPrediction(matchId, user.userId, side, "second-half");
    if (result === "already") return { ok: false, message: "後半の予想はもうしています。" };
  } catch (err) {
    console.error("[predict] 後半予想を保存できませんでした", err);
    return { ok: false, message: "保存できませんでした。時間をおいて、もう一度試してください。" };
  }
  refresh();
  return {
    ok: true,
    message: side === match.ai?.favored ? "AI に乗りました。" : "AI に逆らいました。",
  };
}
