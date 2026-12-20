# AWS を使う手順(データ・ログイン・公開)

仮データ・仮ログインで動く状態から、AWS の DynamoDB・Cognito を使い、
Amplify Hosting でインターネットに公開するまでの手順です。上から順に、1つずつ進めてください。

AWS は**ビーチショートと同じアカウント・同じやり方**を使います
(`../ショート動画作成/docs/aws-setup.md`)。

## いまの状態(2026年12月5日)

- AWS のアカウントは、ビーチショートと同じ **Innovation Sandbox**(東京リージョン)。
  - ⚠️ **2027年3月1日ごろに期限が来て、中身がすべて消えます。**
    `infra` の設計図があるので、次のアカウントでも同じものをすぐ作り直せます。
- **Amazon IVS(配信)・IVS Chat(コメント)・IVS Real-Time は、2026-12-07 から使えるようになりました。**
  はじめは組織の決まり(SCP)で禁止されていましたが、事務局が直してくれました(東京で一覧の取得を確認)。
  - ⚠️ 使える地域は **東京(ap-northeast-1)と us-east-1 だけ**。IVS は東京に作ります。
  - ⚠️ Sandbox の最後の片付け(aws-nuke)は IVS・IVS Chat を**消してくれません**。
    使い終わったら、チャンネル・チャットルーム・ステージを**自分で削除**します。
  - 2026-12-07 に IVS チャンネル(BASIC)とチャットルームを作り、OBS からの配信を確認した。
    2026-12-08 に**コートごと**(3コート)に分けた。試合1〜3(match-001〜003)はコート1〜3の配信と
    コメントを使い、ほかの試合は AWS の見本映像を再生する(手順9)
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
DynamoDB の表(WavePlay-Engagement…) ← 応援の数と勝敗予想(lib/api/engagement.ts)
S3(録画)+ CloudFront          ← IVS が自動で録画を置く。アーカイブの再生(lib/api/recordings.ts)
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
- IVS は**置いておくだけなら0円**。配信している時間(1時間 約0.20ドル)と、見られた時間
  (視聴者1人1時間で数円)だけかかる。IVS Chat は送られたコメント1,000件で約0.56ドル。
  1時間の試し配信を3人で見てコメント100件なら、合計で50円くらい。
  **配信が終わったら、配信ソフトの「配信終了」を必ず押す**(押し忘れると配信の料金がかかり続ける)。
- AI の前半要約・後半予想(Bedrock)は、管理画面のボタン1回で数円(手順15)。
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
| コートごとの IVS チャンネル・ストリームキー(コート1は LiveChannel・LiveStreamKey、2以降は Court2Channel…) | ライブ配信(手順9)。数は `infra/cdk.json` の `courtCount`(既定3) |
| コートごとの IVS Chat のルーム(LiveChatRoom・Court2ChatRoom…) | ライブコメント。1回200文字まで・ルーム全体で1秒に5件まで |
| Cognito のグループ(AdminsGroup = `admins`) | 管理画面を使える人(手順10) |
| IAM ロール(WebServerRole) | Amplify に載せたとき、サーバーが表を読む・管理画面から書く(作る・直すだけ。消すは不可)許可と、コメント用の通行証を出す許可、AI(Bedrock)で文を作る許可 |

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
ENGAGEMENT_TABLE=EngagementTable の値
RECORDINGS_BUCKET=RecordingsBucket の値
RECORDINGS_CDN=RecordingsCdnDomain の値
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
aws amplify update-app --app-id <アプリID> --profile beach-shorts --compute-role-arn <WebServerRoleArn> --environment-variables "DB_DRIVER=dynamodb,MATCHES_TABLE=<MatchesTable>,AUTH_DRIVER=cognito,COGNITO_USER_POOL_ID=<CognitoUserPoolId>,COGNITO_CLIENT_ID=<CognitoClientId>,COGNITO_DOMAIN=<CognitoDomain>,APP_URL=https://main.<アプリID>.amplifyapp.com,ENGAGEMENT_TABLE=<EngagementTable>,RECORDINGS_BUCKET=<RecordingsBucket>,RECORDINGS_CDN=<RecordingsCdnDomain>"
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

## 9. ライブ配信をする(IVS)

配信は**コート**ごとです。コートごとに、チャンネル・ストリームキー・コメントのルームが1組あります。
`cdk deploy` の最後に出る `IvsCourts`(`infra/cdk-outputs.json` にもある)に、コートごとの値が並んでいます。
環境変数に書くものはありません。

