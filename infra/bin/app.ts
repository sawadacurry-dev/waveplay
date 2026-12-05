// CDK の入口。`npm run deploy` でこのファイルが読まれ、AWS に作るものが決まる。
// アカウントの情報(アクセスキーなど)はここに書かない。`aws sso login` したプロファイルを使う。
// ビーチショート(../ショート動画作成/infra)と同じアカウント・同じやり方で作る。

import { App, Tags } from "aws-cdk-lib";
import { WavePlayStack } from "../lib/waveplay-stack.ts";

const app = new App();

const stack = new WavePlayStack(app, "WavePlay", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    // 東京リージョン
    region: "ap-northeast-1",
  },
  // ビーチスポーツのライブ配信サービス(AWS の説明欄は英語にしておく)
  description: "WavePlay: live streaming for beach sports (MVP)",
});

// 💰 請求画面で「WavePlay にいくら掛かったか」を分けて見られるよう、全部に札を付ける
Tags.of(stack).add("project", "waveplay");
