// 検証用の計測を数える(管理画面の「検証の数字」と CSV に使う)。
// ここには AWS や React を入れない(テストしやすくするため)。
//
// 「最後まで見た」= 試合が終わった時刻(最後のポイントの時刻)より前から見ていて、
//                   終わった時刻の少し前(BEAT_SLACK_MS)より後まで「見ている」が来ていた人。
// 「やめたとき」  = 最後に「見ている」が来た時刻までに入っていたポイントから、そのときのスコアを出す。
// ポイントの時刻(points.times)がない試合では、「最後まで」と「やめたとき」はわからない。

import { computeScore, type Side } from "@/lib/scoring/beach-tennis";
import type { Match } from "@/types/match";

/** 「見ている」は1分ごとに来るので、最後の1回が少し早くても「最後まで」とみなす幅 */
export const BEAT_SLACK_MS = 90_000;

export type Group = "a" | "b";

export interface ViewInput {
  firstSeen: number;
  lastSeen: number;
  group: Group;
}

export interface EngagementInput {
  /** 見ている人("u:<利用者>" か "v:<番号>")→ 見ていた時間 */
  views: Map<string, ViewInput>;
  /** 利用者 → 試合前の予想 */
  picks: Map<string, Side>;
  /** 利用者 → 後半予想 */
  secondHalfPicks: Map<string, Side>;
}

/** やめたときの段階 */
export type LeaveStage =
  | "before" // 試合が始まる前
  | "set1" // 第1セットの途中
  | "set2" // 第1セットのあと〜第2セットの途中
  | "set3" // 第3セット(マッチタイブレーク)の途中
  | "end" // 最後まで
  | "after" // 試合が終わってから見た
  | "unknown"; // ポイントの時刻がないのでわからない

export const STAGE_LABELS: Record<LeaveStage, string> = {
  before: "試合の前",
  set1: "第1セットの途中",
  set2: "第2セットの途中",
  set3: "第3セットの途中",
  end: "最後まで",
  after: "終わってから見た",
  unknown: "わからない",
};

export interface ViewerRow {
  no: number;
  group: Group;
  loggedIn: boolean;
  firstSeen?: number;
  lastSeen?: number;
  minutes?: number;
  stage: LeaveStage;
  /** その時点のスコア(例 "6-4 / 2-1") */
  scoreAtLeave?: string;
  pick?: Side;
  secondHalf?: Side;
}

export interface GroupSummary {
  viewers: number;
  /** 「最後まで」か「途中まで」かがわかった人 */
  judged: number;
  finished: number;
  medianMinutes?: number;
  stages: Record<LeaveStage, number>;
}

export interface MatchStats {
  /** 試合が終わった時刻(わからなければ undefined) */
  endedAt?: number;
  groups: Record<Group, GroupSummary>;
  predictions: {
    /** 試合前に予想した人 */
    pre: number;
    /** 後半予想をした人 */
    secondHalf: number;
    /** 試合前に予想して、後半も予想した人 */
    both: number;
    /** 後半予想で AI に乗った人 */
    withAi: number;
    /** 勝者が決まっていれば、AI に勝った人(AI がはずれて、自分は当たった) */
    beatAi?: number;
  };
  rows: ViewerRow[];
}

function emptyStages(): Record<LeaveStage, number> {
  return { before: 0, set1: 0, set2: 0, set3: 0, end: 0, after: 0, unknown: 0 };
}

function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** ポイントの時刻が全部そろっていれば、ログと時刻を返す */
function timedPoints(match: Match) {
  const p = match.points;
  if (!p || !p.times || p.times.length !== p.log.length || p.log.length === 0) return undefined;
  return p;
}

/** 試合が終わった時刻(最後のポイントの時刻)。終わっていない・時刻がないときは undefined */
export function matchEndedAt(match: Match): number | undefined {
  const p = timedPoints(match);
  if (!p) return undefined;
  return computeScore(p.log, p.format, p.firstServer).finished ? p.times!.at(-1) : undefined;
}

/** 最後に見ていた時刻から、やめたときの段階とスコアを出す */
export function leaveStage(
  match: Match,
  firstSeen: number,
  lastSeen: number,
): { stage: LeaveStage; score?: string } {
  const p = timedPoints(match);
  if (!p) return { stage: "unknown" };
  const endedAt = matchEndedAt(match);
  if (endedAt !== undefined) {
    if (firstSeen > endedAt) return { stage: "after" };
    if (lastSeen >= endedAt - BEAT_SLACK_MS) return { stage: "end" };
  }
  const k = p.times!.filter((t) => t <= lastSeen).length;
  if (k === 0) return { stage: "before" };
  const st = computeScore(p.log.slice(0, k), p.format, p.firstServer);
  const score = [
    ...st.sets.map((s) => `${s.home}-${s.away}`),
    ...(st.finished ? [] : [`${st.current.games.home}-${st.current.games.away}`]),
  ].join(" / ");
  if (st.finished) return { stage: "end", score };
  const stage: LeaveStage = st.current.set === 1 ? "set1" : st.current.set === 2 ? "set2" : "set3";
  return { stage, score };
}