1. 仮データとコートの情報を表に入れる(`npm run db:seed`)。最初の割り当ては
   `scripts/seed-db.mts` の `COURT_ASSIGNMENTS`(match-001 → コート1、match-002 → コート2、match-003 → コート3)。
   コートの数を変えて `cdk deploy` したときも、もう一度実行する

2. **どの試合をどのコートで配信するかは、管理画面(手順10)で変える**。
   コートを選んだ試合は、そのコートの再生URLとコメントのルームを使うようになる

3. **ストリームキー(配信用の合言葉)を自分で見る**。秘密の値なので、コードや README には書かず、
   人にも見せない(知られると、だれでもこのチャンネルで配信できてしまう)。
   `<channelArn>` は `IvsCourts` の、配信したいコートの `channelArn`

```powershell
aws ivs list-stream-keys --channel-arn <channelArn> --region ap-northeast-1 --profile beach-shorts
aws ivs get-stream-key --arn <上で出た arn> --region ap-northeast-1 --profile beach-shorts
```

   `value` の `sk_ap-northeast-1_…` がストリームキー

4. **OBS(配信ソフト)に入れる**:設定 → 配信
   - サービス:カスタム
   - サーバー:そのコートの `ingestServer`(`rtmps://…:443/app/`)
   - ストリームキー:3 の値
   - 出力の設定は、BASIC チャンネルに合わせて **解像度 852×480 以下・映像ビットレート 1,500 kbps 以下・キーフレーム間隔 2秒**
   - 何コートも同時に配信するときは、コートごとに別の PC(または別の配信アプリ)を使う

5. 「配信開始」を押し、そのコートを割り当てた試合のページを開く。数秒〜10秒ほどで映像が出る
   (それまでは「まだ配信が始まっていません」)

6. 終わったら OBS の「**配信終了**」を押す

ストリームキーが漏れたかもしれないときは、作り直します(古いキーは使えなくなる)。

```powershell
aws ivs delete-stream-key --arn <ストリームキーの arn> --region ap-northeast-1 --profile beach-shorts
```

そのあと `npx cdk deploy --profile beach-shorts` をもう一度実行すると、新しいキーができます。

### ライブコメント

- ログインしている人は書ける。ログインしていない人は読むだけ
- 名前は、メールアドレスの頭3文字 + `***` で出る(メールアドレスをほかの人に見せないため)。
  ニックネームを登録できるようにしたら、そちらに切り替える
- コメントは試合(のコート)ごとに分かれる。同じコートの試合は同じルームを使う
  (コートで次の試合を配信するときは、管理画面で前の試合を「配信しない」、次の試合をそのコートにする)
- コートを割り当てていない試合のコメントは、そのタブの中だけで動く(ほかの人には届かない)
- ページを開いたあとに流れたコメントだけが出る(過去のコメントは残らない)

## 10. 管理画面を使う(/admin)

試合を作る・「ライブ中」にする・配信するコートを選ぶ・スコアを直す、を画面からできます。
使えるのは、Cognito の **admins グループ**に入っている人だけです(グループは `cdk deploy` で作られる)。

1. **自分を管理者にする**(最初の1回。画面からはできないので、PC から行う)。
   `<メールアドレス>` は WavePlay に登録したもの

```powershell
aws cognito-idp admin-add-user-to-group --user-pool-id <CognitoUserPoolId> --username <メールアドレス> --group-name admins --region ap-northeast-1 --profile beach-shorts
```

2. WavePlay で**一度ログアウトして、ログインし直す**(グループはログインしたときに読まれる)
3. アカウント画面に「管理画面を開く」が出る。または `/admin` を直接開く

使い方:

- 試合を配信するときは、その試合の「状態」を**ライブ中**、「配信するコート」を OBS で配信しているコートにして保存
- 終わったら「状態」を**終了**、「配信するコート」を**配信しない**、「勝ったチーム」を選んで保存
  (次の試合にコートを空ける。勝ったチームを入れると、勝敗予想の答え合わせが出る)
- 同じコートで2つの試合を同時に「ライブ中」にはできない(保存しようとすると止まる)
- 「試合を作る」で作った試合は「配信予定」から始まる
- 「試合の情報を直す・消す」を開くと、種目・日時・大会名・チーム名・会場を直せる。試合を消すこともできる
  (ライブ中は消せない。消したら戻せない)

