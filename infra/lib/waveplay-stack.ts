// AWS に作るものの設計図。
//
//   DynamoDB(試合データ)
//   Cognito(ログイン。ビーチショートとは別の利用者の名簿)
//   コートごとの IVS チャンネル(ライブ配信)・IVS Chat のルーム(ライブコメント)
//   録画(IVS が S3 に自動で保存し、CloudFront で配る。アーカイブの動画)
//   IAM ロール(Amplify で動く Web サーバーが DynamoDB を読む・コメント用の通行証を出す許可)
//
// ⚠️ IVS・IVS Chat は Sandbox の片付け(aws-nuke)で消えないので、使い終わったら
//    `npx cdk destroy` で消す(この2つは stack と一緒に消える設定。DynamoDB・Cognito は残る)。
//    使える地域は東京(ap-northeast-1)と us-east-1 だけ(Sandbox の決まり)。
//
// 費用が膨らまないための設定には「💰」を付けてある。
// 予算アラートは、同じアカウントのビーチショートのもの(アカウント全体の金額を見る)で兼ねる。

import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as cognito from "aws-cdk-lib/aws-cognito";
import * as dynamodb from "aws-cdk-lib/aws-dynamodb";
import * as iam from "aws-cdk-lib/aws-iam";
import * as ivs from "aws-cdk-lib/aws-ivs";
import * as ivschat from "aws-cdk-lib/aws-ivschat";
import * as s3 from "aws-cdk-lib/aws-s3";
import type { Construct } from "constructs";

