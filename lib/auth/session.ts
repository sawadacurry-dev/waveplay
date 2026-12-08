// ログインの状態(Cognito)を扱う道具(サーバー専用)。ビーチショートと同じしくみ。
//
//   AUTH_DRIVER=mock(既定)  これまでの仮のログイン(ブラウザの中だけ。AWS なし)
//   AUTH_DRIVER=cognito      Amazon Cognito でログインする
//
// しくみ(cognito のとき):
//   1. /api/auth/login で Cognito のログイン画面へ移る
//      (PKCE という方式で、途中でコードを盗まれても使えないようにする)
//   2. ログインすると /api/auth/callback に戻ってくるので、受け取ったコードをトークンに交換する
//   3. トークンは JavaScript から読めないクッキー(httpOnly)に入れる
//        wp_id      … 本人であることの証明(1時間で切れる)
//        wp_refresh … wp_id を取り直すためのもの(30日で切れる)
//   4. 画面は /api/auth/me でログイン中の人を聞く。wp_id が切れていたら、そこで取り直す
//
// パスワードは WavePlay のサーバーには一度も届かない(Cognito の画面に直接入力する)。

import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { CognitoJwtVerifier } from "aws-jwt-verify";

export const AUTH_DRIVER = (process.env.AUTH_DRIVER ?? "mock") as "mock" | "cognito";

export const ID_COOKIE = "wp_id";
export const REFRESH_COOKIE = "wp_refresh";
/** ログイン画面へ行く前に覚えておく値(なりすまし防止の合言葉と、戻り先) */
export const LOGIN_COOKIE = "wp_login";

export const ID_COOKIE_MAX_AGE = 60 * 60; // 1時間
export const REFRESH_COOKIE_MAX_AGE = 30 * 24 * 60 * 60; // 30日

export type SessionUser = {
  userId: string;
  /** Cognito の中での名前(管理用の命令で使う。画面には出さない) */
  username: string;
  email: string;
  /** ライブコメントに出す名前。まだ決めていなければ "" */
  nickname: string;
  isAdmin: boolean;
};

/** Cognito の管理者グループの名前(infra/lib/waveplay-stack.ts の AdminsGroup) */
export const ADMIN_GROUP = "admins";

/**
 * Cognito の設定(infra の deploy の最後に表示される値。秘密の値ではない)。
 * APP_URL はこのサイトのアドレス(例 https://main.xxxx.amplifyapp.com)。
 * 省略すると、アクセスされたアドレスをそのまま使う。
 */
function settings() {
  const userPoolId = process.env.COGNITO_USER_POOL_ID ?? "";
  const clientId = process.env.COGNITO_CLIENT_ID ?? "";
  const domain = (process.env.COGNITO_DOMAIN ?? "").replace(/\/$/, "");
  if (!userPoolId || !clientId || !domain) {
    throw new Error(
      "COGNITO_USER_POOL_ID / COGNITO_CLIENT_ID / COGNITO_DOMAIN が設定されていません(docs/aws-setup.md を参照)",
    );
  }
  return { userPoolId, clientId, domain };
}

/** このサイトのアドレス(ログイン後に戻ってくる先を作るのに使う) */
export function appOrigin(request: Request): string {
  return (process.env.APP_URL ?? "").replace(/\/$/, "") || new URL(request.url).origin;
}

/** クッキーの共通設定。https のときは暗号化された通信でだけ送る */
export function cookieOptions(request: Request, maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: appOrigin(request).startsWith("https://"),
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

/**
 * Server Action の中でクッキーを書くときの設定(Request がないので、APP_URL だけで https か決める。
 * PC では APP_URL を書かないので http 扱い、公開サイトでは https)
 */
export function actionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    secure: (process.env.APP_URL ?? "").startsWith("https://"),
    sameSite: "lax" as const,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

/** ユーザープールの ID(管理用の命令で使う) */
export function userPoolId(): string {
  return settings().userPoolId;
}

function makeVerifier() {
  const { userPoolId, clientId } = settings();
  // Cognito の公開鍵で署名・有効期限・発行元を確かめる(公開鍵は一度読んだら覚えておく)
  return CognitoJwtVerifier.create({ userPoolId, tokenUse: "id", clientId });
}
let verifier: ReturnType<typeof makeVerifier> | undefined;

/** 本人の証明(ID トークン)を確かめる。正しければ利用者の情報、だめなら null */
export async function verifyIdToken(token: string | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  verifier ??= makeVerifier();
  try {
    const payload = await verifier.verify(token);
    // 入っているグループ(署名で守られているので、書き換えられていない)
    const groups = payload["cognito:groups"];
    const username = payload["cognito:username"];
    return {
      userId: payload.sub,
      username: typeof username === "string" ? username : payload.sub,
      email: typeof payload.email === "string" ? payload.email : "",
      nickname: typeof payload.nickname === "string" ? payload.nickname : "",
      isAdmin: Array.isArray(groups) && groups.includes(ADMIN_GROUP),
    };
  } catch {
    return null;
  }
}

/** PKCE の合言葉の組を作る(verifier は手元に残し、challenge だけを Cognito に送る) */
export function createPkce() {
  const codeVerifier = randomBytes(32).toString("base64url");
  const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");
  const state = randomBytes(16).toString("base64url");
  return { codeVerifier, codeChallenge, state };
}

/** Cognito のログイン画面(screen が "signup" なら新規登録の画面)のアドレス */
export function authorizeUrl(
  redirectUri: string,
  state: string,
  codeChallenge: string,
  screen: "login" | "signup" = "login",
): string {
  const { domain, clientId } = settings();
  const q = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    // profile:ニックネーム(nickname)を ID トークンに入れるため
    scope: "openid email profile",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    lang: "ja",
  });
  return screen === "signup" ? `${domain}/signup?${q}` : `${domain}/oauth2/authorize?${q}`;
}

/** Cognito からログアウトして、このサイトに戻るためのアドレス */
export function logoutUrl(origin: string): string {
  const { domain, clientId } = settings();
  const q = new URLSearchParams({ client_id: clientId, logout_uri: `${origin}/` });
  return `${domain}/logout?${q}`;
}

type TokenResponse = { id_token: string; refresh_token?: string };

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse | null> {
  const { domain, clientId } = settings();
  const res = await fetch(`${domain}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, ...params }),
  }).catch(() => null);
  if (!res?.ok) return null;
  return (await res.json()) as TokenResponse;
}

/** ログイン後に受け取ったコードを、トークンに交換する */
export function exchangeCode(code: string, codeVerifier: string, redirectUri: string) {
  return tokenRequest({
    grant_type: "authorization_code",
    code,
    code_verifier: codeVerifier,
    redirect_uri: redirectUri,
  });
}

/** 期限が切れた ID トークンを取り直す */
export function refreshIdToken(refreshToken: string) {
  return tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
}

/**
 * ログイン後の戻り先として安全か(このサイトの中だけ。外のサイトへは飛ばさない)。
 * "//evil.com" や "/\evil.com" はブラウザが外部サイトとして扱うので弾く。
 */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  return next;
}
