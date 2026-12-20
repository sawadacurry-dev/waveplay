// 試合データの読み出し元を切り替える(サーバー専用)。
//
//   DB_DRIVER=mock(既定)   lib/api/mock-data.ts の仮データ。AWS なしで動く
//   DB_DRIVER=dynamodb      AWS DynamoDB の WavePlay の表(infra/ で作る)
//
// アクセスキーはコードにも .env.local にも書かない。
//   PC では `aws sso login` したプロファイル(.env.local の AWS_PROFILE)、
//   AWS 上(Amplify)では IAM ロールで認証する。ビーチショートと同じやり方。

import "server-only";

import { cache } from "react";
import { connection } from "next/server";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  ScanCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { Match } from "@/types/match";
import { MOCK_ARCHIVES, MOCK_MATCHES } from "./mock-data";
import { getViewerCount } from "./viewers";

export const DB_DRIVER = (process.env.DB_DRIVER ?? "mock") as "mock" | "dynamodb";

/**
 * 表の中で、その行がどれに属するか。
 * - schedule: 今日の試合(ライブ・配信予定・終わった試合)
 * - archive:  アーカイブ一覧に並ぶ動画
 * - court:    コートごとの配信(IVS の再生URLとコメントのルーム)。試合ではない。
 *             npm run db:seed が infra/cdk-outputs.json から入れる
 */
export type Collection = "schedule" | "archive" | "court";

/** DynamoDB の1行 = 試合1件 + どちらの一覧か */
export type MatchItem = Match & { collection: "schedule" | "archive" };

/** コートの行(id は "court-1" のような形) */
export interface Court {
  court: number;
  playbackUrl: string;
  chatRoomArn: string;
}
type CourtItem = Court & { id: string; collection: "court" };

export interface MatchCollections {
  schedule: Match[];
  archives: Match[];
  courts: Court[];
}

let client: DynamoDBDocumentClient | undefined;

function getClient() {
  client ??= DynamoDBDocumentClient.from(
    new DynamoDBClient({ region: process.env.AWS_REGION ?? "ap-northeast-1" }),
  );
  return client;
}

function requireTableName() {
  const name = process.env.MATCHES_TABLE;
  if (!name) {
    throw new Error(
      "環境変数 MATCHES_TABLE が設定されていません(docs/aws-setup.md を参照)",
    );
  }
  return name;
}

async function scanAll(): Promise<(MatchItem | CourtItem)[]> {
  // 💰 試合の数が少ないうちは表を丸ごと読むのがいちばん簡単で、費用もほぼかからない。
  // 数千件を超えたら、status や開始日時で引ける索引(GSI)を足して Query に変える。
  const items: (MatchItem | CourtItem)[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const res = await getClient().send(
      new ScanCommand({ TableName: requireTableName(), ExclusiveStartKey: startKey }),
    );
    items.push(...((res.Items ?? []) as (MatchItem | CourtItem)[]));
    startKey = res.LastEvaluatedKey;
  } while (startKey);
  return items;
}

/** 画面に渡す前に、DB の中だけで使う項目(collection)を外す */
function stripCollection(item: MatchItem): Match {
  const match: Partial<MatchItem> = { ...item };
  delete match.collection;
  return match as Match;
}

/**
 * 1試合だけを読む(試合ページの「変わったか」を見るのに使う。表を丸ごと読まないので安い)。
 * 視聴者数は入れない。コートの行や、ない id なら undefined
 */
export async function getMatchRow(id: string): Promise<Match | undefined> {
  if (DB_DRIVER !== "dynamodb") {
    return [...MOCK_MATCHES, ...MOCK_ARCHIVES].find((m) => m.id === id);
  }
  const res = await getClient().send(new GetCommand({ TableName: requireTableName(), Key: { id } }));
  const item = res.Item as MatchItem | CourtItem | undefined;
  if (!item || item.collection === "court") return undefined;
  return stripCollection(item);
}

