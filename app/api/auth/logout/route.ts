// POST /api/auth/logout … ログアウトする(このサイトのクッキーを消し、Cognito からもログアウトする)。
// 画面からはフォームで送る。GET にしないのは、ほかのサイトに置かれたリンクや画像で
// 勝手にログアウトさせられないようにするため。

import { NextResponse } from "next/server";
import {
  appOrigin,
  AUTH_DRIVER,
  ID_COOKIE,
  LOGIN_COOKIE,
  logoutUrl,
  REFRESH_COOKIE,
} from "@/lib/auth/session";

export async function POST(request: Request) {
  if (AUTH_DRIVER !== "cognito") {
    return NextResponse.redirect(new URL("/", request.url), 303);
  }
  // 303:フォームの送信(POST)のあと、移動先は普通に開く(GET)
  const res = NextResponse.redirect(logoutUrl(appOrigin(request)), 303);
  for (const name of [ID_COOKIE, REFRESH_COOKIE, LOGIN_COOKIE]) res.cookies.delete(name);
  return res;
}
