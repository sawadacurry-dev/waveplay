// GET /api/auth/callback … Cognito でログインしたあとに戻ってくる場所。
// 受け取ったコードをトークンに交換し、クッキーに入れてから、元の画面に戻す。

import { NextResponse, type NextRequest } from "next/server";
import {
  appOrigin,
  AUTH_DRIVER,
  cookieOptions,
  exchangeCode,
  ID_COOKIE,
  ID_COOKIE_MAX_AGE,
  LOGIN_COOKIE,
  REFRESH_COOKIE,
  REFRESH_COOKIE_MAX_AGE,
  safeNextPath,
  verifyIdToken,
} from "@/lib/auth/session";

/** うまくいかなかったときはログイン画面へ戻して知らせる(理由はサーバーのログに残す) */
function fail(request: NextRequest, reason: string) {
  console.warn(`[auth] ログインに失敗しました: ${reason}`);
  const res = NextResponse.redirect(new URL("/login?error=1", appOrigin(request)));
  res.cookies.delete(LOGIN_COOKIE);
  return res;
}

export async function GET(request: NextRequest) {
  if (AUTH_DRIVER !== "cognito") return NextResponse.redirect(new URL("/", request.url));

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  let saved: { state?: string; codeVerifier?: string; next?: string } = {};
  try {
    saved = JSON.parse(request.cookies.get(LOGIN_COOKIE)?.value ?? "{}");
  } catch {
    // 壊れていたら、下の確認で失敗にする
  }
  // ログイン画面に行く前に作った合言葉と一致しなければ、なりすましの可能性があるので受け付けない
  if (!code || !state || !saved.state || state !== saved.state || !saved.codeVerifier) {
    return fail(request, "expired");
  }

  const origin = appOrigin(request);
  const tokens = await exchangeCode(code, saved.codeVerifier, `${origin}/api/auth/callback`);
  if (!tokens || !(await verifyIdToken(tokens.id_token))) return fail(request, "token");

  const res = NextResponse.redirect(new URL(safeNextPath(saved.next), origin));
  res.cookies.set(ID_COOKIE, tokens.id_token, cookieOptions(request, ID_COOKIE_MAX_AGE));
  if (tokens.refresh_token) {
    res.cookies.set(
      REFRESH_COOKIE,
      tokens.refresh_token,
      cookieOptions(request, REFRESH_COOKIE_MAX_AGE),
    );
  }
  res.cookies.delete(LOGIN_COOKIE);
  return res;
}
