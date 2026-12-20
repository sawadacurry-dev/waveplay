"use server";

// 管理画面(/admin)から呼ぶ書き込み(Server Action)。
//
// ⚠️ Server Action は、画面を通さずに直接呼ばれることもある。
//    なので、どの関数も最初に「管理者か」をサーバーで確かめ、送られた値はすべて形と長さを確かめる。
//    コートの再生URLやコメントのルームは、画面から受け取らずに DB のコートの行から決める。

import { randomUUID } from "node:crypto";
import { refresh } from "next/cache";
import { getAdminUser } from "@/lib/auth/current-user";
import { durationLabel, getRecording } from "@/lib/api/recordings";
import {
  archiveScheduleMatch,
  canWrite,
  createScheduleMatch,
  deleteScheduleMatch,
  loadMatches,
  savePointRecord,
  updateScheduleMatch,
} from "@/lib/api/store";
import {
  computeScore,
  isValidPointLog,
  MAX_POINTS,
  toDisplayScore,
  type PointFormat,
  type Side,
} from "@/lib/scoring/beach-tennis";
import { buildFirstSetFacts } from "@/lib/ai/first-set-facts";
import { getPredictionSummary } from "@/lib/api/engagement";
import { generateInsight, InsightError } from "@/lib/ai/match-insight";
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
    return {
      ok: false,
      message: "その試合が見つからないか、いまはできません(消されたか、ライブ中の試合です)。",
    };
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
  const winner = text(formData, "winner", 10);

  if (!id) return { ok: false, message: "試合が指定されていません。" };
  if (!status || !STATUSES.includes(status)) return { ok: false, message: "状態の値が正しくありません。" };
  if (home === null || away === null) return { ok: false, message: "スコアは 0〜999 の数字で入れてください。" };
  if ((home === undefined) !== (away === undefined)) {
    return { ok: false, message: "スコアは両方入れるか、両方空にしてください。" };
  }
  if (periodLabel === null) return { ok: false, message: "セット・ピリオドは20文字までです。" };
  if (winner === null || (winner !== "" && winner !== "home" && winner !== "away")) {
    return { ok: false, message: "勝ったチームの値が正しくありません。" };
  }
  if (winner && status !== "archived") {
    return { ok: false, message: "勝ったチームは、状態を「終了」にするときに選んでください。" };
  }
  if (courtText === null || (courtText !== "" && !/^\d{1,2}$/.test(courtText))) {
    return { ok: false, message: "コートの値が正しくありません。" };
  }

  const set: Partial<Omit<Match, "id">> = { status };
  const remove: (keyof Omit<Match, "id">)[] = [];

  // コート:再生URLとコメントのルームは、DB のコートの行から決める
  if (courtText === "") {
    remove.push("court", "playbackUrl", "chatRoomArn");
  } else {
    const { courts, schedule } = await loadMatches();
    const court = courts.find((c) => c.court === Number(courtText));
    if (!court) return { ok: false, message: `コート${courtText} がありません。` };
    // 同じコートで2つの試合をライブにすると、両方に同じ映像とコメントが出てしまう
    if (status === "live") {
      const other = schedule.find(
        (m) => m.id !== id && m.status === "live" && m.court === court.court,
      );
      if (other) {
        return {
          ok: false,
          message: `コート${court.court}は「${other.home.name} vs ${other.away.name}」がライブ中です。先にそちらを「終了」にするか、別のコートを選んでください。`,
        };
      }
    }
    Object.assign(set, {
      court: court.court,
      playbackUrl: court.playbackUrl,
      chatRoomArn: court.chatRoomArn,
    });
  }

  // 勝ったチーム(勝敗予想の答え)
  if (winner === "home" || winner === "away") set.winner = winner;
  else remove.push("winner");

  // ポイントを1つずつ記録している試合は、スコアの欄が出ていない(記録から計算する)
  if (!formData.has("scoreHome")) {
    // スコアはそのまま
  } else if (home === undefined || away === undefined) {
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

type MatchDetails = Pick<Match, "sport" | "tournamentName" | "round" | "startTime" | "venue"> & {
  homeName: string;
  awayName: string;
};

/** 試合の情報(種目・大会名・日時・チーム・会場)を取り出して確かめる。だめなら理由の文字 */
function parseDetails(formData: FormData): MatchDetails | string {
  const sport = text(formData, "sport", 30) as SportCategory | null;
  const tournamentName = text(formData, "tournamentName", 60);
  const round = text(formData, "round", 40);
  const startLocal = text(formData, "startTime", 16);
  const homeName = text(formData, "home", 40);
  const awayName = text(formData, "away", 40);
  const prefecture = text(formData, "prefecture", 10);
  const venueName = text(formData, "venue", 40);

  if (!sport || !(sport in SPORT_LABELS)) return "種目を選んでください。";
  if (!tournamentName) return "大会名を入れてください(60文字まで)。";
  if (round === null) return "ラウンドは40文字までです。";
  if (!homeName || !awayName) return "対戦する2チームの名前を入れてください(40文字まで)。";
  if (!prefecture || !venueName) return "都道府県と会場を入れてください。";
  // <input type="datetime-local"> の値(日本時間として扱う)
  if (!startLocal || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(startLocal)) {
    return "開始日時を入れてください。";
  }
  const startTime = `${startLocal}:00+09:00`;
  if (Number.isNaN(Date.parse(startTime))) return "開始日時が正しくありません。";

  return {
    sport,
    tournamentName,
    round: round || undefined,
    startTime,
    homeName,
    awayName,
    venue: { prefecture, name: venueName },
  };
}

/** 新しい試合を作る(「配信予定」で作る) */
export async function createMatchAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };

  const d = parseDetails(formData);
  if (typeof d === "string") return { ok: false, message: d };

  const match: Match = {
    id: `m-${randomUUID().slice(0, 8)}`,
    sport: d.sport,
    tournamentName: d.tournamentName,
    ...(d.round ? { round: d.round } : {}),
    status: "upcoming",
    startTime: d.startTime,
    home: { id: `c-${randomUUID().slice(0, 8)}`, name: d.homeName },
    away: { id: `c-${randomUUID().slice(0, 8)}`, name: d.awayName },
    venue: d.venue,
  };

  try {
    await createScheduleMatch(match);
  } catch (err) {
    return failed(err);
  }
  refresh();
  return { ok: true, message: `「${d.homeName} vs ${d.awayName}」を作りました。` };
}

