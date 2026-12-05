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
import { DynamoDBDocumentClient, ScanCommand } from "@aws-sdk/lib-dynamodb";
import type { Match } from "@/types/match";
import { MOCK_ARCHIVES, MOCK_MATCHES } from "./mock-data";

export const DB_DRIVER = (process.env.DB_DRIVER ?? "mock") as "mock" | "dynamodb";

/**
 * 表の中で、その行がどちらの一覧に属するか。
 * - schedule: 今日の試合(ライブ・配信予定・終わった試合)
 * - archive:  アーカイブ一覧に並ぶ動画
 */
export type Collection = "schedule" | "archive";

/** DynamoDB の1行 = 試合1件 + どちらの一覧か */
export type MatchItem = Match & { collection: Collection };

export interface MatchCollections {
  schedule: Match[];
  archives: Match[];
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

async function scanAll(): Promise<MatchItem[]> {
  // 💰 試合の数が少ないうちは表を丸ごと読むのがいちばん簡単で、費用もほぼかからない。
  // 数千件を超えたら、status や開始日時で引ける索引(GSI)を足して Query に変える。
  const items: MatchItem[] = [];
  let startKey: Record<string, unknown> | undefined;
  do {
    const res = await getClient().send(
      new ScanCommand({ TableName: requireTableName(), ExclusiveStartKey: startKey }),
    );
    items.push(...((res.Items ?? []) as MatchItem[]));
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
 * 全試合を読む。1回の画面表示の中では1度しか DB を読まない(React の cache)。
 */
export const loadMatches = cache(async (): Promise<MatchCollections> => {
  if (DB_DRIVER !== "dynamodb") {
    return { schedule: MOCK_MATCHES, archives: MOCK_ARCHIVES };
  }

  // DB の中身は変わるので、ビルドのときに読んで固定せず、アクセスのたびに読む
  await connection();

  const items = await scanAll();
  const byStartTime = (a: Match, b: Match) => a.startTime.localeCompare(b.startTime);

  return {
    // 今日の試合は開始が早い順
    schedule: items
      .filter((i) => i.collection === "schedule")
      .map(stripCollection)
      .sort(byStartTime),
    // アーカイブは新しい順
    archives: items
      .filter((i) => i.collection === "archive")
      .map(stripCollection)
      .sort((a, b) => byStartTime(b, a)),
  };
});
