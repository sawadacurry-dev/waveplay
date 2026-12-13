// 応援(チームを応援するボタン)の数を読み書きする(サーバー専用)。
//
//   DB_DRIVER=dynamodb かつ ENGAGEMENT_TABLE があるとき … AWS DynamoDB の Engagement の表(infra/ で作る)
//   それ以外 … サーバーのメモリの中だけ(PC で試す用。サーバーを止めると消える)
//
// 押しすぎを止めるため、1人・1試合あたり MAX_CHEERS_PER_VIEWER 回までにする。
// 「1人」は、ログインしている人はその人、していない人はブラウザのクッキー(wp_vid)で見分ける。

import "server-only";

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, GetCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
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
};
memory.__wpCheers ??= new Map();
memory.__wpCheerViewers ??= new Map();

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
