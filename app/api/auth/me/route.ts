// GET /api/auth/me … ログイン中の人を返す。ログインしていなければ { user: null }。
// 本人の証明(wp_id)が切れていたら、wp_refresh で取り直してクッキーを更新する
// (利用者は気づかない)。画面(lib/auth/AuthProvider.tsx)がページを開いたときに呼ぶ。

import { NextResponse, type NextRequest } from "next/server";
import {
  AUTH_DRIVER,
  cookieOptions,
  ID_COOKIE,
  ID_COOKIE_MAX_AGE,
  REFRESH_COOKIE,
  refreshIdToken,
  verifyIdToken,
} from "@/lib/auth/session";

export async function GET(request: NextRequest) {
  if (AUTH_DRIVER !== "cognito") return NextResponse.json({ user: null });

  const user = await verifyIdToken(request.cookies.get(ID_COOKIE)?.value);
  if (user) return NextResponse.json({ user });

  // 期限切れなら取り直す
  const refreshToken = request.cookies.get(REFRESH_COOKIE)?.value;
  const tokens = refreshToken ? await refreshIdToken(refreshToken) : null;
  const refreshed = tokens ? await verifyIdToken(tokens.id_token) : null;
  if (!tokens || !refreshed) {
    const res = NextResponse.json({ user: null });
    // 使えなくなった取り直し用の値は消しておく
    if (refreshToken) res.cookies.delete(REFRESH_COOKIE);
    return res;
  }

  const res = NextResponse.json({ user: refreshed });
  res.cookies.set(ID_COOKIE, tokens.id_token, cookieOptions(request, ID_COOKIE_MAX_AGE));
  return res;
}
