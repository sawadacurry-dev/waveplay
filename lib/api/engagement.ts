// 応援(チームを応援するボタン)と勝敗予想を読み書きする(サーバー専用)。
//
//   DB_DRIVER=dynamodb かつ ENGAGEMENT_TABLE があるとき … AWS DynamoDB の Engagement の表(infra/ で作る)
//   それ以外 … サーバーのメモリの中だけ(PC で試す用。サーバーを止めると消える)
//
// 押しすぎを止めるため、1人・1試合あたり MAX_CHEERS_PER_VIEWER 回までにする。
// 「1人」は、ログインしている人はその人、していない人はブラウザのクッキー(wp_vid)で見分ける。

import "server-only";

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { DB_DRIVER } from "./store";

export type CheerSide = "home" | "away";
export interface CheerTotals {
  home: number;
  away: number;
}

/** 1人・1試合あたりの上限 */
export const MAX_CHEERS_PER_VIEWER = 100;
/** 1回の送信でまとめて送れる数(画面は連打をまとめて送る) */
export const MAX_CHEERS_PER_REQUEST = 20;
/** 1人ぶんの回数の行を残す日数(過ぎたら DynamoDB が消す) */
const VIEWER_ROW_DAYS = 30;

const TABLE = process.env.ENGAGEMENT_TABLE;
const useDynamo = DB_DRIVER === "dynamodb" && !!TABLE;

let client: DynamoDBDocumentClient | undefined;
function getClient() {
  client ??= DynamoDBDocumentClient.from(
    new DynamoDBClient({ region: process.env.AWS_REGION ?? "ap-northeast-1" }),
  );
  return client;
}

// ---- メモリの中だけ版(PC で試す用) ----
const memory = globalThis as unknown as {
  __wpCheers?: Map<string, CheerTotals>;
  __wpCheerViewers?: Map<string, number>;
  __wpPredictions?: Map<string, Map<string, CheerSide>>; // 試合 → (利用者 → 選んだほう)
  __wpSecondHalf?: Map<string, Map<string, CheerSide>>; // 後半予想。形は同じ
  __wpViews?: Map<string, Map<string, ViewRecord>>; // 試合 → (見ている人 → 見ていた時間)
};
memory.__wpCheers ??= new Map();
memory.__wpCheerViewers ??= new Map();
memory.__wpPredictions ??= new Map();
memory.__wpSecondHalf ??= new Map();
memory.__wpViews ??= new Map();

const pk = (matchId: string) => `match#${matchId}`;

/** その試合の応援の合計 */
export async function getCheers(matchId: string): Promise<CheerTotals> {
  if (!useDynamo) return { ...(memory.__wpCheers!.get(matchId) ?? { home: 0, away: 0 }) };
  const res = await getClient().send(
    new GetCommand({ TableName: TABLE, Key: { pk: pk(matchId), sk: "cheer" } }),
  );
  return { home: Number(res.Item?.home ?? 0), away: Number(res.Item?.away ?? 0) };
}

/** ログインしていない人を見分けるクッキー(中身はでたらめな番号だけ) */
export const VIEWER_COOKIE = "wp_vid";
const VISITOR_ID = /^[0-9a-f-]{36}$/;

/** クッキーの番号が正しい形なら返す */
export function validVisitorId(value: string | undefined): string | undefined {
  return value && VISITOR_ID.test(value) ? value : undefined;
}

/** 回数を数えるときの「1人」の名前。ログインしている人はその人、していない人はクッキーの番号 */
export function viewerKey(userId: string | undefined, visitorId: string | undefined): string | undefined {
  if (userId) return `u:${userId}`;
  return visitorId ? `v:${visitorId}` : undefined;
}

/** その人が、その試合であと何回押せるか */
export async function getRemainingCheers(matchId: string, viewerId: string | undefined): Promise<number> {
  if (!viewerId) return MAX_CHEERS_PER_VIEWER;
  let used: number;
  if (!useDynamo) {
    used = memory.__wpCheerViewers!.get(`${matchId}|${viewerId}`) ?? 0;
  } else {
    const res = await getClient().send(
      new GetCommand({ TableName: TABLE, Key: { pk: pk(matchId), sk: `cheer#${viewerId}` } }),
    );
    used = Number(res.Item?.count ?? 0);
  }
  return Math.max(0, MAX_CHEERS_PER_VIEWER - used);
}

export type AddCheerResult =
  | { ok: true; totals: CheerTotals; remaining: number }
  | { ok: false; reason: "limit"; totals: CheerTotals; remaining: 0 };