/** 試合の情報(種目・大会名・ラウンド・日時・チーム名・会場)を直す */
export async function updateMatchDetailsAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };

  const id = text(formData, "id", 100);
  if (!id) return { ok: false, message: "試合が指定されていません。" };
  const d = parseDetails(formData);
  if (typeof d === "string") return { ok: false, message: d };

  // チームの id はそのまま残し、名前だけ変える
  const { schedule } = await loadMatches();
  const current = schedule.find((m) => m.id === id);
  if (!current) return { ok: false, message: "その試合が見つかりませんでした。" };

  const set: Partial<Omit<Match, "id">> = {
    sport: d.sport,
    tournamentName: d.tournamentName,
    startTime: d.startTime,
    home: { ...current.home, name: d.homeName },
    away: { ...current.away, name: d.awayName },
    venue: d.venue,
    ...(d.round ? { round: d.round } : {}),
  };
  const remove: (keyof Omit<Match, "id">)[] = d.round ? [] : ["round"];

  try {
    await updateScheduleMatch(id, set, remove);
  } catch (err) {
    return failed(err);
  }
  refresh();
  return { ok: true, message: "試合の情報を保存しました。" };
}

/** 試合を消す。ライブ中の試合は消せない(先に「終了」か「配信予定」にする)。戻せない */
export async function deleteMatchAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };

  const id = text(formData, "id", 100);
  if (!id) return { ok: false, message: "試合が指定されていません。" };

  try {
    await deleteScheduleMatch(id);
  } catch (err) {
    return failed(err);
  }
  refresh();
  return { ok: true, message: "消しました。" };
}

/** 録画を付けて、試合をアーカイブに出す(「今日の試合」から外れ、アーカイブ一覧に並ぶ) */
export async function archiveMatchAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };

  const id = text(formData, "id", 100);
  const prefix = text(formData, "recording", 300);
  if (!id) return { ok: false, message: "試合が指定されていません。" };
  if (!prefix) return { ok: false, message: "録画を選んでください。" };

  // 画面から送られた場所は信用せず、S3 に本当にある・録画が終わっているかを確かめる
  let recording;
  try {
    recording = await getRecording(prefix);
  } catch (err) {
    console.error("[admin] 録画を読めませんでした", err);
    return { ok: false, message: "録画を読めませんでした。時間をおいて、もう一度試してください。" };
  }
  if (!recording) return { ok: false, message: "その録画が見つかりませんでした。" };
  if (!recording.endedAt) {
    return { ok: false, message: "まだ録画中です。配信ソフトで配信を終えてから、1分ほど待ってください。" };
  }

  try {
    await archiveScheduleMatch(id, {
      archiveUrl: recording.playbackUrl,
      archiveDurationLabel: recording.durationMs ? durationLabel(recording.durationMs) : undefined,
      thumbnailUrl: recording.thumbnailUrl,
      // 録画の始まり。ポイントの時刻と合わせて、録画の何秒目かを出す(ビーチショートが読む)
      archiveStartedAt: recording.startedAt || undefined,
    });
  } catch (err) {
    return failed(err);
  }
  refresh();
  return { ok: true, message: "アーカイブに出しました。" };
}