> ⚠️ `npm run db:seed` をもう一度実行すると、仮データの試合(match-001 など)は管理画面で直した内容が元に戻ります。
> 管理画面で作った試合は残ります。

> 管理画面の保存は、毎回サーバーで「管理者か」を確かめています。画面を出し分けているだけではありません。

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

⚠️ **IVS のチャンネル・ストリームキー・チャットルームは、`cdk destroy` で一緒に消えます。**
Sandbox の片付け(aws-nuke)では IVS が消えないので、**Sandbox の期限(2027年3月1日ごろ)の前に、
必ず `cdk destroy` を実行します**(事務局からの依頼)。消えたかどうかは次で確かめます(どちらも空なら OK)。

```powershell
aws ivs list-channels --region ap-northeast-1 --profile beach-shorts
aws ivschat list-rooms --region ap-northeast-1 --profile beach-shorts
```

Amplify のアプリは CDK の外で作るので、AWS コンソールの Amplify から削除します。

## 11. 応援ボタン

試合のページに、2チームそれぞれの「応援する」ボタンがあります。だれでも(ログインしなくても)押せます。

- 応援できるのは「ライブ中」と「配信予定」の試合だけ。「終了」した試合は数を見るだけ
- 1人・1試合あたり100回まで。ログインしている人はその人、していない人はブラウザのクッキー(`wp_vid`)で数える
  (クッキーを消せばまた押せるので、「だいたいの目安」として扱う)
- 数は DynamoDB の Engagement の表に入る(試合の表とは別)。1人ぶんの回数の行は30日で自動で消える
- 💰 押された数は約1.2秒ごとにまとめて送り、合計は10秒ごとに見に行く。100万回押されても数ドル
- 応援の数はお金やポイントと交換しない(勝敗予想を作るときも、お金を払う・景品を渡す仕組みは付けない)

## 12. 勝敗予想

試合のページで、ログインした人が「どちらが勝つか」を予想できます。

- 予想できるのは「配信予定」の試合だけ。1人1回で、選び直せない。管理画面で「ライブ中」にした時点で締め切り
- 割合は、自分が選んだあと(または締め切ったあと)に見える(先に見せると、多いほうに流されやすいため)
- 試合が終わって、管理画面で「勝ったチーム」を入れると、「予想が当たった人 ○%」と、本人の当たり・はずれが出る
- アカウント画面に、自分の当たりの数が出る
- ⚠️ 賭けにしないため、**お金を払って参加する仕組み・当たった人に景品やお金に換えられるもの(ギフト券・換金できるポイント)を
  渡す仕組みは付けない**。将来、景品を出したくなったら、その前に法律(景品表示法など)を確かめる
- 予想は Engagement の表に入る(1回の予想で3行を同時に書く。どれかが書けなければ全部書かない)

## 視聴者数

ライブ中で、コートの配信がある試合だけ「○人が視聴中」を出します。数は IVS が数える同時視聴数(15秒ごとくらいに更新)で、
サーバーの中に30秒ためてから使います(lib/api/viewers.ts)。配信していないときは出しません。

## 13. 録画をアーカイブに出す

配信はすべて自動で録画され、S3 に保存されます(配信ソフトで配信を始めると録画が始まり、終えると止まる)。

1. 試合が終わったら、配信ソフトで「配信終了」を押す(1分ほどで録画が閉じる。60秒以内につなぎ直すと同じ録画の続きになる)
2. 管理画面でその試合を「終了」にして保存
3. 「試合の情報を直す・消す」を開き、「録画を付けてアーカイブに出す」で録画を選んで「アーカイブに出す」
   (その試合のコートの録画が上に並ぶ。録画中のものは選べない)
4. 試合は「今日の試合」から外れ、アーカイブ一覧に並ぶ。アーカイブのページで、好きな場所から再生できる

- 💰 録画は IVS の料金はかからず、S3 に置いた量だけかかる(480p で1時間 約0.7GB、1GB で月 約4円)。
  **90日たった録画は自動で消える**(infra/cdk.json の `recordingRetentionDays` で変える)
- 💰 再生は CloudFront から配る。月1TB までは無料枠(480p の録画を1,000時間くらい見られる量)
- 録画は stack を消しても残る(Sandbox の片付け aws-nuke で消える)。録画の設定(IVS)は stack と一緒に消える
- 録画はだれでも見られる(有料会員は作らないことにした。2026-12-14)

