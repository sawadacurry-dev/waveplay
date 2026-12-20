// AI の前半要約・後半予想を作る(サーバー専用)。Amazon Bedrock の Claude を使う。
//
// モデルは Claude Sonnet 4.6(日本の中だけで動く「jp.」の推論プロファイル)。
// Innovation Sandbox では Sonnet 5.5 / 5 と bedrock-mantle が止められているため(2026-12-20 に確認)。
// 使えるようになったら、環境変数 BEDROCK_MODEL_ID で切り替えられる。
//
// 💰 1回あたり数円(Sonnet 4.6 は入力 100万トークン 3ドル・出力 15ドル)。
//    呼ぶのは管理画面のボタンを押したときだけ(見ている人の数では増えない)。
//
// アクセスキーはコードに書かない。PC では `aws sso login` したプロファイル(.env.local の AWS_PROFILE)、
// AWS 上(Amplify)では WebServerRole の権限(bedrock:InvokeModel)で呼ぶ。

import "server-only";

import { AnthropicBedrock } from "@anthropic-ai/bedrock-sdk";
import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema";
import type { FirstSetFacts } from "./first-set-facts";
import type { AiInsight } from "@/types/match";

/** 使うモデル(Bedrock の推論プロファイル ID) */
export const INSIGHT_MODEL = process.env.BEDROCK_MODEL_ID ?? "jp.anthropic.claude-sonnet-4-6";

let client: AnthropicBedrock | undefined;
function getClient() {
  // 地域は東京(Amplify では AWS_REGION が自動で入る)。
  // 💰 Amplify の画面が待てる時間に収まるよう、待つのは25秒まで・やり直しは1回まで
  client ??= new AnthropicBedrock({
    awsRegion: process.env.AWS_REGION ?? "ap-northeast-1",
    timeout: 25_000,
    maxRetries: 1,
  });
  return client;
}

const SYSTEM = `あなたはビーチテニスの試合を、初めて見る中高生にもわかるように解説する解説者です。
第1セットが終わったところで、記録から「前半の要約」と「後半の予想」を作ります。

ビーチテニスのルール(解説に使ってよい):
- 砂の上で、ラケットでボールを打ち合う。ボールを地面に落とさずに返す(ワンバウンドなし)。ダブルスが多い。
- ゲームは 0→15→30→40。40-40 になったら次の1点で決まる(デュースなし)。だから1点の重みが大きい。
- 先に6ゲームでセット。6-6 はタイブレーク(先に7点、2点差)。
- サーブは1本だけ(セカンドサーブなし)。サーブ側が有利になりやすく、相手のサーブを破る「ブレーク」は大きな意味がある。
- 3セットマッチで1-1 なら、最後は「マッチタイブレーク」(先に10点、2点差)で一気に決まることがある。

書き方:
- 渡された「事実」に書いてあることだけを使う。数字を作らない、変えない。選手の性格や体調など、記録にないことは書かない。
- 前半の要約は3行。1行は40字くらいまで。流れが変わったところ(連続ポイント、ブレーク、40-40の勝負)を入れる。
- 後半の予想は、どちらが有利かを1つ選び、理由を2〜3文で書く。理由には、ルールや見どころ(例: サーブを守れるか、1点勝負の強さ)を入れる。
- 予想は外れることもあるので、言い切りすぎない。「〜が有利そう」「〜に注目」くらいにする。
- お金・賭け・景品に関わる言葉は使わない。
- チーム名は事実に書かれたとおりに書く。`;

const OUTPUT = jsonSchemaOutputFormat({
  type: "object",
  properties: {
    summary: {
      type: "array",
      items: { type: "string" },
      description: "前半(第1セット)の要約。ちょうど3行",
    },
    favored: {
      type: "string",
      enum: ["home", "away"],
      description: "後半で有利だと見たチーム。home か away",
    },
    reason: { type: "string", description: "有利だと見た理由。2〜3文" },
  },
  required: ["summary", "favored", "reason"],
  additionalProperties: false,
});

export class InsightError extends Error {}

/**
 * 第1セットの事実から、要約と予想を作る。published は false(管理画面で確かめてから出す)。
 * うまく作れなかったときは InsightError(画面に出してよい文)を投げる。
 */
export async function generateInsight(
  facts: FirstSetFacts,
  names: { home: string; away: string },
): Promise<AiInsight> {
  const user = `チーム: home = ${names.home}、away = ${names.away}

事実:
${facts.text}`;

  const res = await getClient().messages.parse({
    model: INSIGHT_MODEL,
    // 考える分も入るので、少し余裕をもたせる
    max_tokens: 8000,
    // 少し考えてから書く(どちらが有利かの見立てのため)。
    // 💰 effort は medium(短い文を書くだけなので、これで足りる)
    thinking: { type: "adaptive" },
    output_config: { effort: "medium", format: OUTPUT },
    system: SYSTEM,
    messages: [{ role: "user", content: user }],
  });

  // 💰 費用を見られるように、使ったトークン数をサーバーの記録(CloudWatch)に残す
  console.info("[ai] 前半要約・後半予想", INSIGHT_MODEL, "入力", res.usage.input_tokens, "出力", res.usage.output_tokens);

  if (res.stop_reason === "refusal") {
    throw new InsightError("AI に断られました。もう一度押してください。");
  }
  if (res.stop_reason === "max_tokens") {
    throw new InsightError("AI の答えが長くなりすぎました。もう一度押してください。");
  }

  const out = res.parsed_output;
  const summary = out?.summary.map((s) => s.trim()).filter(Boolean) ?? [];
  if (!out || summary.length < 1 || summary.some((s) => s.length > 120) || out.reason.length > 400) {
    throw new InsightError("AI の答えの形が正しくありませんでした。もう一度押してください。");
  }

  return {
    summary: summary.slice(0, 3),
    favored: out.favored,
    reason: out.reason.trim(),
    basedOnPoints: facts.pointCount,
    createdAt: new Date().toISOString(),
    published: false,
  };
}