// ---- 1ポイントずつのスコア入力(ビーチテニス) ----

/** 記録から、画面に出すスコアを作る */
function scoreFromRecord(points: NonNullable<Match["points"]>): Match["score"] {
  return toDisplayScore(computeScore(points.log, points.format, points.firstServer));
}

/** ポイントの記録を始める(形式と最初のサーブを決める) */
export async function startPointsAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };

  const id = text(formData, "id", 100);
  const sets = text(formData, "sets", 2);
  const firstServer = text(formData, "firstServer", 10);
  if (!id) return { ok: false, message: "試合が指定されていません。" };
  if (sets !== "1" && sets !== "3" && sets !== "3mtb") {
    return { ok: false, message: "試合の形式を選んでください。" };
  }
  if (firstServer !== "home" && firstServer !== "away") {
    return { ok: false, message: "最初にサーブするチームを選んでください。" };
  }

  const { schedule } = await loadMatches();
  const match = schedule.find((m) => m.id === id);
  if (!match) return { ok: false, message: "その試合が見つかりませんでした。" };
  if (match.sport !== "beach-tennis") {
    return { ok: false, message: "ポイントの記録は、いまはビーチテニスだけです。" };
  }

  const format: PointFormat =
    sets === "1"
      ? { sets: 1, finalMatchTiebreak: false }
      : { sets: 3, finalMatchTiebreak: sets === "3mtb" };
  const points = { log: "", format, firstServer: firstServer as Side, times: [] as number[] };

  try {
    await savePointRecord(id, points, scoreFromRecord(points), null);
  } catch (err) {
    const name = (err as { name?: string })?.name;
    if (name === "ConditionalCheckFailedException") {
      return { ok: false, message: "もう記録が始まっています。画面を読み込み直してください。" };
    }
    return failed(err);
  }
  refresh();
  return { ok: true, message: "記録を始めました。" };
}

/**
 * 1ポイント足す・1つ戻す・記録を消す。
 * op: "home" | "away" | "undo" | "reset"
 * count: 画面に出ていたときの記録の長さ(2回押し・2台同時を防ぐ)
 */
export async function pointAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };

  const id = text(formData, "id", 100);
  const op = text(formData, "op", 10);
  const countText = text(formData, "count", 4);
  if (!id) return { ok: false, message: "試合が指定されていません。" };
  if (op !== "home" && op !== "away" && op !== "undo" && op !== "reset") {
    return { ok: false, message: "操作の値が正しくありません。" };
  }
  if (!countText || !/^\d{1,4}$/.test(countText)) {
    return { ok: false, message: "画面を読み込み直してください。" };
  }
  const count = Number(countText);

  const { schedule } = await loadMatches();
  const match = schedule.find((m) => m.id === id);
  if (!match?.points || !isValidPointLog(match.points.log)) {
    return { ok: false, message: "記録が見つかりませんでした。画面を読み込み直してください。" };
  }
  const current = match.points;
  if (current.log.length !== count) {
    return { ok: false, message: "ほかの画面で記録が変わりました。画面を読み込み直してください。" };
  }

  if (op === "reset") {
    try {
      await savePointRecord(id, null, null, count);
    } catch (err) {
      return pointFailed(err);
    }
    refresh();
    return { ok: true, message: "記録を消しました。" };
  }

  // 時刻は log と同じ長さのときだけ続ける(時刻を残す前に始めた記録・形が崩れた記録には付けない)
  const times =
    Array.isArray(current.times) && current.times.length === count ? current.times : undefined;

  let log: string;
  let nextTimes: number[] | undefined;
  if (op === "undo") {
    if (count === 0) return { ok: false, message: "戻すポイントがありません。" };
    log = current.log.slice(0, -1);
    nextTimes = times?.slice(0, -1);
  } else {
    if (computeScore(current.log, current.format, current.firstServer).finished) {
      return { ok: false, message: "試合はもう終わっています。間違えたときは「1つ戻す」を押してください。" };
    }
    if (count >= MAX_POINTS) return { ok: false, message: "これ以上は記録できません。" };
    log = current.log + (op === "home" ? "h" : "a");
    nextTimes = times ? [...times, Date.now()] : undefined;
  }

  const points: NonNullable<Match["points"]> = { ...current, log };
  if (nextTimes) points.times = nextTimes;
  else delete points.times;
  try {
    await savePointRecord(id, points, scoreFromRecord(points), count);
  } catch (err) {
    return pointFailed(err);
  }
  refresh();
  return { ok: true, message: op === "undo" ? "1つ戻しました。" : "" };
}