## 14. 1ポイントずつスコアを入れる(ビーチテニス)

AI の前半要約・後半予想(docs/project-plan.md)のもとになる記録。

1. 管理画面で、ビーチテニスの試合の「ポイント入力」を見る
2. 試合の形式(3セットマッチ+マッチタイブレーク / 3セットマッチ / 1セットマッチ)と、最初にサーブするチームを選んで「ポイントの記録を始める」
3. 1点ごとに、取ったチームの「＋1」を押す。ゲーム(ノーアド)・セット(6ゲーム、6-6 はタイブレーク)・サーブは自動で数える
4. 押し間違えたら「1つ戻す」。最初からやり直すときは「記録を消してやり直す」

- 試合ページのスコア(大きな数字=今のセットのゲーム数、その下に「第1セット 30-15」)も書き換わる(見ている人はページを読み込み直すと新しくなる)
- 記録を始めた試合は、スコアを手で入れる欄が消える(記録から計算するため)
- 2台で同時に押したり、ボタンを2回押したりしても記録はずれない(ずれそうなときは「読み込み直して」と出る)
- 数え方は lib/scoring/beach-tennis.ts。DB には試合の行に `points`(1文字=1点の文字列と形式)を入れる。新しい AWS の費用はない
- 1点ごとに押した時刻も `points.times` に残す(ビーチショートが、録画から「試合が決まった瞬間」などを切り出すのに使う)。アーカイブに出すと、録画が始まった時刻が `archiveStartedAt` に入る

## 15. AI の前半要約・後半予想(ビーチテニス)

第1セットが終わったら、ポイントの記録から AI(Claude Sonnet 4.6。Amazon Bedrock)が
「前半の要約(3行)」と「後半の予想(どちらが有利か＋理由)」を書く。

**はじめに1回だけ(準備)**

1. AWS コンソール → Amazon Bedrock →「モデルカタログ」→ Anthropic の Claude を開き、
   **「ユースケースの詳細」(Anthropic use case details)のフォームを出す**(アカウントで1回だけ。本人が入力する)。
   出してから15分ほどで使えるようになる
2. サーバーに Bedrock を使う許可を足す(`infra/` で。2026-12-20 に実施済み)

```powershell
npx cdk deploy --profile beach-shorts --outputs-file cdk-outputs.json
```

**使い方**

1. 「ポイント入力」で第1セットを最後まで入れる(3セットマッチの試合だけ。1セットマッチには後半がない)
2. 「AI の前半要約・後半予想」の「AI に作ってもらう」を押す(20秒ほどかかる)
3. 下書きが出るので読む。よくなければ「作り直す」(押すたびに書き直す)
4. よければ「試合ページに出す」。やめるときは「試合ページから隠す」か「消す」

- 作ったあとにポイントの記録を「1つ戻す」などで変えると、「作り直してください」と出る(そのままでは出せない)
- 「記録を消してやり直す」と、AI の要約・予想も一緒に消える
- 数を数えるのはコード(`lib/ai/first-set-facts.ts`)。AI は渡された事実から文を書くだけなので、数字を間違えにくい
- AI への頼み方(ルールの説明・書き方)は `lib/ai/match-insight.ts` の `SYSTEM`。観戦会の前に、録画の試合で何度か試して直す
- 💰 **1回 数円**(Sonnet 4.6 は入力100万トークン3ドル・出力15ドル)。使ったトークン数はサーバーの記録に `[ai]` で出る。呼ぶのは管理者がボタンを押したときだけで、見ている人の数では増えない
- 権限は WebServerRole の `bedrock:InvokeModel`(Sonnet 4.6 で文を作るだけ)。PC では `.env.local` の `AWS_PROFILE` で呼ぶ
- モデルが Sonnet 4.6 なのは、Innovation Sandbox で Sonnet 5.5 / 5 と bedrock-mantle が止められているため(2026-12-20 に確認)。使えるようになったら、環境変数 `BEDROCK_MODEL_ID` と `infra/` の許可を変える

## 16. 後半予想(観客 vs AI)

AI の後半予想を「試合ページに出す」と、試合ページに「後半予想:観客 vs AI」が出る。

