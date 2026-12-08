// DynamoDB の WavePlay の表に、仮データ(lib/api/mock-data.ts)を入れる。
//
//   npm run db:seed
//
// 先に `aws sso login --profile beach-shorts --use-device-code` でログインし、
// .env.local に AWS_PROFILE と MATCHES_TABLE を書いておく(docs/aws-setup.md)。
// 同じ id の行は上書きする。表にあるほかの行は消さない。

import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { BatchWriteCommand, DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { readFileSync } from "node:fs";
import type { Match } from "../types/match";
import { MOCK_ARCHIVES, MOCK_MATCHES } from "../lib/api/mock-data";

process.loadEnvFile?.(".env.local");

/**
 * 仮データを入れたときの、どの試合をどのコートの配信(IVS のチャンネルとコメントのルーム)にするか。
 * 入れたあとは、管理画面(/admin)から変えられる。
 * ⚠️ もう一度 seed すると、仮データの試合は管理画面で直した内容が元に戻る(管理画面で作った試合は残る)。
 * コートは infra で作ったもの(infra/cdk.json の courtCount)。ここにない試合は AWS の見本映像になる。
 */
const COURT_ASSIGNMENTS: Record<string, number> = {
  "match-001": 1,
  "match-002": 2,
  "match-003": 3,
};

type CourtOutput = { court: number; playbackUrl: string; chatRoomArn: string };

/** `cdk deploy --outputs-file cdk-outputs.json` が書いたコートごとの値を読む。なければ空 */
function readCourts(): Map<number, CourtOutput> {
  try {
    const outputs = JSON.parse(readFileSync("infra/cdk-outputs.json", "utf8"));
    const courts = JSON.parse(outputs.WavePlay.IvsCourts) as CourtOutput[];
    return new Map(courts.map((c) => [c.court, c]));
  } catch {
    console.warn(
      "infra/cdk-outputs.json にコートの値がないので、すべて見本映像のまま入れます(docs/aws-setup.md の手順2)。",
    );
    return new Map();
  }
}
const courts = readCourts();

/** 試合にコートの配信を割り当てる */
function withCourt(m: Match): Match {
  const n = COURT_ASSIGNMENTS[m.id];
  const court = n === undefined ? undefined : courts.get(n);
  if (!court) return m;
  return { ...m, court: n, playbackUrl: court.playbackUrl, chatRoomArn: court.chatRoomArn };
}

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
  ...MOCK_MATCHES.map((m: Match) => ({ ...withCourt(m), collection: "schedule" })),
  ...MOCK_ARCHIVES.map((m: Match) => ({ ...m, collection: "archive" })),
  // コートの行(管理画面で試合にコートを割り当てるときに使う)
  ...[...courts.values()].map((c) => ({
    id: `court-${c.court}`,
    collection: "court",
    court: c.court,
    playbackUrl: c.playbackUrl,
    chatRoomArn: c.chatRoomArn,
  })),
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
for (const [id, n] of Object.entries(COURT_ASSIGNMENTS)) {
  console.log(`  ${id} → ${courts.has(n) ? `コート${n}` : "見本映像(コートの値なし)"}`);
}
