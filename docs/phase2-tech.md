# Phase2 に必要な技術の整理

現在モックになっている部分・未実装の部分について、何を導入すれば動くようになるかをまとめる。
すでに AWS IVS を使っているため、選択肢はそれに寄せた構成を第一候補にしている。
**2026-12-05 追記**: AWS はビーチショートと同じアカウント・同じやり方(CDK + Amplify Hosting +
Cognito + DynamoDB)に揃えると決めた。公開先も Vercel ではなく Amplify Hosting。

## 依存関係(着手順の目安)

一部は順番を守らないと意味がない。

```
データ層 ──┬─▶ 大会・選手・視聴履歴 …(ほぼ全機能の土台)
           │
認証 ──────┴─▶ 決済 ──▶ ペイウォール(視聴制限)
                          ▲
IVS録画 ──▶ アーカイブ再生 ┘
        └─▶ サムネイル
```

- **認証なしの決済**は意味がない(誰の課金か紐付かない)
- **決済なしのペイウォール**も意味がない(誰が有料会員か分からない)
- 逆に **ライブコメント・通知・検索**は他と独立して着手できる

---

## 1. データ層(最優先)

**決定(2026-12-05)**: AWS はビーチショートと同じアカウント・同じやり方に揃えるため、
DB は **DynamoDB**、AWS に作るものは **CDK**(`infra/`)、公開は **Amplify Hosting** にする。

現状: `lib/api/store.ts` が `DB_DRIVER`(`mock` / `dynamodb`)で読み先を切り替える。
表の作成と仮データの投入までの手順は [aws-setup.md](aws-setup.md)。
画面側(`lib/api/matches.ts` を使う側)は変更していない。

まだやっていないこと: Amplify Hosting での公開、大会・選手を独立した行として持つこと、
試合が増えたときの索引(GSI)。

**リアルタイム性の考慮** — スコアと視聴者数は試合中に変化する。静的な取得だけでは
古い値が出続ける。

- ポーリング(最も簡単): SWR / TanStack Query で数秒間隔に再取得
- Server-Sent Events: サーバー→クライアントの一方向。スコア配信には十分
- WebSocket: 双方向。チャットと同じ基盤に乗せられる

視聴者数は IVS の `GetStream` API が実数を返すので、それを定期取得して配信する。

---

## 2. 認証

**決定(2026-12-05)**: **Amazon Cognito**(ビーチショートと同じしくみ。利用者の名簿は別)。
`AUTH_DRIVER=cognito` で、Cognito のマネージドログイン + PKCE + httpOnly クッキー。
実装は `lib/auth/session.ts` と `app/api/auth/*`。手順は [aws-setup.md](aws-setup.md)。
残り: 契約プランをサーバー側(DB)に置くこと、視聴制限のときにサーバーでログインを確かめること。

以下は検討時のメモ。

検討前の状態: `lib/auth/AuthProvider.tsx` がメールアドレスを localStorage に保存するだけ。
パスワード検証も有効期限もなく、**ブラウザの開発者ツールから自由に書き換えられる**。

| 選択肢 | 特徴 |
|---|---|
| Amazon Cognito | AWS内で完結。IVSと同じ請求にまとまる |
| Auth.js (NextAuth) | Next.jsとの相性が良い。自前DB + OAuth |
| Clerk / Auth0 | 実装が最も速い。UIまで提供される |

付随して必要になるもの:

- パスワードハッシュ化(bcrypt / argon2)。平文保存は論外
- セッション管理(httpOnly + Secure Cookie。JWTかDBセッション)
- メール確認・パスワードリセット → **メール送信基盤**(Amazon SES / Resend / SendGrid)

**重要**: 視聴制限をかけるなら、ログイン状態の判定は必ずサーバー側で行う。
クライアントの状態は信用できない。

---

## 3. 決済・サブスクリプション

現状: `components/pricing/CheckoutView.tsx` が `setTimeout` で契約状態を書き換えるだけ。

**Stripe** が定番(国内サービスなら PAY.JP / KOMOJU も選択肢)。

実装の流れ:

1. Route Handler で Stripe Checkout Session を作成
2. Stripeがホストする決済画面へリダイレクト
3. **Webhook** (`/api/webhooks/stripe`) で `checkout.session.completed`、
   `customer.subscription.updated` / `.deleted` を受信してDBの契約状態を更新

注意点:

- Webhookの**署名検証**が必須。検証しないと誰でも「課金完了」を偽装できる
- 署名検証には**生のリクエストボディ**が要る(パース済みJSONでは検証できない)
- **冪等性** — Webhookは同じイベントが複数回届く前提で作る
- カード番号の入力欄を自前で持たないことで PCI DSS 対応の範囲を最小化できる

**法的要件**(日本で有料サービスを提供する場合、技術とは別に必須):
特定商取引法に基づく表記、利用規約、プライバシーポリシー。
現在フッターで「準備中」にしているページがこれにあたる。

---

## 4. ライブコメント(チャット)

現状: `components/live/LiveCommentPanel.tsx` はブラウザタブ内のローカル状態のみ。
他の視聴者には一切共有されない。

### 前提となる制約

**Vercel のサーバーレス関数は永続的な WebSocket 接続を保持できない。**
そのため「接続を保持する役割」は外部サービスに持たせる構成が前提になる。

### 選択肢