export class WavePlayStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    // ---- 設定(cdk.json の context、または `-c 名前=値` で変えられる) ----
    /** このサイトのアドレス(カンマ区切り)。ログインのあとに戻ってきてよい場所として登録する */
    const webOrigins = String(this.node.tryGetContext("webOrigins") ?? "http://localhost:3000")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    // ---- DynamoDB:試合データ(lib/api/store.ts が読む) ----
    // 1行 = 試合1件。collection が "schedule"(今日の試合)か "archive"(アーカイブ)かで一覧を分ける
    const matches = new dynamodb.TableV2(this, "Matches", {
      partitionKey: { name: "id", type: dynamodb.AttributeType.STRING },
      // 💰 使った分だけ払う(アクセスが少ないうちはほぼ無料)
      billing: dynamodb.Billing.onDemand(),
      // 間違って stack を消しても、データは消えないようにする
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // ---- DynamoDB:応援(lib/api/engagement.ts が読み書きする) ----
    // 試合の表とは分ける(試合の表は画面を開くたびに丸ごと読むので、応援の行を混ぜると重くなる)。
    //   pk = "match#<試合id>"、sk = "cheer"            → その試合の応援の合計(home / away)
    //   pk = "match#<試合id>"、sk = "cheer#<見ている人>" → その人が押した回数(押しすぎを止める。30日で自動で消える)
    const engagement = new dynamodb.TableV2(this, "Engagement", {
      partitionKey: { name: "pk", type: dynamodb.AttributeType.STRING },
      sortKey: { name: "sk", type: dynamodb.AttributeType.STRING },
      // 💰 使った分だけ払う
      billing: dynamodb.Billing.onDemand(),
      // 💰 expiresAt(秒)を過ぎた行は DynamoDB が無料で消す
      timeToLiveAttribute: "expiresAt",
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // ---- Cognito:ログイン ----
    // メールアドレスとパスワードで登録・ログインする。画面は Cognito が用意する「マネージドログイン」(日本語)。
    // 💰 Essentials プランは月1万人まで無料
    const userPool = new cognito.UserPool(this, "Users", {
      featurePlan: cognito.FeaturePlan.ESSENTIALS,
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true }, // 登録時にメールに届く確認コードで本人確認する
      standardAttributes: { email: { required: true, mutable: true } },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireDigits: true,
        requireUppercase: false,
        requireSymbols: false,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      // 間違って stack を消しても、登録した人の情報は消えないようにする
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // ログイン画面のアドレス(https://<prefix>.auth.ap-northeast-1.amazoncognito.com)。
    // prefix は世界で1つだけの名前にする必要があるので、アカウント番号を付ける
    const authDomainPrefix =
      (this.node.tryGetContext("authDomainPrefix") as string | undefined) ??
      `waveplay-${this.account}`;
    const domain = userPool.addDomain("LoginDomain", {
      cognitoDomain: { domainPrefix: authDomainPrefix },
      managedLoginVersion: cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
    });

    // Web アプリ(Next.js のサーバー)用の入口。秘密の値(クライアントシークレット)は使わず、PKCE で守る
    const appClient = userPool.addClient("WebClient", {
      generateSecret: false,
      preventUserExistenceErrors: true,
      // パスワードをそのまま送る方式は使わない。SRP(パスワードを送らずに確かめる方式)と、
      // ログインし続けるための取り直し(REFRESH_TOKEN)だけを許可する
      authFlows: { userSrp: true },
      oAuth: {
        flows: { authorizationCodeGrant: true },
        // profile:ニックネーム(nickname)を ID トークンに入れるため
        scopes: [cognito.OAuthScope.OPENID, cognito.OAuthScope.EMAIL, cognito.OAuthScope.PROFILE],
        // ログインのあとに戻ってくる場所・ログアウトのあとに戻る場所
        callbackUrls: webOrigins.map((o) => `${o}/api/auth/callback`),
        logoutUrls: webOrigins.map((o) => `${o}/`),
      },
      idTokenValidity: Duration.hours(1),
      accessTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30), // 30日間はログインしたままにできる
    });

    // 管理者のグループ。ここに入れた人だけが管理画面(/admin)を使える。
    // 入れるのは AWS コンソールか CLI で手で行う(docs/aws-setup.md の手順10)。画面からは入れられない
    new cognito.CfnUserPoolGroup(this, "AdminsGroup", {
      userPoolId: userPool.userPoolId,
      groupName: "admins",
      description: "WavePlay の管理画面を使える人",
    });

    // マネージドログインの見た目(Cognito の標準のデザインを使う)
    new cognito.CfnManagedLoginBranding(this, "LoginBranding", {
      userPoolId: userPool.userPoolId,
      clientId: appClient.userPoolClientId,
      useCognitoProvidedValues: true,
    });

    // ---- 録画:IVS が配信を S3 に自動で保存する(アーカイブの動画) ----
    // 配信を始めると録画が始まり、終わると S3 に HLS(動画を細かく分けたファイル)で残る。
    // 管理画面で、その録画を試合に付けてアーカイブに出す(app/admin/actions.ts)
    const recordingRetentionDays = Number(this.node.tryGetContext("recordingRetentionDays") ?? 90);
    const recordings = new s3.Bucket(this, "Recordings", {
      // 外から直接は見られない。CloudFront を通したときだけ読める
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      // 💰 録画は日数が過ぎたら自動で消す(480p で1時間 約0.7GB。cdk.json の recordingRetentionDays で変える)
      lifecycleRules: [{ expiration: Duration.days(recordingRetentionDays) }],
      // stack を消しても録画は残す(Sandbox の片付け aws-nuke で消える)
      removalPolicy: RemovalPolicy.RETAIN,
    });

    // 録画の設定。IVS のものなので aws-nuke で消えない → stack と一緒に消す
    const recordingConfig = new ivs.CfnRecordingConfiguration(this, "RecordingConfig", {
      name: "waveplay-recording",
      destinationConfiguration: { s3: { bucketName: recordings.bucketName } },
      // OBS が一瞬切れてつなぎ直しても、60秒以内なら1本の録画にまとめる
      recordingReconnectWindowSeconds: 60,
      // アーカイブ一覧のサムネイル用に、1分ごとに画像を残す
      thumbnailConfiguration: { recordingMode: "INTERVAL", targetIntervalSeconds: 60 },
    });
    recordingConfig.applyRemovalPolicy(RemovalPolicy.DESTROY);

    // 録画を配る CDN。💰 月1TB までは無料枠。日本を含む地域だけ(PRICE_CLASS_200)
    const recordingsCdn = new cloudfront.Distribution(this, "RecordingsCdn", {
      comment: "WavePlay recordings",
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(recordings),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        // サイト(別のアドレス)のプレイヤーから読めるようにする
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.CORS_ALLOW_ALL_ORIGINS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD_OPTIONS,
      },
      priceClass: cloudfront.PriceClass.PRICE_CLASS_200,
    });

    // ---- IVS:コートごとの配信(チャンネル + ストリームキー + コメントのルーム) ----
    // 大会ではコートごとにカメラを置くので、「コート」を配信の単位にする。
    // 試合のデータ(DynamoDB)に、どのコートの配信かを書いておく(scripts/seed-db.mts)。
    // 試合のたびに作るのではなく、決まった数だけ作っておく(消し忘れを防ぐため。置いておくだけなら無料)。
    // 数は cdk.json の courtCount で変える(減らすと、そのコートは消える)
    const courtCount = Number(this.node.tryGetContext("courtCount") ?? 3);
    const courts = Array.from({ length: courtCount }, (_, i) => {
      const n = i + 1;
      // コート1は、最初に作った waveplay-live の部品をそのまま使う(作り直すとストリームキーが変わるため)
      const ids =
        n === 1
          ? { channel: "LiveChannel", key: "LiveStreamKey", room: "LiveChatRoom" }
          : { channel: `Court${n}Channel`, key: `Court${n}StreamKey`, room: `Court${n}ChatRoom` };

      // 配信ソフト(OBS など)から映像を送り、視聴者は playbackUrl で見る。
      // 💰 BASIC(最大 480p)。料金は配信している時間と、見られた時間だけかかる
      const channel = new ivs.CfnChannel(this, ids.channel, {
        name: `waveplay-court-${n}`,
        type: "BASIC",
        latencyMode: "LOW",
        authorized: false, // いまは誰でも見られる(有料会員だけに見せるのは後で)
        recordingConfigurationArn: recordingConfig.attrArn, // 配信をすべて録画する
      });
      channel.applyRemovalPolicy(RemovalPolicy.DESTROY);
      // 配信ソフトに入れる「ストリームキー」(配信用の合言葉)。CloudFormation では自動でできないので作る。
      // 秘密の値なので Outputs には出さない(見かたは docs/aws-setup.md)
      const streamKey = new ivs.CfnStreamKey(this, ids.key, { channelArn: channel.attrArn });
      streamKey.applyRemovalPolicy(RemovalPolicy.DESTROY);

      // 💰 IVS Chat は送られたメッセージの数で料金がかかる。荒らし対策も兼ねて、速さと長さに上限を付ける
      const chatRoom = new ivschat.CfnRoom(this, ids.room, {
        name: `waveplay-court-${n}`,
        maximumMessageLength: 200, // 1回のコメントは200文字まで
        maximumMessageRatePerSecond: 5, // ルーム全体で1秒に5件まで
      });
      chatRoom.applyRemovalPolicy(RemovalPolicy.DESTROY);

      return { n, channel, chatRoom };
    });

    // ---- IAM ロール:Web サーバー用 ----
    // Amplify の「コンピューティングロール」にこのロールを設定すると、
    // アクセスキーなしで DynamoDB を読める。
    const webRole = new iam.Role(this, "WebServerRole", {
      assumedBy: new iam.ServicePrincipal("amplify.amazonaws.com"),
      description: "WavePlay web server: read matches from DynamoDB",
    });
    // 画面は読む。管理画面(管理者だけ)から試合を作る・直す・消すために、書き込みも許可する。
    // (消せるのは「今日の試合」の行だけ、という条件はアプリ側の ConditionExpression で付ける)
    matches.grantReadData(webRole);
    matches.grant(webRole, "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem");
    // 応援:合計を読む・数を足す(消すことはしない)
    // 勝敗予想:1人1回の予想を書く(PutItem)・その人の予想の一覧を読む(Query)
    engagement.grant(webRole, "dynamodb:GetItem", "dynamodb:UpdateItem", "dynamodb:PutItem", "dynamodb:Query");
    // 録画:管理画面で録画の一覧を出すために、一覧と「録画が終わった」ファイルを読む(書かない・消さない)
    recordings.grantRead(webRole);
    // 視聴者数:ライブ中のコートの同時視聴数を読む(読むだけ)
    webRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ["ivs:GetStream"],
        resources: courts.map((c) => c.channel.attrArn),
      }),
    );
    // ログインした本人のニックネーム(Cognito の nickname)を書き換える。WavePlay の名簿だけ。
    // だれを書き換えるかは、サーバーがクッキーの本人から決める(app/account/actions.ts)
    webRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ["cognito-idp:AdminUpdateUserAttributes"],
        resources: [userPool.userPoolArn],
      }),
    );

    // コメント用の通行証(チャットトークン)を出す。WavePlay のルームだけ
    webRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ["ivschat:CreateChatToken"],
        resources: courts.map((c) => c.chatRoom.attrArn),
      }),
    );

    // AI の前半要約・後半予想(管理画面のボタンからだけ呼ぶ。lib/ai/match-insight.ts)
    // Bedrock の Claude Sonnet 4.6 で文を作る(推論)だけを許可する。
    // 「jp.」の推論プロファイルは東京か大阪のどちらかで動くので、両方の地域のモデルを許可する
    // 💰 1回 数円。呼ぶのは管理者がボタンを押したときだけ
    webRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ["bedrock:InvokeModel"],
        resources: [
          `arn:aws:bedrock:${this.region}:${this.account}:inference-profile/jp.anthropic.claude-sonnet-4-6`,
          "arn:aws:bedrock:ap-northeast-1::foundation-model/anthropic.claude-sonnet-4-6",
          "arn:aws:bedrock:ap-northeast-3::foundation-model/anthropic.claude-sonnet-4-6",
        ],
      }),
    );

    // ---- deploy のあとに表示する値(Web サーバーの環境変数に設定する) ----
    new CfnOutput(this, "MatchesTable", {
      value: matches.tableName,
      description: "MATCHES_TABLE",
    });
    new CfnOutput(this, "EngagementTable", {
      value: engagement.tableName,
      description: "ENGAGEMENT_TABLE",
    });
    new CfnOutput(this, "CognitoUserPoolId", {
      value: userPool.userPoolId,
      description: "COGNITO_USER_POOL_ID",
    });
    new CfnOutput(this, "CognitoClientId", {
      value: appClient.userPoolClientId,
      description: "COGNITO_CLIENT_ID",
    });
    new CfnOutput(this, "CognitoDomain", {
      value: domain.baseUrl(),
      description: "COGNITO_DOMAIN",
    });
    // コートごとの値。npm run db:seed が cdk-outputs.json から読んで、試合のデータに入れる
    new CfnOutput(this, "IvsCourts", {
      value: this.toJsonString(
        courts.map((c) => ({
          court: c.n,
          playbackUrl: c.channel.attrPlaybackUrl, // 視聴用(公開してよい値)
          ingestServer: `rtmps://${c.channel.attrIngestEndpoint}:443/app/`, // OBS の「サーバー」
          channelArn: c.channel.attrArn, // ストリームキーを見るときに使う
          chatRoomArn: c.chatRoom.attrArn,
        })),
      ),
      description: "コートごとの配信とコメントのルーム",
    });
    new CfnOutput(this, "RecordingsBucket", {
      value: recordings.bucketName,
      description: "RECORDINGS_BUCKET",
    });
    new CfnOutput(this, "RecordingsCdnDomain", {
      value: recordingsCdn.distributionDomainName,
      description: "RECORDINGS_CDN",
    });
    new CfnOutput(this, "WebServerRoleArn", {
      value: webRole.roleArn,
      description: "Amplify のコンピューティングロールに設定する",
    });
  }
}
