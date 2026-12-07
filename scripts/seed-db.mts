// DynamoDB の WavePlay の表に、仮データ(lib/api/mock-data.ts)を入れる。
//
//   npm run db:seed
//
// 先に `aws sso login --profile beach-shorts --use-device-code` でログインし、
// .env.local に AWS_PROFILE と MATCHES_TABLE を書いておく(docs/aws-setup.md)。
// 同じ id の行は上書きする。表にあるほかの行は消さない。

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { BatchWriteCommand, DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import type { Match } from "../types/match";

process.loadEnvFile?.(".env.local");

// 仮データは .env.local を読んだあとに読み込む(自分のチャンネルの再生 URL
// NEXT_PUBLIC_IVS_PLAYBACK_URL を、読み込んだときに埋め込むため)
const { MOCK_ARCHIVES, MOCK_MATCHES } = await import("../lib/api/mock-data");

const table = process.env.MATCHES_TABLE;
if (!table) {
  console.error("MATCHES_TABLE が設定されていません。.env.local に書いてください。");
  process.exit(1);
}

const client = DynamoDBDocumentClient.from(
  new DynamoDBClient({ region: process.env.AWS_REGION ?? "ap-northeast-1" }),
  // 値のない項目(score など)は保存しない
  { marshallOptions: { removeUndefinedValues: true } },
);

const items = [
  ...MOCK_MATCHES.map((m: Match) => ({ ...m, collection: "schedule" })),
  ...MOCK_ARCHIVES.map((m: Match) => ({ ...m, collection: "archive" })),
];

// DynamoDB は1回に25件までしかまとめて書けない
for (let i = 0; i < items.length; i += 25) {
  const batch = items.slice(i, i + 25);
  let request: Record<string, unknown[]> | undefined = {
    [table]: batch.map((Item) => ({ PutRequest: { Item } })),
  };
  // 書ききれなかった分(UnprocessedItems)は少し待ってから書き直す
  for (let attempt = 0; request && Object.keys(request).length > 0; attempt++) {
    if (attempt > 5) throw new Error("書き込みが何度やっても終わりませんでした");
    if (attempt > 0) await new Promise((r) => setTimeout(r, 200 * 2 ** attempt));
    const res = await client.send(
      new BatchWriteCommand({ RequestItems: request as never }),
    );
    request = res.UnprocessedItems as Record<string, unknown[]> | undefined;
  }
}

console.log(`${items.length} 件を ${table} に書き込みました。`);