| 選択肢 | 特徴 |
|---|---|
| **Amazon IVS Chat** | IVSを使っているなら最有力。チャットルーム、トークン認証、モデレーション用のLambdaハンドラまで用意されている |
| API Gateway WebSocket API + Lambda + DynamoDB | 自前構築。柔軟だが接続管理を自分で書く必要がある |
| Pusher / Ably / Supabase Realtime | SaaS。導入が速い |

### IVS Chat を採る場合に必要なもの

- **チャットトークンの発行** — サーバー側(Route Handler)で、ログイン中のユーザーとして
  発言できるトークンを発行する。ここで表示名と権限(発言可否)を埋め込む。
  クライアントに発行させると誰にでもなりすませる
- **モデレーション** — Message Review Handler(Lambda)を挟むと、投稿がルームに配信される
  前に検査・書き換え・拒否ができる。NGワード、URLブロック、スパム抑制など
- **レート制限** — 連投対策
- **通報・BAN** — 運用として必要。IVS Chat は個別ユーザーの切断・発言禁止に対応
- **履歴の保存** — IVS Chat は既定では履歴を持たない。過去ログを見せたいなら
  DynamoDB 等へ自前で保存する

UIとロジックは分けてあるので、`LiveCommentPanel` の送信処理と購読処理だけ
差し替えれば見た目は変えずに移行できる。

---

## 5. 通知

現状: `lib/api/notifications.ts` が試合データから通知を組み立てているだけ。
既読状態は `NotificationBell` のローカル状態でリロードすると戻る。
`NotifyButton` の通知登録も同様。

必要なもの:

| 種類 | 技術 |
|---|---|
| アプリ内通知 | DBの通知テーブル + ポーリング or SSE |
| プッシュ通知 | Web Push (VAPID) + Service Worker |
| メール通知 | Amazon SES / Resend |

**配信開始の検知**は IVS と EventBridge の組み合わせが素直。
IVS は Stream Start / Stream End のイベントを EventBridge に流すので、
Lambda で受けてフォロワーに配信すればよい。ポーリングは不要。

前提として「誰に送るか」を決めるための**フォロー機能**(大会・選手・チーム)が要る。

iOS Safari の Web Push は、ホーム画面に追加した PWA でのみ動作する点に注意。

---

## 6. アーカイブの実再生(VOD)

現状: `/archive/[videoId]` は「Phase2で対応予定」のプレースホルダー。

IVS の **自動録画(Auto-record to S3)** を有効にすると、配信がそのまま HLS 形式で
S3 に保存される。

- 配信: CloudFront + S3
- 再生: 既存の `IVSPlayer` がそのまま使える(IVS Player は VOD の HLS も再生可能)
- 有料会員限定にするなら CloudFront の**署名付きURL / 署名付きCookie**
- ハイライトの切り出しなど編集が要るなら AWS Elemental MediaConvert

録画を有効にすると **S3 のストレージ料金と CloudFront の転送料金**が発生する。

---

## 7. サムネイル

現状: タイルもビルボードも種目カラーのグラデーションのプレースホルダー。

IVS の録画設定で**サムネイルの自動生成**を有効にすると、配信中の静止画が定期的に
S3 に出力される。これをそのまま使うのが最も手間がかからない。

Next.js 側では `next.config.ts` の `images.remotePatterns` に S3/CloudFront の
ドメインを登録し、`next/image` で最適化配信する。

---

## 8. ペイウォール(視聴制限) ← 現在まったく無い

**現状は再生URLさえ分かれば誰でも視聴できる。** 料金プランを作っても、
これが無いと課金する意味がない。

IVS の **プライベートチャンネル**を使う。

1. チャンネルを private に設定し、再生キーペアを登録
2. 視聴リクエスト時、サーバー側でそのユーザーの契約状態を確認
3. 契約済みなら、秘密鍵で署名した短命の再生トークン(JWT)を発行
4. `IVSPlayer` はそのトークン付きで再生

トークンは短命にし、サーバー側でしか発行しないことが要点。

---

## 9. 検索

現状: `searchAll()` がモック配列を部分一致で絞るだけ。

データ量が増えたときの選択肢:

- PostgreSQL の全文検索(`tsvector` / `pg_trgm`) — 多くの場合これで十分
- OpenSearch / Algolia / Meilisearch — 規模が大きい場合

**日本語対応には形態素解析が必要**(kuromoji など)。
「ビーチバレー」で「ビーチバレーボール」を引くには、単純な部分一致では限界がある。

---

## 10. 大会詳細・選手プロフィール

これらは主に**データモデリングの問題**で、特別な技術は要らない。

- Tournament / Player / Team をエンティティとしてDBに持つ
  (現在は試合の `tournamentName` からグルーピングして代用している)
- 組み合わせ表・順位表は計算ロジックとUI
- 選手写真を出すなら S3 + CloudFront

---

## 11. 視聴履歴・お気に入り

DBテーブルと認証があれば実装できる。
「続きから再生」をやるなら、IVS Player の再生位置を定期的に保存する。

---

## 12. 見落としがちな運用まわり

| 項目 | 技術 |
|---|---|
| エラー監視 | Sentry(フロント) |
| 配信の監視 | CloudWatch(IVSのメトリクス・アラーム) |
| アクセス解析 | Vercel Analytics / Google Analytics |
| 負荷対策 | 視聴者数のスパイクはIVS側で吸収されるが、API側はキャッシュ設計が要る |

**権利処理** — 技術以前の話として、スポーツ映像の配信権の確認が必要。