/**
 * 応援を count 回足す。その人の上限を超えるなら、何も足さずに limit を返す。
 * count は 1〜MAX_CHEERS_PER_REQUEST(呼ぶ側で確かめる)
 */
export async function addCheer(
  matchId: string,
  side: CheerSide,
  count: number,
  viewerId: string,
): Promise<AddCheerResult> {
  if (!useDynamo) {
    const key = `${matchId}|${viewerId}`;
    const used = memory.__wpCheerViewers!.get(key) ?? 0;
    if (used + count > MAX_CHEERS_PER_VIEWER) {
      return { ok: false, reason: "limit", totals: await getCheers(matchId), remaining: 0 };
    }
    memory.__wpCheerViewers!.set(key, used + count);
    const totals = { ...(memory.__wpCheers!.get(matchId) ?? { home: 0, away: 0 }) };
    totals[side] += count;
    memory.__wpCheers!.set(matchId, totals);
    return { ok: true, totals, remaining: MAX_CHEERS_PER_VIEWER - used - count };
  }

  // 1. その人の回数を足す。上限を超えるときは DynamoDB が断る(同時に押されても超えない)
  let used: number;
  try {
    const res = await getClient().send(
      new UpdateCommand({
        TableName: TABLE,
        Key: { pk: pk(matchId), sk: `cheer#${viewerId}` },
        UpdateExpression: "ADD #c :n SET expiresAt = :exp",
        ConditionExpression: "attribute_not_exists(#c) OR #c <= :max",
        ExpressionAttributeNames: { "#c": "count" },
        ExpressionAttributeValues: {
          ":n": count,
          ":max": MAX_CHEERS_PER_VIEWER - count,
          ":exp": Math.floor(Date.now() / 1000) + VIEWER_ROW_DAYS * 24 * 60 * 60,
        },
        ReturnValues: "UPDATED_NEW",
      }),
    );
    used = Number(res.Attributes?.count ?? count);
  } catch (err) {
    if ((err as { name?: string })?.name === "ConditionalCheckFailedException") {
      return { ok: false, reason: "limit", totals: await getCheers(matchId), remaining: 0 };
    }
    throw err;
  }

  // 2. 試合の合計を足す
  const res = await getClient().send(
    new UpdateCommand({
      TableName: TABLE,
      Key: { pk: pk(matchId), sk: "cheer" },
      UpdateExpression: "ADD #side :n",
      ExpressionAttributeNames: { "#side": side },
      ExpressionAttributeValues: { ":n": count },
      ReturnValues: "ALL_NEW",
    }),
  );
  return {
    ok: true,
    totals: { home: Number(res.Attributes?.home ?? 0), away: Number(res.Attributes?.away ?? 0) },
    remaining: Math.max(0, MAX_CHEERS_PER_VIEWER - used),
  };
}

// ---- 勝敗予想 ----
//
// ログインした人だけが、1試合に1回だけ「どちらが勝つか」を選べる(選び直せない)。
// お金を払って参加する仕組みや、当たった人に景品・換金できるものを渡す仕組みは付けない(賭けにしないため)。
//
// 1回の予想で、次の3つを同時に書く(どれか1つでも書けなければ、全部書かない):
//   pk = "match#<試合id>"、sk = "pred#<利用者>"  … その人の予想(同じ人が2回目を書こうとすると断る)
//   pk = "match#<試合id>"、sk = "pred"           … その試合の予想の合計(home / away)
//   pk = "user#<利用者>"、 sk = "pred#<試合id>"  … その人の予想の一覧(アカウント画面の的中数に使う)
// 後半予想(AI に乗る・逆らう)も同じ形で、"pred" のところが "pred2" になる

export type PredictionTotals = CheerTotals;

/**
 * 予想の種類。
 *   match       … 試合前の勝敗予想(sk は "pred" / "pred#…")
 *   second-half … 第1セットのあとの後半予想(AI に乗る・逆らう。sk は "pred2" / "pred2#…")
 * 後半予想も、1試合に1回だけ・選び直せない・お金や景品なし
 */
export type PredictionKind = "match" | "second-half";
const PRED_SK = { match: "pred", "second-half": "pred2" } as const;
const memoryPicks = (kind: PredictionKind) =>
  kind === "match" ? memory.__wpPredictions! : memory.__wpSecondHalf!;

export interface PredictionSummary {
  totals: PredictionTotals;
  /** その人が選んだほう(選んでいない・ログインしていないときは undefined) */
  mine?: CheerSide;
}

