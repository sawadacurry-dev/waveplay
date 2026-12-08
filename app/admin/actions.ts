"use server";

// 管理画面(/admin)から呼ぶ書き込み(Server Action)。
//
// ⚠️ Server Action は、画面を通さずに直接呼ばれることもある。
//    なので、どの関数も最初に「管理者か」をサーバーで確かめ、送られた値はすべて形と長さを確かめる。
//    コートの再生URLやコメントのルームは、画面から受け取らずに DB のコートの行から決める。

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { getAdminUser } from "@/lib/auth/current-user";
import {
  canWrite,
  createScheduleMatch,
  loadMatches,
  updateScheduleMatch,
} from "@/lib/api/store";
import { SPORT_LABELS, type BroadcastStatus, type Match, type SportCategory } from "@/types/match";

export type AdminActionState = { ok: boolean; message: string } | null;

const STATUSES: BroadcastStatus[] = ["upcoming", "live", "archived"];

/** 文字の項目を取り出す。前後の空白を除き、長すぎるものは null */
function text(formData: FormData, name: string, maxLength: number): string | null {
  const v = formData.get(name);
  if (typeof v !== "string") return "";
  const t = v.trim();
  return t.length > maxLength ? null : t;
}

/** 0〜999 の整数。空なら undefined、形が違えば null */
function scoreValue(formData: FormData, name: string): number | undefined | null {
  const t = text(formData, name, 3);
  if (t === "") return undefined;
  if (t === null || !/^\d{1,3}$/.test(t)) return null;
  return Number(t);
}

/** 確かめの共通部分。だめならその理由を返す */
async function guard(): Promise<string | null> {
  if (!(await getAdminUser())) {
    return "管理者としてログインしていません。ログインし直してから、もう一度試してください。";
  }
  if (!canWrite()) {
    return "仮データ(DB_DRIVER=mock)のときは保存できません。";
  }
  return null;
}

function failed(err: unknown): AdminActionState {
  const name = (err as { name?: string })?.name;
  if (name === "ConditionalCheckFailedException") {
    return { ok: false, message: "その試合が見つかりませんでした(消されたか、アーカイブの行です)。" };
  }
  console.error("[admin] 保存に失敗しました", err);
  return { ok: false, message: "保存に失敗しました。時間をおいて、もう一度試してください。" };
}

/** 試合の状態・配信するコート・スコアを直す */
export async function updateMatchAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };

  const id = text(formData, "id", 100);
  const status = text(formData, "status", 20) as BroadcastStatus | null;
  const courtText = text(formData, "court", 3);
  const home = scoreValue(formData, "scoreHome");
  const away = scoreValue(formData, "scoreAway");
  const periodLabel = text(formData, "periodLabel", 20);

  if (!id) return { ok: false, message: "試合が指定されていません。" };
  if (!status || !STATUSES.includes(status)) return { ok: false, message: "状態の値が正しくありません。" };
  if (home === null || away === null) return { ok: false, message: "スコアは 0〜999 の数字で入れてください。" };
  if ((home === undefined) !== (away === undefined)) {
    return { ok: false, message: "スコアは両方入れるか、両方空にしてください。" };
  }
  if (periodLabel === null) return { ok: false, message: "セット・ピリオドは20文字までです。" };
  if (courtText === null || (courtText !== "" && !/^\d{1,2}$/.test(courtText))) {
    return { ok: false, message: "コートの値が正しくありません。" };
  }

  const set: Partial<Omit<Match, "id">> = { status };
  const remove: (keyof Omit<Match, "id">)[] = [];

  // コート:再生URLとコメントのルームは、DB のコートの行から決める
  if (courtText === "") {
    remove.push("court", "playbackUrl", "chatRoomArn");
  } else {
    const { courts } = await loadMatches();
    const court = courts.find((c) => c.court === Number(courtText));
    if (!court) return { ok: false, message: `コート${courtText} がありません。` };
    Object.assign(set, {
      court: court.court,
      playbackUrl: court.playbackUrl,
      chatRoomArn: court.chatRoomArn,
    });
  }

  if (home === undefined || away === undefined) {
    remove.push("score");
  } else {
    set.score = { home, away, ...(periodLabel ? { periodLabel } : {}) };
  }

  try {
    await updateScheduleMatch(id, set, remove);
  } catch (err) {
    return failed(err);
  }
  refresh();
  return { ok: true, message: "保存しました。" };
}

/** 新しい試合を作る(「配信予定」で作る) */
export async function createMatchAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };

  const sport = text(formData, "sport", 30) as SportCategory | null;
  const tournamentName = text(formData, "tournamentName", 60);
  const round = text(formData, "round", 40);
  const startLocal = text(formData, "startTime", 16);
  const homeName = text(formData, "home", 40);
  const awayName = text(formData, "away", 40);
  const prefecture = text(formData, "prefecture", 10);
  const venueName = text(formData, "venue", 40);

  if (!sport || !(sport in SPORT_LABELS)) return { ok: false, message: "種目を選んでください。" };
  if (!tournamentName) return { ok: false, message: "大会名を入れてください(60文字まで)。" };
  if (round === null) return { ok: false, message: "ラウンドは40文字までです。" };
  if (!homeName || !awayName) return { ok: false, message: "対戦する2チームの名前を入れてください(40文字まで)。" };
  if (!prefecture || !venueName) return { ok: false, message: "都道府県と会場を入れてください。" };
  // <input type="datetime-local"> の値(日本時間として扱う)
  if (!startLocal || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(startLocal)) {
    return { ok: false, message: "開始日時を入れてください。" };
  }
  const startTime = `${startLocal}:00+09:00`;
  if (Number.isNaN(Date.parse(startTime))) return { ok: false, message: "開始日時が正しくありません。" };

  const match: Match = {
    id: `m-${randomUUID().slice(0, 8)}`,
    sport,
    tournamentName,
    ...(round ? { round } : {}),
    status: "upcoming",
    startTime,
    home: { id: `c-${randomUUID().slice(0, 8)}`, name: homeName },
    away: { id: `c-${randomUUID().slice(0, 8)}`, name: awayName },
    venue: { prefecture, name: venueName },
  };

  try {
    await createScheduleMatch(match);
  } catch (err) {
    return failed(err);
  }
  refresh();
  return { ok: true, message: `「${homeName} vs ${awayName}」を作りました。` };
}
