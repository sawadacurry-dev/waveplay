// GET /api/auth/login?next=/account … Cognito のログイン画面へ移る
// (&screen=signup を付けると、新規登録の画面を最初に出す)

import { NextResponse } from "next/server";
import {
  appOrigin,
  AUTH_DRIVER,
  authorizeUrl,
  cookieOptions,
  createPkce,
  LOGIN_COOKIE,
  safeNextPath,
} from "@/lib/auth/session";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const next = safeNextPath(url.searchParams.get("next"));
  // 仮のログインで動かしているとき(AWS なし)は、いつものログイン画面へ
  if (AUTH_DRIVER !== "cognito") {
    return NextResponse.redirect(new URL(`/login?redirect=${encodeURIComponent(next)}`, url));
  }

  const { codeVerifier, codeChallenge, state } = createPkce();
  const origin = appOrigin(request);
  const screen = url.searchParams.get("screen") === "signup" ? "signup" : "login";
  const res = NextResponse.redirect(
    authorizeUrl(`${origin}/api/auth/callback`, state, codeChallenge, screen),
  );
  // 戻ってきたときに確かめる値を覚えておく(10分で消える)
  res.cookies.set(
    LOGIN_COOKIE,
    JSON.stringify({ state, codeVerifier, next }),
    cookieOptions(request, 600),
  );
  return res;
}