/**
 * 全試合を読む。1回の画面表示の中では1度しか DB を読まない(React の cache)。
 */
export const loadMatches = cache(async (): Promise<MatchCollections> => {
  if (DB_DRIVER !== "dynamodb") {
    return { schedule: MOCK_MATCHES, archives: MOCK_ARCHIVES, courts: [] };
  }

  // DB の中身は変わるので、ビルドのときに読んで固定せず、アクセスのたびに読む
  await connection();

  const items = await scanAll();
  const byStartTime = (a: Match, b: Match) => a.startTime.localeCompare(b.startTime);
  const matches = items.filter((i): i is MatchItem => i.collection !== "court");

  // 今日の試合は開始が早い順。視聴者数は DB の値を使わず、ライブ中でコートの配信がある試合だけ IVS から読む
  // (それ以外は undefined にして「○人が視聴中」を出さない)
  const schedule = await Promise.all(
    matches
      .filter((i) => i.collection === "schedule")
      .map(stripCollection)
      .sort(byStartTime)
      .map(async (m) => ({
        ...m,
        viewerCount:
          m.status === "live" && m.court && m.playbackUrl
            ? await getViewerCount(m.playbackUrl)
            : undefined,
      })),
  );

  return {
    schedule,
    // アーカイブは新しい順
    archives: matches
      .filter((i) => i.collection === "archive")
      .map(stripCollection)
      .sort((a, b) => byStartTime(b, a)),
    courts: items
      .filter((i): i is CourtItem => i.collection === "court")
      .map(({ court, playbackUrl, chatRoomArn }) => ({ court, playbackUrl, chatRoomArn }))
      .sort((a, b) => a.court - b.court),
  };
});

// ---- 書き込み(管理画面から。呼ぶ前に、管理者かどうかを必ず確かめる) ----

/** 書き込みは DynamoDB のときだけ(仮データは書き換えられない) */
export function canWrite(): boolean {
  return DB_DRIVER === "dynamodb";
}

/** 新しい試合を「今日の試合」に入れる。同じ id がすでにあれば失敗する */
export async function createScheduleMatch(match: Match): Promise<void> {
  await getClient().send(
    new PutCommand({
      TableName: requireTableName(),
      Item: { ...match, collection: "schedule" },
      ConditionExpression: "attribute_not_exists(id)",
    }),
  );
}

/**
 * 「今日の試合」の一部の項目を書き換える。set は書き換える値、remove は消す項目。
 * 試合がない・アーカイブの行・コートの行のときは失敗する(ConditionalCheckFailedException)
 */