export function computeMatchStats(match: Match, input: EngagementInput): MatchStats {
  const endedAt = matchEndedAt(match);
  const rows: ViewerRow[] = [];
  const seenUsers = new Set<string>();

  for (const [viewer, v] of input.views) {
    const userId = viewer.startsWith("u:") ? viewer.slice(2) : undefined;
    if (userId) seenUsers.add(userId);
    const { stage, score } = leaveStage(match, v.firstSeen, v.lastSeen);
    rows.push({
      no: 0,
      group: v.group,
      loggedIn: !!userId,
      firstSeen: v.firstSeen,
      lastSeen: v.lastSeen,
      minutes: Math.max(0, Math.round((v.lastSeen - v.firstSeen) / 60_000)),
      stage,
      scoreAtLeave: stage === "end" ? undefined : score,
      pick: userId ? input.picks.get(userId) : undefined,
      secondHalf: userId ? input.secondHalfPicks.get(userId) : undefined,
    });
  }
  // 予想はしたが、見ていた記録がない人(計測を入れる前に予想した人など)も行に入れる
  for (const userId of new Set([...input.picks.keys(), ...input.secondHalfPicks.keys()])) {
    if (seenUsers.has(userId)) continue;
    rows.push({
      no: 0,
      group: "b",
      loggedIn: true,
      stage: "unknown",
      pick: input.picks.get(userId),
      secondHalf: input.secondHalfPicks.get(userId),
    });
  }
  rows.sort((a, b) => (a.firstSeen ?? Infinity) - (b.firstSeen ?? Infinity));
  rows.forEach((r, i) => (r.no = i + 1));

  const groups = {} as Record<Group, GroupSummary>;
  for (const g of ["a", "b"] as const) {
    const mine = rows.filter((r) => r.group === g && r.firstSeen !== undefined);
    const stages = emptyStages();
    for (const r of mine) stages[r.stage] += 1;
    const judged = mine.filter((r) => ["before", "set1", "set2", "set3", "end"].includes(r.stage));
    groups[g] = {
      viewers: mine.length,
      judged: judged.length,
      finished: stages.end,
      medianMinutes: median(mine.map((r) => r.minutes ?? 0)),
      stages,
    };
  }

  const aiPick = match.ai?.favored;
  let both = 0;
  let withAi = 0;
  let beatAi = 0;
  for (const [userId, side] of input.secondHalfPicks) {
    if (input.picks.has(userId)) both += 1;
    if (side === aiPick) withAi += 1;
    if (match.winner && aiPick && aiPick !== match.winner && side === match.winner) beatAi += 1;
  }

  return {
    endedAt,
    groups,
    predictions: {
      pre: input.picks.size,
      secondHalf: input.secondHalfPicks.size,
      both,
      withAi,
      beatAi: match.winner && aiPick ? beatAi : undefined,
    },
    rows,
  };
}

const timeFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** 1人1行の CSV(Excel で開けるよう、頭に BOM を付ける)。利用者の id やメールは入れない */
export function statsCsv(match: Match, stats: MatchStats): string {
  const name = (s?: Side) => (s ? (s === "home" ? match.home.name : match.away.name) : "");
  const aiPick = match.ai?.favored;
  const header = [
    "番号",
    "グループ",
    "ログイン",
    "見始め",
    "最後に見ていた時刻",
    "見ていた分",
    "やめたとき",
    "やめたときのスコア",
    "試合前の予想",
    "後半予想",
    "AIに乗った・逆らった",
  ];
  const lines = stats.rows.map((r) => [
    String(r.no),
    r.group.toUpperCase(),
    r.loggedIn ? "はい" : "いいえ",
    r.firstSeen ? timeFormat.format(r.firstSeen) : "",
    r.lastSeen ? timeFormat.format(r.lastSeen) : "",
    r.minutes === undefined ? "" : String(r.minutes),
    STAGE_LABELS[r.stage],
    r.scoreAtLeave ?? "",
    name(r.pick),
    name(r.secondHalf),
    r.secondHalf && aiPick ? (r.secondHalf === aiPick ? "乗った" : "逆らった") : "",
  ]);
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return "\uFEFF" + [header, ...lines].map((l) => l.map(cell).join(",")).join("\r\n") + "\r\n";
}