/** その試合の予想の合計と、その人の予想 */
export async function getPredictionSummary(
  matchId: string,
  userId: string | undefined,
  kind: PredictionKind = "match",
): Promise<PredictionSummary> {
  const sk = PRED_SK[kind];
  if (!useDynamo) {
    const picks = memoryPicks(kind).get(matchId) ?? new Map<string, CheerSide>();
    const totals = { home: 0, away: 0 };
    for (const side of picks.values()) totals[side] += 1;
    return { totals, mine: userId ? picks.get(userId) : undefined };
  }
  const [totalsRes, mineRes] = await Promise.all([
    getClient().send(new GetCommand({ TableName: TABLE, Key: { pk: pk(matchId), sk } })),
    userId
      ? getClient().send(
          new GetCommand({ TableName: TABLE, Key: { pk: pk(matchId), sk: `${sk}#u:${userId}` } }),
        )
      : Promise.resolve(undefined),
  ]);
  const pick = mineRes?.Item?.pick;
  return {
    totals: { home: Number(totalsRes.Item?.home ?? 0), away: Number(totalsRes.Item?.away ?? 0) },
    mine: pick === "home" || pick === "away" ? pick : undefined,
  };
}

/** 予想を入れる。もう選んでいたら "already" */
export async function addPrediction(
  matchId: string,
  userId: string,
  side: CheerSide,
  kind: PredictionKind = "match",
): Promise<"ok" | "already"> {
  const sk = PRED_SK[kind];
  if (!useDynamo) {
    const picks = memoryPicks(kind).get(matchId) ?? new Map<string, CheerSide>();
    if (picks.has(userId)) return "already";
    picks.set(userId, side);
    memoryPicks(kind).set(matchId, picks);
    return "ok";
  }
  const createdAt = new Date().toISOString();
  try {
    await getClient().send(
      new TransactWriteCommand({
        TransactItems: [
          {
            Put: {
              TableName: TABLE,
              Item: { pk: pk(matchId), sk: `${sk}#u:${userId}`, pick: side, createdAt },
              ConditionExpression: "attribute_not_exists(pk)",
            },
          },
          {
            Put: {
              TableName: TABLE,
              Item: { pk: `user#${userId}`, sk: `${sk}#${matchId}`, matchId, pick: side, createdAt },
            },
          },
          {
            Update: {
              TableName: TABLE,
              Key: { pk: pk(matchId), sk },
              UpdateExpression: "ADD #side :one",
              ExpressionAttributeNames: { "#side": side },
              ExpressionAttributeValues: { ":one": 1 },
            },
          },
        ],
      }),
    );
    return "ok";
  } catch (err) {
    // 1つ目の「まだ選んでいない」の条件で断られた = もう選んでいる
    const reasons = (err as { CancellationReasons?: { Code?: string }[] })?.CancellationReasons;
    if (reasons?.[0]?.Code === "ConditionalCheckFailed") return "already";
    throw err;
  }
}

/** その人の試合前の勝敗予想の一覧(試合id と選んだほう)。"pred2#…"(後半予想)は入らない */
export async function getUserPredictions(
  userId: string,
): Promise<{ matchId: string; pick: CheerSide }[]> {
  if (!useDynamo) {
    const list: { matchId: string; pick: CheerSide }[] = [];
    for (const [matchId, picks] of memory.__wpPredictions!) {
      const pick = picks.get(userId);
      if (pick) list.push({ matchId, pick });
    }
    return list;
  }
  const list: { matchId: string; pick: CheerSide }[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const res = await getClient().send(
      new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: "pk = :pk AND begins_with(sk, :pred)",
        ExpressionAttributeValues: { ":pk": `user#${userId}`, ":pred": "pred#" },
        ExclusiveStartKey: startKey,
      }),
    );
    for (const item of res.Items ?? []) {
      if (typeof item.matchId === "string" && (item.pick === "home" || item.pick === "away")) {
        list.push({ matchId: item.matchId, pick: item.pick });
      }
    }
    startKey = res.LastEvaluatedKey;
  } while (startKey);
  return list;
}

// ---- 検証用の計測(見ていた時間) ----
//
// 試合ページを開いている人の画面が、1分ごとに「まだ見ている」を送ってくる(components/match/ViewBeacon.tsx)。
// 1人1行で、最初に来た時刻・最後に来た時刻・グループ(A/B)だけを残す。名前やメールは残さない。
//   pk = "match#<試合id>"、sk = "view#<見ている人>"
// 「途中で見るのをやめたか」は、最後に来た時刻と、試合が終わった時刻(points.times)を比べてわかる。