export async function updateScheduleMatch(
  id: string,
  set: Partial<Omit<Match, "id">>,
  remove: (keyof Omit<Match, "id">)[] = [],
): Promise<void> {
  const names: Record<string, string> = { "#collection": "collection" };
  const values: Record<string, unknown> = { ":schedule": "schedule" };
  const setParts: string[] = [];
  for (const [key, value] of Object.entries(set)) {
    if (value === undefined) continue;
    names[`#${key}`] = key;
    values[`:${key}`] = value;
    setParts.push(`#${key} = :${key}`);
  }
  for (const key of remove) names[`#${key}`] = key;

  const expression = [
    setParts.length ? `SET ${setParts.join(", ")}` : "",
    remove.length ? `REMOVE ${remove.map((k) => `#${k}`).join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  if (!expression) return;

  await getClient().send(
    new UpdateCommand({
      TableName: requireTableName(),
      Key: { id },
      UpdateExpression: expression,
      ConditionExpression: "attribute_exists(id) AND #collection = :schedule",
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
    }),
  );
}

/**
 * 「今日の試合」を1つ消す。ライブ中の試合・アーカイブの行・コートの行は消さない
 * (ConditionalCheckFailedException で失敗する)。消したら戻せない
 */
export async function deleteScheduleMatch(id: string): Promise<void> {
  await getClient().send(
    new DeleteCommand({
      TableName: requireTableName(),
      Key: { id },
      ConditionExpression: "attribute_exists(id) AND #collection = :schedule AND #status <> :live",
      ExpressionAttributeNames: { "#collection": "collection", "#status": "status" },
      ExpressionAttributeValues: { ":schedule": "schedule", ":live": "live" },
    }),
  );
}

/**
 * 「今日の試合」をアーカイブに移す(録画を付ける)。
 * 配信のコート・再生URL・コメントのルームは外す。ライブ中の試合は移さない
 */
export async function archiveScheduleMatch(
  id: string,
  archive: {
    archiveUrl: string;
    archiveDurationLabel?: string;
    thumbnailUrl?: string;
    archiveStartedAt?: string;
  },
): Promise<void> {
  const values: Record<string, unknown> = {
    ":archive": "archive",
    ":archived": "archived",
    ":schedule": "schedule",
    ":live": "live",
    ":url": archive.archiveUrl,
    ":views": 0,
  };
  const sets = ["#collection = :archive", "#status = :archived", "archiveUrl = :url", "archiveViews = :views"];
  if (archive.archiveDurationLabel) {
    values[":dur"] = archive.archiveDurationLabel;
    sets.push("archiveDurationLabel = :dur");
  }
  if (archive.archiveStartedAt) {
    values[":started"] = archive.archiveStartedAt;
    sets.push("archiveStartedAt = :started");
  }
  if (archive.thumbnailUrl) {
    values[":thumb"] = archive.thumbnailUrl;
    sets.push("thumbnailUrl = :thumb");
  }
  await getClient().send(
    new UpdateCommand({
      TableName: requireTableName(),
      Key: { id },
      UpdateExpression: `SET ${sets.join(", ")} REMOVE court, playbackUrl, chatRoomArn`,
      ConditionExpression: "attribute_exists(id) AND #collection = :schedule AND #status <> :live",
      ExpressionAttributeNames: { "#collection": "collection", "#status": "status" },
      ExpressionAttributeValues: values,
    }),
  );
}

/**
 * 1ポイントずつの記録を書き換える(管理画面のポイント入力から)。
 * スコアの表示(score)も同じときに書き換える。
 *
 * 2台で同時に押したり、ボタンを2回押したりしても記録がずれないように、
 * 「今の記録の長さ」が expectedLength のときだけ書く(違えば ConditionalCheckFailedException)。
 * expectedLength が null のときは「まだ記録がない」ときだけ書く(記録を始めるとき)。
 * points が null のときは記録とスコア(と AI の要約・予想)を消す(やり直すとき)。
 */
export async function savePointRecord(
  id: string,
  points: Match["points"] | null,
  score: Match["score"] | null,
  expectedLength: number | null,
): Promise<void> {
  const names: Record<string, string> = { "#collection": "collection", "#points": "points" };
  const values: Record<string, unknown> = { ":schedule": "schedule" };
  let condition = "attribute_exists(id) AND #collection = :schedule";
  if (expectedLength === null) {
    condition += " AND attribute_not_exists(#points)";
  } else {
    names["#log"] = "log";
    values[":n"] = expectedLength;
    condition += " AND size(#points.#log) = :n";
  }

  let expression: string;
  if (points) {
    values[":points"] = points;
    names["#score"] = "score";
    if (score) {
      values[":score"] = score;
      expression = "SET #points = :points, #score = :score";
    } else {
      expression = "SET #points = :points REMOVE #score";
    }
  } else {
    names["#score"] = "score";
    names["#ai"] = "ai";
    // 記録を消すときは、その記録から作った AI の要約・予想も消す
    expression = "REMOVE #points, #score, #ai";
  }

  await getClient().send(
    new UpdateCommand({
      TableName: requireTableName(),
      Key: { id },
      UpdateExpression: expression,
      ConditionExpression: condition,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
    }),
  );
}
