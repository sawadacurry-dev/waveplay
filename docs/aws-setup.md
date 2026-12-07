# AWS を使う手順(データ・ログイン・公開)

仮データ・仮ログインで動く状態から、AWS の DynamoDB・Cognito を使い、
Amplify Hosting でインターネットに公開するまでの手順です。上から順に、1つずつ進めてください。

AWS は**ビーチショートと同じアカウント・同じやり方**を使います
(`../ショート動画作成/docs/aws-setup.md`)。

## いまの状態(2026年12月5日)

- AWS のアカウントは、ビーチショートと同じ **Innovation Sandbox**(東京リージョン)。
  - ⚠️ **2027年3月1日ごろに期限が来て、中身がすべて消えます。**
    `infra` の設計図があるので、次のアカウントでも同じものをすぐ作り直せます。
- ⚠️ **この Sandbox では Amazon IVS(配信)・IVS Chat(コメント)が使えません。**
  組織の決まり(SCP)で禁止されています(2026-12-05 に確認)。PM に相談中。
  それまでは、プレイヤーは AWS の見本映像を再生します。
- **手順1〜7は 2026-12-05 に実施済み。**
  - `WavePlay` スタックを作り、仮データ13件を入れた。画面が DynamoDB から読んでいることを確認した
    (表の値を変えると画面の数字も変わった)
  - Cognito を作り、ログイン画面・新規登録画面(日本語)が開くことを確認した。
    **実際の登録とログインはまだ試していない**(手順7)
  - 作ったものの名前は `infra/cdk-outputs.json` にある
- **手順8(Amplify で公開)は 2026-12-07 に実施。**
  - 公開アドレス:https://main.d3gz02ajjufvic.amplifyapp.com(アプリ ID `d3gz02ajjufvic`)
  - 環境変数・コンピューティングロールを入れ、公開アドレスを `webOrigins` に足して `cdk deploy` 済み

## 全体の形

```
ブラウザ
   │  ログインは Cognito の画面へ(パスワードは WavePlay のサーバーに届かない)
   ▼
Next.js のサーバー(いまは自分の PC。手順8のあとは Amplify Hosting)
   │  lib/api/store.ts    … DB_DRIVER を見て試合データの読み先を決める
   │  lib/auth/session.ts … AUTH_DRIVER を見てログインのしかたを決める
   ▼
DynamoDB の表(WavePlay-Matches…)  ← npm run db:seed で仮データを入れる
Cognito(WavePlay の利用者の名簿。ビーチショートとは別)
```

| 設定 | 何も書かないとき(AWS なし) | AWS を使うとき |
|---|---|---|
| 試合データ | `DB_DRIVER=mock`:仮データ | `DB_DRIVER=dynamodb` |
| ログイン | `AUTH_DRIVER=mock`:仮ログイン(パスワードを確かめない) | `AUTH_DRIVER=cognito` |

ログインの利用者の名簿は、ビーチショートとは**別**にしています。片方を作り直したり設定を変えたりしても、
もう片方に影響しないようにするためです(同じメールアドレスでも、それぞれで登録が必要)。

## 💰 費用

- DynamoDB は「使った分だけ払う」設定。試合が数十件、アクセスが少ないうちは**ほぼ0円**です。
- 画面を開くたびに表を丸ごと1回読みます(`lib/api/store.ts`)。試合が数千件を超えたら、
  読み方を変えます(索引を足す)。
- Cognito は Essentials プランで、月1万人まで無料。
- Amplify Hosting は、アクセスが少ないうちは無料枠の範囲か、月に数百円程度の見込み。
- 予算アラートは、同じアカウントのビーチショートのもの(アカウント全体の金額を見る)で兼ねます。
- WavePlay で作ったものには `project=waveplay` の札が付くので、請求画面で分けて見られます。

## 1. AWS にログインする

ログインは数時間〜1日で切れます。`Token has expired` と出たら、もう一度これをやります。

```powershell
aws sso login --profile beach-shorts --use-device-code
```

表示されたアドレスをブラウザで開き、コードが同じことを確かめて「許可」を押します。

## 2. AWS に作る

```powershell
cd infra
npm install
```

まず、何が作られるかを確認します(まだ何も作られません)。

```powershell
npx cdk diff --profile beach-shorts
```

作られるのは次のものです。

| AWS のもの | 役目 |
|---|---|
| DynamoDB の表(Matches) | 試合データ |
| Cognito(Users・LoginDomain・WebClient・LoginBranding) | ログイン・新規登録の画面と、利用者の名簿 |
| IAM ロール(WebServerRole) | Amplify に載せたとき、サーバーが表を**読む**ための許可 |

問題なければ作ります。

```powershell
npx cdk deploy --profile beach-shorts --outputs-file cdk-outputs.json
```

最後に、表の名前や Cognito の値が出ます。`infra/cdk-outputs.json` にも保存されます
(git には入りません。どれも秘密の値ではありません)。

ログインのあとに戻ってきてよいアドレスは、`infra/cdk.json` の `webOrigins` に書いてあります
(いまは `http://localhost:3000`・`http://localhost:3001`・`https://main.d3gz02ajjufvic.amplifyapp.com`)。

## 3. .env.local に書く

`waveplay` フォルダ(`infra` の1つ上)の `.env.local` に書きます。
なければ `.env.example` をコピーして作ります。値は `infra/cdk-outputs.json` から写します。

```
DB_DRIVER=dynamodb
MATCHES_TABLE=MatchesTable の値
AWS_PROFILE=beach-shorts

AUTH_DRIVER=cognito
COGNITO_USER_POOL_ID=CognitoUserPoolId の値
COGNITO_CLIENT_ID=CognitoClientId の値
COGNITO_DOMAIN=CognitoDomain の値
```