/** 観戦会の A/B。a = 予想や AI なしで見る、b = いつもどおり(予想・AI あり) */
export type ViewGroup = "a" | "b";

export interface ViewRecord {
  firstSeen: number; // ミリ秒
  lastSeen: number;
  beats: number;
  group: ViewGroup;
}

/** 計測の行を残す日数(最終発表のあとまで残す) */
const VIEW_ROW_DAYS = 90;
/** これより短い間に来た「見ている」は数えない(連打や二重送信で行を書きすぎないため) */
export const VIEW_BEAT_MIN_MS = 30_000;

/** 「見ている」を1回記録する。短い間に2回来たら、2回目は何もしない */
export async function recordView(matchId: string, viewerId: string, group: ViewGroup): Promise<void> {
  const now = Date.now();
  if (!useDynamo) {
    const views = memory.__wpViews!.get(matchId) ?? new Map<string, ViewRecord>();
    const v = views.get(viewerId);
    if (v && now - v.lastSeen < VIEW_BEAT_MIN_MS) return;
    views.set(viewerId, {
      firstSeen: v?.firstSeen ?? now,
      lastSeen: now,
      beats: (v?.beats ?? 0) + 1,
      group,
    });
    memory.__wpViews!.set(matchId, views);
    return;
  }
  try {
    await getClient().send(
      new UpdateCommand({
        TableName: TABLE,
        Key: { pk: pk(matchId), sk: `view#${viewerId}` },
        UpdateExpression:
          "SET firstSeen = if_not_exists(firstSeen, :now), lastSeen = :now, grp = :g, expiresAt = :exp ADD beats :one",
        ConditionExpression: "attribute_not_exists(lastSeen) OR lastSeen < :recent",
        ExpressionAttributeValues: {
          ":now": now,
          ":g": group,
          ":one": 1,
          ":recent": now - VIEW_BEAT_MIN_MS,
          ":exp": Math.floor(now / 1000) + VIEW_ROW_DAYS * 24 * 60 * 60,
        },
      }),
    );
  } catch (err) {
    if ((err as { name?: string })?.name === "ConditionalCheckFailedException") return;
    throw err;
  }
}

/** 管理画面の「検証の数字」に使う、その試合の1人ずつの記録 */
export interface MatchEngagementRows {
  /** 見ている人 → 見ていた時間 */
  views: Map<string, ViewRecord>;
  /** 利用者 → 試合前の予想 */
  picks: Map<string, CheerSide>;
  /** 利用者 → 後半予想 */
  secondHalfPicks: Map<string, CheerSide>;
}

/** その試合の、見ていた時間と予想を1人ずつ読む(管理画面だけで使う。観客の画面からは呼ばない) */
export async function getMatchEngagementRows(matchId: string): Promise<MatchEngagementRows> {
  if (!useDynamo) {
    return {
      views: new Map(memory.__wpViews!.get(matchId) ?? []),
      picks: new Map(memory.__wpPredictions!.get(matchId) ?? []),
      secondHalfPicks: new Map(memory.__wpSecondHalf!.get(matchId) ?? []),
    };
  }
  const rows: MatchEngagementRows = { views: new Map(), picks: new Map(), secondHalfPicks: new Map() };
  let startKey: Record<string, unknown> | undefined;
  do {
    const res = await getClient().send(
      new QueryCommand({
        TableName: TABLE,
        KeyConditionExpression: "pk = :pk",
        ExpressionAttributeValues: { ":pk": pk(matchId) },
        ExclusiveStartKey: startKey,
      }),
    );
    for (const item of res.Items ?? []) {
      const sk = String(item.sk ?? "");
      const pick = item.pick === "home" || item.pick === "away" ? (item.pick as CheerSide) : undefined;
      if (sk.startsWith("view#")) {
        rows.views.set(sk.slice(5), {
          firstSeen: Number(item.firstSeen ?? 0),
          lastSeen: Number(item.lastSeen ?? 0),
          beats: Number(item.beats ?? 0),
          group: item.grp === "a" ? "a" : "b",
        });
      } else if (sk.startsWith("pred#u:") && pick) {
        rows.picks.set(sk.slice(7), pick);
      } else if (sk.startsWith("pred2#u:") && pick) {
        rows.secondHalfPicks.set(sk.slice(8), pick);
      }
    }
    startKey = res.LastEvaluatedKey;
  } while (startKey);
  return rows;
}