function pointFailed(err: unknown): AdminActionState {
  if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
    return { ok: false, message: "ほかの画面で記録が変わりました。画面を読み込み直してください。" };
  }
  return failed(err);
}

// ---- AI の前半要約・後半予想 ----

const LOCKED =
  "もう観客が後半の予想(AI に乗る・逆らう)をしているので、作り直す・消すはできません(隠すことはできます)。";

/** 観客がもう後半予想をしているか。していたら、AI の予想を変えると答え合わせがずれるので変えさせない */
async function hasSecondHalfPicks(matchId: string): Promise<boolean> {
  const { totals } = await getPredictionSummary(matchId, undefined, "second-half");
  return totals.home + totals.away > 0;
}

/**
 * 第1セットの記録から、AI の要約・予想を作る(作り直すときも同じ)。
 * 作ったものは、まだ試合ページに出さない(published: false)。管理画面で読んでから出す。
 * 💰 押すたびに Bedrock を1回呼ぶ(約2円)
 */
export async function generateInsightAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };

  const id = text(formData, "id", 100);
  if (!id) return { ok: false, message: "試合が指定されていません。" };

  const { schedule } = await loadMatches();
  const match = schedule.find((m) => m.id === id);
  if (!match?.points || !isValidPointLog(match.points.log)) {
    return { ok: false, message: "ポイントの記録がありません。" };
  }
  const { log, format, firstServer } = match.points;
  if (format.sets !== 3) {
    return { ok: false, message: "1セットマッチには後半がないので、AI の予想は作れません。" };
  }
  if (await hasSecondHalfPicks(id)) return { ok: false, message: LOCKED };
  const names = { home: match.home.name, away: match.away.name };
  const facts = buildFirstSetFacts(log, format, firstServer, names);
  if (!facts) return { ok: false, message: "第1セットが終わってから押してください。" };

  let ai;
  try {
    ai = await generateInsight(facts, names);
  } catch (err) {
    if (err instanceof InsightError) return { ok: false, message: err.message };
    console.error("[admin] AI の要約・予想を作れませんでした", err);
    return {
      ok: false,
      message: "AI を呼べませんでした。時間をおいて、もう一度押してください。",
    };
  }

  try {
    await updateScheduleMatch(id, { ai });
  } catch (err) {
    return failed(err);
  }
  refresh();
  return { ok: true, message: "作りました。読んでから「試合ページに出す」を押してください。" };
}

/** AI の要約・予想を、試合ページに出す・隠す・消す。op: "publish" | "hide" | "delete" */
export async function insightVisibilityAction(
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const denied = await guard();
  if (denied) return { ok: false, message: denied };

  const id = text(formData, "id", 100);
  const op = text(formData, "op", 10);
  if (!id) return { ok: false, message: "試合が指定されていません。" };
  if (op !== "publish" && op !== "hide" && op !== "delete") {
    return { ok: false, message: "操作の値が正しくありません。" };
  }

  const { schedule } = await loadMatches();
  const match = schedule.find((m) => m.id === id);
  if (!match?.ai) return { ok: false, message: "AI の要約・予想がありません。" };

  if (op === "delete" && (await hasSecondHalfPicks(id))) return { ok: false, message: LOCKED };

  try {
    if (op === "delete") await updateScheduleMatch(id, {}, ["ai"]);
    else await updateScheduleMatch(id, { ai: { ...match.ai, published: op === "publish" } });
  } catch (err) {
    return failed(err);
  }
  refresh();
  return {
    ok: true,
    message: op === "publish" ? "試合ページに出しました。" : op === "hide" ? "隠しました。" : "消しました。",
  };
}