アクセスキーやパスワードは書きません。`aws sso login` したプロファイルが使われます。

## 4. 仮データを表に入れる

```powershell
npm run db:seed
```

`13 件を WavePlay-Matches… に書き込みました。` と出れば成功です。
同じ id の行は上書きするので、何度やっても増えません。

## 5. 試合データを確かめる

```powershell
npm run dev
```

トップ・スケジュール・アーカイブ・検索が、仮データのときと同じように出れば成功です。
AWS コンソールの DynamoDB → テーブル → 項目を探索 で、値を書き換えると画面にも反映されます
(再読み込みで反映)。

## 6. ログイン画面を確かめる

http://localhost:3000/login を開き、「新規登録」を押すと、Cognito の日本語の画面
(`waveplay-….auth.ap-northeast-1.amazoncognito.com`)に移れば成功です。

## 7. 自分で登録してログインする(本人がやる)

1. 「新規登録」から、自分のメールアドレスとパスワード(8文字以上・小文字と数字を含む)で登録する
2. メールに届いた確認コードを入れる
3. WavePlay に戻り、右上がアバターになっていれば成功。アカウント画面にメールアドレスが出る
4. アカウント画面の「ログアウト」で、トップに戻ってログアウトされること

> 確認メールは Cognito の標準の送信機能で送るので、1日に送れる数に上限があります(試すだけなら十分)。
> 利用者が増えたら Amazon SES に切り替えます。

## 8. インターネットに公開する(Amplify Hosting)

先に、コードを GitHub(`sawadacurry-dev/waveplay`)に送っておきます。
組み立て方はリポジトリの直下の `amplify.yml` に書いてあります(Node.js 22)。

1. **アプリを作る**(AWS コンソール → Amplify → 新しいアプリを作成)
   - 「GitHub」を選んで「次へ」。GitHub の窓が開いたら、
     **Only select repositories** → `waveplay` だけを選んで **Install & Authorize**
   - リポジトリ `waveplay` とブランチ `main` を選ぶ(モノレポのチェックは**入れない**)
   - アプリ名を `waveplay` にして「保存してデプロイ」
     (最初の組み立ては設定がまだないので、次の手順のあとでやり直します)

2. **設定の値と権限を入れる**。アプリ ID(`https://main.<アプリID>.amplifyapp.com` の `<アプリID>` の部分)と、
   `infra/cdk-outputs.json` の値に置き換えて、1行で実行します

```powershell
aws amplify update-app --app-id <アプリID> --profile beach-shorts --compute-role-arn <WebServerRoleArn> --environment-variables "DB_DRIVER=dynamodb,MATCHES_TABLE=<MatchesTable>,AUTH_DRIVER=cognito,COGNITO_USER_POOL_ID=<CognitoUserPoolId>,COGNITO_CLIENT_ID=<CognitoClientId>,COGNITO_DOMAIN=<CognitoDomain>,APP_URL=https://main.<アプリID>.amplifyapp.com"
```

   - `AWS_` で始まる名前(`AWS_PROFILE`・`AWS_REGION`)は Amplify では使えないので入れません
     (権限はコンピューティングロール、リージョンは Amplify が自動で渡します)
   - `--environment-variables` は**全部を置き換える**ので、毎回すべて書きます

3. **公開アドレスを Cognito に許可する**。`infra/cdk.json` の `webOrigins` に、カンマで区切って足します

```json
"webOrigins": "http://localhost:3000,http://localhost:3001,https://main.<アプリID>.amplifyapp.com"
```

   そのあと、手順2の `cdk deploy` をもう一度実行します(ログイン後に戻ってよいサイトとして登録されます)

4. **組み立てをやり直す**

```powershell
aws amplify start-job --app-id <アプリID> --branch-name main --job-type RELEASE --profile beach-shorts
```

5. スマホで、トップ → 検索 → ライブ視聴 → 新規登録 → ログイン → ログアウトまで通す

## うまくいかないとき

| 出てくる文字・様子 | 原因と直し方 |
|---|---|
| `Token has expired` | AWS へのログインが切れた。手順1をもう一度 |
| `環境変数 MATCHES_TABLE が設定されていません` | `.env.local` に書いていない。手順3 |
| `COGNITO_USER_POOL_ID / … が設定されていません` | `.env.local`(公開後は Amplify の環境変数)に書いていない |
| `ResourceNotFoundException` | 表の名前が違う。`infra/cdk-outputs.json` の値を写す |
| `AccessDeniedException` | プロファイルが違う。`AWS_PROFILE=beach-shorts` か確認 |
| Cognito の画面で `redirect_mismatch` | 開いているアドレスが `webOrigins` にない。手順8-3 |
| ログイン後「ログインできませんでした」 | 10分以上かかった・別のタブで始めた。もう一度ログインする。続くならサーバーのログの `[auth]` を見る |

| 見る場所 | 何がわかるか |
|---|---|
| CloudWatch Logs の `/aws/amplify/<アプリID>` | 公開後の Web サーバーのエラー |
| Amplify のアプリ →「main」→ 組み立ての記録 | 公開の組み立て(ビルド)が失敗した理由 |

## やめるとき・作り直すとき

```powershell
npx cdk destroy --profile beach-shorts
```

DynamoDB の表と Cognito の利用者の名簿は、間違って消さないよう残る設定にしてあります。
本当に消すときは、AWS コンソールから手で削除します。
Amplify のアプリは CDK の外で作るので、AWS コンソールの Amplify から削除します。

## これから(まだやっていない)

- 契約プランをサーバーの DB に置く(いまはブラウザの localStorage。決済(Stripe)と一緒に)
- IVS が使えるようになったら:自分のチャンネル、IVS Chat、録画、視聴制限