- ログインした人が、AI に乗る(AI が有利と見たチーム)か、逆らう(もう一方)かを1回だけ選ぶ(選び直せない)
- 選べるのは、試合がライブ中で、第2セットの3ゲーム目が終わるまで(`lib/predict/second-half.ts` の `SECOND_HALF_CLOSE_AFTER_GAMES`)
- 管理画面で「勝ったチーム」を入れると答え合わせになり、「AI に勝った人(AI がはずれて、自分は当たった人)」の数と、自分の結果が出る
- 観客がひとりでも後半予想をしたら、AI の要約・予想は「作り直す」「消す」ができなくなる(答え合わせがずれないため。「隠す」はできる)
- 保存は勝敗予想と同じ Engagement の表(`pred2` の行)。新しい AWS の費用はない。お金や景品はなし

## 17. 検証用の計測(観戦会・大会の A/B)

試合ページを開いている人の画面が、1分ごとに「まだ見ている」を送る(`/api/view`)。
Engagement の表に、1人1行で「最初に来た時刻・最後に来た時刻・グループ」だけを残す(`view#…` の行。90日で消える)。
名前やメールは残さない。ページの下に「見ていた時間を、名前のない番号で記録しています」と出る。

- **A/B の分け方**:試合ページの URL の最後に `?g=a` を付けると「A:普通に見る」になり、予想・後半予想・AI のまとめが出ない(応援とコメントは出る)。付けないと「B:いつもどおり」
  - 例:`https://main.d3gz02ajjufvic.amplifyapp.com/live/<試合id>?g=a`
- **数字を見る**:管理画面の各試合の「検証の数字を見る」(アーカイブにした試合は、管理画面のいちばん下)
  - A と B それぞれの「見た人」「最後まで見た人」「見ていた時間(真ん中の値)」「見るのをやめたとき(第1セットの途中など)」
  - 「後半も予想した人の割合」「AI に乗った人の割合」「AI に勝った人」
  - 「1人ずつの記録(CSV)」で Excel に出せる(名前・メール・アカウントの番号は入らない)
- 「最後まで」は、試合が終わった時刻(最後のポイントの時刻 `points.times`)まで見ていたかで決める。ポイントを1点ずつ入れていない試合では出ない
- 画面を隠している(別のタブ・スマホのロック)あいだは送らないので、その時間は「見ていた」に入らない
- 観戦後の確認クイズ(3問)とアンケートは、Google フォームなどで集める
- 💰 1人1分に1回書くだけ。20人×90分でも DynamoDB で1円もかからない。新しい AWS の設定はいらない

## 18. 試合ページを開いたままでも新しくなる

ライブ中・配信予定の試合ページは、10秒ごとに `/api/match-version` に「変わったか」を聞きに行く。
スコア・状態・勝者・ポイントの数・AI のまとめ(作った・出した)・配信のコートのどれかが変わっていたら、ページを読み直す(`router.refresh`)。

- 読み直しても、コメント・応援・映像は止まらない(ページ全体を開き直すのではない)
- 画面を隠している(別のタブ・スマホのロック)あいだは聞きに行かない。戻ってきたらすぐ聞く
- 管理画面でポイントを入れたり、AI のまとめを「試合ページに出す」を押したりすると、10秒ほどで観客の画面に出る
- 💰 1試合の1行だけを読む(表を丸ごと読まない)。100人が90分見ても数円以下。新しい AWS の設定はいらない

## 19. アーカイブの試合から、ビーチショートでショートを作る

アーカイブの試合ページに「この試合でショートを作る」ボタンが出る。押すとビーチショート(別のサイト)が新しいタブで開き、その試合が選ばれた状態になる(決着の時刻があれば、その位置も選ばれる)。

- 出るのは、アーカイブになっていて、録画(CloudFront の `.m3u8`)がある試合だけ
- 飛び先:`<ビーチショートのアドレス>/new?waveplay=<試合id>`
- **Amplify の環境変数 `NEXT_PUBLIC_BEACH_SHORTS_URL`** にビーチショートのアドレス(`https://main.ds32dej7u9x1z.amplifyapp.com`)を入れる。入れていないとボタンは出ない
  - Amplify コンソール → WavePlay のアプリ → 「ホスティング」→「環境変数」→「変数を管理」で足し、そのあと main をもう一度デプロイする(`NEXT_PUBLIC_` は組み立てのときに埋め込まれるため)
  - PC で試すときは `.env.local` に同じ行を書く

## これから(まだやっていない)

- 会場の通信が切れたときの代わり(紙の予想用紙など)
